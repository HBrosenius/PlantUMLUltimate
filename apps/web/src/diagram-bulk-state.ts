import {
  deleteNote,
  deleteState,
  deleteTransition,
  parseState,
  updateTransition,
  type StateDocument,
} from "@plantuml-studio/diagram-state";
import {
  endLine,
  key,
  mergeRanges,
  type DiagramBulkItem,
  type DiagramClipboard,
  type Range,
} from "./diagram-bulk-shared";
import {
  stateDisplayName,
  stateEditBlocker,
  stateNoteBlocker,
  stateTransitionBlocker,
} from "./features/state/state-forms";

export const STATE_ATTRIBUTE = "data-state-object-id";

export interface StateBulkEntry {
  item: DiagramBulkItem;
  /** Why the item can't be changed, copied or deleted here: the reason the single-item forms give. */
  blocker: string | undefined;
}

/**
 * Declared states, transitions and notes, keyed like the canvas shapes (`state:ID`, `transition:ID`, `note:ID`).
 * `[*]` and history markers have no declaration and a state that is only used in a transition has nothing to select,
 * so neither is listed.
 */
export function stateBulkEntries(source: string, doc: StateDocument = parseState(source)): StateBulkEntry[] {
  const entries: StateBulkEntry[] = [];
  const push = (
    id: string,
    label: string,
    range: Range,
    copyRange: Range,
    blocker: string | undefined,
    color: boolean,
    changeColor?: (color: string) => string,
  ) =>
    entries.push({
      blocker,
      item: {
        key: key(STATE_ATTRIBUTE, id),
        id,
        attribute: STATE_ATTRIBUTE,
        label,
        range,
        copyRange,
        color: color && !blocker,
        stereotype: false,
        deletable: !blocker,
        ...(changeColor ? { changeColor } : {}),
      },
    });
  for (const state of doc.states) {
    if (state.synthetic || state.implicit || !state.declarationRange) continue;
    push(
      `state:${state.id}`,
      stateDisplayName(state, state.id),
      state.declarationRange,
      state.sourceRange,
      stateEditBlocker(doc, state),
      true,
    );
  }
  for (const transition of doc.transitions)
    push(
      `transition:${transition.id}`,
      transition.label || `${transition.from} to ${transition.to}`,
      transition.sourceRange,
      transition.sourceRange,
      stateTransitionBlocker(doc, transition),
      true,
      (color) => updateTransition(source, doc, transition, { color: color || null }),
    );
  for (const note of doc.notes)
    push(
      `note:${note.id}`,
      note.text.split("\n")[0] || "Note",
      note.sourceRange,
      note.sourceRange,
      stateNoteBlocker(doc, note),
      false,
    );
  return entries;
}

/**
 * Deletes the selected states, transitions and notes in one edit. A deleted state takes its transitions, notes and
 * (for a composite) contents with it, as in the single-item delete. Anything that can't be deleted safely refuses the
 * whole action with the reason the forms give.
 */
export function deleteStateItems(
  source: string,
  keys: readonly string[],
): { source: string; applied: number; removed: number } {
  const chosen = stateBulkEntries(source).filter((entry) => keys.includes(entry.item.key));
  const refused = chosen.find((entry) => entry.blocker);
  if (refused) throw new Error(refused.blocker);
  const count = (doc: StateDocument) =>
    doc.states.filter((item) => !item.synthetic && !item.implicit).length + doc.transitions.length + doc.notes.length;
  const before = parseState(source);
  const ids = (prefix: string) =>
    chosen
      .filter((entry) => entry.item.id.startsWith(`${prefix}:`))
      .map((entry) => entry.item.id.slice(prefix.length + 1));
  const wantedTransitions = new Set(ids("transition"));
  const wantedNotes = new Set(ids("note"));
  let current = source;
  // Transitions and notes go first and from the end, so the ids of the others stay valid.
  for (const item of [...before.transitions].reverse()) {
    if (!wantedTransitions.has(item.id)) continue;
    const doc = parseState(current);
    const found = doc.transitions.find((candidate) => candidate.id === item.id);
    if (found) current = deleteTransition(current, doc, found);
  }
  for (const item of [...before.notes].reverse()) {
    if (!wantedNotes.has(item.id)) continue;
    const doc = parseState(current);
    const found = doc.notes.find((candidate) => candidate.id === item.id);
    if (found) current = deleteNote(current, doc, found);
  }
  for (const id of ids("state")) {
    const doc = parseState(current);
    const state = doc.states.find((item) => item.id === id);
    // A state inside a deleted composite is already gone.
    if (state) current = deleteState(current, doc, state, { withTransitions: true, withContents: true });
  }
  return { source: current, applied: chosen.length, removed: count(before) - count(parseState(current)) };
}

/**
 * The selected declarations (a composite with its contents), their standalone description lines, and the
 * transitions and notes between copied states. Anything inside an `!if` or procedure is refused.
 */
export function copyStateItems(source: string, selected: readonly DiagramBulkItem[]): DiagramClipboard {
  const doc = parseState(source);
  const blockers = new Map(stateBulkEntries(source, doc).map((entry) => [entry.item.key, entry.blocker]));
  for (const item of selected) {
    const reason = blockers.get(item.key);
    if (reason) throw new Error(reason.replace("edited", "copied"));
  }
  let ranges = mergeRanges(selected.map((item) => endLine(source, item.copyRange)));
  const includes = (range: Range) => ranges.some((part) => range.from >= part.from && range.to <= part.to);
  const copied = doc.states.filter((item) => !item.synthetic && !item.implicit && includes(item.sourceRange));
  const ids = new Set(copied.map((item) => item.id));
  ranges = mergeRanges([
    ...ranges,
    ...copied.flatMap((item) =>
      item.descriptions
        .filter((description) => !description.inline)
        .map((description) => endLine(source, description.removeRange)),
    ),
    ...doc.transitions
      .filter((item) => ids.has(item.from) && ids.has(item.to))
      .map((item) => endLine(source, item.sourceRange)),
    ...doc.notes.filter((item) => ids.has(item.targetId)).map((item) => endLine(source, item.sourceRange)),
  ]);
  return {
    kind: "state",
    text: ranges
      .map((range) => source.slice(range.from, range.to).trimEnd())
      .join("\n")
      .replace(/\r\n/g, "\n"),
  };
}
