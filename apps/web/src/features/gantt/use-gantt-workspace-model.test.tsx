// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applicationGanttAdapter } from "../../diagram-adapters";
import { buildResourceOverAllocations } from "../../ResourceWorkloadPanel";
import { findResourceConflicts } from "./gantt-resource-conflicts";
import { useGanttWorkspaceModel, type GanttWorkspaceModelInputs } from "./use-gantt-workspace-model";

const GANTT = [
  "@startgantt",
  "[Design] lasts 3 days",
  "[Build] lasts 5 days",
  "[Test] lasts 2 days",
  "[Build] starts at [Design]'s end",
  "[Design] is assigned to Ann",
  "[Build] is assigned to Ann",
  "@endgantt",
].join("\n");
const EMPTY = "@startgantt\n@endgantt";

type Workspace = { source: string; diagramKind: string };

function inputs(
  source: string,
  extra: Partial<GanttWorkspaceModelInputs<Workspace>> = {},
  diagramKind = "gantt",
): GanttWorkspaceModelInputs<Workspace> {
  const parseResult = applicationGanttAdapter.parse(diagramKind === "gantt" ? source : EMPTY);
  return {
    workspace: { source, diagramKind },
    parseResult,
    activeId: "a",
    selectedTaskId: undefined,
    selectedDependencyIndex: undefined,
    resourceCapacities: {},
    resolvedTaskDates: undefined,
    ganttCalendar: undefined,
    legendReadOnly: false,
    activeHistory: { amendLast: () => false },
    refreshHistoryControls: () => undefined,
    setWorkspace: () => undefined,
    ...extra,
  };
}

afterEach(() => vi.useRealTimers());

describe("useGanttWorkspaceModel", () => {
  it("maps the selection to the task, its ids, dependency and conflicts", () => {
    const base = inputs(GANTT);
    const { result } = renderHook((props) => useGanttWorkspaceModel(props), {
      initialProps: { ...base, selectedTaskId: "build", selectedDependencyIndex: 0 },
    });
    const model = result.current;
    expect(model.selectedTask?.id).toBe("build");
    expect(model.selectedTaskIds).toEqual(["build"]);
    expect(model.multipleTasksSelected).toBe(false);
    expect(model.selectedTaskDependency?.predecessorTaskId).toBe("design");
    expect(model.selectedPredecessorId).toBe("design");
    expect(model.selectedDependency).toBe(base.parseResult.document.dependencies[0]);
    expect(model.selectedResourceConflicts).toEqual(
      findResourceConflicts(model.selectedTask!, base.parseResult.document.tasks),
    );
  });

  it("adds extra tasks, drops unknown ids and clears them on tab change or deselection", () => {
    const base = inputs(GANTT, { selectedTaskId: "build" });
    const { result, rerender } = renderHook((props) => useGanttWorkspaceModel(props), { initialProps: base });
    act(() => result.current.setExtraSelectedTaskIds(["test", "build", "ghost"]));
    expect(result.current.selectedTaskIds).toEqual(["build", "test"]);
    expect(result.current.multipleTasksSelected).toBe(true);
    rerender({ ...base, activeId: "b" });
    expect(result.current.selectedTaskIds).toEqual(["build"]);
    act(() => result.current.setExtraSelectedTaskIds(["test"]));
    rerender({ ...base, activeId: "b", selectedTaskId: undefined });
    expect(result.current.selectedTaskIds).toEqual([]);
    expect(result.current.extraSelectedTaskIds).toEqual([]);
  });

  it("derives over-allocations like a direct computation", () => {
    const base = inputs(GANTT, { resourceCapacities: { Ann: 0.5 } as never });
    const { result } = renderHook((props) => useGanttWorkspaceModel(props), { initialProps: base });
    expect(result.current.resourceOverAllocations).toEqual(
      buildResourceOverAllocations(base.parseResult.document.tasks, base.resourceCapacities, undefined, undefined),
    );
  });

  it("keeps references stable when the inputs do not change", () => {
    const base = inputs(GANTT, { selectedTaskId: "build" });
    const { result, rerender } = renderHook((props) => useGanttWorkspaceModel(props), { initialProps: base });
    const first = result.current;
    rerender({ ...base });
    expect(result.current.selectedTaskIds).toBe(first.selectedTaskIds);
    expect(result.current.selectedResourceConflicts).toBe(first.selectedResourceConflicts);
    expect(result.current.resourceOverAllocations).toBe(first.resourceOverAllocations);
    expect(result.current.selectedTask).toBe(first.selectedTask);
  });

  it("gives empty values for a non-Gantt document", () => {
    const { result } = renderHook((props) => useGanttWorkspaceModel(props), {
      initialProps: inputs("@startuml\n@enduml", { selectedTaskId: undefined }, "sequence"),
    });
    const model = result.current;
    expect(model.selectedTask).toBeUndefined();
    expect(model.selectedTaskIds).toEqual([]);
    expect(model.selectedDependency).toBeUndefined();
    expect(model.selectedResourceConflicts).toEqual([]);
    expect(model.resourceOverAllocations).toEqual([]);
  });

  it("amends the legend after a pause, unless read-only", () => {
    vi.useFakeTimers();
    const source = GANTT.replace("[Build] lasts 5 days", "[Build] lasts 5 days and is colored in Red").replace(
      "@endgantt",
      "legend\nNotes\nendlegend\n@endgantt",
    );
    const amend = vi.fn(() => true);
    const setWorkspace = vi.fn();
    const refresh = vi.fn();
    const base = inputs(source, { activeHistory: { amendLast: amend }, setWorkspace, refreshHistoryControls: refresh });
    const readOnly = renderHook((props) => useGanttWorkspaceModel(props), {
      initialProps: { ...base, legendReadOnly: true },
    });
    act(() => void vi.advanceTimersByTime(500));
    expect(amend).not.toHaveBeenCalled();
    readOnly.unmount();
    renderHook((props) => useGanttWorkspaceModel(props), { initialProps: base });
    act(() => void vi.advanceTimersByTime(500));
    expect(amend).toHaveBeenCalledTimes(1);
    expect(setWorkspace).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
