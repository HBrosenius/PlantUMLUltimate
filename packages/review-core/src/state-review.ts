import {
  parseState,
  type StateDocument,
  type StateNode,
  type StateNote,
  type StateRegion,
  type StateTransition,
} from "@plantuml-studio/diagram-state";
import type { TextRange } from "@plantuml-studio/language-core";

/**
 * Semantic review of two state sources. States are matched by name (the alias when the declaration has one),
 * transitions by their two ends and label, and notes by the state they annotate, never by line. A state that
 * disappeared next to a state that appeared is a rename when it sits in the same place (same parent, kind and
 * declaration line) with the same transitions. Every difference becomes a `StateChange` that knows which lines it
 * touches, and `describeStateHunk` describes one contiguous source change (a hunk of the line diff) from the
 * changes that touch it. Sources that cannot be compared this way get the line review.
 */

export type StateReviewTarget =
  | { kind: "state-node"; id: string; label: string; alias?: string }
  | { kind: "state-transition"; from: string; to: string; label?: string };

export interface StateHunkDescription {
  title: string;
  detail: string;
  confidence: "confirmed" | "probable" | "unclassified";
  rename?: true;
  leftTargets: StateReviewTarget[];
  rightTargets: StateReviewTarget[];
}

interface StateChange {
  verb: "added" | "removed" | "changed";
  noun: string;
  title: string;
  detail: string;
  /** 0-based lines, in the left and in the right source. */
  leftLines: Set<number>;
  rightLines: Set<number>;
  /** The change sits inside an `!if`, a procedure or a loop. */
  scoped: boolean;
  /** A rename with no stable alias or id behind it; the group is "probable". */
  probable?: boolean;
  leftTargets: StateReviewTarget[];
  rightTargets: StateReviewTarget[];
}

export interface StateReviewModel {
  changes: StateChange[];
  leftRecognized: Set<number>;
  rightRecognized: Set<number>;
  leftLines: string[];
  rightLines: string[];
  /** How many hunks of a change that spans several have been described so far. */
  parts: Map<StateChange, number>;
}

/** Larger documents get the line review: the matching below is quadratic in the worst case. */
const MAX_ITEMS = 4000;
const MAX_LISTED = 8;
/** More than this share of a source inside `!if` or procedures is left to the line review. */
const MAX_PROTECTED_SHARE = 0.5;

const KIND_NOUN: Record<StateNode["kind"], string> = {
  state: "state",
  initial: "start node",
  final: "end node",
  choice: "choice",
  fork: "fork",
  join: "join",
  end: "end node",
  history: "history node",
  deepHistory: "deep history node",
  entryPoint: "entry point",
  exitPoint: "exit point",
  pin: "pin",
  other: "state",
};

const code = (value: string) => `\`${value}\``;
const quote = (value: string) => `"${value}"`;
const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : noun.endsWith("s") ? "" : "s"}`;
const capital = (text: string) => `${text[0]!.toUpperCase()}${text.slice(1)}`;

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
  document: StateDocument;
  lines: string[];
  starts: number[];
  recognized: Set<number>;
  explicit: Map<string, StateNode>;
  byId: Map<string, StateNode>;
}

function describeValue(name: string, before: string | undefined, after: string | undefined): string | undefined {
  if (before === after) return undefined;
  if (before === undefined) return `${name} set to ${quote(after!)}`;
  if (after === undefined) return `${name} removed (was ${quote(before)})`;
  return `${name} ${quote(before)} → ${quote(after)}`;
}

function openSide(source: string): Side | undefined {
  let document: StateDocument;
  try {
    document = parseState(source);
  } catch {
    return undefined;
  }
  if (document.hasInclude) return undefined;
  if (document.states.length + document.transitions.length === 0) return undefined;
  if (document.states.length + document.transitions.length + document.notes.length > MAX_ITEMS) return undefined;
  const protectedLength = document.protectedRanges.reduce((sum, range) => sum + (range.to - range.from), 0);
  if (protectedLength > source.length * MAX_PROTECTED_SHARE) return undefined;
  const starts = lineStarts(source);
  const recognized = new Set<number>();
  const mark = (range: TextRange | undefined) => {
    if (!range) return;
    const last = lineAt(starts, Math.max(range.from, range.to - 1));
    for (let line = lineAt(starts, range.from); line <= last; line += 1) recognized.add(line);
  };
  const lines = source.split("\n");
  lines.forEach((text, index) => {
    if (/^\s*@(?:start|end)\w*/i.test(text) || text.trim() === "}") recognized.add(index);
  });
  const explicit = new Map<string, StateNode>();
  const byId = new Map<string, StateNode>();
  for (const state of document.states) {
    byId.set(state.id, state);
    if (!state.implicit && !state.synthetic && !explicit.has(state.id)) explicit.set(state.id, state);
    if (state.implicit) continue;
    mark({ from: state.sourceRange.from, to: state.sourceRange.from });
    mark(state.declarationRange);
    mark(state.openRange);
    mark(state.closeRange);
    for (const description of state.descriptions) mark(description.range);
    for (const duplicate of state.duplicates ?? []) mark(duplicate);
  }
  for (const item of document.transitions) mark(item.sourceRange);
  for (const item of document.notes) mark(item.sourceRange);
  for (const item of document.regions) mark(item.range);
  const { settings } = document;
  mark(settings.directionRange);
  mark(settings.hideEmptyDescriptionRange);
  mark(settings.titleRange);
  return { document, lines, starts, recognized, explicit, byId };
}

const stateTarget = (state: StateNode): StateReviewTarget => ({
  kind: "state-node",
  id: state.id,
  label: state.label ?? state.name,
  ...(state.id !== (state.label ?? state.name) ? { alias: state.id } : {}),
});

const transitionTarget = (side: Side, item: StateTransition): StateReviewTarget => ({
  kind: "state-transition",
  from: endName(side, item.from),
  to: endName(side, item.to),
  ...(item.label ? { label: item.label } : {}),
});

function endName(side: Side, id: string): string {
  const state = side.byId.get(id);
  return state ? state.name : id;
}

const describeEnds = (side: Side, item: Pick<StateTransition, "from" | "to">) =>
  `${code(endName(side, item.from))} → ${code(endName(side, item.to))}`;

function describeState(state: StateNode): string {
  return capital(state.composite ? "composite state" : KIND_NOUN[state.kind]);
}

function descriptionText(state: StateNode): string | undefined {
  return state.descriptions.length ? state.descriptions.map((item) => item.text).join("; ") : undefined;
}

export function buildStateReview(leftSource: string, rightSource: string): StateReviewModel | undefined {
  const left = openSide(leftSource);
  const right = openSide(rightSource);
  if (!left || !right) return undefined;
  const changes: StateChange[] = [];

  const scopedAt = (side: Side, ranges: ReadonlyArray<TextRange | undefined>) =>
    ranges.some(
      (range) => range && side.document.protectedRanges.some((item) => range.from >= item.from && range.from < item.to),
    );
  const declarationLines = (side: Side, state: StateNode, block: boolean) => {
    const lines = new Set<number>([lineAt(side.starts, state.sourceRange.from)]);
    if (block && state.closeRange) lines.add(lineAt(side.starts, state.closeRange.from));
    return lines;
  };
  const descriptionLines = (side: Side, state: StateNode) =>
    state.descriptions.map((item) => lineAt(side.starts, item.range.from));
  const rangeLines = (side: Side, range: TextRange) => {
    const lines = new Set<number>();
    const last = lineAt(side.starts, Math.max(range.from, range.to - 1));
    for (let line = lineAt(side.starts, range.from); line <= last; line += 1) lines.add(line);
    return lines;
  };
  const stateScoped = (side: Side, state: StateNode) =>
    scopedAt(side, [state.sourceRange, ...state.descriptions.map((item) => item.range)]);

  // -- States ------------------------------------------------------------------------------------------------------
  const removed = [...left.explicit.values()].filter((state) => !right.explicit.has(state.id));
  const added = [...right.explicit.values()].filter((state) => !left.explicit.has(state.id));

  const touching = (side: Side, id: string) => {
    const transitions = side.document.transitions.filter((item) => item.from === id || item.to === id);
    const notes = side.document.notes.filter((item) => item.targetId === id);
    return { transitions, notes };
  };
  const signature = (side: Side, id: string) =>
    new Set(
      touching(side, id).transitions.map((item) => {
        const outgoing = item.from === id;
        const other = outgoing ? item.to : item.from;
        return `${outgoing ? "out" : "in"}|${other === id ? "@self" : other}|${item.label ?? ""}`;
      }),
    );
  const sameSet = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((item) => b.has(item));
  const overlaps = (a: Set<string>, b: Set<string>) => [...a].some((item) => b.has(item));

  const renames = new Map<string, string>();
  const takenAdded = new Set<string>();
  for (const before of removed) {
    const beforeLine = lineAt(left.starts, before.sourceRange.from);
    const beforeSignature = signature(left, before.id);
    const match = added.find((after) => {
      if (takenAdded.has(after.id)) return false;
      if (after.kind !== before.kind || after.composite !== before.composite) return false;
      if ((after.parentId ?? "") !== (before.parentId ?? "")) return false;
      const sameLine = lineAt(right.starts, after.sourceRange.from) === beforeLine;
      const afterSignature = signature(right, after.id);
      // Transitions that point at the other renamed states are compared by their old names, which is fine for a
      // single rename and leaves a rename of two linked states to the add and remove below.
      if (sameSet(beforeSignature, afterSignature) && (beforeSignature.size > 0 || sameLine)) return true;
      return sameLine && overlaps(beforeSignature, afterSignature);
    });
    if (match) {
      renames.set(before.id, match.id);
      takenAdded.add(match.id);
    }
  }
  /** A name of the left source in terms of the right source; synthetic ids carry their composite as a prefix. */
  const normalize = (id: string): string => {
    const direct = renames.get(id);
    if (direct) return direct;
    const colon = id.indexOf(":");
    if (colon > 0) {
      const mapped = renames.get(id.slice(0, colon));
      if (mapped) return `${mapped}${id.slice(colon)}`;
    }
    return id;
  };

  const referencingLines = (side: Side, state: StateNode) => {
    const lines = declarationLines(side, state, false);
    for (const line of descriptionLines(side, state)) lines.add(line);
    const { transitions, notes } = touching(side, state.id);
    for (const item of transitions) for (const line of rangeLines(side, item.sourceRange)) lines.add(line);
    for (const item of notes) for (const line of rangeLines(side, item.sourceRange)) lines.add(line);
    return lines;
  };

  const stateFields = (before: StateNode, after: StateNode): Array<[string, string]> => {
    const fields: Array<[string, string]> = [];
    const push = (name: string, text: string | undefined) => text && fields.push([name, text]);
    push("label", describeValue("label", before.label, after.label));
    if (before.kind !== after.kind) fields.push(["kind", `kind ${KIND_NOUN[before.kind]} → ${KIND_NOUN[after.kind]}`]);
    if (before.composite !== after.composite)
      fields.push(["contents", after.composite ? "now has nested states" : "no longer has nested states"]);
    push("description", describeValue("description", descriptionText(before), descriptionText(after)));
    push("stereotype", describeValue("stereotype", before.stereotype, after.stereotype));
    push("style", describeValue("style", before.style, after.style));
    return fields;
  };
  const parentName = (side: Side, parentId: string | undefined) => (parentId ? endName(side, parentId) : undefined);

  for (const state of removed) {
    if (renames.has(state.id)) continue;
    const parent = parentName(left, state.parentId);
    changes.push({
      verb: "removed",
      noun: KIND_NOUN[state.kind],
      title: `Remove ${state.composite ? "composite state" : KIND_NOUN[state.kind]} ${code(state.name)}${parent ? ` from ${code(parent)}` : ""}`,
      detail: `${describeState(state)} ${code(state.name)}${state.label ? ` (${quote(state.label)})` : ""} is no longer declared${state.composite ? ", with its contents" : ""}.`,
      leftLines: declarationLines(left, state, true),
      rightLines: new Set(),
      scoped: stateScoped(left, state),
      leftTargets: [stateTarget(state)],
      rightTargets: [],
    });
  }
  for (const state of added) {
    if (takenAdded.has(state.id)) continue;
    const parent = parentName(right, state.parentId);
    changes.push({
      verb: "added",
      noun: KIND_NOUN[state.kind],
      title: `Add ${state.composite ? "composite state" : KIND_NOUN[state.kind]} ${code(state.name)}${parent ? ` in ${code(parent)}` : ""}`,
      detail: `${describeState(state)} ${code(state.name)}${state.label ? ` (${quote(state.label)})` : ""} is declared${parent ? ` inside ${code(parent)}` : ""}.`,
      leftLines: new Set(),
      rightLines: declarationLines(right, state, true),
      scoped: stateScoped(right, state),
      leftTargets: [],
      rightTargets: [stateTarget(state)],
    });
  }

  // Renames, with every line they touched.
  for (const [from, to] of renames) {
    const before = left.explicit.get(from)!;
    const after = right.explicit.get(to)!;
    const leftLines = referencingLines(left, before);
    const rightLines = referencingLines(right, after);
    const fields = stateFields(before, after);
    const followers = leftLines.size - 1;
    changes.push({
      verb: "changed",
      noun: "rename",
      title: `Possible rename of ${describeState(after).toLowerCase()} ${code(from)} → ${code(to)}`,
      detail: `${describeState(after)} ${quote(after.label ?? after.name)}: name ${from} → ${to}${
        followers > 0
          ? `; ${plural(followers, "line")} referring to it ${followers === 1 ? "was" : "were"} updated`
          : ""
      }${fields.length ? `; ${fields.map(([, text]) => text).join("; ")}` : ""}.`,
      leftLines,
      rightLines,
      scoped: stateScoped(left, before) || stateScoped(right, after),
      probable: true,
      leftTargets: [stateTarget(before)],
      rightTargets: [stateTarget(after)],
    });
  }

  // States present on both sides.
  for (const [id, after] of right.explicit) {
    const before = left.explicit.get(id);
    if (!before) continue;
    const fields = stateFields(before, after);
    const oldParent = before.parentId ? normalize(before.parentId) : undefined;
    const moved = oldParent !== after.parentId;
    const from = parentName(left, before.parentId);
    const into = parentName(right, after.parentId);
    const regionMoved = !moved && (before.regionIndex ?? 0) !== (after.regionIndex ?? 0);
    const inRegion = after.regionIndex === undefined ? "" : ` (region ${after.regionIndex + 1})`;
    const movement = regionMoved
      ? `moved from region ${(before.regionIndex ?? 0) + 1} to region ${(after.regionIndex ?? 0) + 1}${into ? ` of ${code(into)}` : ""}`
      : moved
        ? from && into
          ? `moved from ${code(from)} into ${code(into)}${inRegion}`
          : into
            ? `moved into ${code(into)}${inRegion}`
            : `moved out of ${code(from ?? "its composite")}`
        : undefined;
    if (!fields.length && !movement) continue;
    const names = fields.map(([name]) => name);
    const leftLines = declarationLines(left, before, false);
    const rightLines = declarationLines(right, after, false);
    for (const line of descriptionLines(left, before)) leftLines.add(line);
    for (const line of descriptionLines(right, after)) rightLines.add(line);
    changes.push({
      verb: "changed",
      noun: movement && !fields.length ? "move" : KIND_NOUN[after.kind],
      title:
        movement && !fields.length
          ? `Move ${KIND_NOUN[after.kind]} ${code(after.name)} ${
              regionMoved
                ? `to region ${(after.regionIndex ?? 0) + 1}${into ? ` of ${code(into)}` : ""}`
                : into
                  ? `into ${code(into)}${inRegion}`
                  : `out of ${code(from ?? "its composite")}`
            }`
          : `Change ${after.composite ? "composite state" : KIND_NOUN[after.kind]} ${code(after.name)}: ${[...names, ...(movement ? [regionMoved ? "region" : "parent"] : [])].join(", ")}`,
      detail: `${[...fields.map(([, text]) => text), ...(movement ? [movement] : [])].join("; ")}.`,
      leftLines,
      rightLines,
      scoped: stateScoped(left, before) || stateScoped(right, after),
      leftTargets: [stateTarget(before)],
      rightTargets: [stateTarget(after)],
    });
  }

  // -- Regions: separators added to or removed from a composite that exists on both sides -------------------------
  const regionsByParent = (side: Side, rename: (id: string) => string) => {
    const map = new Map<string, StateRegion[]>();
    for (const item of side.document.regions) {
      const key = rename(item.parentId);
      map.set(key, [...(map.get(key) ?? []), item]);
    }
    return map;
  };
  const leftRegions = regionsByParent(left, normalize);
  const rightRegions = regionsByParent(right, (id) => id);
  const regionScoped = (side: Side, item: StateRegion) => scopedAt(side, [item.range]);
  for (const parentId of new Set([...leftRegions.keys(), ...rightRegions.keys()])) {
    const owner = right.explicit.get(parentId);
    const before = leftRegions.get(parentId) ?? [];
    const after = rightRegions.get(parentId) ?? [];
    if (!owner || before.length === after.length) continue;
    const ownerBefore = [...renames].find(([, to]) => to === parentId)?.[0] ?? parentId;
    if (!left.explicit.has(ownerBefore)) continue;
    for (const item of after.slice(before.length))
      changes.push({
        verb: "added",
        noun: "region",
        title: `Add region ${item.index + 1} to ${code(owner.name)}`,
        detail: `A ${code(item.separator)} separator starts region ${item.index + 1} of ${code(owner.name)}, so it now has ${plural(item.index + 1, "concurrent region")}.`,
        leftLines: new Set(),
        rightLines: rangeLines(right, item.range),
        scoped: regionScoped(right, item),
        leftTargets: [],
        rightTargets: [stateTarget(owner)],
      });
    for (const item of before.slice(after.length))
      changes.push({
        verb: "removed",
        noun: "region",
        title: `Remove region ${item.index + 1} from ${code(owner.name)}`,
        detail: `The ${code(item.separator)} separator that started region ${item.index + 1} of ${code(owner.name)} is removed; its contents join the region before it.`,
        leftLines: rangeLines(left, item.range),
        rightLines: new Set(),
        scoped: regionScoped(left, item),
        leftTargets: [stateTarget(left.explicit.get(ownerBefore)!)],
        rightTargets: [],
      });
  }

  // -- Transitions -------------------------------------------------------------------------------------------------
  interface Item {
    transition: StateTransition;
    from: string;
    to: string;
  }
  const leftItems: Item[] = left.document.transitions.map((transition) => ({
    transition,
    from: normalize(transition.from),
    to: normalize(transition.to),
  }));
  const rightItems: Item[] = right.document.transitions.map((transition) => ({
    transition,
    from: transition.from,
    to: transition.to,
  }));
  const keyOf = (item: Item) => `${item.from}\u0000${item.to}`;
  const group = (items: Item[]) => {
    const groups = new Map<string, Item[]>();
    for (const item of items) groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), item]);
    return groups;
  };
  const leftGroups = group(leftItems);
  const rightGroups = group(rightItems);
  const removedItems: Item[] = [];
  const addedItems: Item[] = [];
  const pairs: Array<[Item, Item]> = [];
  for (const key of new Set([...leftGroups.keys(), ...rightGroups.keys()])) {
    const lefts = [...(leftGroups.get(key) ?? [])];
    const rights = [...(rightGroups.get(key) ?? [])];
    const take = (predicate: (before: Item, after: Item) => boolean, keep: boolean) => {
      for (const before of [...lefts]) {
        const index = rights.findIndex((after) => predicate(before, after));
        if (index < 0) continue;
        const [after] = rights.splice(index, 1);
        lefts.splice(lefts.indexOf(before), 1);
        if (!keep) pairs.push([before, after!]);
      }
    };
    take((a, b) => a.transition.label === b.transition.label && a.transition.arrow === b.transition.arrow, true);
    take((a, b) => a.transition.label === b.transition.label, false);
    take(() => true, false);
    removedItems.push(...lefts);
    addedItems.push(...rights);
  }
  // A transition whose end moved: the same label and the other end unchanged.
  const reconnects: Array<[Item, Item]> = [];
  for (const before of [...removedItems]) {
    const sameLabelled = addedItems.filter(
      (after) =>
        after.transition.label === before.transition.label &&
        (after.from === before.from) !== (after.to === before.to) &&
        (before.transition.label !== undefined || after.transition.arrow === before.transition.arrow),
    );
    if (sameLabelled.length !== 1) continue;
    const after = sameLabelled[0]!;
    reconnects.push([before, after]);
    removedItems.splice(removedItems.indexOf(before), 1);
    addedItems.splice(addedItems.indexOf(after), 1);
  }
  const transitionLines = (side: Side, item: StateTransition) => rangeLines(side, item.sourceRange);
  const transitionScoped = (side: Side, item: StateTransition) => scopedAt(side, [item.sourceRange]);
  const labelText = (item: StateTransition) => (item.label ? ` ${quote(item.label)}` : "");

  for (const { transition } of removedItems)
    changes.push({
      verb: "removed",
      noun: "transition",
      title: `Remove transition ${describeEnds(left, transition)}`,
      detail: `The transition ${describeEnds(left, transition)}${labelText(transition)} is removed.`,
      leftLines: transitionLines(left, transition),
      rightLines: new Set(),
      scoped: transitionScoped(left, transition),
      leftTargets: [transitionTarget(left, transition)],
      rightTargets: [],
    });
  for (const { transition } of addedItems)
    changes.push({
      verb: "added",
      noun: "transition",
      title: `Add transition ${describeEnds(right, transition)}`,
      detail: `The transition ${describeEnds(right, transition)}${labelText(transition)} is added.`,
      leftLines: new Set(),
      rightLines: transitionLines(right, transition),
      scoped: transitionScoped(right, transition),
      leftTargets: [],
      rightTargets: [transitionTarget(right, transition)],
    });
  for (const [before, after] of reconnects) {
    const a = before.transition;
    const b = after.transition;
    changes.push({
      verb: "changed",
      noun: "transition",
      title: `Reconnect transition ${describeEnds(left, a)} to ${describeEnds(right, b)}`,
      detail: `The transition${labelText(b)} now runs ${describeEnds(right, b)} instead of ${describeEnds(left, a)}.`,
      leftLines: transitionLines(left, a),
      rightLines: transitionLines(right, b),
      scoped: transitionScoped(left, a) || transitionScoped(right, b),
      leftTargets: [transitionTarget(left, a)],
      rightTargets: [transitionTarget(right, b)],
    });
  }
  for (const [before, after] of pairs) {
    const a = before.transition;
    const b = after.transition;
    const fields: Array<[string, string | undefined]> = [
      ["label", describeValue("label", a.label, b.label)],
      ["direction", describeValue("direction", a.direction, b.direction)],
      ["colour", describeValue("colour", a.color, b.color)],
      ["line style", describeValue("line style", a.lineStyle, b.lineStyle)],
    ];
    const changed = fields.filter((item): item is [string, string] => item[1] !== undefined);
    if (!changed.length && a.arrow === b.arrow) continue;
    if (!changed.length) changed.push(["arrow", `arrow ${quote(a.arrow)} → ${quote(b.arrow)}`]);
    changes.push({
      verb: "changed",
      noun: "transition",
      title: `Change transition ${describeEnds(right, b)}: ${changed.map(([name]) => name).join(", ")}`,
      detail: `${changed.map(([, text]) => text).join("; ")}.`,
      leftLines: transitionLines(left, a),
      rightLines: transitionLines(right, b),
      scoped: transitionScoped(left, a) || transitionScoped(right, b),
      leftTargets: [transitionTarget(left, a)],
      rightTargets: [transitionTarget(right, b)],
    });
  }

  // -- Notes -------------------------------------------------------------------------------------------------------
  const leftNotes = new Map<string, StateNote[]>();
  const rightNotes = new Map<string, StateNote[]>();
  for (const note of left.document.notes)
    leftNotes.set(normalize(note.targetId), [...(leftNotes.get(normalize(note.targetId)) ?? []), note]);
  for (const note of right.document.notes)
    rightNotes.set(note.targetId, [...(rightNotes.get(note.targetId) ?? []), note]);
  const noteLines = (side: Side, note: StateNote) => rangeLines(side, note.sourceRange);
  const noteTarget = (side: Side, note: StateNote) => {
    const state = side.byId.get(note.targetId);
    return state ? [stateTarget(state)] : [];
  };
  const noteOn = (side: Side, note: StateNote) => code(endName(side, note.targetId));
  for (const target of new Set([...leftNotes.keys(), ...rightNotes.keys()])) {
    const lefts = [...(leftNotes.get(target) ?? [])];
    const rights = [...(rightNotes.get(target) ?? [])];
    const pairedNotes: Array<[StateNote, StateNote]> = [];
    const take = (predicate: (a: StateNote, b: StateNote) => boolean, keep: boolean) => {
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
    for (const note of lefts)
      changes.push({
        verb: "removed",
        noun: "note",
        title: `Remove note on ${noteOn(left, note)}`,
        detail: `The note ${quote(note.text)} on ${noteOn(left, note)} is removed.`,
        leftLines: noteLines(left, note),
        rightLines: new Set(),
        scoped: scopedAt(left, [note.sourceRange]),
        leftTargets: noteTarget(left, note),
        rightTargets: [],
      });
    for (const note of rights)
      changes.push({
        verb: "added",
        noun: "note",
        title: `Add note on ${noteOn(right, note)}`,
        detail: `A note ${quote(note.text)} is added to ${noteOn(right, note)}.`,
        leftLines: new Set(),
        rightLines: noteLines(right, note),
        scoped: scopedAt(right, [note.sourceRange]),
        leftTargets: [],
        rightTargets: noteTarget(right, note),
      });
    for (const [a, b] of pairedNotes) {
      const fields = [
        describeValue("text", a.text, b.text),
        describeValue("placement", a.placement, b.placement),
        describeValue("colour", a.color, b.color),
      ].filter((item): item is string => item !== undefined);
      changes.push({
        verb: "changed",
        noun: "note",
        title: `Change note on ${noteOn(right, b)}`,
        detail: `${fields.join("; ")}.`,
        leftLines: noteLines(left, a),
        rightLines: noteLines(right, b),
        scoped: scopedAt(left, [a.sourceRange]) || scopedAt(right, [b.sourceRange]),
        leftTargets: noteTarget(left, a),
        rightTargets: noteTarget(right, b),
      });
    }
  }

  // -- Settings ----------------------------------------------------------------------------------------------------
  const settingLines = (side: Side, range: TextRange | undefined) =>
    range ? rangeLines(side, range) : new Set<number>();
  const setting = (
    name: string,
    before: string | undefined,
    after: string | undefined,
    leftRange: TextRange | undefined,
    rightRange: TextRange | undefined,
  ) => {
    if (before === after) return;
    changes.push({
      verb: before === undefined ? "added" : after === undefined ? "removed" : "changed",
      noun: "setting",
      title:
        before === undefined
          ? `Set ${name} ${quote(after!)}`
          : after === undefined
            ? `Remove ${name} ${quote(before)}`
            : `Change ${name} ${quote(before)} → ${quote(after)}`,
      detail:
        before === undefined
          ? `The ${name} is set to ${quote(after!)}.`
          : after === undefined
            ? `The ${name} ${quote(before)} is removed.`
            : `The ${name} changes from ${quote(before)} to ${quote(after)}.`,
      leftLines: settingLines(left, leftRange),
      rightLines: settingLines(right, rightRange),
      scoped: scopedAt(left, [leftRange]) || scopedAt(right, [rightRange]),
      leftTargets: [],
      rightTargets: [],
    });
  };
  const a = left.document.settings;
  const b = right.document.settings;
  setting("direction", a.direction, b.direction, a.directionRange, b.directionRange);
  setting(
    "empty description display",
    a.hideEmptyDescription ? "hidden" : undefined,
    b.hideEmptyDescription ? "hidden" : undefined,
    a.hideEmptyDescriptionRange,
    b.hideEmptyDescriptionRange,
  );
  setting("title", a.title, b.title, a.titleRange, b.titleRange);

  return {
    changes,
    leftRecognized: left.recognized,
    rightRecognized: right.recognized,
    leftLines: left.lines,
    rightLines: right.lines,
    parts: new Map(),
  };
}

const isBlankOrComment = (line: string) => !line.trim() || line.trim().startsWith("'");

function summarize(changes: readonly StateChange[]): string {
  const verbWord = { added: "add", removed: "remove", changed: "change" } as const;
  const byVerb = new Map<StateChange["verb"], Map<string, number>>();
  for (const item of changes) {
    const nouns = byVerb.get(item.verb) ?? new Map<string, number>();
    nouns.set(item.noun, (nouns.get(item.noun) ?? 0) + 1);
    byVerb.set(item.verb, nouns);
  }
  if (byVerb.size > 2) return `Change ${plural(changes.length, "state item")}`;
  const sentence = [...byVerb].map(
    ([verb, nouns]) =>
      `${verbWord[verb]} ${
        nouns.size > 2
          ? plural(
              [...nouns.values()].reduce((sum, count) => sum + count, 0),
              "state item",
            )
          : [...nouns].map(([noun, count]) => plural(count, noun)).join(" and ")
      }`,
  );
  return capital(sentence.join(", "));
}

/** The title, detail, confidence and targets for one contiguous source change. */
export function describeStateHunk(
  model: StateReviewModel,
  startLeft: number,
  deleteCount: number,
  startRight: number,
  addCount: number,
): StateHunkDescription {
  const inLeft = (line: number) => line >= startLeft && line < startLeft + deleteCount;
  const inRight = (line: number) => line >= startRight && line < startRight + addCount;
  const touching = model.changes.filter(
    (change) => [...change.leftLines].some(inLeft) || [...change.rightLines].some(inRight),
  );
  const range = (start: number, count: number) => Array.from({ length: count }, (_, offset) => start + offset);
  const unrecognized = [
    ...range(startLeft, deleteCount).filter(
      (line) => !model.leftRecognized.has(line) && !isBlankOrComment(model.leftLines[line] ?? ""),
    ),
    ...range(startRight, addCount).filter(
      (line) => !model.rightRecognized.has(line) && !isBlankOrComment(model.rightLines[line] ?? ""),
    ),
  ];
  if (unrecognized.length)
    return {
      title: "Unclassified source change",
      detail:
        "This change includes lines that are not states, transitions, notes or settings the review understands. Review every changed line in Source.",
      confidence: "unclassified",
      leftTargets: [],
      rightTargets: [],
    };
  if (!touching.length) {
    const onlyBlankOrComment =
      range(startLeft, deleteCount).every((line) => isBlankOrComment(model.leftLines[line] ?? "")) &&
      range(startRight, addCount).every((line) => isBlankOrComment(model.rightLines[line] ?? ""));
    if (onlyBlankOrComment)
      return {
        title: "Edit comments or blank lines",
        detail: "No state, transition or setting changes meaning.",
        confidence: "confirmed",
        leftTargets: [],
        rightTargets: [],
      };
    return {
      title: "Reorder or reformat state declarations",
      detail:
        "The declarations keep their meaning; they are moved or rewritten. Where the other side of a move is in another change, apply them together.",
      confidence: deleteCount > 0 && addCount > 0 ? "confirmed" : "probable",
      leftTargets: [],
      rightTargets: [],
    };
  }
  const whole = (change: StateChange) => [...change.leftLines].every(inLeft) && [...change.rightLines].every(inRight);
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
    title: touching.length === 1 ? `${touching[0]!.title}${part ? ` (part ${part})` : ""}` : summarize(touching),
    detail: [touching.length === 1 ? touching[0]!.detail : `${listed.join("; ")}${extra}.`, ...notes].join(" "),
    confidence: split || scoped || touching.some((change) => change.probable) ? "probable" : "confirmed",
    ...(touching.length === 1 && !split && !scoped && touching[0]!.probable ? { rename: true as const } : {}),
    leftTargets: touching.flatMap((change) => change.leftTargets),
    rightTargets: touching.flatMap((change) => change.rightTargets),
  };
}
