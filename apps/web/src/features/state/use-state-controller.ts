import { useCallback, useEffect, useMemo, useState } from "react";
import type { StateDocument } from "@plantuml-studio/diagram-state";
import type { DiagramKind } from "../../model";
import { stateSelectionAtPosition, stateSelectionExists, stateSelectionKey, type StateSelection } from "./state-forms";

/** Selection state for a state diagram: the selected shape, the settings panel, and the shape the cursor is on. */
export function useStateController(diagramKind: DiagramKind, document: StateDocument) {
  const [requested, setRequested] = useState<StateSelection>();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sourceHighlightedKey, setSourceHighlightedKey] = useState<string>();

  // Undo, a source edit or a rename can remove what was selected; the panel then closes by itself.
  const selection = useMemo((): StateSelection | undefined => {
    if (!requested) return undefined;
    return stateSelectionExists(document, requested) ? requested : undefined;
  }, [document, requested]);
  const selectedState = useMemo(
    () => (selection?.kind === "state" ? document.states.find((item) => item.id === selection.id) : undefined),
    [document.states, selection],
  );
  const selectedTransition = useMemo(
    () =>
      selection?.kind === "transition" ? document.transitions.find((item) => item.id === selection.id) : undefined,
    [document.transitions, selection],
  );
  const selectedNote = useMemo(
    () => (selection?.kind === "note" ? document.notes.find((item) => item.id === selection.id) : undefined),
    [document.notes, selection],
  );
  const selectedUnmanaged = selection?.kind === "unmanaged" ? selection : undefined;
  const selectedKey = stateSelectionKey(selection);

  const select = useCallback((next: StateSelection | undefined) => {
    setSettingsOpen(false);
    setRequested(next);
  }, []);
  const clearSelection = useCallback(() => setRequested(undefined), []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const openSettings = useCallback(() => {
    setRequested(undefined);
    setSettingsOpen(true);
  }, []);
  const dismissInspector = useCallback(() => {
    setRequested(undefined);
    setSettingsOpen(false);
  }, []);
  const selectFromSource = useCallback(
    (position: number | undefined) => {
      setSourceHighlightedKey(
        position === undefined ? undefined : stateSelectionKey(stateSelectionAtPosition(document, position)),
      );
    },
    [document],
  );

  useEffect(() => {
    if (diagramKind === "state") return;
    dismissInspector();
    setSourceHighlightedKey(undefined);
  }, [diagramKind, dismissInspector]);

  return {
    selection,
    selectedKey,
    sourceHighlightedKey,
    settingsOpen,
    selectedState,
    selectedTransition,
    selectedNote,
    selectedUnmanaged,
    select,
    clearSelection,
    openSettings,
    closeSettings,
    dismissInspector,
    selectFromSource,
  };
}
