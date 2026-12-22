import {
  CLASS_RELATIONSHIP_PATTERN,
  parseClassDiagram,
  type ClassDocument,
  type ClassEntity,
  type ClassMember,
  type ClassNote,
  type ClassPackage,
  type ClassRelationship,
} from "@plantuml-studio/diagram-class";
import type { TextRange } from "@plantuml-studio/language-core";
import { pairInPlace, summarize } from "./review-hunk";
import type { VersionDiffLine } from "./version-diff";

/**
 * Semantic review of two class sources. Entities are matched by name (the alias when the declaration has one), then
 * by label when only the alias changed, then as a rename when an entity that disappeared next to one that appeared
 * has the same members (or no members and the same relations). Members are matched inside their entity, relations by
 * their two ends, packages like entities, and notes by what they annotate, never by line. Every difference becomes a
 * `ClassChange` that knows which lines it touches, and `describeClassHunk` describes one contiguous source change (a
 * hunk of the line diff) from the changes that touch it. Sources that cannot be compared this way get the line
 * review.
 */

export type ClassReviewTarget =
  | { kind: "class-entity"; id: string; label: string; alias?: string }
  | { kind: "class-package"; id: string; label: string; alias?: string }
  | { kind: "class-relationship"; from: string; to: string; label?: string };

export interface ClassHunkDescription {
  title: string;
  detail: string;
  confidence: "confirmed" | "probable" | "unclassified";
  leftTargets: ClassReviewTarget[];
  rightTargets: ClassReviewTarget[];
}

type ChangeVerb = "added" | "removed" | "changed" | "renamed" | "moved";

interface ClassChange {
  verb: ChangeVerb;
  noun: string;
  title: string;
  detail: string;
  /** 0-based lines, in the left and in the right source. */
  leftLines: Set<number>;
  rightLines: Set<number>;
  /** The change sits inside an `!if`, a procedure or a loop. */
  scoped: boolean;
  /** A rename with no stable alias or label behind it; the group is "probable". */
  probable?: boolean;
  leftTargets: ClassReviewTarget[];
  rightTargets: ClassReviewTarget[];
}

/** What the hunk descriptions call things: a Component review reuses this model, so it says "component". */
export interface ClassReviewWording {
  itemNoun: string;
  understood: string;
  meaning: string;
  reorder: string;
}

const CLASS_WORDING: ClassReviewWording = {
  itemNoun: "class item",
  understood: "classes, members, relations, packages or notes",
  meaning: "No class, member, relation or package changes meaning.",
  reorder: "Reorder or reformat class declarations",
};
const COMPONENT_WORDING: ClassReviewWording = {
  itemNoun: "component item",
  understood: "components, interfaces, connections, containers or notes",
  meaning: "No component, connection or container changes meaning.",
  reorder: "Reorder or reformat component declarations",
};

export interface ClassReviewModel {
  wording: ClassReviewWording;
  changes: ClassChange[];
  leftRecognized: Set<number>;
  rightRecognized: Set<number>;
  /** Lines inside block comments. */
  leftComments: Set<number>;
  rightComments: Set<number>;
  leftLines: string[];
  rightLines: string[];
  /** How many hunks of a change that spans several have been described so far. */
  parts: Map<ClassChange, number>;
}

/** Larger documents get the line review: the matching below is quadratic in the worst case. */
const MAX_ITEMS = 4000;
const MAX_LISTED = 8;
/** More than this share of a source inside `!if` or procedures is left to the line review. */
const MAX_PROTECTED_SHARE = 0.5;
/** Parser errors that mean the source is not a well-formed class diagram, so it gets the line review. */
// Top-level `new Set(...)` counts as a side effect for the bundler and would pull this module into the main chunk.
const FATAL_CODES = [
  "unterminated-class",
  "unterminated-package",
  "unterminated-note",
  "unterminated-group",
  "unexpected-package-end",
  "duplicate-alias",
];
const PROTECTED_OPENERS = ["!if", "!while", "!foreach", "!procedure", "!function", "!unquoted"];

const KIND_NOUN: Record<string, string> = { abstract: "abstract class", static: "static class" };
const kindNoun = (kind: string) => KIND_NOUN[kind] ?? kind;

const code = (value: string) => `\`${value}\``;
const quote = (value: string) => `"${value}"`;
const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : noun.endsWith("s") ? "" : "s"}`;
const capital = (text: string) => `${text[0]!.toUpperCase()}${text.slice(1)}`;
const collapse = (text: string) => text.split(/\s+/).filter(Boolean).join(" ");

function lineStarts(source: string): number[] {
  const starts = [0];
  for (let index = 0; index < source.length; index += 1) if (source[index] === "\n") starts.push(index + 1);
  return starts;
}

/** The 0-based line that holds an offset. */
function lineAt(starts: readonly number[], offset: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (starts[middle]! <= offset) low = middle;
    else high = middle - 1;
  }
  return low;
}

interface Side {
  document: ClassDocument;
  lines: string[];
  starts: number[];
  recognized: Set<number>;
  /** Lines of block comments. */
  comments: Set<number>;
  /** Lines inside `!if`, `!while`, procedures and functions. */
  scoped: Set<number>;
  entities: Map<string, ClassEntity>;
  packages: Map<string, ClassPackage>;
  implicitNames: Map<string, string>;
}

function describeValue(name: string, before: string | undefined, after: string | undefined): string | undefined {
  if (before === after) return undefined;
  if (before === undefined) return `${name} set to ${quote(after!)}`;
  if (after === undefined) return `${name} removed (was ${quote(before)})`;
  return `${name} ${quote(before)} → ${quote(after)}`;
}

function openSide(source: string): Side | undefined {
  let document: ClassDocument;
  try {
    document = parseClassDiagram(source);
  } catch {
    return undefined;
  }
  if (document.diagnostics.some((item) => item.severity === "error" && FATAL_CODES.includes(item.code ?? "")))
    return undefined;
  if (document.entities.length + document.relationships.length === 0) return undefined;
  if (
    document.entities.length +
      document.relationships.length +
      document.packages.length +
      document.notes.length +
      document.entities.reduce((sum, entity) => sum + entity.members.length, 0) >
    MAX_ITEMS
  )
    return undefined;
  const lines = source.split("\n");
  const comments = new Set<number>();
  const scoped = new Set<number>();
  let inComment = false;
  let depth = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const text = lines[index]!.trim();
    const lower = text.toLowerCase();
    if (lower.startsWith("!include") || lower.startsWith("!import")) return undefined;
    if (inComment) {
      comments.add(index);
      if (text.includes("'/")) inComment = false;
      continue;
    }
    if (text.startsWith("/'")) {
      comments.add(index);
      if (!text.slice(2).includes("'/")) inComment = true;
      continue;
    }
    if (lower.startsWith("!end")) {
      scoped.add(index);
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (PROTECTED_OPENERS.some((opener) => lower.startsWith(opener))) {
      scoped.add(index);
      depth += 1;
      continue;
    }
    if (depth > 0) scoped.add(index);
  }
  if (scoped.size > lines.length * MAX_PROTECTED_SHARE) return undefined;
  const starts = lineStarts(source);
  const recognized = new Set<number>();
  const mark = (range: TextRange | undefined) => {
    if (!range) return;
    const last = lineAt(starts, Math.max(range.from, range.to - 1));
    for (let line = lineAt(starts, range.from); line <= last; line += 1) recognized.add(line);
  };
  lines.forEach((text, index) => {
    const lower = text.trim().toLowerCase();
    if (lower.startsWith("@startuml") || lower.startsWith("@enduml")) recognized.add(index);
  });
  const entities = new Map<string, ClassEntity>();
  for (const entity of document.entities) {
    mark(entity.sourceRange);
    if (!entities.has(entity.id)) entities.set(entity.id, entity);
  }
  const packages = new Map<string, ClassPackage>();
  for (const item of document.packages) {
    mark(item.openRange);
    mark(item.closeRange);
    if (!packages.has(item.id)) packages.set(item.id, item);
  }
  for (const item of document.relationships) mark(item.sourceRange);
  for (const item of document.notes) mark(item.sourceRange);
  const implicitNames = implicitNamesOf(document, lines, starts);
  return { document, lines, starts, recognized, comments, scoped, entities, packages, implicitNames };
}

interface Setting {
  name: string;
  value: string;
  line: number;
}

const TEXT_SETTINGS = ["title", "caption", "header", "footer"];

/**
 * The one-line settings the parser skips: title, caption, header, footer, skinparam NAME VALUE, hide, show and the
 * layout direction. A line a declaration already owns (a member called "title") is left alone, and the block forms
 * (`title` ... `end title`, `skinparam x {`) stay unrecognised.
 */
function settingsOf(side: Side): Map<string, Setting> {
  const found = new Map<string, Setting>();
  side.lines.forEach((raw, line) => {
    if (side.recognized.has(line) || side.comments.has(line)) return;
    const text = collapse(raw);
    const lower = text.toLowerCase();
    const space = text.indexOf(" ");
    const word = space < 0 ? lower : lower.slice(0, space);
    let name: string | undefined;
    let value = "";
    if (lower === "left to right direction" || lower === "top to bottom direction") {
      name = "layout direction";
      value = lower.slice(0, -" direction".length);
    } else if (TEXT_SETTINGS.includes(word) && space > 0) {
      name = word;
      value = text.slice(space + 1);
    } else if (word === "skinparam" && !text.endsWith("{")) {
      const tokens = text.split(" ");
      if (tokens.length >= 3) {
        name = `skinparam ${tokens[1]!}`;
        value = tokens.slice(2).join(" ");
      }
    } else if ((word === "hide" || word === "show") && space > 0) name = lower;
    if (name === undefined) return;
    const base = name.toLowerCase();
    let key = base;
    for (let copy = 2; found.has(key); copy += 1) key = `${base}#${copy}`;
    found.set(key, { name, value, line });
    side.recognized.add(line);
  });
  return found;
}

const settingName = (item: Setting) =>
  !item.value
    ? code(item.name)
    : TEXT_SETTINGS.includes(item.name)
      ? `${item.name} ${quote(item.value)}`
      : `${item.name} ${item.value}`;

const rangeLines = (side: Side, range: TextRange) => {
  const lines = new Set<number>();
  const last = lineAt(side.starts, Math.max(range.from, range.to - 1));
  for (let line = lineAt(side.starts, range.from); line <= last; line += 1) lines.add(line);
  return lines;
};
const declarationLine = (side: Side, range: TextRange) => lineAt(side.starts, range.from);
const scopedAt = (side: Side, lines: Iterable<number>) => [...lines].some((line) => side.scoped.has(line));

const entityTarget = (entity: ClassEntity): ClassReviewTarget => ({
  kind: "class-entity",
  id: entity.id,
  label: entity.label,
  ...(entity.alias ? { alias: entity.alias } : {}),
});
const packageTarget = (item: ClassPackage): ClassReviewTarget => ({
  kind: "class-package",
  id: item.id,
  label: item.label,
  ...(item.alias ? { alias: item.alias } : {}),
});

/**
 * The parser reads `class A <<Entity>>` as the generic `<Entity`; this is the stereotype and the generic as written.
 */
const stereotypeOf = (entity: ClassEntity) =>
  entity.stereotype ?? (entity.generic?.startsWith("<") ? entity.generic.slice(1).trim() : undefined);
const genericOf = (entity: ClassEntity) => (entity.generic?.startsWith("<") ? undefined : entity.generic);

/** The name a person knows an entity or package by on one side; implicit classes are named by their relations. */
function nameOf(side: Side, id: string): string {
  return side.entities.get(id)?.label ?? side.packages.get(id)?.label ?? side.implicitNames.get(id) ?? id;
}

/** Parser ids are lower-cased; the name as written is on the line of the relation that introduces a class. */
function implicitNamesOf(document: ClassDocument, lines: readonly string[], starts: readonly number[]) {
  const names = new Map<string, string>();
  for (const item of document.relationships) {
    const match = CLASS_RELATIONSHIP_PATTERN.exec((lines[lineAt(starts, item.sourceRange.from)] ?? "").trimEnd());
    if (!match) continue;
    const unquote = (value: string) => value.replace(/^"|"$/g, "");
    if (!names.has(item.from)) names.set(item.from, unquote(match[1]!));
    if (!names.has(item.to)) names.set(item.to, unquote(match[5]!));
  }
  return names;
}

// -- Relations --------------------------------------------------------------------------------------------------------

const ARROW_CHARACTERS = "-.<>|*o#x+}^";
const arrowHasHead = (character: string) => character !== "-" && character !== ".";

interface Oriented {
  from: string;
  to: string;
  arrow: string;
  fromMultiplicity?: string;
  toMultiplicity?: string;
}

/**
 * The relation as drawn from its arrow tail to its head: `A <|-- B` and `B --|> A` are the same relation. Arrows with
 * modifiers or direction words keep the order they were written in.
 */
function orient(item: ClassRelationship, from: string, to: string): Oriented {
  const plain = [...item.arrow].every((character) => ARROW_CHARACTERS.includes(character));
  const first = item.arrow[0] ?? "-";
  const last = item.arrow[item.arrow.length - 1] ?? "-";
  const base: Oriented = {
    from,
    to,
    arrow: item.arrow,
    ...(item.fromMultiplicity ? { fromMultiplicity: item.fromMultiplicity } : {}),
    ...(item.toMultiplicity ? { toMultiplicity: item.toMultiplicity } : {}),
  };
  if (!plain || !arrowHasHead(first) || arrowHasHead(last)) return base;
  const mirrored = [...item.arrow]
    .reverse()
    .map((character) => (character === "<" ? ">" : character === ">" ? "<" : character))
    .join("");
  return {
    from: to,
    to: from,
    arrow: mirrored,
    ...(item.toMultiplicity ? { fromMultiplicity: item.toMultiplicity } : {}),
    ...(item.fromMultiplicity ? { toMultiplicity: item.fromMultiplicity } : {}),
  };
}

interface RelationItem {
  relation: ClassRelationship;
  side: Side;
  oriented: Oriented;
}

const unorderedKey = (item: RelationItem) => [item.oriented.from, item.oriented.to].sort().join("\u0000");
/** `Child → Parent` for inheritance and `Whole → Part` for composition: the end with the diamond comes first. */
const relationEnds = (item: RelationItem) => {
  const whole = item.relation.kind === "composition" || item.relation.kind === "aggregation";
  const [first, second] = whole ? [item.oriented.to, item.oriented.from] : [item.oriented.from, item.oriented.to];
  return code(`${nameOf(item.side, first)} → ${nameOf(item.side, second)}`);
};
const relationTarget = (item: RelationItem): ClassReviewTarget => ({
  kind: "class-relationship",
  from: item.oriented.from,
  to: item.oriented.to,
  ...(item.relation.label ? { label: item.relation.label } : {}),
});
const sameRelation = (a: RelationItem, b: RelationItem) =>
  a.oriented.from === b.oriented.from &&
  a.oriented.to === b.oriented.to &&
  a.oriented.arrow === b.oriented.arrow &&
  (a.relation.label ?? "") === (b.relation.label ?? "") &&
  (a.oriented.fromMultiplicity ?? "") === (b.oriented.fromMultiplicity ?? "") &&
  (a.oriented.toMultiplicity ?? "") === (b.oriented.toMultiplicity ?? "");

// -- Members ----------------------------------------------------------------------------------------------------------

const memberText = (member: ClassMember) => collapse(member.text);
const memberStructure = (member: ClassMember) =>
  [
    member.kind,
    member.visibility ?? "",
    collapse(member.type ?? ""),
    collapse(member.parameters ?? ""),
    member.isStatic ? "static" : "",
    member.isAbstract ? "abstract" : "",
  ].join("\u0000");

function memberNoun(member: ClassMember, entity: ClassEntity): string {
  if (member.kind === "method") return "method";
  if (member.kind === "field") return "field";
  return entity.kind === "enum" ? "value" : "member";
}

function pairMembers(lefts: readonly ClassMember[], rights: readonly ClassMember[]) {
  const before = [...lefts];
  const after = [...rights];
  const changed: Array<[ClassMember, ClassMember]> = [];
  const renamed: Array<[ClassMember, ClassMember]> = [];
  const take = (
    predicate: (a: ClassMember, b: ClassMember) => boolean,
    into: Array<[ClassMember, ClassMember]> | undefined,
  ) => {
    for (const a of [...before]) {
      const index = after.findIndex((b) => predicate(a, b));
      if (index < 0) continue;
      const [b] = after.splice(index, 1);
      before.splice(before.indexOf(a), 1);
      into?.push([a, b!]);
    }
  };
  take((a, b) => memberText(a) === memberText(b), undefined);
  take(
    (a, b) =>
      a.kind !== "raw" &&
      a.kind === b.kind &&
      a.name === b.name &&
      collapse(a.parameters ?? "") === collapse(b.parameters ?? ""),
    changed,
  );
  take((a, b) => a.kind !== "raw" && a.kind === b.kind && a.name === b.name, changed);
  // A member whose name changed and nothing else, when exactly one candidate exists on each side.
  for (const a of [...before]) {
    if (a.kind === "raw") continue;
    const sameShape = after.filter((b) => memberStructure(b) === memberStructure(a));
    if (sameShape.length !== 1) continue;
    const b = sameShape[0]!;
    if (before.filter((other) => memberStructure(other) === memberStructure(b)).length !== 1) continue;
    after.splice(after.indexOf(b), 1);
    before.splice(before.indexOf(a), 1);
    renamed.push([a, b]);
  }
  return { removed: before, added: after, changed, renamed };
}

// -- Review -----------------------------------------------------------------------------------------------------------

export function buildClassReview(
  leftSource: string,
  rightSource: string,
  diff: readonly VersionDiffLine[],
  diagram: "class" | "component" = "class",
): ClassReviewModel | undefined {
  const left = openSide(leftSource);
  const right = openSide(rightSource);
  if (!left || !right) return undefined;
  const changes: ClassChange[] = [];
  /** A plain line between two components is a connection; the class kinds keep their UML names. */
  const relationWord = (kind: string) => (diagram === "component" && kind === "association" ? "connection" : kind);

  // -- Entity matching --------------------------------------------------------------------------------------------
  /** Left entity id to right entity id, for every entity that exists on both sides under some name. */
  const idMap = new Map<string, string>();
  const renameFrom = new Set<string>();
  const takenRight = new Set<string>();
  for (const [id] of left.entities)
    if (right.entities.has(id)) {
      idMap.set(id, id);
      takenRight.add(id);
    }
  const unmatchedLeft = () => [...left.entities.values()].filter((entity) => !idMap.has(entity.id));
  const unmatchedRight = () => [...right.entities.values()].filter((entity) => !takenRight.has(entity.id));
  // Only the alias changed: the label is the name people see.
  for (const before of unmatchedLeft()) {
    const candidates = unmatchedRight().filter(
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
  const membersSignature = (entity: ClassEntity) => entity.members.map(memberText).sort().join("\n");
  // A renamed entity keeps its members, or has none and keeps its relations; both sides must be unambiguous.
  const isRenameOf = (before: ClassEntity, after: ClassEntity) => {
    if (before.kind !== after.kind || membersSignature(before) !== membersSignature(after)) return false;
    if (before.members.length > 0) return true;
    const signature = relationSignature(left, before.id, mapLeft);
    return signature !== "" && signature === relationSignature(right, after.id, (value) => value);
  };
  for (const before of unmatchedLeft()) {
    const candidates = unmatchedRight().filter((after) => isRenameOf(before, after));
    if (candidates.length !== 1) continue;
    const after = candidates[0]!;
    if (unmatchedLeft().filter((other) => isRenameOf(other, after)).length !== 1) continue;
    idMap.set(before.id, after.id);
    renameFrom.add(before.id);
    takenRight.add(after.id);
  }
  // A bare name change in place (same kind, package, members and position) is a probable rename.
  const probableRenames = new Set<string>();
  for (const [before, after] of pairInPlace(
    [...left.entities.values()],
    [...right.entities.values()],
    (id) => idMap.has(id),
    (id) => takenRight.has(id),
    (a, b) => a.kind === b.kind && a.packageId === b.packageId && membersSignature(a) === membersSignature(b),
  )) {
    idMap.set(before.id, after.id);
    renameFrom.add(before.id);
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
    side.document.entities
      .filter((entity) => entity.packageId === id)
      .map((entity) => map(entity.id))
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
  const packageLines = (side: Side, item: ClassPackage, full: boolean) => {
    const lines = new Set<number>([declarationLine(side, item.openRange)]);
    if (full) lines.add(declarationLine(side, item.closeRange));
    return lines;
  };
  /** The lines that mention an entity: relations and notes. */
  const referencingLines = (side: Side, id: string) => {
    const lines = new Set<number>();
    for (const item of side.document.relationships)
      if (item.from === id || item.to === id) for (const line of rangeLines(side, item.sourceRange)) lines.add(line);
    for (const item of side.document.notes)
      if (item.targetId?.split("::")[0] === id) for (const line of rangeLines(side, item.sourceRange)) lines.add(line);
    return lines;
  };

  // -- Entities ---------------------------------------------------------------------------------------------------
  const entityLines = (side: Side, entity: ClassEntity) => rangeLines(side, entity.sourceRange);
  const describeMembers = (entity: ClassEntity) =>
    entity.members.length ? ` with ${plural(entity.members.length, "member")}` : "";
  for (const entity of left.entities.values()) {
    if (idMap.has(entity.id)) continue;
    const parent = packageName(left, entity.packageId);
    const lines = entityLines(left, entity);
    changes.push({
      verb: "removed",
      noun: kindNoun(entity.kind),
      title: `Remove ${kindNoun(entity.kind)} ${code(entity.label)}${parent ? ` from ${code(parent)}` : ""}`,
      detail: `${capital(kindNoun(entity.kind))} ${code(entity.label)} is no longer declared${describeMembers(entity) ? `, with its ${plural(entity.members.length, "member")}` : ""}.`,
      leftLines: lines,
      rightLines: new Set(),
      scoped: scopedAt(left, lines),
      leftTargets: [entityTarget(entity)],
      rightTargets: [],
    });
  }
  for (const entity of right.entities.values()) {
    if (takenRight.has(entity.id)) continue;
    const parent = packageName(right, entity.packageId);
    const lines = entityLines(right, entity);
    changes.push({
      verb: "added",
      noun: kindNoun(entity.kind),
      title: `Add ${kindNoun(entity.kind)} ${code(entity.label)}${parent ? ` in ${code(parent)}` : ""}`,
      detail: `${capital(kindNoun(entity.kind))} ${code(entity.label)} is declared${parent ? ` inside ${code(parent)}` : ""}${describeMembers(entity)}.`,
      leftLines: new Set(),
      rightLines: lines,
      scoped: scopedAt(right, lines),
      leftTargets: [],
      rightTargets: [entityTarget(entity)],
    });
  }

  const memberLines = (side: Side, member: ClassMember) => rangeLines(side, member.sourceRange);
  for (const before of left.entities.values()) {
    const afterId = idMap.get(before.id);
    const after = afterId === undefined ? undefined : right.entities.get(afterId);
    if (!after) continue;
    const declaration = (side: Side, entity: ClassEntity) => new Set([declarationLine(side, entity.openRange)]);

    if (renameFrom.has(before.id)) {
      const leftLines = declaration(left, before);
      const rightLines = declaration(right, after);
      const followers = referencingLines(left, before.id);
      for (const line of followers) leftLines.add(line);
      for (const line of referencingLines(right, after.id)) rightLines.add(line);
      const count = followers.size;
      changes.push({
        verb: "renamed",
        noun: kindNoun(after.kind),
        title: `${probableRenames.has(before.id) ? "Possible rename of" : "Rename"} ${kindNoun(after.kind)} ${code(before.label)} → ${code(after.label)}`,
        detail: `${capital(kindNoun(after.kind))} ${code(before.label)} is now ${code(after.label)}${
          after.members.length ? `, with the same ${plural(after.members.length, "member")}` : ""
        }${count ? `; ${plural(count, "line")} referring to it ${count === 1 ? "was" : "were"} updated` : ""}.`,
        ...(probableRenames.has(before.id) ? { probable: true } : {}),
        leftLines,
        rightLines,
        scoped: scopedAt(left, leftLines) || scopedAt(right, rightLines),
        leftTargets: [entityTarget(before)],
        rightTargets: [entityTarget(after)],
      });
    }

    // Declaration: kind, label, alias, stereotype, generic, colour.
    const fields: Array<[string, string]> = [];
    const push = (name: string, text: string | undefined) => text && fields.push([name, text]);
    if (before.kind !== after.kind) fields.push(["kind", `kind ${kindNoun(before.kind)} → ${kindNoun(after.kind)}`]);
    if (!renameFrom.has(before.id)) {
      push("label", describeValue("label", before.label, after.label));
      push("alias", describeValue("alias", before.alias, after.alias));
    }
    push("stereotype", describeValue("stereotype", stereotypeOf(before), stereotypeOf(after)));
    push("generic", describeValue("generic", genericOf(before), genericOf(after)));
    push("colour", describeValue("colour", before.color, after.color));
    if (fields.length) {
      const leftLines = declaration(left, before);
      const rightLines = declaration(right, after);
      if (fields.some(([name]) => name === "label") && !before.alias && !after.alias) {
        for (const line of referencingLines(left, before.id)) leftLines.add(line);
        for (const line of referencingLines(right, after.id)) rightLines.add(line);
      }
      const kindOnly = fields.length === 1 && fields[0]![0] === "kind";
      // A Component whose only change is its label is renamed (its alias, when it has one, keeps the identity).
      const labelOnly = diagram === "component" && fields.length === 1 && fields[0]![0] === "label";
      changes.push({
        verb: labelOnly ? "renamed" : "changed",
        noun: kindNoun(after.kind),
        title: labelOnly
          ? `Rename ${kindNoun(after.kind)} ${code(before.label)} → ${code(after.label)}`
          : kindOnly
            ? `Change ${code(after.label)} from ${kindNoun(before.kind)} to ${kindNoun(after.kind)}`
            : `Change ${kindNoun(after.kind)} ${code(after.label)}: ${fields.map(([name]) => name).join(", ")}`,
        detail: `${fields.map(([, text]) => text).join("; ")}.`,
        leftLines,
        rightLines,
        scoped: scopedAt(left, leftLines) || scopedAt(right, rightLines),
        leftTargets: [entityTarget(before)],
        rightTargets: [entityTarget(after)],
      });
    }

    // Package membership.
    const oldPackage = mapPackage(before.packageId);
    if (oldPackage !== after.packageId) {
      const from = packageName(left, before.packageId);
      const into = packageName(right, after.packageId);
      const leftLines = declaration(left, before);
      const rightLines = declaration(right, after);
      // A package that appears or disappears with the move owns the lines that open and close it.
      const newPackage = after.packageId ? right.packages.get(after.packageId) : undefined;
      const oldPackageItem = before.packageId ? left.packages.get(before.packageId) : undefined;
      if (newPackage && !takenPackages.has(newPackage.id))
        for (const line of packageLines(right, newPackage, false)) rightLines.add(line);
      if (oldPackageItem && !packageMap.has(oldPackageItem.id))
        for (const line of packageLines(left, oldPackageItem, false)) leftLines.add(line);
      changes.push({
        verb: "moved",
        noun: kindNoun(after.kind),
        title:
          from && into
            ? `Move ${code(after.label)} from ${code(from)} into ${code(into)}`
            : into
              ? `Move ${code(after.label)} into ${code(into)}`
              : `Move ${code(after.label)} out of ${code(from ?? "its package")}`,
        detail:
          from && into
            ? `${capital(kindNoun(after.kind))} ${code(after.label)} moves from ${code(from)} into ${code(into)}.`
            : into
              ? `${capital(kindNoun(after.kind))} ${code(after.label)} moves into ${code(into)}.`
              : `${capital(kindNoun(after.kind))} ${code(after.label)} moves out of ${code(from ?? "its package")}.`,
        leftLines,
        rightLines,
        scoped: scopedAt(left, leftLines) || scopedAt(right, rightLines),
        leftTargets: [entityTarget(before)],
        rightTargets: [entityTarget(after)],
      });
    }

    // Members.
    const pairs = pairMembers(before.members, after.members);
    const owner = code(after.label);
    for (const member of pairs.removed) {
      const noun = memberNoun(member, before);
      const lines = memberLines(left, member);
      changes.push({
        verb: "removed",
        noun,
        title: `Remove ${noun} ${code(member.text)} from ${owner}`,
        detail: `${capital(noun)} ${code(member.text)} is removed from ${owner}.`,
        leftLines: lines,
        rightLines: new Set(),
        scoped: scopedAt(left, lines),
        leftTargets: [entityTarget(before)],
        rightTargets: [],
      });
    }
    for (const member of pairs.added) {
      const noun = memberNoun(member, after);
      const lines = memberLines(right, member);
      changes.push({
        verb: "added",
        noun,
        title: `Add ${noun} ${code(member.text)} to ${owner}`,
        detail: `${capital(noun)} ${code(member.text)} is added to ${owner}.`,
        leftLines: new Set(),
        rightLines: lines,
        scoped: scopedAt(right, lines),
        leftTargets: [],
        rightTargets: [entityTarget(after)],
      });
    }
    for (const [a, b] of pairs.renamed) {
      const noun = memberNoun(b, after);
      const leftLines = memberLines(left, a);
      const rightLines = memberLines(right, b);
      changes.push({
        verb: "renamed",
        noun,
        title: `Rename ${noun} ${code(a.name ?? a.text)} → ${code(b.name ?? b.text)} in ${owner}`,
        detail: `${capital(noun)} ${code(a.text)} becomes ${code(b.text)}.`,
        leftLines,
        rightLines,
        scoped: scopedAt(left, leftLines) || scopedAt(right, rightLines),
        leftTargets: [entityTarget(before)],
        rightTargets: [entityTarget(after)],
      });
    }
    for (const [a, b] of pairs.changed) {
      const memberFields = [
        describeValue("visibility", a.visibility, b.visibility),
        describeValue("type", a.type && collapse(a.type), b.type && collapse(b.type)),
        describeValue(
          "parameters",
          a.parameters === undefined ? undefined : collapse(a.parameters),
          b.parameters === undefined ? undefined : collapse(b.parameters),
        ),
        a.isStatic === b.isStatic ? undefined : `${b.isStatic ? "now" : "no longer"} static`,
        a.isAbstract === b.isAbstract ? undefined : `${b.isAbstract ? "now" : "no longer"} abstract`,
      ];
      const names = ["visibility", "type", "parameters", "static", "abstract"];
      const picked = memberFields.flatMap((text, index) => (text ? [[names[index]!, text] as const] : []));
      if (!picked.length) continue;
      const noun = memberNoun(b, after);
      const leftLines = memberLines(left, a);
      const rightLines = memberLines(right, b);
      changes.push({
        verb: "changed",
        noun,
        title: `Change ${noun} ${code(b.name ?? b.text)} of ${owner}: ${picked.map(([name]) => name).join(", ")}`,
        detail: `${picked.map(([, text]) => text).join("; ")}.`,
        leftLines,
        rightLines,
        scoped: scopedAt(left, leftLines) || scopedAt(right, rightLines),
        leftTargets: [entityTarget(before)],
        rightTargets: [entityTarget(after)],
      });
    }
  }

  // -- Packages ---------------------------------------------------------------------------------------------------
  const packageNoun = (item: ClassPackage) => item.kind;
  const entityCount = (side: Side, id: string) => {
    const count = side.document.entities.filter((entity) => entity.packageId === id).length;
    return `${count} ${count === 1 ? "entity" : "entities"}`;
  };
  for (const item of left.packages.values()) {
    if (packageMap.has(item.id)) continue;
    const lines = packageLines(left, item, true);
    changes.push({
      verb: "removed",
      noun: packageNoun(item),
      title: `Remove ${packageNoun(item)} ${code(item.label)}`,
      detail: `${capital(packageNoun(item))} ${code(item.label)} no longer groups its contents.`,
      leftLines: lines,
      rightLines: new Set(),
      scoped: scopedAt(left, lines),
      leftTargets: [packageTarget(item)],
      rightTargets: [],
    });
  }
  for (const item of right.packages.values()) {
    if (takenPackages.has(item.id)) continue;
    const lines = packageLines(right, item, true);
    changes.push({
      verb: "added",
      noun: packageNoun(item),
      title: `Add ${packageNoun(item)} ${code(item.label)}`,
      detail: `${capital(packageNoun(item))} ${code(item.label)} groups ${entityCount(right, item.id)}.`,
      leftLines: new Set(),
      rightLines: lines,
      scoped: scopedAt(right, lines),
      leftTargets: [],
      rightTargets: [packageTarget(item)],
    });
  }
  for (const before of left.packages.values()) {
    const afterId = packageMap.get(before.id);
    const after = afterId === undefined ? undefined : right.packages.get(afterId);
    if (!after) continue;
    const leftLines = packageLines(left, before, false);
    const rightLines = packageLines(right, after, false);
    if (packageRenames.has(before.id))
      changes.push({
        verb: "renamed",
        noun: packageNoun(after),
        title: `Rename ${packageNoun(after)} ${code(before.label)} → ${code(after.label)}`,
        detail: `${capital(packageNoun(after))} ${code(before.label)} is now ${code(after.label)}; its contents are unchanged.`,
        leftLines,
        rightLines,
        scoped: scopedAt(left, leftLines) || scopedAt(right, rightLines),
        leftTargets: [packageTarget(before)],
        rightTargets: [packageTarget(after)],
      });
    const fields: Array<[string, string]> = [];
    const push = (name: string, text: string | undefined) => text && fields.push([name, text]);
    if (before.kind !== after.kind) fields.push(["kind", `kind ${before.kind} → ${after.kind}`]);
    if (!packageRenames.has(before.id)) {
      push("label", describeValue("label", before.label, after.label));
      push("alias", describeValue("alias", before.alias, after.alias));
    }
    push("colour", describeValue("colour", before.color, after.color));
    if (fields.length)
      changes.push({
        verb: "changed",
        noun: packageNoun(after),
        title: `Change ${packageNoun(after)} ${code(after.label)}: ${fields.map(([name]) => name).join(", ")}`,
        detail: `${fields.map(([, text]) => text).join("; ")}.`,
        leftLines,
        rightLines,
        scoped: scopedAt(left, leftLines) || scopedAt(right, rightLines),
        leftTargets: [packageTarget(before)],
        rightTargets: [packageTarget(after)],
      });
    if (mapPackage(before.parentId) !== after.parentId) {
      const from = packageName(left, before.parentId);
      const into = packageName(right, after.parentId);
      changes.push({
        verb: "moved",
        noun: packageNoun(after),
        title: into
          ? `Move ${packageNoun(after)} ${code(after.label)} into ${code(into)}`
          : `Move ${packageNoun(after)} ${code(after.label)} out of ${code(from ?? "its parent")}`,
        detail: into
          ? `${capital(packageNoun(after))} ${code(after.label)} is nested inside ${code(into)}.`
          : `${capital(packageNoun(after))} ${code(after.label)} is no longer nested inside ${code(from ?? "its parent")}.`,
        leftLines,
        rightLines,
        scoped: scopedAt(left, leftLines) || scopedAt(right, rightLines),
        leftTargets: [packageTarget(before)],
        rightTargets: [packageTarget(after)],
      });
    }
  }

  // -- Relations --------------------------------------------------------------------------------------------------
  const leftRelations: RelationItem[] = left.document.relationships.map((relation) => ({
    relation,
    side: left,
    oriented: orient(relation, mapLeft(relation.from), mapLeft(relation.to)),
  }));
  const rightRelations: RelationItem[] = right.document.relationships.map((relation) => ({
    relation,
    side: right,
    oriented: orient(relation, relation.from, relation.to),
  }));
  const groupBy = (items: RelationItem[]) => {
    const groups = new Map<string, RelationItem[]>();
    for (const item of items) groups.set(unorderedKey(item), [...(groups.get(unorderedKey(item)) ?? []), item]);
    return groups;
  };
  const leftGroups = groupBy(leftRelations);
  const rightGroups = groupBy(rightRelations);
  const removedRelations: RelationItem[] = [];
  const addedRelations: RelationItem[] = [];
  const relationPairs: Array<[RelationItem, RelationItem]> = [];
  for (const key of new Set([...leftGroups.keys(), ...rightGroups.keys()])) {
    const lefts = [...(leftGroups.get(key) ?? [])];
    const rights = [...(rightGroups.get(key) ?? [])];
    const take = (predicate: (a: RelationItem, b: RelationItem) => boolean, keep: boolean) => {
      for (const a of [...lefts]) {
        const index = rights.findIndex((b) => predicate(a, b));
        if (index < 0) continue;
        const [b] = rights.splice(index, 1);
        lefts.splice(lefts.indexOf(a), 1);
        if (!keep) relationPairs.push([a, b!]);
      }
    };
    take(sameRelation, true);
    take((a, b) => (a.relation.label ?? "") === (b.relation.label ?? "") && a.relation.kind === b.relation.kind, false);
    take((a, b) => (a.relation.label ?? "") === (b.relation.label ?? ""), false);
    take(() => true, false);
    removedRelations.push(...lefts);
    addedRelations.push(...rights);
  }
  // A relation whose one end moved: the same label and kind, and the other end unchanged.
  const reconnects: Array<[RelationItem, RelationItem]> = [];
  for (const before of [...removedRelations]) {
    if (!before.relation.label) continue;
    const candidates = addedRelations.filter(
      (after) =>
        after.relation.label === before.relation.label &&
        after.relation.kind === before.relation.kind &&
        (after.oriented.from === before.oriented.from) !== (after.oriented.to === before.oriented.to),
    );
    if (candidates.length !== 1) continue;
    const after = candidates[0]!;
    reconnects.push([before, after]);
    removedRelations.splice(removedRelations.indexOf(before), 1);
    addedRelations.splice(addedRelations.indexOf(after), 1);
  }
  const relationLines = (item: RelationItem) => rangeLines(item.side, item.relation.sourceRange);
  const relationScoped = (item: RelationItem) => scopedAt(item.side, relationLines(item));
  const relationText = (item: RelationItem) =>
    `${code(nameOf(item.side, item.oriented.from))} ${code(item.oriented.arrow)} ${code(nameOf(item.side, item.oriented.to))}`;
  const labelText = (item: RelationItem) => (item.relation.label ? ` ${quote(item.relation.label)}` : "");

  for (const item of removedRelations)
    changes.push({
      verb: "removed",
      noun: "relation",
      title: `Remove ${relationWord(item.relation.kind)} ${relationEnds(item)}`,
      detail: `The ${relationWord(item.relation.kind)} ${relationText(item)}${labelText(item)} is removed.`,
      leftLines: relationLines(item),
      rightLines: new Set(),
      scoped: relationScoped(item),
      leftTargets: [relationTarget(item)],
      rightTargets: [],
    });
  for (const item of addedRelations)
    changes.push({
      verb: "added",
      noun: "relation",
      title: `Add ${relationWord(item.relation.kind)} ${relationEnds(item)}`,
      detail: `The ${relationWord(item.relation.kind)} ${relationText(item)}${labelText(item)} is added.`,
      leftLines: new Set(),
      rightLines: relationLines(item),
      scoped: relationScoped(item),
      leftTargets: [],
      rightTargets: [relationTarget(item)],
    });
  for (const [before, after] of reconnects)
    changes.push({
      verb: "changed",
      noun: "relation",
      title: `Reconnect ${relationWord(after.relation.kind)} ${relationEnds(before)} to ${relationEnds(after)}`,
      detail: `The ${relationWord(after.relation.kind)}${labelText(after)} now runs ${relationEnds(after)} instead of ${relationEnds(before)}.`,
      leftLines: relationLines(before),
      rightLines: relationLines(after),
      scoped: relationScoped(before) || relationScoped(after),
      leftTargets: [relationTarget(before)],
      rightTargets: [relationTarget(after)],
    });
  for (const [before, after] of relationPairs) {
    const a = before.relation;
    const b = after.relation;
    const sameKind = a.kind === b.kind;
    const reversed =
      sameKind && (before.oriented.from !== after.oriented.from || before.oriented.to !== after.oriented.to);
    const fields: Array<[string, string]> = [];
    const push = (name: string, text: string | undefined) => text && fields.push([name, text]);
    if (!sameKind) fields.push(["type", `type ${a.kind} → ${b.kind}`]);
    if (reversed) fields.push(["direction", `direction ${relationEnds(before)} → ${relationEnds(after)}`]);
    push("label", describeValue("label", a.label, b.label));
    push(
      "from multiplicity",
      describeValue(
        `${nameOf(after.side, after.oriented.from)} multiplicity`,
        before.oriented.fromMultiplicity,
        after.oriented.fromMultiplicity,
      ),
    );
    push(
      "to multiplicity",
      describeValue(
        `${nameOf(after.side, after.oriented.to)} multiplicity`,
        before.oriented.toMultiplicity,
        after.oriented.toMultiplicity,
      ),
    );
    push("colour", describeValue("colour", a.color, b.color));
    push("line style", describeValue("line style", a.lineStyle, b.lineStyle));
    if (!fields.length && before.oriented.arrow !== after.oriented.arrow && a.arrow !== b.arrow)
      fields.push(["arrow", `arrow ${quote(a.arrow)} → ${quote(b.arrow)}`]);
    if (!fields.length) continue;
    const reverseOnly = fields.length === 1 && fields[0]![0] === "direction";
    changes.push({
      verb: "changed",
      noun: "relation",
      title: reverseOnly
        ? `Reverse ${relationWord(b.kind)} ${relationEnds(after)}`
        : `Change ${relationWord(b.kind)} ${relationEnds(after)}: ${fields.map(([name]) => name).join(", ")}`,
      detail: `${fields.map(([, text]) => text).join("; ")}.`,
      leftLines: relationLines(before),
      rightLines: relationLines(after),
      scoped: relationScoped(before) || relationScoped(after),
      leftTargets: [relationTarget(before)],
      rightTargets: [relationTarget(after)],
    });
  }

  // -- Notes ------------------------------------------------------------------------------------------------------
  /** What a note annotates, in the right source's terms: an entity (with a member suffix), or a relation by its ends. */
  const noteKey = (side: Side, note: ClassNote, map: (id: string) => string): string => {
    const target = note.targetId ?? "";
    const link = side.document.relationships.find((item) => item.id === target);
    if (link) {
      const oriented = orient(link, map(link.from), map(link.to));
      return `link\u0000${[oriented.from, oriented.to].sort().join("\u0000")}`;
    }
    const [base, ...rest] = target.split("::");
    return [map(base ?? ""), ...rest].join("::");
  };
  const noteName = (side: Side, note: ClassNote) => {
    const target = note.targetId ?? "";
    const link = side.document.relationships.find((item) => item.id === target);
    if (link) return code(`${nameOf(side, link.from)} → ${nameOf(side, link.to)}`);
    const [base, ...rest] = target.split("::");
    return code([nameOf(side, base ?? ""), ...rest].join("::"));
  };
  const noteTargets = (side: Side, note: ClassNote): ClassReviewTarget[] => {
    const base = (note.targetId ?? "").split("::")[0] ?? "";
    const entity = side.entities.get(base);
    return entity ? [entityTarget(entity)] : [];
  };
  const leftNotes = new Map<string, ClassNote[]>();
  const rightNotes = new Map<string, ClassNote[]>();
  for (const note of left.document.notes) {
    const key = noteKey(left, note, mapLeft);
    leftNotes.set(key, [...(leftNotes.get(key) ?? []), note]);
  }
  for (const note of right.document.notes) {
    const key = noteKey(right, note, (id) => id);
    rightNotes.set(key, [...(rightNotes.get(key) ?? []), note]);
  }
  const noteLines = (side: Side, note: ClassNote) => rangeLines(side, note.sourceRange);
  for (const target of new Set([...leftNotes.keys(), ...rightNotes.keys()])) {
    const lefts = [...(leftNotes.get(target) ?? [])];
    const rights = [...(rightNotes.get(target) ?? [])];
    const pairedNotes: Array<[ClassNote, ClassNote]> = [];
    const take = (predicate: (a: ClassNote, b: ClassNote) => boolean, keep: boolean) => {
      for (const a of [...lefts]) {
        const index = rights.findIndex((b) => predicate(a, b));
        if (index < 0) continue;
        const [b] = rights.splice(index, 1);
        lefts.splice(lefts.indexOf(a), 1);
        if (!keep) pairedNotes.push([a, b!]);
      }
    };
    take((a, b) => a.text === b.text && a.placement === b.placement && a.color === b.color, true);
    take((a, b) => a.text === b.text, false);
    take(() => true, false);
    for (const note of lefts) {
      const lines = noteLines(left, note);
      changes.push({
        verb: "removed",
        noun: "note",
        title: `Remove note on ${noteName(left, note)}`,
        detail: `The note ${quote(note.text)} on ${noteName(left, note)} is removed.`,
        leftLines: lines,
        rightLines: new Set(),
        scoped: scopedAt(left, lines),
        leftTargets: noteTargets(left, note),
        rightTargets: [],
      });
    }
    for (const note of rights) {
      const lines = noteLines(right, note);
      changes.push({
        verb: "added",
        noun: "note",
        title: `Add note on ${noteName(right, note)}`,
        detail: `A note ${quote(note.text)} is added to ${noteName(right, note)}.`,
        leftLines: new Set(),
        rightLines: lines,
        scoped: scopedAt(right, lines),
        leftTargets: [],
        rightTargets: noteTargets(right, note),
      });
    }
    for (const [a, b] of pairedNotes) {
      const fields = [
        describeValue("text", a.text, b.text),
        describeValue("placement", a.placement, b.placement),
        describeValue("colour", a.color, b.color),
      ].filter((item): item is string => item !== undefined);
      const leftLines = noteLines(left, a);
      const rightLines = noteLines(right, b);
      changes.push({
        verb: "changed",
        noun: "note",
        title: `Edit note on ${noteName(right, b)}`,
        detail: `${fields.join("; ")}.`,
        leftLines,
        rightLines,
        scoped: scopedAt(left, leftLines) || scopedAt(right, rightLines),
        leftTargets: noteTargets(left, a),
        rightTargets: noteTargets(right, b),
      });
    }
  }

  // -- Settings (Component only: the Class review keeps these lines unclassified, which its tests pin) ---------------
  const settingsLeft = diagram === "component" ? settingsOf(left) : new Map<string, Setting>();
  const settingsRight = diagram === "component" ? settingsOf(right) : new Map<string, Setting>();
  for (const [key, before] of settingsLeft) {
    const after = settingsRight.get(key);
    const lines = new Set([before.line]);
    if (!after) {
      changes.push({
        verb: "removed",
        noun: "setting",
        title: `Remove ${settingName(before)}`,
        detail: `The ${settingName(before)} is removed.`,
        leftLines: lines,
        rightLines: new Set(),
        scoped: scopedAt(left, lines),
        leftTargets: [],
        rightTargets: [],
      });
    } else if (after.value !== before.value) {
      const rightLines = new Set([after.line]);
      changes.push({
        verb: "changed",
        noun: "setting",
        title: `Change ${settingName(after)}`,
        detail: `${describeValue("value", before.value, after.value)}.`,
        leftLines: lines,
        rightLines,
        scoped: scopedAt(left, lines) || scopedAt(right, rightLines),
        leftTargets: [],
        rightTargets: [],
      });
    }
  }
  for (const [key, after] of settingsRight) {
    if (settingsLeft.has(key)) continue;
    const lines = new Set([after.line]);
    changes.push({
      verb: "added",
      noun: "setting",
      title: `Add ${settingName(after)}`,
      detail: `The ${settingName(after)} is added.`,
      leftLines: new Set(),
      rightLines: lines,
      scoped: scopedAt(right, lines),
      leftTargets: [],
      rightTargets: [],
    });
  }

  // A change owns only the lines that differ between the sources: its other lines (an unchanged body, say) never
  // decide whether a hunk holds the whole change.
  const changedLeft = new Set<number>();
  const changedRight = new Set<number>();
  for (const line of diff) {
    if (line.kind === "removed" && line.leftNumber) changedLeft.add(line.leftNumber - 1);
    if (line.kind === "added" && line.rightNumber) changedRight.add(line.rightNumber - 1);
  }
  const owned = changes
    .map((change) => ({
      ...change,
      leftLines: new Set([...change.leftLines].filter((line) => changedLeft.has(line))),
      rightLines: new Set([...change.rightLines].filter((line) => changedRight.has(line))),
    }))
    .filter((change) => change.leftLines.size + change.rightLines.size > 0);

  return {
    wording: diagram === "component" ? COMPONENT_WORDING : CLASS_WORDING,
    changes: owned,
    leftRecognized: left.recognized,
    rightRecognized: right.recognized,
    leftComments: left.comments,
    rightComments: right.comments,
    leftLines: left.lines,
    rightLines: right.lines,
    parts: new Map(),
  };
}

/** The title, detail, confidence and targets for one contiguous source change. */
export function describeClassHunk(
  model: ClassReviewModel,
  startLeft: number,
  deleteCount: number,
  startRight: number,
  addCount: number,
): ClassHunkDescription {
  const inLeft = (line: number) => line >= startLeft && line < startLeft + deleteCount;
  const inRight = (line: number) => line >= startRight && line < startRight + addCount;
  const touching = model.changes.filter(
    (change) => [...change.leftLines].some(inLeft) || [...change.rightLines].some(inRight),
  );
  const range = (start: number, count: number) => Array.from({ length: count }, (_, offset) => start + offset);
  const quiet = (lines: string[], comments: Set<number>) => (line: number) => {
    const text = (lines[line] ?? "").trim();
    return !text || text.startsWith("'") || comments.has(line);
  };
  const leftQuiet = quiet(model.leftLines, model.leftComments);
  const rightQuiet = quiet(model.rightLines, model.rightComments);
  const unrecognized = [
    ...range(startLeft, deleteCount).filter((line) => !model.leftRecognized.has(line) && !leftQuiet(line)),
    ...range(startRight, addCount).filter((line) => !model.rightRecognized.has(line) && !rightQuiet(line)),
  ];
  if (unrecognized.length)
    return {
      title: "Unclassified source change",
      detail: `This change includes lines that are not ${model.wording.understood} the review understands. Review every changed line in Source.`,
      confidence: "unclassified",
      leftTargets: [],
      rightTargets: [],
    };
  if (!touching.length) {
    const onlyBlankOrComment =
      range(startLeft, deleteCount).every(leftQuiet) && range(startRight, addCount).every(rightQuiet);
    if (onlyBlankOrComment)
      return {
        title: "Edit comments or blank lines",
        detail: model.wording.meaning,
        confidence: "confirmed",
        leftTargets: [],
        rightTargets: [],
      };
    return {
      title: model.wording.reorder,
      detail:
        "The declarations keep their meaning; they are moved or rewritten. Where the other side of a move is in another change, apply them together.",
      confidence: deleteCount > 0 && addCount > 0 ? "confirmed" : "probable",
      leftTargets: [],
      rightTargets: [],
    };
  }
  const whole = (change: ClassChange) => [...change.leftLines].every(inLeft) && [...change.rightLines].every(inRight);
  const split = touching.some((change) => !whole(change));
  const scoped = touching.some((change) => change.scoped);
  const listed = touching.slice(0, MAX_LISTED).map((change) => change.title);
  const extra = touching.length > MAX_LISTED ? `; and ${touching.length - MAX_LISTED} more` : "";
  const notes = [
    ...(split
      ? ["This change also touches other source regions, so partial acceptance is disabled; apply them together."]
      : []),
    ...(scoped
      ? ["Part of it sits inside an !if, a procedure or a loop, so whether it is drawn depends on the preprocessor."]
      : []),
  ];
  const part = touching.length === 1 && split ? (model.parts.get(touching[0]!) ?? 0) + 1 : 0;
  if (part) model.parts.set(touching[0]!, part);
  return {
    title:
      touching.length === 1
        ? `${touching[0]!.title}${part ? ` (part ${part})` : ""}`
        : summarize(touching, model.wording.itemNoun),
    detail: [touching.length === 1 ? touching[0]!.detail : `${listed.join("; ")}${extra}.`, ...notes].join(" "),
    confidence: split || scoped || touching.some((change) => change.probable) ? "probable" : "confirmed",
    ...(touching.length === 1 && !split && !scoped && touching[0]!.probable ? { rename: true as const } : {}),
    leftTargets: touching.flatMap((change) => change.leftTargets),
    rightTargets: touching.flatMap((change) => change.rightTargets),
  };
}
