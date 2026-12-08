import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { GanttDocument } from "@plantuml-studio/diagram-gantt";
import {
  copyTasksText,
  describeBulkResult,
  duplicateTasks,
  pasteTasksText,
  type BulkTaskResult,
} from "../../gantt-bulk-operations";

interface UseGanttTaskSelectionOptions {
  source: string;
  diagramKind: string;
  parseResult: { document: Pick<GanttDocument, "symbols"> };
  selectedTaskId: string | undefined;
  /** The primary task followed by the tasks added with Shift or Ctrl/⌘-click. */
  selectedTaskIds: readonly string[];
  taskClipboard: MutableRefObject<string | undefined>;
  setSelectedTaskId(taskId: string | undefined): void;
  setExtraSelectedTaskIds: Dispatch<SetStateAction<string[]>>;
  setResourcePanelOpen(open: boolean): void;
  setProjectInspectorOpen(open: boolean): void;
  setSelectedDividerIndex(index: number | undefined): void;
  setFocusNoteTaskId(taskId: string | undefined): void;
  setSelectionRequest(range: { from: number; to: number }): void;
  rememberSelectedTask(taskId: string): void;
  commitGeneratedSource(source: string, description: string): boolean;
  setInteractionMessage(message: string): void;
}

/** Selecting Gantt tasks, extending the selection, and the bulk copy, paste and duplicate actions. */
export function useGanttTaskSelection({
  source,
  diagramKind,
  parseResult,
  selectedTaskId,
  selectedTaskIds,
  taskClipboard,
  setSelectedTaskId,
  setExtraSelectedTaskIds,
  setResourcePanelOpen,
  setProjectInspectorOpen,
  setSelectedDividerIndex,
  setFocusNoteTaskId,
  setSelectionRequest,
  rememberSelectedTask,
  commitGeneratedSource,
  setInteractionMessage,
}: UseGanttTaskSelectionOptions) {
  const selectTask = (taskId: string) => {
    const task = parseResult.document.symbols.tasks.get(taskId);
    if (!task) return;
    setExtraSelectedTaskIds([]);
    setResourcePanelOpen(false);
    setProjectInspectorOpen(false);
    setSelectedTaskId(task.id);
    setSelectedDividerIndex(undefined);
    setFocusNoteTaskId(undefined);
    rememberSelectedTask(task.id);
    const declaration = task.declarations[0];
    setSelectionRequest(declaration ? { ...declaration.range } : { ...task.sourceRange });
  };

  /** Shift or Ctrl/⌘-click: adds a task to, or removes it from, the multi-task selection. */
  const toggleTaskSelection = (taskId: string) => {
    if (!parseResult.document.symbols.tasks.has(taskId)) return;
    if (!selectedTaskId) {
      selectTask(taskId);
      return;
    }
    if (taskId === selectedTaskId) {
      const [next, ...rest] = selectedTaskIds.slice(1);
      if (!next) return;
      selectTask(next);
      setExtraSelectedTaskIds(rest);
      return;
    }
    setExtraSelectedTaskIds((current) =>
      current.includes(taskId) ? current.filter((id) => id !== taskId) : [...current, taskId],
    );
  };
  const applyBulkTaskChange = (verb: string, result: BulkTaskResult, keepSelection = true) => {
    if (result.applied.length && !commitGeneratedSource(result.source, `${verb} ${result.applied.length} tasks`))
      return;
    if (!keepSelection) setSelectedTaskId(undefined);
    setInteractionMessage(describeBulkResult(verb, result));
  };
  const copySelectedTasks = () => {
    const text = copyTasksText(source, selectedTaskIds);
    if (!text) return;
    taskClipboard.current = text;
    void navigator.clipboard?.writeText(text).catch(() => undefined);
    setInteractionMessage(
      `Copied ${selectedTaskIds.length} task${selectedTaskIds.length === 1 ? "" : "s"} · paste with Ctrl/⌘+V in a Gantt chart`,
    );
  };
  const pasteCopiedTasks = () => {
    const text = taskClipboard.current;
    if (!text || diagramKind !== "gantt") return;
    const pasted = pasteTasksText(source, text);
    if (!pasted.taskIds.length || !commitGeneratedSource(pasted.source, `Paste ${pasted.taskIds.length} tasks`)) return;
    setSelectedTaskId(pasted.taskIds[0]);
    setExtraSelectedTaskIds(pasted.taskIds.slice(1));
    setInteractionMessage(`Pasted ${pasted.taskIds.length} task${pasted.taskIds.length === 1 ? "" : "s"}`);
  };
  const duplicateSelectedTasks = () => {
    const result = duplicateTasks(source, selectedTaskIds);
    if (!result.copies.length) {
      setInteractionMessage(describeBulkResult("Duplicated", result));
      return;
    }
    if (!commitGeneratedSource(result.source, `Duplicate ${result.copies.length} tasks`)) return;
    setSelectedTaskId(result.copies[0]);
    setExtraSelectedTaskIds(result.copies.slice(1));
    setInteractionMessage(describeBulkResult("Duplicated", result));
  };
  return {
    selectTask,
    toggleTaskSelection,
    applyBulkTaskChange,
    copySelectedTasks,
    pasteCopiedTasks,
    duplicateSelectedTasks,
  };
}
