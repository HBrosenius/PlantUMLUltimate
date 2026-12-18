// @vitest-environment jsdom
import { createRef } from "react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applicationGanttAdapter } from "../../diagram-adapters";
import { useDiagramSelection } from "../../use-diagram-selection";
import { useGanttController } from "./use-gantt-controller";
import { useGanttWorkspace } from "./use-gantt-workspace";
import { useGanttWorkspaceModel } from "./use-gantt-workspace-model";

const source = [
  "@startgantt",
  "[Design] lasts 3 days",
  "[Build] lasts 5 days",
  "[Test] lasts 2 days",
  "@endgantt",
].join("\n");
const parseResult = applicationGanttAdapter.parse(source);

const noCapacities = {};

function setup() {
  const commitGeneratedSource = vi.fn((_source: string, _description: string) => true);
  const closeDialog = vi.fn();
  const reportMessage = vi.fn();
  const setResourcePanelOpen = vi.fn();
  const setProjectInspectorOpen = vi.fn();
  const setSelectionRequest = vi.fn();
  const rememberSelectedTask = vi.fn();
  const hook = renderHook(() => {
    const controller = useGanttController("gantt");
    const selection = useDiagramSelection();
    const model = useGanttWorkspaceModel({
      workspace: { source, diagramKind: "gantt" },
      parseResult,
      activeId: "a",
      selectedTaskId: selection.selectedTaskId,
      selectedDependencyIndex: selection.selectedDependencyIndex,
      resourceCapacities: noCapacities,
      resolvedTaskDates: undefined,
      ganttCalendar: undefined,
      legendReadOnly: true,
      activeHistory: { amendLast: () => false },
      refreshHistoryControls: () => undefined,
      setWorkspace: () => undefined,
    });
    const gantt = useGanttWorkspace({
      source,
      diagramKind: "gantt",
      parseResult,
      controller,
      selection,
      model,
      resolvedTaskDates: new Map(),
      taskClipboard: createRef<string | undefined>() as never,
      commitGeneratedSource,
      commitLinkedGanttSchedule: commitGeneratedSource,
      closeDialog,
      rememberSelectedTask,
      mapProjectRename: async () => undefined,
      setResourcePanelOpen,
      setProjectInspectorOpen,
      setSelectionRequest,
      reportMessage,
    });
    return { controller, selection, model, gantt };
  });
  return {
    ...hook,
    commitGeneratedSource,
    closeDialog,
    reportMessage,
    setResourcePanelOpen,
    setSelectionRequest,
    rememberSelectedTask,
  };
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("useGanttWorkspace", () => {
  it("keeps the grouped value and its actions across a render with unchanged inputs", () => {
    const { result, rerender } = setup();
    const first = result.current.gantt;
    rerender();
    expect(result.current.gantt).toBe(first);
    expect(result.current.gantt.actions).toBe(first.actions);
  });

  it("groups the document with the single controller, selection and model instances it was given", () => {
    const { result } = setup();
    const { gantt, controller, selection, model } = result.current;
    expect(gantt.document).toBe(parseResult.document);
    // The grouped value keeps an earlier object while every member is unchanged, so compare members, not identity.
    expect(gantt.controller).toEqual(controller);
    expect(gantt.selection).toEqual(selection);
    expect(gantt.model).toEqual(model);
  });

  it("selects a task through the grouped actions and reports the source range", () => {
    const { result, setResourcePanelOpen, setSelectionRequest, rememberSelectedTask } = setup();
    act(() => result.current.gantt.actions.selectTask("build"));
    expect(result.current.selection.selectedTaskId).toBe("build");
    expect(result.current.gantt.model.selectedTask?.id).toBe("build");
    expect(setResourcePanelOpen).toHaveBeenCalledWith(false);
    expect(setSelectionRequest).toHaveBeenCalledTimes(1);
    expect(rememberSelectedTask).toHaveBeenCalledWith("build");
  });

  it("wires the delete action to the selected task", () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const { result, commitGeneratedSource } = setup();
    act(() => result.current.selection.setSelectedTaskId("test"));
    act(() => result.current.gantt.actions.deleteSelectedTask());
    expect(commitGeneratedSource).toHaveBeenCalledTimes(1);
    expect(vi.mocked(commitGeneratedSource).mock.calls[0]![0]).not.toContain("[Test]");
  });

  it("does not delete when the confirmation is declined", () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    const { result, commitGeneratedSource } = setup();
    act(() => result.current.selection.setSelectedTaskId("test"));
    act(() => result.current.gantt.actions.deleteSelectedTask());
    expect(commitGeneratedSource).not.toHaveBeenCalled();
  });

  it("closes the add-task dialog after adding a task", () => {
    const { result, closeDialog, commitGeneratedSource } = setup();
    act(() => result.current.gantt.actions.addTask({ label: "Extra", durationDays: 2 }));
    expect(commitGeneratedSource).toHaveBeenCalled();
    expect(closeDialog).toHaveBeenCalledWith("add-task");
  });

  it("keeps the pending linked-task delete confirmation", () => {
    const { result } = setup();
    expect(result.current.gantt.pending.deleteTaskId).toBeUndefined();
    act(() => result.current.gantt.pending.setDeleteTaskId("build"));
    expect(result.current.gantt.pending.deleteTaskId).toBe("build");
  });

  it("closes the date menu through the controller", () => {
    const { result } = setup();
    act(() => result.current.controller.setHighlightDate("2026-09-18"));
    act(() => result.current.gantt.actions.applyTimelineDateClosed("2026-09-18"));
    expect(result.current.controller.dateMenuFor).toBeUndefined();
  });
});
