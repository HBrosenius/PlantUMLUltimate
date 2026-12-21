import { useCallback, useEffect } from "react";
import type { MutableRefObject } from "react";
import { requestSidePanelChange } from "../side-panel-events";

/** Per-kind callbacks that close one kind's property inspector. All are stable in `App`. */
export interface InspectorDismissers {
  dismissInspectorSelection: () => void;
  dismissSequenceInspector: () => void;
  dismissUseCaseInspector: () => void;
  dismissClassInspector: () => void;
  dismissActivityInspector: () => void;
  dismissMindmapInspectors: () => void;
  dismissC4Inspector: () => void;
  dismissStateInspector: () => void;
  setFocusNoteTaskId: (id: undefined) => void;
}

export interface UseInspectorDismissalInputs {
  dismissers: InspectorDismissers;
  legend: {
    setLegendInspectorOpen: (open: boolean) => void;
    setLegendFocusColor: (color: undefined) => void;
  };
  wbs: {
    clearSelectedWbsNode: () => void;
    clearSelectedWbsRelationship: () => void;
    closeWbsSettings: () => void;
  };
  setExtraSelectedTaskIds: (ids: string[]) => void;
  clearDiagramMultiSelection: MutableRefObject<() => void>;
  setProjectNavigatorOpen: (open: boolean) => void;
  tasksView: {
    activeId: string;
    setTaskTableInspector: (open: boolean) => void;
    setTaskTablePane: (pane: "table" | "chart") => void;
    setTaskViewDocument: (id: string | undefined) => void;
  };
}

/**
 * The close paths for the property inspectors and the utility panels. `prepareUtilityPanel` is what the side-panel
 * state calls before a utility panel (project, resources, problems, unsupported) opens; `openTasksView` shows the
 * Gantt task table. Every returned callback is stable while its inputs are.
 */
export function useInspectorDismissal({
  dismissers,
  legend: { setLegendInspectorOpen, setLegendFocusColor },
  wbs: { clearSelectedWbsNode, clearSelectedWbsRelationship, closeWbsSettings },
  setExtraSelectedTaskIds,
  clearDiagramMultiSelection,
  setProjectNavigatorOpen,
  tasksView: { activeId, setTaskTableInspector, setTaskTablePane, setTaskViewDocument },
}: UseInspectorDismissalInputs) {
  const {
    dismissInspectorSelection,
    dismissSequenceInspector,
    dismissUseCaseInspector,
    dismissClassInspector,
    dismissActivityInspector,
    dismissMindmapInspectors,
    dismissC4Inspector,
    dismissStateInspector,
    setFocusNoteTaskId,
  } = dismissers;
  const dismissPropertyInspectors = useCallback(() => {
    dismissInspectorSelection();
    dismissSequenceInspector();
    dismissUseCaseInspector();
    dismissClassInspector();
    dismissActivityInspector();
    dismissMindmapInspectors();
    dismissC4Inspector();
    dismissStateInspector();
    setFocusNoteTaskId(undefined);
  }, [
    dismissActivityInspector,
    dismissC4Inspector,
    dismissStateInspector,
    dismissMindmapInspectors,
    dismissClassInspector,
    dismissInspectorSelection,
    dismissSequenceInspector,
    dismissUseCaseInspector,
    setFocusNoteTaskId,
  ]);

  const prepareUtilityPanel = useCallback(() => {
    if (!requestSidePanelChange()) return false;
    dismissPropertyInspectors();
    setLegendInspectorOpen(false);
    setLegendFocusColor(undefined);
    setExtraSelectedTaskIds([]);
    clearDiagramMultiSelection.current();
    clearSelectedWbsNode();
    clearSelectedWbsRelationship();
    closeWbsSettings();
    setProjectNavigatorOpen(false);
    return true;
  }, [
    dismissPropertyInspectors,
    clearSelectedWbsNode,
    clearSelectedWbsRelationship,
    closeWbsSettings,
    setLegendInspectorOpen,
    setLegendFocusColor,
    setExtraSelectedTaskIds,
    clearDiagramMultiSelection,
    setProjectNavigatorOpen,
  ]);

  const openTasksView = useCallback(() => {
    if (!requestSidePanelChange()) return;
    setTaskTableInspector(false);
    setTaskTablePane("table");
    setTaskViewDocument(activeId);
  }, [activeId, setTaskTableInspector, setTaskTablePane, setTaskViewDocument]);

  return { dismissPropertyInspectors, prepareUtilityPanel, openTasksView };
}

/** What marks an element as something that opens or drives an inspector (so a click on it is not "outside"). */
const INSPECTOR_TRIGGER =
  "[data-inspector-trigger], [data-view-control], [data-task-id], [data-dependency-index], [data-divider-index], [data-vertical-separator-index], [data-sequence-participant-id], [data-sequence-message-id], [data-sequence-message-endpoint], [data-sequence-structure-id], [data-sequence-structure-endpoint], [data-usecase-object-id], [data-usecase-connect-from], [data-usecase-move-id], [data-usecase-relationship-endpoint], [data-class-object-id], [data-class-connect-from], [data-activity-object-id], [data-wbs-node-id], [data-wbs-connect-from], [data-wbs-relationship-id], [data-wbs-relationship-endpoint], [data-c4-object-id], [data-c4-connect-from], [data-c4-move-id], [data-c4-relationship-endpoint], [data-state-object-id], [data-state-move-id], [data-state-transition-id]";

/** The inspector-opening state that arms the outside-click listener (undefined or false when nothing is open). */
export interface InspectorOpenState {
  selectedTaskId: string | undefined;
  selectedDependencyIndex: number | undefined;
  selectedDividerIndex: number | undefined;
  selectedVerticalSeparatorIndex: number | undefined;
  selectedSequenceParticipantId: string | undefined;
  selectedSequenceMessageId: string | undefined;
  selectedSequenceStructureId: string | undefined;
  selectedUseCaseObjectId: string | undefined;
  selectedClassObjectId: string | undefined;
  selectedActivityObjectId: string | undefined;
  projectInspectorOpen: boolean;
  useCaseSettingsOpen: boolean;
  classSettingsOpen: boolean;
  activitySettingsOpen: boolean;
  c4SelectedKey: string | undefined;
  c4SettingsOpen: boolean;
  stateSelectedKey: string | undefined;
  stateSettingsOpen: boolean;
}

/**
 * `dismissAllInspectors` (property inspectors plus the project inspector) and the document click listener that calls
 * it. Separate from `useInspectorDismissal` because the project-inspector setter comes from the side-panel state,
 * which itself needs `prepareUtilityPanel`.
 */
export function useInspectorOutsideClick(
  dismissPropertyInspectors: () => void,
  setProjectInspectorOpen: (open: boolean) => void,
  open: InspectorOpenState,
) {
  const dismissAllInspectors = useCallback(() => {
    dismissPropertyInspectors();
    setProjectInspectorOpen(false);
  }, [dismissPropertyInspectors, setProjectInspectorOpen]);

  const {
    selectedTaskId,
    selectedDependencyIndex,
    selectedDividerIndex,
    selectedVerticalSeparatorIndex,
    selectedSequenceParticipantId,
    selectedSequenceMessageId,
    selectedSequenceStructureId,
    selectedUseCaseObjectId,
    selectedClassObjectId,
    selectedActivityObjectId,
    projectInspectorOpen,
    useCaseSettingsOpen,
    classSettingsOpen,
    activitySettingsOpen,
    c4SelectedKey,
    c4SettingsOpen,
    stateSelectedKey,
    stateSettingsOpen,
  } = open;
  useEffect(() => {
    if (
      !selectedTaskId &&
      selectedDependencyIndex === undefined &&
      selectedDividerIndex === undefined &&
      selectedVerticalSeparatorIndex === undefined &&
      !selectedSequenceParticipantId &&
      !selectedSequenceMessageId &&
      !selectedSequenceStructureId &&
      !selectedUseCaseObjectId &&
      !selectedClassObjectId &&
      !selectedActivityObjectId &&
      !projectInspectorOpen &&
      !useCaseSettingsOpen &&
      !classSettingsOpen &&
      !activitySettingsOpen &&
      !c4SelectedKey &&
      !c4SettingsOpen &&
      !stateSelectedKey &&
      !stateSettingsOpen
    )
      return;
    // An inspector opened by a click (a palette command, a toolbar button) registers this listener while that
    // same click is still bubbling; it would reach document and close the inspector it just opened.
    const registeredAt = performance.now();
    const dismissInspector = (event: MouseEvent) => {
      if (event.timeStamp < registeredAt) return;
      if (event.defaultPrevented) return;
      const target = event.target;
      if (target instanceof Element && target.closest(".task-inspector")) return;
      if (event.composedPath().some((item) => item instanceof Element && item.matches(".task-inspector"))) return;
      // View-only controls (fit, zoom) adjust the view around the selection and must not dismiss its inspector.
      if (target instanceof Element && target.closest(INSPECTOR_TRIGGER)) return;
      if (event.composedPath().some((item) => item instanceof Element && item.matches(INSPECTOR_TRIGGER))) return;
      dismissAllInspectors();
    };
    document.addEventListener("click", dismissInspector);
    return () => document.removeEventListener("click", dismissInspector);
  }, [
    projectInspectorOpen,
    useCaseSettingsOpen,
    selectedDependencyIndex,
    selectedDividerIndex,
    selectedSequenceMessageId,
    selectedSequenceParticipantId,
    selectedSequenceStructureId,
    selectedUseCaseObjectId,
    selectedClassObjectId,
    selectedActivityObjectId,
    classSettingsOpen,
    activitySettingsOpen,
    dismissAllInspectors,
    selectedTaskId,
    selectedVerticalSeparatorIndex,
    c4SelectedKey,
    c4SettingsOpen,
    stateSelectedKey,
    stateSettingsOpen,
  ]);

  return dismissAllInspectors;
}
