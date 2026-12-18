import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import type { GanttDocument } from "@plantuml-studio/diagram-gantt";
import { removeLegend, synchronizeLegend } from "../../legend";
import { parseProjectSettings } from "../../project-settings";
import { buildResourceOverAllocations } from "../../ResourceWorkloadPanel";
import { findResourceConflicts } from "./gantt-resource-conflicts";

type OverAllocationInputs = Parameters<typeof buildResourceOverAllocations>;

export interface GanttWorkspaceModelInputs<W extends { source: string }> {
  workspace: { source: string; diagramKind: string };
  parseResult: { document: Pick<GanttDocument, "tasks" | "symbols" | "dependencies"> };
  activeId: string;
  selectedTaskId: string | undefined;
  selectedDependencyIndex: number | undefined;
  resourceCapacities: OverAllocationInputs[1];
  resolvedTaskDates: OverAllocationInputs[2];
  ganttCalendar: OverAllocationInputs[3];
  /** Viewers of a shared session never rewrite the legend. */
  legendReadOnly: boolean;
  activeHistory: { amendLast(from: string, to: string): boolean };
  refreshHistoryControls(): void;
  setWorkspace: Dispatch<SetStateAction<W>>;
}

/**
 * The Gantt selection (primary task, Shift or Ctrl/Cmd-click extras, selected dependency) and the values derived
 * from it, the capacities and the parse, plus the debounced legend synchronisation. Built on the active document
 * model's parse; for other kinds everything is empty or undefined.
 */
export function useGanttWorkspaceModel<W extends { source: string }>({
  workspace,
  parseResult,
  activeId,
  selectedTaskId,
  selectedDependencyIndex,
  resourceCapacities,
  resolvedTaskDates,
  ganttCalendar,
  legendReadOnly,
  activeHistory,
  refreshHistoryControls,
  setWorkspace,
}: GanttWorkspaceModelInputs<W>) {
  const selectedTask = selectedTaskId ? parseResult.document.symbols.tasks.get(selectedTaskId) : undefined;
  // Tasks added to the selection with Shift or Ctrl/⌘-click, after the primary `selectedTaskId`.
  const [extraSelectedTaskIds, setExtraSelectedTaskIds] = useState<string[]>([]);
  const selectedTaskIds = useMemo(
    () =>
      selectedTaskId && workspace.diagramKind === "gantt"
        ? [
            selectedTaskId,
            ...extraSelectedTaskIds.filter((id) => id !== selectedTaskId && parseResult.document.symbols.tasks.has(id)),
          ]
        : [],
    [extraSelectedTaskIds, parseResult.document.symbols.tasks, selectedTaskId, workspace.diagramKind],
  );
  const multipleTasksSelected = selectedTaskIds.length > 1;
  useEffect(() => {
    if (!selectedTaskId) setExtraSelectedTaskIds([]);
  }, [selectedTaskId]);
  useEffect(() => setExtraSelectedTaskIds([]), [activeId]);
  const selectedTaskDependency = selectedTask
    ? parseResult.document.dependencies.find((item) => item.successorTaskId === selectedTask.id)
    : undefined;
  const selectedPredecessorId = selectedTaskDependency?.predecessorTaskId ?? "";
  const selectedDependency =
    selectedDependencyIndex === undefined ? undefined : parseResult.document.dependencies[selectedDependencyIndex];
  const selectedResourceConflicts = useMemo(
    () => (selectedTask ? findResourceConflicts(selectedTask, parseResult.document.tasks) : []),
    [selectedTask, parseResult.document.tasks],
  );
  const resourceOverAllocations = useMemo(
    () =>
      buildResourceOverAllocations(parseResult.document.tasks, resourceCapacities, resolvedTaskDates, ganttCalendar),
    [ganttCalendar, parseResult.document.tasks, resourceCapacities, resolvedTaskDates],
  );
  useEffect(() => {
    if (workspace.diagramKind !== "gantt" || legendReadOnly) return;
    const timer = window.setTimeout(() => {
      const next = parseProjectSettings(workspace.source).showLegend
        ? synchronizeLegend(workspace.source, parseResult.document.tasks)
        : removeLegend(workspace.source);
      // Fold the legend into the edit that changed the colours, so undo and redo treat them as one step.
      // Sources that were only opened, or reached by undo, are left as they are.
      if (next === workspace.source || !activeHistory.amendLast(workspace.source, next)) return;
      setWorkspace((current) => ({ ...current, source: next, dirty: true }));
      refreshHistoryControls();
    }, 400);
    return () => window.clearTimeout(timer);
  }, [
    activeHistory,
    legendReadOnly,
    parseResult.document.tasks,
    refreshHistoryControls,
    setWorkspace,
    workspace.diagramKind,
    workspace.source,
  ]);

  return {
    selectedTask,
    extraSelectedTaskIds,
    setExtraSelectedTaskIds,
    selectedTaskIds,
    multipleTasksSelected,
    selectedTaskDependency,
    selectedPredecessorId,
    selectedDependency,
    selectedResourceConflicts,
    resourceOverAllocations,
  };
}

export type GanttWorkspaceModel = ReturnType<typeof useGanttWorkspaceModel>;
