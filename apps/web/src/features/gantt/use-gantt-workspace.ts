import { useCallback, useMemo, useState, type MutableRefObject } from "react";
import type { GanttController } from "./use-gantt-controller";
import { useGanttCalendarActions } from "./use-gantt-calendar-actions";
import { useGanttDependencyActions } from "./use-gantt-dependency-actions";
import { useGanttScheduleActions } from "./use-gantt-schedule-actions";
import { useGanttTaskActions } from "./use-gantt-task-actions";
import { useGanttTaskSelection } from "./use-gantt-task-selection";
import type { GanttWorkspaceModel } from "./use-gantt-workspace-model";
import type { DiagramSelection } from "../../use-diagram-selection";
import { useShallowStable, useStableActions } from "../../use-stable-value";

type TaskActionOptions = Parameters<typeof useGanttTaskActions>[0];
type ScheduleActionOptions = Parameters<typeof useGanttScheduleActions>[0];
type TaskSelectionOptions = Parameters<typeof useGanttTaskSelection>[0];

export interface GanttWorkspaceInputs {
  source: string;
  diagramKind: TaskSelectionOptions["diagramKind"];
  parseResult: TaskSelectionOptions["parseResult"] & { document: TaskActionOptions["document"] };
  /** The one controller instance `App` already created; the Gantt panel state must not be duplicated. */
  controller: GanttController;
  /** The one diagram-selection instance `App` already created. */
  selection: DiagramSelection;
  /** The selection-derived values `App` already computed; its state is shared with the prepare-panel paths. */
  model: GanttWorkspaceModel;
  resolvedTaskDates: ScheduleActionOptions["resolvedTaskDates"];
  taskClipboard: MutableRefObject<string | undefined>;
  commitGeneratedSource: TaskSelectionOptions["commitGeneratedSource"];
  commitLinkedGanttSchedule: TaskActionOptions["commitGeneratedSource"];
  closeDialog(id: "add-task" | "add-milestone" | "add-divider"): void;
  rememberSelectedTask: TaskSelectionOptions["rememberSelectedTask"];
  mapProjectRename: ScheduleActionOptions["mapProjectRename"];
  setResourcePanelOpen: TaskSelectionOptions["setResourcePanelOpen"];
  setProjectInspectorOpen: TaskSelectionOptions["setProjectInspectorOpen"];
  setSelectionRequest: TaskSelectionOptions["setSelectionRequest"];
  reportMessage: TaskSelectionOptions["setInteractionMessage"];
}

const confirmDelete = (message: string) => window.confirm(message);

/**
 * The Gantt workspace as one grouped value: the parsed document, the panel controller, the diagram selection, the
 * selection-derived model and every edit action wired to that selection. The WBS-Gantt link wiring stays in `App`
 * because it reads the WBS kind and the open tabs as well. The pending linked-task delete confirmation lives here too.
 */
export function useGanttWorkspace({
  source,
  diagramKind,
  parseResult,
  controller: liveController,
  selection: liveSelection,
  model: liveModel,
  resolvedTaskDates,
  taskClipboard,
  commitGeneratedSource,
  commitLinkedGanttSchedule,
  closeDialog,
  rememberSelectedTask,
  mapProjectRename,
  setResourcePanelOpen,
  setProjectInspectorOpen,
  setSelectionRequest,
  reportMessage,
}: GanttWorkspaceInputs) {
  const controller = useShallowStable(liveController);
  const selection = useShallowStable(liveSelection);
  const model = useShallowStable(liveModel);
  const [pendingDeleteTaskId, setPendingDeleteTaskId] = useState<string>();
  const taskSelection = useGanttTaskSelection({
    source,
    diagramKind,
    parseResult,
    selectedTaskId: selection.selectedTaskId,
    selectedTaskIds: model.selectedTaskIds,
    taskClipboard,
    setSelectedTaskId: selection.setSelectedTaskId,
    setExtraSelectedTaskIds: model.setExtraSelectedTaskIds,
    setResourcePanelOpen,
    setProjectInspectorOpen,
    setSelectedDividerIndex: selection.setSelectedDividerIndex,
    setFocusNoteTaskId: controller.setFocusNoteTaskId,
    setSelectionRequest,
    rememberSelectedTask,
    commitGeneratedSource: (nextSource, description) => commitGeneratedSource(nextSource, description),
    setInteractionMessage: reportMessage,
  });
  const closeGanttTaskDialog = useCallback((kind: "task" | "milestone") => closeDialog(`add-${kind}`), [closeDialog]);
  const confirmGanttTaskDelete = useCallback(confirmDelete, []);
  const taskActions = useGanttTaskActions({
    source,
    document: parseResult.document,
    selectedTask: model.selectedTask,
    diagramKind,
    commitGeneratedSource: commitLinkedGanttSchedule,
    closeDialog: closeGanttTaskDialog,
    selectTask: selection.setSelectedTaskId,
    selectDependency: selection.setSelectedDependencyIndex,
    reportMessage,
    confirmDelete: confirmGanttTaskDelete,
  });
  const closeGanttDividerDialog = useCallback(() => closeDialog("add-divider"), [closeDialog]);
  const dependencyActions = useGanttDependencyActions({
    source,
    document: parseResult.document,
    selectedDependency: model.selectedDependency,
    selectedDependencyIndex: selection.selectedDependencyIndex,
    selectedDividerIndex: selection.selectedDividerIndex,
    selectedVerticalSeparatorIndex: selection.selectedVerticalSeparatorIndex,
    commit: commitLinkedGanttSchedule,
    closeAddDivider: closeGanttDividerDialog,
    selectDependency: selection.setSelectedDependencyIndex,
    selectDivider: selection.setSelectedDividerIndex,
    selectVerticalSeparator: selection.setSelectedVerticalSeparatorIndex,
    report: reportMessage,
    confirmDelete: confirmGanttTaskDelete,
  });
  const { setDateMenuFor } = controller;
  const closeGanttDateMenu = useCallback(() => setDateMenuFor(undefined), [setDateMenuFor]);
  const calendarActions = useGanttCalendarActions({
    source,
    highlightDate: controller.highlightDate,
    commit: commitGeneratedSource,
    setHighlightDate: controller.setHighlightDate,
    closeDateMenu: closeGanttDateMenu,
    report: reportMessage,
  });
  const scheduleActions = useGanttScheduleActions({
    source,
    document: parseResult.document,
    selectedTaskId: selection.selectedTaskId,
    resolvedTaskDates,
    scheduleMode: controller.scheduleMode,
    commit: commitLinkedGanttSchedule,
    showSchedulePreview: controller.setSchedulePreview,
    selectTask: selection.setSelectedTaskId,
    rememberSelectedTask,
    mapProjectRename,
    report: reportMessage,
  });
  const {
    moveTask: moveGanttTask,
    resizeTask: resizeGanttTask,
    reorderDiagramTask: reorderGanttTask,
    applyTaskInspector: applyGanttTaskInspector,
    applyMilestoneInspector: applyGanttMilestoneInspector,
  } = scheduleActions;

  const actions = useStableActions({
    ...taskSelection,
    ...taskActions,
    ...dependencyActions,
    ...calendarActions,
    moveGanttTask,
    resizeGanttTask,
    reorderGanttTask,
    applyGanttTaskInspector,
    applyGanttMilestoneInspector,
  });
  const pending = useMemo(
    () => ({ deleteTaskId: pendingDeleteTaskId, setDeleteTaskId: setPendingDeleteTaskId }),
    [pendingDeleteTaskId],
  );
  const { document } = parseResult;
  return useMemo(
    () => ({ document, controller, selection, model, pending, actions }),
    [document, controller, selection, model, pending, actions],
  );
}

export type GanttWorkspace = ReturnType<typeof useGanttWorkspace>;
