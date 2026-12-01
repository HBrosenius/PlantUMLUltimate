import type { TextRange } from "@plantuml-studio/language-core";
import {
  EDITABLE_STATE_KINDS,
  parseState,
  type StateDocument,
  type StateNode,
  type StateNodeKind,
  type StateNote,
  type StateTransition,
} from "@plantuml-studio/diagram-state";

/** What the Add dialogs and inspectors know about states, in the words of the forms. */

/** The kinds the Add dialog offers. A composite is a state that gets braces. */
export type StateFormKind = "state" | "composite" | "choice" | "fork" | "join" | "entryPoint" | "exitPoint";

export const STATE_FORM_KINDS: readonly StateFormKind[] = [
  "state",
  "composite",
  "choice",
  "fork",
  "join",
  "entryPoint",
  "exitPoint",
];

export const STATE_FORM_KIND_LABELS: Record<StateFormKind, string> = {
  state: "State",
  composite: "Composite state",
  choice: "Choice",
  fork: "Fork",
  join: "Join",
  entryPoint: "Entry point",
  exitPoint: "Exit point",
};

/** The kinds a state can be changed to in the inspector (a composite stays a state). */
export type StatePlainKind = "state" | "choice" | "fork" | "join" | "end";

export const STATE_PLAIN_KIND_LABELS: Record<StatePlainKind, string> = {
  state: "State",
  choice: "Choice",
  fork: "Fork",
  join: "Join",
  end: "End",
};

export type StateDirectionChoice = "" | "left" | "right" | "up" | "down";

export const STATE_DIRECTION_LABELS: Record<StateDirectionChoice, string> = {
  "": "Automatic",
  left: "Left",
  right: "Right",
  up: "Up",
  down: "Down",
};

export type StateLineStyleChoice = "" | "dashed" | "dotted" | "bold" | "hidden";

export const STATE_LINE_STYLE_LABELS: Record<StateLineStyleChoice, string> = {
  "": "Solid",
  dashed: "Dashed",
  dotted: "Dotted",
  bold: "Bold",
  hidden: "Hidden",
};

export type StatePlacement = "left" | "right" | "top" | "bottom";

export const STATE_PLACEMENT_LABELS: Record<StatePlacement, string> = {
  left: "Left of",
  right: "Right of",
  top: "Above",
  bottom: "Below",
};

/** The `[*]` end of a transition: the initial state going out, the final state coming in. */
export const STATE_START_END = "[*]";

// -- Names ------------------------------------------------------------------------------------------

/** A source identifier for a label: `Waiting for review` becomes `WaitingForReview`, made unique among `taken`. */
export function suggestStateName(label: string, taken: Iterable<string>): string {
  const words = label
    .normalize("NFC")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  let base = words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join("");
  if (!base) return "";
  if (!/^[\p{L}_]/u.test(base)) base = `_${base}`;
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let number = 2; ; number += 1) if (!used.has(`${base}${number}`)) return `${base}${number}`;
}

// -- Selection --------------------------------------------------------------------------------------

export type StateSelection =
  | { kind: "state"; id: string }
  | { kind: "transition"; id: string }
  | { kind: "note"; id: string }
  /** A drawn shape that the source does not declare in a way forms can write back: shown, never edited. */
  | { kind: "unmanaged"; key: string; label: string; reason: string; line?: TextRange };

/** The key a selection has on the canvas (`data-state-object-id`), in the outline and in the editor. */
export function stateSelectionKey(selection: StateSelection | undefined): string | undefined {
  if (!selection) return undefined;
  if (selection.kind === "unmanaged") return selection.key;
  return `${selection.kind}:${selection.id}`;
}

export const stateKey = (id: string) => `state:${id}`;
export const stateTransitionKey = (id: string) => `transition:${id}`;
export const stateNoteKey = (id: string) => `note:${id}`;

/** The selection a key stands for. An `unmanaged` key (`shape:N`) has no document item, so it gives nothing. */
export function stateSelectionFromKey(key: string): StateSelection | undefined {
  const at = key.indexOf(":");
  if (at < 0) return undefined;
  const kind = key.slice(0, at);
  const id = key.slice(at + 1);
  if (!id) return undefined;
  if (kind === "state" || kind === "transition" || kind === "note") return { kind, id };
  return undefined;
}

/** Whether the selection still points at something in the document. */
export function stateSelectionExists(document: StateDocument, selection: StateSelection): boolean {
  if (selection.kind === "state") return document.states.some((item) => item.id === selection.id);
  if (selection.kind === "transition") return document.transitions.some((item) => item.id === selection.id);
  if (selection.kind === "note") return document.notes.some((item) => item.id === selection.id);
  return true;
}

/**
 * The state, transition or note whose source the position is in. The smallest range wins, so a state inside a
 * composite beats the composite, and a transition beats an implicit state that only exists because it is used.
 */
export function stateSelectionAtPosition(document: StateDocument, position: number): StateSelection | undefined {
  const candidates: Array<{ selection: StateSelection; range: TextRange; order: number }> = [];
  document.transitions.forEach((item) =>
    candidates.push({ selection: { kind: "transition", id: item.id }, range: item.sourceRange, order: 0 }),
  );
  document.notes.forEach((item) =>
    candidates.push({ selection: { kind: "note", id: item.id }, range: item.sourceRange, order: 0 }),
  );
  document.states.forEach((item) => {
    if (!item.synthetic)
      candidates.push({ selection: { kind: "state", id: item.id }, range: item.sourceRange, order: 1 });
  });
  const inside = candidates.filter((item) => position >= item.range.from && position <= item.range.to);
  inside.sort((a, b) => a.range.to - a.range.from - (b.range.to - b.range.from) || a.order - b.order);
  return inside[0]?.selection;
}

/**
 * What an edit changed: the shortest range of the new source that differs from the old one. A newly added line
 * shows up here, so the new transition or note can be found without the operation having to report it.
 */
export function changedRange(before: string, after: string): TextRange {
  let start = 0;
  const shortest = Math.min(before.length, after.length);
  while (start < shortest && before[start] === after[start]) start += 1;
  let end = 0;
  while (end < shortest - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end += 1;
  return { from: start, to: after.length - end };
}

/** The transition or note an edit added, found by the lines it changed. */
export function stateSelectionAtChange(before: string, after: string): StateSelection | undefined {
  const document = parseState(after);
  const range = changedRange(before, after);
  const overlaps = (item: { sourceRange: TextRange }) =>
    item.sourceRange.from < Math.max(range.to, range.from + 1) && item.sourceRange.to >= range.from;
  const transition = document.transitions.find(overlaps);
  if (transition) return { kind: "transition", id: transition.id };
  const note = document.notes.find(overlaps);
  return note ? { kind: "note", id: note.id } : undefined;
}

// -- What can be edited -----------------------------------------------------------------------------

/** Why a state can't be edited in forms, or undefined when it can. */
export function stateEditBlocker(document: StateDocument, state: StateNode): string | undefined {
  if (state.synthetic)
    return state.kind === "initial" || state.kind === "final"
      ? "This is the [*] marker of its scope. Add or remove transitions to change it."
      : "History markers can only be edited in the source.";
  if (!EDITABLE_STATE_KINDS.includes(state.kind) && state.kind !== "entryPoint" && state.kind !== "exitPoint")
    return "This kind of pseudo-state can only be edited in the source.";
  if (
    document.protectedRanges.some((range) => state.sourceRange.from >= range.from && state.sourceRange.to <= range.to)
  )
    return "This is inside an !if or !procedure block. Change the source instead.";
  return undefined;
}

/** Why a transition can't be edited in forms, or undefined when it can. */
export function stateTransitionBlocker(document: StateDocument, transition: StateTransition): string | undefined {
  if (
    document.protectedRanges.some(
      (range) => transition.sourceRange.from >= range.from && transition.sourceRange.to <= range.to,
    )
  )
    return "This is inside an !if or !procedure block. Change the source instead.";
  return undefined;
}

export function stateNoteBlocker(document: StateDocument, note: StateNote): string | undefined {
  if (document.protectedRanges.some((range) => note.sourceRange.from >= range.from && note.sourceRange.to <= range.to))
    return "This is inside an !if or !procedure block. Change the source instead.";
  return undefined;
}

/** The text a state is shown with: its label, else its name. `[*]` for the synthetic initial and final. */
export function stateDisplayName(node: StateNode | undefined, fallback = ""): string {
  if (!node) return fallback;
  if (node.synthetic) return node.kind === "initial" || node.kind === "final" ? "[*]" : node.name;
  return node.label ?? node.name;
}

/** The states a transition or note can name: everything except the `[*]` and `[H]` markers. */
export function stateTargets(document: StateDocument): StateNode[] {
  return document.states.filter((item) => !item.synthetic);
}

/** The composites a state can be placed in, in source order: those written with braces over several lines. */
export function stateContainers(document: StateDocument): StateNode[] {
  return document.states.filter(
    (item) =>
      item.composite &&
      !item.synthetic &&
      item.openRange &&
      item.closeRange &&
      !document.protectedRanges.some((range) => item.sourceRange.from >= range.from && item.sourceRange.to <= range.to),
  );
}

// -- Places: a composite, or one region of a composite that has concurrent regions -----------------------------

export interface StatePlace {
  parentId?: string;
  regionIndex?: number;
}

/**
 * The value of a "Place in" choice: `""` is the top level, `Comp` a composite without regions and `Comp#1` the
 * second region of one that has them. State names have no `#`, so a key never clashes with a name.
 */
export function statePlaceKey(place: StatePlace): string {
  if (!place.parentId) return "";
  return place.regionIndex === undefined ? place.parentId : `${place.parentId}#${place.regionIndex}`;
}

export function statePlaceFromKey(key: string): StatePlace {
  const at = key.indexOf("#");
  if (at < 0) return key ? { parentId: key } : {};
  const regionIndex = Number(key.slice(at + 1));
  return Number.isInteger(regionIndex) && regionIndex >= 0
    ? { parentId: key.slice(0, at), regionIndex }
    : { parentId: key.slice(0, at) };
}

/** How many concurrent regions a composite has (1 when it has no separator). */
export function stateRegionCount(document: StateDocument, compositeId: string): number {
  return document.regions.filter((item) => item.parentId === compositeId).length + 1;
}

/** The place a state is in now, as a key that `statePlaceOptions` offers. */
export function stateCurrentPlaceKey(document: StateDocument, state: StateNode): string {
  if (!state.parentId) return "";
  return stateRegionCount(document, state.parentId) > 1
    ? statePlaceKey({ parentId: state.parentId, regionIndex: state.regionIndex ?? 0 })
    : state.parentId;
}

/** The composites (and each region of one that has regions) a state can be placed in; `top` adds the top level. */
export function statePlaceOptions(
  document: StateDocument,
  containers: StateNode[],
  top = true,
): Array<{ value: string; label: string }> {
  const options = top ? [{ value: "", label: "Top level" }] : [];
  for (const item of containers) {
    const regions = stateRegionCount(document, item.id);
    if (regions === 1) options.push({ value: item.id, label: stateDisplayName(item) });
    else
      for (let index = 0; index < regions; index += 1)
        options.push({
          value: statePlaceKey({ parentId: item.id, regionIndex: index }),
          label: `${stateDisplayName(item)}, region ${index + 1}`,
        });
  }
  return options;
}

/** A state and everything inside it. */
export function stateWithin(document: StateDocument, id: string): Set<string> {
  const result = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const item of document.states)
      if (item.parentId && result.has(item.parentId) && !result.has(item.id)) {
        result.add(item.id);
        grew = true;
      }
  }
  return result;
}

/**
 * The states a "Place in" choice offers as ends: all of them (`""`, automatic), the top level (`"top"`), or the
 * direct children of one composite.
 */
export function statesInScope(document: StateDocument, scope: string): StateNode[] {
  const all = stateTargets(document);
  if (!scope) return all;
  if (scope === "top") return all.filter((item) => !item.parentId);
  return all.filter((item) => item.parentId === scope);
}

export function stateKindOf(node: StateNode): StatePlainKind | undefined {
  const kind: StateNodeKind = node.kind;
  return kind === "state" || kind === "choice" || kind === "fork" || kind === "join" || kind === "end"
    ? kind
    : undefined;
}

/** The noun an assistive label uses for a state. */
export function stateNoun(node: StateNode): string {
  if (node.composite) return "composite state";
  switch (node.kind) {
    case "choice":
      return "choice";
    case "fork":
      return "fork";
    case "join":
      return "join";
    case "end":
      return "end state";
    case "entryPoint":
      return "entry point";
    case "exitPoint":
      return "exit point";
    case "initial":
      return "initial state";
    case "final":
      return "final state";
    default:
      return "state";
  }
}

/** The source range to show for a selection: a composite shows its opening line, not the whole block. */
export function stateRangeOf(document: StateDocument, selection: StateSelection): TextRange | undefined {
  if (selection.kind === "state") {
    const node = document.states.find((item) => item.id === selection.id);
    if (!node) return undefined;
    return node.composite && node.declarationRange ? node.declarationRange : node.sourceRange;
  }
  if (selection.kind === "transition")
    return document.transitions.find((item) => item.id === selection.id)?.sourceRange;
  if (selection.kind === "note") return document.notes.find((item) => item.id === selection.id)?.sourceRange;
  return selection.line;
}

/**
 * The source lines an AI edit of a selected State object should focus on. A composite state sends its whole
 * block (so the model sees the states and transitions inside it), a transition or note its own lines. The key is
 * a canvas or outline key (`state:ID`, `transition:ID`, `note:ID`) or, from a symbol occurrence, a bare state id.
 * Undefined when the key matches nothing.
 */
export function stateAiEditRange(document: StateDocument, key: string | undefined): TextRange | undefined {
  if (!key) return undefined;
  const selection = stateSelectionFromKey(key) ?? { kind: "state" as const, id: key };
  if (selection.kind === "state") return document.states.find((item) => item.id === selection.id)?.sourceRange;
  if (selection.kind === "transition")
    return document.transitions.find((item) => item.id === selection.id)?.sourceRange;
  if (selection.kind === "note") return document.notes.find((item) => item.id === selection.id)?.sourceRange;
  return undefined;
}
