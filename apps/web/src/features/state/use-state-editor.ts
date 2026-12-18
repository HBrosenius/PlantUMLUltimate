import { useCallback, useMemo, useRef, useState } from "react";
import type { TextRange } from "@plantuml-studio/language-core";
import { parseState, type StateDocument } from "@plantuml-studio/diagram-state";
import type { DiagramKind } from "../../model";
import type { AppDialog } from "../../use-app-dialog";
import {
  stateEditBlocker,
  stateKey,
  stateSelectionFromKey,
  type StateFormKind,
  type StateSelection,
} from "./state-forms";
import { useStateActions } from "./use-state-actions";
import { useStateController } from "./use-state-controller";
import { useStableActions } from "../../use-stable-value";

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

interface InlineRename {
  id: string;
  /** `label` edits the quoted label of a state that has one; `name` renames the state everywhere. */
  mode: "name" | "label";
  value: string;
  source: string;
  anchor: { left: number; bottom: number };
}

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
  const { rangeOf, inlineProblem } = actions;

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

  const [inlineRename, setInlineRename] = useState<InlineRename>();
  const returnFocus = useRef<string | undefined>(undefined);
  /**
   * Opens the editor over a state. It edits what the shape shows: the label when the state has one (the name is
   * only an alias then), else the name, which is renamed everywhere it is written.
   */
  const startInlineRename = useCallback(
    (id: string, anchor: Element): boolean => {
      const node = document.states.find((item) => item.id === id);
      const blocker = node ? stateEditBlocker(document, node) : "Select a state to rename it.";
      if (!node || blocker) {
        setInteractionMessage(blocker ?? "Select a state to rename it.");
        return false;
      }
      const mode = node.label !== undefined ? "label" : "name";
      returnFocus.current = stateKey(id);
      const bounds = anchor.getBoundingClientRect();
      setInlineRename({
        id,
        mode,
        value: mode === "label" ? node.label! : node.id,
        source,
        anchor: { left: bounds.left, bottom: bounds.bottom },
      });
      return true;
    },
    [document, setInteractionMessage, source],
  );
  const closeInlineRename = useCallback(() => {
    const key = returnFocus.current;
    setInlineRename(undefined);
    // The hit areas are drawn again after an edit, so the shape is looked up when the frame comes.
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => {
        if (!key) return;
        window.document
          .querySelector<SVGElement>(`[data-state-object-id="${CSS.escape(key)}"][tabindex]`)
          ?.focus({ preventScroll: true });
      }),
    );
  }, []);
  const applyInlineRename = useCallback(
    (value: string): boolean => {
      if (!inlineRename) return false;
      const text = value.trim();
      if (inlineRename.mode === "label") return !actions.setLabel(inlineRename.id, text);
      const done = !actions.rename(inlineRename.id, text);
      if (done) returnFocus.current = stateKey(text);
      return done;
    },
    [actions, inlineRename],
  );
  const validateInlineRename = useCallback(
    (value: string) => (inlineRename ? inlineProblem(inlineRename.id, inlineRename.mode, value) : undefined),
    [inlineProblem, inlineRename],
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

  return useStableActions({
    ...selection,
    ...actions,
    source,
    selectFromCanvas,
    selectFromOutline,
    inlineRename,
    startInlineRename,
    closeInlineRename,
    applyInlineRename,
    validateInlineRename,
    openAddNode,
    openAddTransition,
    openAddNote,
  });
}

export type StateEditor = ReturnType<typeof useStateEditor>;
