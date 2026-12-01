import { useCallback } from "react";
import type { TextRange } from "@plantuml-studio/language-core";
import {
  addRegion,
  deleteNote,
  deleteState,
  deleteTransition,
  insertHistoryTransition,
  insertNote,
  insertState,
  insertTransition,
  makeComposite,
  moveStateToScope,
  parseState,
  removeRegion,
  renameState,
  reverseTransition,
  setStateDescription,
  setStateSettings,
  updateNote,
  updateState,
  updateTransition,
  type StateDocument,
  type StateNode,
  type StateNote,
  type StateSettingsInput,
  type StateTransition,
} from "@plantuml-studio/diagram-state";
import {
  stateDisplayName,
  stateKindOf,
  stateRangeOf,
  stateRegionCount,
  stateSelectionAtChange,
  stateWithin,
  type StateDirectionChoice,
  type StateFormKind,
  type StateLineStyleChoice,
  type StatePlacement,
  type StatePlainKind,
  type StateSelection,
} from "./state-forms";

export interface StateAddInput {
  name: string;
  kind: StateFormKind;
  label?: string;
  description?: string;
  /** The composite to place the state in; missing for the top level. */
  parentId?: string;
  /** The region of that composite (0 is the first); missing for the last one. */
  regionIndex?: number;
}

export interface StateHistoryAddInput {
  from: string;
  /** The composite whose history is entered. */
  compositeId: string;
  deep: boolean;
  label?: string;
}

export interface StateTransitionAddInput {
  /** A state id, or `[*]`. */
  from: string;
  to: string;
  label?: string;
  direction?: StateDirectionChoice;
  lineStyle?: StateLineStyleChoice;
}

export interface StateNoteAddInput {
  targetId: string;
  placement: StatePlacement;
  text: string;
}

export interface UseStateActionsOptions {
  source: string;
  document: StateDocument;
  selection: StateSelection | undefined;
  commitSource(source: string, description: string): boolean;
  confirmDelete(message: string): boolean;
  closeDialog(kind: "add-state-node" | "add-state-transition" | "add-state-note" | "add-state-history"): void;
  select(selection: StateSelection | undefined): void;
  reportMessage(message: string): void;
}

/** A form gets back the reason an edit was refused, or nothing when it was applied. */
export type StateActionResult = string | undefined;

type Afterwards = StateSelection | "keep" | "clear" | "changed";

const failure = (error: unknown) => (error instanceof Error ? error.message : "The change was not applied.");

export function useStateActions({
  source,
  document,
  selection,
  commitSource,
  confirmDelete,
  closeDialog,
  select,
  reportMessage,
}: UseStateActionsOptions) {
  /**
   * Runs one operation of the source package and commits its result as one undoable edit. A refusal (the
   * operations throw) is shown to the user and handed back to the form that asked.
   */
  const apply = useCallback(
    (produce: () => string, description: string, afterwards: Afterwards = "keep"): StateActionResult => {
      let next: string;
      try {
        next = produce();
      } catch (error) {
        const message = failure(error);
        reportMessage(message);
        return message;
      }
      if (next === source) return undefined;
      if (!commitSource(next, description)) return "The change was not applied.";
      if (afterwards === "clear") select(undefined);
      else if (afterwards === "changed") {
        const added = stateSelectionAtChange(source, next);
        if (added) select(added);
      } else if (afterwards !== "keep") select(afterwards);
      return undefined;
    },
    [commitSource, reportMessage, select, source],
  );

  const stateById = useCallback((id: string) => document.states.find((item) => item.id === id), [document.states]);
  const nameOf = useCallback((id: string) => stateDisplayName(stateById(id), id), [stateById]);

  // -- Adding -------------------------------------------------------------------------------------

  const addState = useCallback(
    (input: StateAddInput): StateActionResult => {
      const name = input.name.trim();
      const error = apply(
        () => {
          const plain = input.kind === "composite" ? "state" : input.kind;
          const label = input.label?.trim();
          const description = input.description?.trim();
          let next = insertState(
            source,
            document,
            {
              name,
              kind: plain,
              ...(label ? { label } : {}),
              ...(description ? { description } : {}),
            },
            input.parentId,
            input.regionIndex,
          );
          if (input.kind === "composite") {
            const parsed = parseState(next);
            const created = parsed.states.find((item) => item.id === name);
            if (!created) throw new Error(`Could not add ${name}.`);
            next = makeComposite(next, parsed, created);
          }
          return next;
        },
        `Add ${input.label?.trim() || name}`,
        { kind: "state", id: name },
      );
      if (error) return error;
      closeDialog("add-state-node");
      reportMessage(`Added ${input.label?.trim() || name}`);
      return undefined;
    },
    [apply, closeDialog, document, reportMessage, source],
  );

  const addTransition = useCallback(
    (input: StateTransitionAddInput): StateActionResult => {
      const label = input.label?.trim();
      const error = apply(
        () =>
          insertTransition(source, document, {
            from: input.from,
            to: input.to,
            ...(label ? { label } : {}),
            ...(input.direction ? { direction: input.direction } : {}),
            ...(input.lineStyle ? { lineStyle: input.lineStyle } : {}),
          }),
        `Add transition ${nameOf(input.from)} to ${nameOf(input.to)}`,
        "changed",
      );
      if (error) return error;
      closeDialog("add-state-transition");
      reportMessage("Added transition");
      return undefined;
    },
    [apply, closeDialog, document, nameOf, reportMessage, source],
  );

  /** `X --> Comp[H]` (or `[H*]`): a transition into the history of a composite. */
  const addHistory = useCallback(
    (input: StateHistoryAddInput): StateActionResult => {
      const label = input.label?.trim();
      const error = apply(
        () =>
          insertHistoryTransition(source, document, {
            from: input.from,
            compositeId: input.compositeId,
            ...(input.deep ? { deep: true } : {}),
            ...(label ? { label } : {}),
          }),
        `Add ${input.deep ? "deep history" : "history"} of ${nameOf(input.compositeId)}`,
        "changed",
      );
      if (error) return error;
      closeDialog("add-state-history");
      reportMessage(`Added ${input.deep ? "deep history" : "history"} transition`);
      return undefined;
    },
    [apply, closeDialog, document, nameOf, reportMessage, source],
  );

  const addNote = useCallback(
    (input: StateNoteAddInput): StateActionResult => {
      const error = apply(
        () => insertNote(source, document, input),
        `Add note to ${nameOf(input.targetId)}`,
        "changed",
      );
      if (error) return error;
      closeDialog("add-state-note");
      reportMessage("Added note");
      return undefined;
    },
    [apply, closeDialog, document, nameOf, reportMessage, source],
  );

  // -- Changing a state ---------------------------------------------------------------------------

  const requireState = useCallback(
    (id: string) => {
      const node = stateById(id);
      if (!node) throw new Error(`Unknown state ${id}.`);
      return node;
    },
    [stateById],
  );

  /** Renames the state everywhere it is written: its declaration, transitions, notes and description lines. */
  const rename = useCallback(
    (id: string, name: string): StateActionResult => {
      const next = name.trim();
      return apply(() => renameState(source, document, requireState(id), next), `Rename ${nameOf(id)}`, {
        kind: "state",
        id: next,
      });
    },
    [apply, document, nameOf, requireState, source],
  );
  const setLabel = useCallback(
    (id: string, label: string): StateActionResult =>
      apply(
        () => {
          const state = requireState(id);
          const next = label.trim();
          // Nothing to write: updating would still declare a state that is only used in transitions.
          if ((state.label ?? "") === next) return source;
          return updateState(source, document, state, { label: next ? next : null });
        },
        `Change label of ${nameOf(id)}`,
      ),
    [apply, document, nameOf, requireState, source],
  );
  const setKind = useCallback(
    (id: string, kind: StatePlainKind): StateActionResult =>
      apply(
        () => {
          const state = requireState(id);
          return stateKindOf(state) === kind ? source : updateState(source, document, state, { kind });
        },
        `Change ${nameOf(id)} to ${kind}`,
      ),
    [apply, document, nameOf, requireState, source],
  );
  const setDescription = useCallback(
    (id: string, text: string): StateActionResult =>
      apply(() => setStateDescription(source, document, requireState(id), text), `Change description of ${nameOf(id)}`),
    [apply, document, nameOf, requireState, source],
  );
  const moveTo = useCallback(
    (id: string, parentId: string | undefined, regionIndex?: number): StateActionResult =>
      apply(
        () => moveStateToScope(source, document, requireState(id), parentId, regionIndex),
        parentId
          ? `Move ${nameOf(id)} into ${nameOf(parentId)}${regionIndex === undefined ? "" : `, region ${regionIndex + 1}`}`
          : `Move ${nameOf(id)} to the top level`,
      ),
    [apply, document, nameOf, requireState, source],
  );
  /** Appends a concurrent region (a `--` or `||` line) to a composite. */
  const addRegionTo = useCallback(
    (id: string, separator: "--" | "||"): StateActionResult => {
      const error = apply(
        () => addRegion(source, document, requireState(id), separator),
        `Add region to ${nameOf(id)}`,
      );
      if (!error) reportMessage(`Added region ${stateRegionCount(document, id) + 1} to ${nameOf(id)}`);
      return error;
    },
    [apply, document, nameOf, reportMessage, requireState, source],
  );
  /** Removes a region; with `merge` its contents join the neighbouring region instead of blocking the removal. */
  const removeRegionOf = useCallback(
    (id: string, index: number, merge: boolean): StateActionResult => {
      const error = apply(
        () => removeRegion(source, document, requireState(id), index, { mergeContents: merge }),
        `Remove region ${index + 1} of ${nameOf(id)}`,
      );
      if (!error) reportMessage(`Removed region ${index + 1} of ${nameOf(id)}`);
      return error;
    },
    [apply, document, nameOf, reportMessage, requireState, source],
  );
  const makeCompositeOf = useCallback(
    (id: string): StateActionResult =>
      apply(() => makeComposite(source, document, requireState(id)), `Make ${nameOf(id)} a composite state`),
    [apply, document, nameOf, requireState, source],
  );

  // -- Changing a transition ----------------------------------------------------------------------

  const requireTransition = useCallback(
    (id: string) => {
      const found = document.transitions.find((item) => item.id === id);
      if (!found) throw new Error("Unknown transition.");
      return found;
    },
    [document.transitions],
  );
  const updateTransitionFields = useCallback(
    (
      id: string,
      input: {
        from?: string;
        to?: string;
        label?: string | null;
        direction?: StateDirectionChoice;
        lineStyle?: StateLineStyleChoice;
      },
      description: string,
    ): StateActionResult =>
      apply(
        () =>
          updateTransition(source, document, requireTransition(id), {
            ...(input.from !== undefined ? { from: input.from } : {}),
            ...(input.to !== undefined ? { to: input.to } : {}),
            ...(input.label !== undefined ? { label: input.label } : {}),
            ...(input.direction !== undefined ? { direction: input.direction || null } : {}),
            ...(input.lineStyle !== undefined ? { lineStyle: input.lineStyle || null } : {}),
          }),
        description,
      ),
    [apply, document, requireTransition, source],
  );
  const reverse = useCallback(
    (id: string): StateActionResult =>
      apply(() => reverseTransition(source, document, requireTransition(id)), "Reverse transition"),
    [apply, document, requireTransition, source],
  );

  // -- Changing a note ----------------------------------------------------------------------------

  const updateNoteFields = useCallback(
    (id: string, input: { text?: string; placement?: StatePlacement; targetId?: string }): StateActionResult =>
      apply(() => {
        const note = document.notes.find((item) => item.id === id);
        if (!note) throw new Error("Unknown note.");
        return updateNote(source, document, note, input);
      }, "Change note"),
    [apply, document, source],
  );

  const applySettings = useCallback(
    (input: StateSettingsInput): StateActionResult => {
      const error = apply(() => setStateSettings(source, document, input), "Update state diagram settings");
      if (!error) reportMessage("Updated state diagram settings");
      return error;
    },
    [apply, document, reportMessage, source],
  );

  // -- Deleting -----------------------------------------------------------------------------------

  /** What deleting a state takes with it, for the confirmation. */
  const deleteQuestion = useCallback(
    (state: StateNode) => {
      const doomed = stateWithin(document, state.id);
      const contents = doomed.size - 1;
      const connected = document.transitions.filter((item) => doomed.has(item.from) || doomed.has(item.to)).length;
      const notes = document.notes.filter((item) => doomed.has(item.targetId)).length;
      const parts: string[] = [];
      if (contents) parts.push(`its ${contents} contained state${contents === 1 ? "" : "s"}`);
      if (connected) parts.push(`${connected} connected transition${connected === 1 ? "" : "s"}`);
      if (notes) parts.push(`${notes} note${notes === 1 ? "" : "s"}`);
      return `Delete “${stateDisplayName(state)}”${parts.length ? ` and ${parts.join(" and ")}` : ""}?`;
    },
    [document],
  );
  const removeState = useCallback(
    (state: StateNode | undefined): StateActionResult => {
      if (!state) return undefined;
      if (!confirmDelete(deleteQuestion(state))) return undefined;
      return apply(
        () => deleteState(source, document, state, { withTransitions: true, withContents: true }),
        `Delete ${stateDisplayName(state)}`,
        "clear",
      );
    },
    [apply, confirmDelete, deleteQuestion, document, source],
  );
  const removeTransition = useCallback(
    (transition: StateTransition | undefined): StateActionResult =>
      transition
        ? apply(() => deleteTransition(source, document, transition), "Delete transition", "clear")
        : undefined,
    [apply, document, source],
  );
  const removeNote = useCallback(
    (note: StateNote | undefined): StateActionResult =>
      note ? apply(() => deleteNote(source, document, note), "Delete note", "clear") : undefined,
    [apply, document, source],
  );
  /** Deletes whatever is selected, asking first when a state takes transitions with it. */
  const removeSelected = useCallback(
    (item: StateSelection | undefined = selection): StateActionResult => {
      if (item?.kind === "state") return removeState(stateById(item.id));
      if (item?.kind === "transition") return removeTransition(document.transitions.find((t) => t.id === item.id));
      if (item?.kind === "note") return removeNote(document.notes.find((n) => n.id === item.id));
      return undefined;
    },
    [document, removeNote, removeState, removeTransition, selection, stateById],
  );

  // -- Canvas gestures ----------------------------------------------------------------------------

  /** A drag from one state to another: writes `A --> B` (or `[*] --> B`, `A --> [*]`) and selects the new line. */
  const connectByDrag = useCallback(
    (from: string, to: string): StateActionResult => {
      const error = apply(
        () => insertTransition(source, document, { from, to }),
        `Connect ${nameOf(from)} to ${nameOf(to)}`,
        "changed",
      );
      if (!error) reportMessage("Added transition");
      return error;
    },
    [apply, document, nameOf, reportMessage, source],
  );
  /** A drag of one end of a transition onto another state; the arrow is kept as written. */
  const reconnectByDrag = useCallback(
    (id: string, endpoint: "from" | "to", target: string): StateActionResult => {
      const error = updateTransitionFields(
        id,
        endpoint === "from" ? { from: target } : { to: target },
        "Reconnect transition",
      );
      if (!error) reportMessage(`Reconnected ${endpoint} end`);
      return error;
    },
    [reportMessage, updateTransitionFields],
  );
  const moveByDrag = useCallback(
    (id: string, parentId: string | undefined): StateActionResult => {
      const error = moveTo(id, parentId);
      if (!error)
        reportMessage(
          parentId ? `Moved ${nameOf(id)} into ${nameOf(parentId)}` : `Moved ${nameOf(id)} out of its composite`,
        );
      return error;
    },
    [moveTo, nameOf, reportMessage],
  );

  /** Why a name or label typed on the canvas would be refused, or nothing when it would be applied. */
  const inlineProblem = useCallback(
    (id: string, mode: "name" | "label", value: string): string | undefined => {
      const state = stateById(id);
      if (!state) return "This state is gone.";
      try {
        if (mode === "name") renameState(source, document, state, value.trim());
        else updateState(source, document, state, { label: value.trim() ? value.trim() : null });
        return undefined;
      } catch (error) {
        return failure(error);
      }
    },
    [document, source, stateById],
  );

  /** The source range a selection stands for, for showing it in the editor. */
  const rangeOf = useCallback(
    (item: StateSelection): TextRange | undefined => stateRangeOf(document, item),
    [document],
  );

  return {
    addState,
    addTransition,
    addHistory,
    addNote,
    rename,
    setLabel,
    setKind,
    setDescription,
    moveTo,
    addRegionTo,
    removeRegionOf,
    makeCompositeOf,
    updateTransitionFields,
    reverse,
    updateNoteFields,
    applySettings,
    removeState,
    removeTransition,
    removeNote,
    removeSelected,
    connectByDrag,
    reconnectByDrag,
    moveByDrag,
    inlineProblem,
    rangeOf,
  };
}

export type StateActions = ReturnType<typeof useStateActions>;
