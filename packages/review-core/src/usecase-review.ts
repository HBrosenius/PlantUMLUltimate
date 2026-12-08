import {
  parseUseCase,
  type UseCaseDocument,
  type UseCaseElement,
  type UseCaseNote,
  type UseCasePackage,
  type UseCaseRelationship,
} from "@plantuml-studio/diagram-usecase";
import {
  MAX_ITEMS,
  capital,
  code,
  describeLineHunk,
  describeValue,
  finishModel,
  isScoped,
  pairInPlace,
  plural,
  quote,
  rangeLineSet,
  scanSource,
  type HunkDescription,
  type LineChange,
  type LineReviewModel,
  type ScannedSource,
} from "./review-hunk";
import type { VersionDiffLine } from "./version-diff";

/**
 * Semantic review of two Use Case sources. Actors and use cases are matched by name (the alias when the declaration
 * has one), then by label when only the alias changed, then as a rename when an element that disappeared next to one
 * that appeared keeps every relationship. Relationships are matched by their two ends, packages like elements, and
 * notes by what they annotate, never by line. Every difference becomes a change that knows which lines it touches,
 * and `describeUseCaseHunk` describes one contiguous source change (a hunk of the line diff) from the changes that
 * touch it. Sources that cannot be compared this way get the line review.
 */

export type UseCaseReviewTarget =
  | { kind: "usecase-element"; id: string; label: string; alias?: string }
  | { kind: "usecase-package"; id: string; label: string; alias?: string }
  | { kind: "usecase-relationship"; from: string; to: string; label?: string };

export type UseCaseHunkDescription = HunkDescription<UseCaseReviewTarget>;
export type UseCaseReviewModel = LineReviewModel<UseCaseReviewTarget>;
type Change = LineChange<UseCaseReviewTarget>;

/** Parser errors that mean the source is not a well-formed use case diagram, so it gets the line review. */
// Top-level `new Set(...)` counts as a side effect for the bundler and would pull this module into the main chunk.
const FATAL_CODES = ["unterminated-package", "unexpected-package-end", "unterminated-note", "duplicate-alias"];
const ARROW_CHARACTERS = "-.<>|*o#x+}^";
const arrowHasHead = (character: string) => character !== "-" && character !== ".";

interface Side extends ScannedSource {
  document: UseCaseDocument;
  elements: Map<string, UseCaseElement>;
  packages: Map<string, UseCasePackage>;
}

function openSide(source: string): Side | undefined {
  let document: UseCaseDocument;
  try {
    document = parseUseCase(source);
  } catch {
    return undefined;
  }
  if (document.diagnostics.some((item) => item.severity === "error" && FATAL_CODES.includes(item.code ?? "")))
    return undefined;
  if (document.elements.length + document.relationships.length === 0) return undefined;
  if (
    document.elements.length + document.relationships.length + document.packages.length + document.notes.length >
    MAX_ITEMS
  )
    return undefined;
  const scanned = scanSource(source);
  if (!scanned) return undefined;
  const mark = (range: { from: number; to: number }) => {
    for (const line of rangeLineSet(scanned, range)) scanned.recognized.add(line);
  };
  const elements = new Map<string, UseCaseElement>();
  for (const element of document.elements) {
    mark(element.sourceRange);
    if (!elements.has(element.id)) elements.set(element.id, element);
  }
  const packages = new Map<string, UseCasePackage>();
  for (const item of document.packages) {
    mark(item.openRange);
    mark(item.closeRange);
    if (!packages.has(item.id)) packages.set(item.id, item);
  }
  for (const item of document.relationships) mark(item.sourceRange);
  for (const item of document.notes) mark(item.sourceRange);
  return { ...scanned, document, elements, packages };
}

const elementNoun = (element: UseCaseElement) =>
  `${element.business ? "business " : ""}${element.kind === "actor" ? "actor" : "use case"}`;
const elementTarget = (element: UseCaseElement): UseCaseReviewTarget => ({
  kind: "usecase-element",
  id: element.id,
  label: element.label,
  ...(element.alias ? { alias: element.alias } : {}),
});
const packageTarget = (item: UseCasePackage): UseCaseReviewTarget => ({
  kind: "usecase-package",
  id: item.id,
  label: item.label,
  ...(item.alias ? { alias: item.alias } : {}),
});

/** The name a person knows an element or package by on one side. */
const nameOf = (side: Side, id: string) => side.elements.get(id)?.label ?? side.packages.get(id)?.label ?? id;

interface Oriented {
  from: string;
  to: string;
  arrow: string;
}

/** The relationship as drawn from its arrow tail to its head: `A <|-- B` and `B --|> A` are the same one. */
function orient(item: UseCaseRelationship, from: string, to: string): Oriented {
  const plain = [...item.arrow].every((character) => ARROW_CHARACTERS.includes(character));
  const first = item.arrow[0] ?? "-";
  const last = item.arrow[item.arrow.length - 1] ?? "-";
  if (!plain || !arrowHasHead(first) || arrowHasHead(last)) return { from, to, arrow: item.arrow };
  const mirrored = [...item.arrow]
    .reverse()
    .map((character) => (character === "<" ? ">" : character === ">" ? "<" : character))
    .join("");
  return { from: to, to: from, arrow: mirrored };
}

interface RelationItem {
  relation: UseCaseRelationship;
  side: Side;
  oriented: Oriented;
}

const relationNoun = (item: RelationItem) =>
  item.relation.kind === "association" ? "relationship" : `${item.relation.kind} relationship`;
const relationEnds = (item: RelationItem) =>
  code(`${nameOf(item.side, item.oriented.from)} → ${nameOf(item.side, item.oriented.to)}`);
const relationTarget = (item: RelationItem): UseCaseReviewTarget => ({
  kind: "usecase-relationship",
  from: item.oriented.from,
  to: item.oriented.to,
  ...(item.relation.label ? { label: item.relation.label } : {}),
});
const exactKey = (item: RelationItem) =>
  [item.oriented.from, item.oriented.to, item.oriented.arrow, item.relation.label ?? ""].join("\u0000");
const endsKey = (item: RelationItem) => `${item.oriented.from}\u0000${item.oriented.to}`;
const pairKey = (item: RelationItem) => [item.oriented.from, item.oriented.to].sort().join("\u0000");

export function buildUseCaseReview(
  leftSource: string,
  rightSource: string,
  diff: readonly VersionDiffLine[],
): UseCaseReviewModel | undefined {
  const left = openSide(leftSource);
  const right = openSide(rightSource);
  if (!left || !right) return undefined;
  const changes: Change[] = [];
  const push = (change: Omit<Change, "scoped">) =>
    changes.push({
      ...change,
      scoped: isScoped(left, change.leftLines) || isScoped(right, change.rightLines),
    });

  // -- Element matching -------------------------------------------------------------------------------------------
  const idMap = new Map<string, string>();
  const renamed = new Set<string>();
  const takenRight = new Set<string>();
  for (const [id] of left.elements)
    if (right.elements.has(id)) {
      idMap.set(id, id);
      takenRight.add(id);
    }
  const freeLeft = () => [...left.elements.values()].filter((item) => !idMap.has(item.id));
  const freeRight = () => [...right.elements.values()].filter((item) => !takenRight.has(item.id));
  // Only the alias changed: the label is the name people see.
  for (const before of freeLeft()) {
    const candidates = freeRight().filter(
      (after) => after.label.toLowerCase() === before.label.toLowerCase() && after.kind === before.kind,
    );
    if (candidates.length !== 1) continue;
    idMap.set(before.id, candidates[0]!.id);
    takenRight.add(candidates[0]!.id);
  }
  const mapLeft = (id: string) => idMap.get(id) ?? id;
  const relationSignature = (side: Side, id: string, map: (value: string) => string) =>
    side.document.relationships
      .filter((item) => item.from === id || item.to === id)
      .map((item) => {
        const outgoing = item.from === id;
        const other = map(outgoing ? item.to : item.from);
        return `${outgoing ? "out" : "in"}|${other === id ? "@self" : other}|${item.arrow}|${item.label ?? ""}`;
      })
      .sort()
      .join("\n");
  // A renamed element keeps all of its relationships; both sides must be unambiguous.
  const isRenameOf = (before: UseCaseElement, after: UseCaseElement) => {
    if (before.kind !== after.kind) return false;
    const signature = relationSignature(left, before.id, mapLeft);
    return signature !== "" && signature === relationSignature(right, after.id, (value) => value);
  };
  for (const before of freeLeft()) {
    const candidates = freeRight().filter((after) => isRenameOf(before, after));
    if (candidates.length !== 1) continue;
    const after = candidates[0]!;
    if (freeLeft().filter((other) => isRenameOf(other, after)).length !== 1) continue;
    idMap.set(before.id, after.id);
    renamed.add(before.id);
    takenRight.add(after.id);
  }
  // A bare name change in place (same kind, package and position, same relationships) is a probable rename.
  const probableRenames = new Set<string>();
  for (const [before, after] of pairInPlace(
    [...left.elements.values()],
    [...right.elements.values()],
    (id) => idMap.has(id),
    (id) => takenRight.has(id),
    (a, b) =>
      a.kind === b.kind &&
      a.packageId === b.packageId &&
      relationSignature(left, a.id, mapLeft) === relationSignature(right, b.id, (value) => value),
  )) {
    idMap.set(before.id, after.id);
    renamed.add(before.id);
    probableRenames.add(before.id);
    takenRight.add(after.id);
  }

  // -- Package matching -------------------------------------------------------------------------------------------
  const packageMap = new Map<string, string>();
  const packageRenames = new Set<string>();
  const takenPackages = new Set<string>();
  for (const [id] of left.packages)
    if (right.packages.has(id)) {
      packageMap.set(id, id);
      takenPackages.add(id);
    }
  const freeLeftPackages = () => [...left.packages.values()].filter((item) => !packageMap.has(item.id));
  const freeRightPackages = () => [...right.packages.values()].filter((item) => !takenPackages.has(item.id));
  for (const before of freeLeftPackages()) {
    const candidates = freeRightPackages().filter(
      (after) => after.label.toLowerCase() === before.label.toLowerCase() && after.kind === before.kind,
    );
    if (candidates.length !== 1) continue;
    packageMap.set(before.id, candidates[0]!.id);
    takenPackages.add(candidates[0]!.id);
  }
  const contents = (side: Side, id: string, map: (value: string) => string) =>
    side.document.elements
      .filter((item) => item.packageId === id)
      .map((item) => map(item.id))
      .sort()
      .join("\n");
  for (const before of freeLeftPackages()) {
    const beforeContents = contents(left, before.id, mapLeft);
    if (!beforeContents) continue;
    const candidates = freeRightPackages().filter(
      (after) =>
        after.kind === before.kind &&
        (after.parentId ?? "") === (before.parentId ? (packageMap.get(before.parentId) ?? before.parentId) : "") &&
        contents(right, after.id, (value) => value) === beforeContents,
    );
    if (candidates.length !== 1) continue;
    packageMap.set(before.id, candidates[0]!.id);
    packageRenames.add(before.id);
    takenPackages.add(candidates[0]!.id);
  }
  const mapPackage = (id: string | undefined) => (id === undefined ? undefined : (packageMap.get(id) ?? id));
  const packageName = (side: Side, id: string | undefined) => (id ? nameOf(side, id) : undefined);

  // -- Elements ---------------------------------------------------------------------------------------------------
  for (const element of left.elements.values()) {
    if (idMap.has(element.id)) continue;
    const lines = rangeLineSet(left, element.sourceRange);
    const parent = packageName(left, element.packageId);
    push({
      verb: "removed",
      noun: elementNoun(element),
      title: `Remove ${elementNoun(element)} ${code(element.label)}${parent ? ` from ${code(parent)}` : ""}`,
      detail: `${capital(elementNoun(element))} ${code(element.label)} is no longer declared.`,
      leftLines: lines,
      rightLines: new Set(),
      leftTargets: [elementTarget(element)],
      rightTargets: [],
    });
  }
  for (const element of right.elements.values()) {
    if (takenRight.has(element.id)) continue;
    const lines = rangeLineSet(right, element.sourceRange);
    const parent = packageName(right, element.packageId);
    push({
      verb: "added",
      noun: elementNoun(element),
      title: `Add ${elementNoun(element)} ${code(element.label)}${parent ? ` to ${code(parent)}` : ""}`,
      detail: `${capital(elementNoun(element))} ${code(element.label)} is declared${parent ? ` in ${code(parent)}` : ""}.`,
      leftLines: new Set(),
      rightLines: lines,
      leftTargets: [],
      rightTargets: [elementTarget(element)],
    });
  }
  for (const [leftId, rightId] of idMap) {
    const before = left.elements.get(leftId)!;
    const after = right.elements.get(rightId)!;
    const leftLines = rangeLineSet(left, before.sourceRange);
    const rightLines = rangeLineSet(right, after.sourceRange);
    const fields: Array<[string, string | undefined]> = [
      ["label", describeValue("label", before.label, after.label)],
      ["alias", describeValue("alias", before.alias, after.alias)],
      ["kind", describeValue("kind", before.kind, after.kind)],
      [
        "business",
        before.business === after.business ? undefined : after.business ? "now business" : "no longer business",
      ],
      ["stereotype", describeValue("stereotype", before.stereotype, after.stereotype)],
      ["colour", describeValue("colour", before.color, after.color)],
      [
        "style",
        before.color === after.color && before.style !== after.style
          ? describeValue("style", before.style, after.style)
          : undefined,
      ],
    ];
    const changed = fields.filter((field): field is [string, string] => field[1] !== undefined);
    if (renamed.has(leftId) && before.label !== after.label) {
      push({
        verb: "renamed",
        noun: elementNoun(after),
        title: `${probableRenames.has(leftId) ? "Possible rename of" : "Rename"} ${elementNoun(after)} ${code(before.label)} → ${code(after.label)}`,
        detail: `${capital(elementNoun(after))} ${code(before.label)} is now called ${code(after.label)}; its relationships are unchanged.${
          probableRenames.has(leftId) ? " The position and kind match, but no alias or label confirms identity." : ""
        }`,
        ...(probableRenames.has(leftId) ? { probable: true } : {}),
        leftLines,
        rightLines,
        leftTargets: [elementTarget(before)],
        rightTargets: [elementTarget(after)],
      });
    } else if (changed.length > 0) {
      const onlyLabel = changed.length === 1 && changed[0]![0] === "label";
      push({
        verb: "changed",
        noun: elementNoun(after),
        title: onlyLabel
          ? `Change label of ${elementNoun(after)} ${code(before.label)}`
          : `Change ${elementNoun(after)} ${code(after.label)}: ${changed.map(([name]) => name).join(", ")}`,
        detail: `${changed.map(([, text]) => text).join("; ")}.`,
        leftLines,
        rightLines,
        leftTargets: [elementTarget(before)],
        rightTargets: [elementTarget(after)],
      });
    }
    if (mapPackage(before.packageId) !== after.packageId) {
      const from = packageName(left, before.packageId);
      const to = packageName(right, after.packageId);
      push({
        verb: "moved",
        noun: elementNoun(after),
        title: `Move ${elementNoun(after)} ${code(after.label)} ${to ? `to ${code(to)}` : `out of ${code(from ?? "its package")}`}`,
        detail: `${capital(elementNoun(after))} ${code(after.label)} moves from ${from ? code(from) : "the diagram"} to ${to ? code(to) : "the diagram"}.`,
        leftLines,
        rightLines,
        leftTargets: [elementTarget(before)],
        rightTargets: [elementTarget(after)],
      });
    }
  }

  // -- Packages ---------------------------------------------------------------------------------------------------
  const openLines = (side: Side, item: UseCasePackage, full: boolean) => {
    const lines = rangeLineSet(side, item.openRange);
    if (full) for (const line of rangeLineSet(side, item.closeRange)) lines.add(line);
    return lines;
  };
  const describeContents = (side: Side, id: string) => {
    const count = side.document.elements.filter((item) => item.packageId === id).length;
    return count ? ` with ${plural(count, "element")}` : "";
  };
  for (const item of left.packages.values()) {
    if (packageMap.has(item.id)) continue;
    push({
      verb: "removed",
      noun: item.kind,
      title: `Remove ${item.kind} ${code(item.label)}`,
      detail: `${capital(item.kind)} ${code(item.label)} is removed${describeContents(left, item.id)}.`,
      leftLines: openLines(left, item, true),
      rightLines: new Set(),
      leftTargets: [packageTarget(item)],
      rightTargets: [],
    });
  }
  for (const item of right.packages.values()) {
    if (takenPackages.has(item.id)) continue;
    push({
      verb: "added",
      noun: item.kind,
      title: `Add ${item.kind} ${code(item.label)}`,
      detail: `${capital(item.kind)} ${code(item.label)} is added${describeContents(right, item.id)}.`,
      leftLines: new Set(),
      rightLines: openLines(right, item, true),
      leftTargets: [],
      rightTargets: [packageTarget(item)],
    });
  }
  for (const [leftId, rightId] of packageMap) {
    const before = left.packages.get(leftId)!;
    const after = right.packages.get(rightId)!;
    const leftLines = openLines(left, before, false);
    const rightLines = openLines(right, after, false);
    if (packageRenames.has(leftId) && before.label !== after.label) {
      push({
        verb: "renamed",
        noun: after.kind,
        title: `Rename ${after.kind} ${code(before.label)} → ${code(after.label)}`,
        detail: `${capital(after.kind)} ${code(before.label)} is now called ${code(after.label)}; it keeps its elements.`,
        leftLines,
        rightLines,
        leftTargets: [packageTarget(before)],
        rightTargets: [packageTarget(after)],
      });
      continue;
    }
    const parentBefore = mapPackage(before.parentId);
    const fields = [
      describeValue("label", before.label, after.label),
      describeValue("alias", before.alias, after.alias),
      describeValue("kind", before.kind, after.kind),
      describeValue("stereotype", before.stereotype, after.stereotype),
      describeValue("colour", before.color, after.color),
    ].filter((text): text is string => text !== undefined);
    const names = [
      before.label !== after.label ? "label" : "",
      before.alias !== after.alias ? "alias" : "",
      before.kind !== after.kind ? "kind" : "",
      before.stereotype !== after.stereotype ? "stereotype" : "",
      before.color !== after.color ? "colour" : "",
    ].filter(Boolean);
    if (fields.length > 0)
      push({
        verb: "changed",
        noun: after.kind,
        title: `Change ${after.kind} ${code(after.label)}: ${names.join(", ")}`,
        detail: `${fields.join("; ")}.`,
        leftLines,
        rightLines,
        leftTargets: [packageTarget(before)],
        rightTargets: [packageTarget(after)],
      });
    if (parentBefore !== after.parentId)
      push({
        verb: "moved",
        noun: after.kind,
        title: `Move ${after.kind} ${code(after.label)}`,
        detail: `${capital(after.kind)} ${code(after.label)} moves from ${parentBefore ? code(packageName(right, parentBefore) ?? parentBefore) : "the diagram"} to ${after.parentId ? code(packageName(right, after.parentId) ?? after.parentId) : "the diagram"}.`,
        leftLines,
        rightLines,
        leftTargets: [packageTarget(before)],
        rightTargets: [packageTarget(after)],
      });
  }

  // -- Relationships ----------------------------------------------------------------------------------------------
  const items = (side: Side, map: (id: string) => string): RelationItem[] =>
    side.document.relationships.map((relation) => ({
      relation,
      side,
      oriented: orient(relation, map(relation.from), map(relation.to)),
    }));
  const lefts = items(left, mapLeft);
  const rights = items(right, (id) => id);
  const pairs: Array<[RelationItem, RelationItem]> = [];
  const pairBy = (key: (item: RelationItem) => string, accept: (a: RelationItem, b: RelationItem) => boolean) => {
    for (const before of [...lefts]) {
      const index = rights.findIndex((after) => key(after) === key(before) && accept(before, after));
      if (index < 0) continue;
      pairs.push([before, rights[index]!]);
      rights.splice(index, 1);
      lefts.splice(lefts.indexOf(before), 1);
    }
  };
  pairBy(exactKey, () => true);
  pairBy(endsKey, () => true);
  pairBy(pairKey, () => true);
  // Same arrow and label, one end moved: a reconnected relationship.
  const reconnected: Array<[RelationItem, RelationItem]> = [];
  for (const before of [...lefts]) {
    const candidates = rights.filter(
      (after) =>
        after.oriented.arrow === before.oriented.arrow &&
        (after.relation.label ?? "") === (before.relation.label ?? "") &&
        (after.oriented.from === before.oriented.from) !== (after.oriented.to === before.oriented.to),
    );
    if (candidates.length !== 1) continue;
    const rivals = lefts.filter(
      (other) =>
        other.oriented.arrow === candidates[0]!.oriented.arrow &&
        (other.relation.label ?? "") === (candidates[0]!.relation.label ?? "") &&
        (candidates[0]!.oriented.from === other.oriented.from) !== (candidates[0]!.oriented.to === other.oriented.to),
    );
    if (rivals.length !== 1) continue;
    reconnected.push([before, candidates[0]!]);
    rights.splice(rights.indexOf(candidates[0]!), 1);
    lefts.splice(lefts.indexOf(before), 1);
  }
  for (const item of lefts) {
    const lines = rangeLineSet(left, item.relation.sourceRange);
    push({
      verb: "removed",
      noun: relationNoun(item),
      title: `Remove ${relationNoun(item)} ${relationEnds(item)}`,
      detail: `${capital(relationNoun(item))} ${relationEnds(item)}${item.relation.label ? ` (${quote(item.relation.label)})` : ""} is removed.`,
      leftLines: lines,
      rightLines: new Set(),
      leftTargets: [relationTarget(item)],
      rightTargets: [],
    });
  }
  for (const item of rights) {
    const lines = rangeLineSet(right, item.relation.sourceRange);
    push({
      verb: "added",
      noun: relationNoun(item),
      title: `Add ${relationNoun(item)} ${relationEnds(item)}`,
      detail: `${capital(relationNoun(item))} ${relationEnds(item)}${item.relation.label ? ` (${quote(item.relation.label)})` : ""} is added.`,
      leftLines: new Set(),
      rightLines: lines,
      leftTargets: [],
      rightTargets: [relationTarget(item)],
    });
  }
  for (const [before, after] of reconnected) {
    push({
      verb: "changed",
      noun: relationNoun(after),
      title: `Reconnect ${relationNoun(after)} ${relationEnds(before)} to ${relationEnds(after)}`,
      detail: `${capital(relationNoun(after))} now runs ${relationEnds(after)} instead of ${relationEnds(before)}.`,
      leftLines: rangeLineSet(left, before.relation.sourceRange),
      rightLines: rangeLineSet(right, after.relation.sourceRange),
      leftTargets: [relationTarget(before)],
      rightTargets: [relationTarget(after)],
    });
  }
  for (const [before, after] of pairs) {
    const reversed = before.oriented.from !== after.oriented.from;
    const fields: Array<[string, string | undefined]> = [
      ["label", describeValue("label", before.relation.label, after.relation.label)],
      [
        "type",
        before.relation.kind === after.relation.kind
          ? undefined
          : `type ${before.relation.kind} → ${after.relation.kind}`,
      ],
      ["direction", reversed ? "direction reversed" : undefined],
      ["line style", describeValue("line style", before.relation.lineStyle, after.relation.lineStyle)],
      ["layout direction", describeValue("layout direction", before.relation.direction, after.relation.direction)],
      ["colour", describeValue("colour", before.relation.color, after.relation.color)],
    ];
    const changed = fields.filter((field): field is [string, string] => field[1] !== undefined);
    if (changed.length === 0 && before.oriented.arrow !== after.oriented.arrow)
      changed.push(["arrow", `arrow ${quote(before.oriented.arrow)} → ${quote(after.oriented.arrow)}`]);
    if (changed.length === 0) continue;
    push({
      verb: "changed",
      noun: relationNoun(after),
      title: `Change ${relationNoun(after)} ${relationEnds(after)}: ${changed.map(([name]) => name).join(", ")}`,
      detail: `${changed.map(([, text]) => text).join("; ")}.`,
      leftLines: rangeLineSet(left, before.relation.sourceRange),
      rightLines: rangeLineSet(right, after.relation.sourceRange),
      leftTargets: [relationTarget(before)],
      rightTargets: [relationTarget(after)],
    });
  }

  // -- Notes ------------------------------------------------------------------------------------------------------
  const noteName = (side: Side, note: UseCaseNote) =>
    note.targetIds.length
      ? code(note.targetIds.map((id) => nameOf(side, id)).join(", "))
      : note.alias
        ? `note ${code(note.alias)}`
        : "the diagram";
  const noteTargets = (side: Side, note: UseCaseNote): UseCaseReviewTarget[] =>
    note.targetIds.flatMap((id) => {
      const element = side.elements.get(id);
      return element ? [elementTarget(element)] : [];
    });
  const noteKey = (note: UseCaseNote) => `${note.alias ?? note.targetIds.join(",")}|${note.placement ?? ""}`;
  const noteLefts = [...left.document.notes];
  const noteRights = [...right.document.notes];
  const notePairs: Array<[UseCaseNote, UseCaseNote]> = [];
  const pairNotes = (accept: (a: UseCaseNote, b: UseCaseNote) => boolean) => {
    for (const before of [...noteLefts]) {
      const index = noteRights.findIndex((after) => accept(before, after));
      if (index < 0) continue;
      notePairs.push([before, noteRights[index]!]);
      noteRights.splice(index, 1);
      noteLefts.splice(noteLefts.indexOf(before), 1);
    }
  };
  const mapNoteKey = (note: UseCaseNote) =>
    `${note.alias ?? note.targetIds.map(mapLeft).join(",")}|${note.placement ?? ""}`;
  pairNotes((a, b) => mapNoteKey(a) === noteKey(b) && a.text === b.text);
  pairNotes((a, b) => mapNoteKey(a) === noteKey(b));
  pairNotes((a, b) => a.text === b.text);
  for (const note of noteLefts) {
    const lines = rangeLineSet(left, note.sourceRange);
    push({
      verb: "removed",
      noun: "note",
      title: `Remove note on ${noteName(left, note)}`,
      detail: `The note ${quote(note.text)} on ${noteName(left, note)} is removed.`,
      leftLines: lines,
      rightLines: new Set(),
      leftTargets: noteTargets(left, note),
      rightTargets: [],
    });
  }
  for (const note of noteRights) {
    const lines = rangeLineSet(right, note.sourceRange);
    push({
      verb: "added",
      noun: "note",
      title: `Add note on ${noteName(right, note)}`,
      detail: `A note ${quote(note.text)} is added to ${noteName(right, note)}.`,
      leftLines: new Set(),
      rightLines: lines,
      leftTargets: [],
      rightTargets: noteTargets(right, note),
    });
  }
  for (const [before, after] of notePairs) {
    const fields = [
      describeValue("text", before.text, after.text),
      describeValue("placement", before.placement, after.placement),
      describeValue("colour", before.color, after.color),
      mapNoteKey(before).split("|")[0] === noteKey(after).split("|")[0]
        ? undefined
        : `moved from ${noteName(left, before)} to ${noteName(right, after)}`,
    ].filter((text): text is string => text !== undefined);
    if (fields.length === 0) continue;
    push({
      verb: "changed",
      noun: "note",
      title: `Edit note on ${noteName(right, after)}`,
      detail: `${fields.join("; ")}.`,
      leftLines: rangeLineSet(left, before.sourceRange),
      rightLines: rangeLineSet(right, after.sourceRange),
      leftTargets: noteTargets(left, before),
      rightTargets: noteTargets(right, after),
    });
  }
  return finishModel(changes, left, right, diff);
}

/** The title, detail, confidence and targets for one contiguous source change. */
export function describeUseCaseHunk(
  model: UseCaseReviewModel,
  startLeft: number,
  deleteCount: number,
  startRight: number,
  addCount: number,
): UseCaseHunkDescription {
  return describeLineHunk(
    model,
    {
      itemNoun: "use case item",
      understood: "actors, use cases, relationships, packages or notes",
      diagram: "use case",
      reorder: "Reorder or reformat use case declarations",
    },
    startLeft,
    deleteCount,
    startRight,
    addCount,
  );
}
