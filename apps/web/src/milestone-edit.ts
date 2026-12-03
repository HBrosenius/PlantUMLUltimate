import {
  applySourceEdits,
  normalizeTaskId,
  parseGantt,
  renameTask,
  setNote,
  setTaskDeclaration,
} from "@plantuml-studio/diagram-gantt";
import type { MilestoneInspectorValue } from "./MilestoneInspector";

export type MilestoneEdit = { source: string; taskId: string } | { problem: string };

const scheduleStatement = (value: MilestoneInspectorValue) =>
  value.mode === "fixed" ? `happens ${value.date}` : `happens at [${value.referenceLabel}]'s ${value.referenceAnchor}`;

/**
 * Applies a milestone inspector edit to the source, writing only what differs from `previous` (the values the source
 * held before this edit). Parts that did not change are left exactly as they are, so an edit never adds default lines
 * or rewrites a note, colour or schedule statement the user did not touch.
 */
export function editMilestoneSource(
  source: string,
  taskId: string,
  value: MilestoneInspectorValue,
  previous: MilestoneInspectorValue,
): MilestoneEdit {
  if (value.mode === "fixed" && !value.date) return { problem: "Milestone date is required" };
  if (value.mode === "relative" && !value.referenceLabel) return { problem: "Choose a relative task or milestone" };
  let next = source;
  let currentId = taskId;
  const current = () => parseGantt(next).document.symbols.tasks.get(currentId);
  const original = current();
  if (!original) return { problem: "Milestone not found" };
  if (value.label !== previous.label) {
    const renamed = renameTask(next, parseGantt(next).document, original, value.label);
    if (renamed.unavailableReason) return { problem: renamed.unavailableReason };
    next = applySourceEdits(next, renamed.edits);
    currentId = original.alias ? original.id : normalizeTaskId(value.label);
  }
  if (scheduleStatement(value) !== scheduleStatement(previous)) {
    const task = current();
    if (!task) return { problem: "Milestone not found" };
    next = applySourceEdits(next, setTaskDeclaration(next, task, "milestone", scheduleStatement(value)).edits);
  }
  if (value.color.trim() !== previous.color.trim()) {
    const task = current();
    if (task) {
      const statement = value.color.trim() ? `is colored in ${value.color.trim()}` : undefined;
      next = applySourceEdits(next, setTaskDeclaration(next, task, "color", statement).edits);
    }
  }
  if (value.note.trim() !== previous.note.trim()) {
    const task = current();
    if (task) {
      const note = setNote(next, task.sourceRange, task.notes, value.note, value.notePosition);
      if (note.unavailableReason) return { problem: note.unavailableReason };
      next = applySourceEdits(next, note.edits);
    }
  }
  return { source: next, taskId: currentId };
}
