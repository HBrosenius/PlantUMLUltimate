import { useCallback, useMemo } from "react";
import type { TextRange } from "@plantuml-studio/language-core";
import { parseState, type StateDocument } from "@plantuml-studio/diagram-state";
import type { DiagramKind } from "../../model";
import type { AppDialog } from "../../use-app-dialog";
import { stateSelectionFromKey, type StateFormKind, type StateSelection } from "./state-forms";
import { useStateActions } from "./use-state-actions";
import { useStateController } from "./use-state-controller";

const EMPTY_STATE_DOCUMENT: StateDocument = parseState("");

/**
 * The parsed document and the selection state. `App` needs these early (an open inspector closes the utility
 * panels), before the commit function that the edit actions need exists.
 */
export function useStateSelection(diagramKind: DiagramKind, source: string) {
  const document = useMemo(
    () => (diagramKind === "state" ? parseState(source) : EMPTY_STATE_DOCUMENT),
    [diagramKind, source],
  );
  return { document, ...useStateController(diagramKind, document) };
}

export type StateSelectionState = ReturnType<typeof useStateSelection>;

interface UseStateEditorOptions {
  source: string;
  commitSource(source: string, description: string): boolean;
  setInteractionMessage(message: string): void;
  openDialog(dialog: AppDialog): void;
  closeDialog(kind: AppDialog["kind"]): void;
}

const confirmDelete = (message: string) => window.confirm(message);

/**
 * Everything the app needs to edit a state diagram visually: the selection and the edit actions. `App` calls
 * this once and hands the result to the places that mount State UI, so the State logic stays in `features/state/`.
 */
export function useStateEditor(
  selection: StateSelectionState,
  { source, commitSource, setInteractionMessage, openDialog, closeDialog }: UseStateEditorOptions,
) {
  const { document, select } = selection;
  const actions = useStateActions({
    source,
    document,
    selection: selection.selection,
    commitSource,
    confirmDelete,
    closeDialog,
    select,
    reportMessage: setInteractionMessage,
  });
  const { rangeOf } = actions;

  /** A shape was chosen on the canvas: select it, and say which source line to show. */
  const selectFromCanvas = useCallback(
    (next: StateSelection): TextRange | undefined => {
      select(next);
      return rangeOf(next);
    },
    [rangeOf, select],
  );
  const selectFromOutline = useCallback(
    (key: string) => {
      const next = stateSelectionFromKey(key);
      if (next) select(next);
    },
    [select],
  );

  const openAddNode = useCallback(
    (nodeKind: StateFormKind) => openDialog({ kind: "add-state-node", nodeKind }),
    [openDialog],
  );
  /** The initial state is a transition from `[*]`; the final state one to `[*]`. */
  const openAddTransition = useCallback(
    (preset?: { from?: string; to?: string }) => openDialog({ kind: "add-state-transition", ...(preset ?? {}) }),
    [openDialog],
  );
  const openAddNote = useCallback(() => openDialog({ kind: "add-state-note" }), [openDialog]);

  return {
    ...selection,
    ...actions,
    source,
    selectFromCanvas,
    selectFromOutline,
    openAddNode,
    openAddTransition,
    openAddNote,
  };
}

export type StateEditor = ReturnType<typeof useStateEditor>;
