// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseGantt } from "@plantuml-studio/diagram-gantt";
import { GanttSideInspectors, type GanttSideInspectorsProps } from "./GanttSideInspectors";

/* eslint-disable @typescript-eslint/no-explicit-any */
const captured = vi.hoisted(() => ({
  inspectors: undefined as any,
  workload: undefined as any,
  reports: undefined as any,
}));
vi.mock("../features/gantt/GanttInspectors", () => ({
  GanttInspectors: (props: unknown) => {
    captured.inspectors = props;
    return <div data-testid="inspectors" />;
  },
}));
vi.mock("../ResourceWorkloadPanel", () => ({
  ResourceWorkloadPanel: (props: unknown) => {
    captured.workload = props;
    return <div data-testid="workload" />;
  },
}));
vi.mock("../features/reports/ReportsDialog", () => ({
  ReportsDialog: (props: unknown) => {
    captured.reports = props;
    return <div data-testid="reports" />;
  },
}));

const GANTT = `@startgantt
title Plan
[Build] as [build] lasts 2 days
[Test] lasts 3 days
[Build] -> [Test]
[Test] is colored in Lavender/LightBlue
[Launch] happens at [Test]'s end
@endgantt`;
const WBS = `@startwbs
*(root) Root
**(a) Build
***(b) Alpha
@endwbs`;

function fakeGantt(selectedId?: string, extra: Record<string, unknown> = {}) {
  const parsed = parseGantt(GANTT);
  const selectedTask = selectedId ? parsed.document.tasks.find((t) => t.id === selectedId) : undefined;
  const fn = () => vi.fn();
  return {
    pending: { setDeleteTaskId: fn() },
    selection: {
      setSelectedTaskId: fn(),
      setSelectedDependencyIndex: fn(),
      setSelectedDividerIndex: fn(),
      setSelectedVerticalSeparatorIndex: fn(),
    },
    controller: {
      focusNoteTaskId: selectedId,
      legendInspectorOpen: false,
      legendFocusColor: undefined,
      setResourceFilter: fn(),
    },
    model: {
      selectedTask,
      multipleTasksSelected: false,
      selectedTaskDependency: undefined,
      selectedPredecessorId: undefined,
      selectedDependency: undefined,
      selectedResourceConflicts: [],
    },
    actions: {
      selectTask: fn(),
      deleteSelectedTask: fn(),
      applyDividerInspector: fn(),
      deleteSelectedDivider: fn(),
      deleteDependency: fn(),
      applyDependencyInspector: fn(),
      applyVerticalSeparatorInspector: fn(),
      deleteSelectedVerticalSeparator: fn(),
      applyGanttTaskInspector: fn(),
      applyGanttMilestoneInspector: fn(),
    },
    ...extra,
  } as any;
}

function build(selectedId?: string, overrides: Record<string, unknown> = {}) {
  const gantt = fakeGantt(selectedId);
  const activeDocument: Record<string, unknown> = { id: "doc", wbsGanttLinks: [], dirty: false, reportingHistory: [] };
  const props = {
    gantt,
    activeDocument,
    applyLegendInspector: vi.fn(),
    baselineVersion: undefined,
    closeLegendInspector: vi.fn(),
    commitGeneratedSource: vi.fn((..._args: unknown[]) => true),
    ganttCalendar: {},
    jiraTaskStatuses: new Map(),
    legendEntries: [],
    linkedWbs: { id: "wbs", source: WBS },
    openLinkedWbsNode: vi.fn(),
    parseResult: parseGantt(GANTT),
    prepareUtilityPanel: vi.fn(() => true),
    renameCapacity: vi.fn(),
    reportCoordinator: false,
    reportResource: undefined,
    reportsOpen: false,
    reportsSuspended: false,
    resolvedTaskDates: new Map([["build", { start: "2025-01-01", end: "2025-01-02" }]]),
    resourceCapacities: {},
    resourceNames: ["Ada"],
    resourcePanelOpen: false,
    restorePreviousFocus: vi.fn(),
    selectedDivider: undefined,
    selectedVerticalSeparator: undefined,
    setInteractionMessage: vi.fn(),
    setProblemsOpen: vi.fn(),
    setReportCoordinator: vi.fn(),
    setReportResource: vi.fn(),
    setReportsOpen: vi.fn(),
    setReportsSuspended: vi.fn(),
    setResourcePanelOpen: vi.fn(),
    tabs: {
      activeId: "doc",
      updateDocumentFormat: vi.fn(),
      getDocument: vi.fn((..._args: unknown[]): Record<string, unknown> | undefined => activeDocument),
    },
    taskTableInspector: false,
    taskViewActive: false,
    updateLinkedSource: vi.fn(),
    updateResourceCapacities: vi.fn(),
    workspace: { source: GANTT, fileName: "plan.puml" },
    ...overrides,
  };
  return props as unknown as GanttSideInspectorsProps & typeof props;
}

beforeEach(() => {
  captured.inspectors = captured.workload = captured.reports = undefined;
});
afterEach(cleanup);

describe("GanttSideInspectors task inspector wiring", () => {
  it("shows no task while several are selected or the task table is the editor", () => {
    const p = build("build");
    const { rerender } = render(<GanttSideInspectors {...p} />);
    expect(captured.inspectors.selectedTask?.id).toBe("build");
    expect(captured.inspectors.effectiveStart).toBe("2025-01-01");
    expect(captured.inspectors.effectiveEnd).toBe("2025-01-02");
    expect(captured.inspectors.dependencyRelation).toBe("start-after-end");
    rerender(<GanttSideInspectors {...p} taskViewActive />);
    expect(captured.inspectors.selectedTask).toBeUndefined();
    rerender(<GanttSideInspectors {...p} taskViewActive taskTableInspector />);
    expect(captured.inspectors.selectedTask?.id).toBe("build");
    p.gantt.model.multipleTasksSelected = true;
    rerender(<GanttSideInspectors {...p} taskViewActive={false} gantt={{ ...p.gantt, model: { ...p.gantt.model } }} />);
    expect(captured.inspectors.selectedTask).toBeUndefined();
  });

  it("derives the WBS link status, label and the free WBS targets", () => {
    const p = build("build", {
      activeDocument: { id: "doc", wbsGanttLinks: [{ ganttAlias: "build", wbsAlias: "a" }] },
    });
    render(<GanttSideInspectors {...p} />);
    expect(captured.inspectors.linkedWbsAlias).toBe("a");
    expect(captured.inspectors.wbsLinkStatus).toMatch(/^Linked to /);
    expect(captured.inspectors.linkedWbsLabel).toBeTruthy();
    // The node linked to this very task stays selectable; Root and Alpha are free too.
    expect(captured.inspectors.wbsTargets.map((t: { key: string }) => t.key)).toEqual(["root", "a", "b"]);
  });

  it("reports an unlinked task, a missing WBS node, and no targets without a linked WBS", () => {
    const unlinked = build("build");
    const { rerender } = render(<GanttSideInspectors {...unlinked} />);
    expect(captured.inspectors.wbsLinkStatus).toBe("Unlinked from WBS.");
    expect(captured.inspectors.linkedWbsLabel).toBeUndefined();
    const missing = build("build", {
      activeDocument: { id: "doc", wbsGanttLinks: [{ ganttAlias: "build", wbsAlias: "gone" }] },
    });
    rerender(<GanttSideInspectors {...missing} />);
    expect(captured.inspectors.wbsLinkStatus).toBe("Missing WBS node (gone).");
    rerender(<GanttSideInspectors {...build("build", { linkedWbs: undefined })} />);
    expect(captured.inspectors.wbsLinkStatus).toBeUndefined();
    expect(captured.inspectors.wbsTargets).toEqual([]);
  });

  it("links a task without an alias by writing one into the source and recording the link", () => {
    const p = build("test");
    render(<GanttSideInspectors {...p} />);
    captured.inspectors.onLinkWbsNode("a");
    expect(p.updateLinkedSource).toHaveBeenCalledTimes(1);
    const [doc, next, kind, description] = p.updateLinkedSource.mock.calls[0]!;
    expect(doc).toEqual({ id: "doc", source: GANTT });
    expect(next).toMatch(/\[Test\] as \[wbs_link_\w+\] lasts 3 days/);
    expect([kind, description]).toEqual(["gantt", "Link task to WBS"]);
    expect(p.tabs.updateDocumentFormat).toHaveBeenCalledWith("doc", {
      wbsGanttLinks: [{ wbsAlias: "a", ganttAlias: expect.stringMatching(/^wbs_link_/) }],
    });
    expect(p.setInteractionMessage).toHaveBeenCalledWith("Linked Test to WBS node a");
  });

  it("links an aliased task without rewriting the source and replaces its earlier link", () => {
    const p = build("build", {
      activeDocument: { id: "doc", wbsGanttLinks: [{ ganttAlias: "build", wbsAlias: "old" }] },
    });
    render(<GanttSideInspectors {...p} />);
    captured.inspectors.onLinkWbsNode("a");
    expect(p.updateLinkedSource).not.toHaveBeenCalled();
    expect(p.tabs.updateDocumentFormat).toHaveBeenCalledWith("doc", {
      wbsGanttLinks: [{ wbsAlias: "a", ganttAlias: "build" }],
    });
  });

  it("refuses to link a WBS node that another task already uses, and ignores empty requests", () => {
    const p = build("build", {
      activeDocument: { id: "doc", wbsGanttLinks: [{ ganttAlias: "other", wbsAlias: "a" }] },
    });
    render(<GanttSideInspectors {...p} />);
    captured.inspectors.onLinkWbsNode("a");
    expect(p.setInteractionMessage).toHaveBeenCalledWith("That WBS node is already linked to another Gantt task");
    expect(p.tabs.updateDocumentFormat).not.toHaveBeenCalled();
    captured.inspectors.onLinkWbsNode("");
    expect(p.tabs.updateDocumentFormat).not.toHaveBeenCalled();
  });

  it("opens the linked WBS node of the selected task", () => {
    const p = build("build");
    render(<GanttSideInspectors {...p} />);
    captured.inspectors.onOpenLinkedWbs();
    expect(p.openLinkedWbsNode).toHaveBeenCalledWith("build");
  });

  it("derives a milestone's anchor from its source", () => {
    const p = build("launch");
    render(<GanttSideInspectors {...p} />);
    expect(captured.inspectors.relativeMilestoneAnchor).toBe("end");
    const start = build("launch", {
      workspace: { source: GANTT.replace("[Test]'s end", "[Test]'s start"), fileName: "p" },
    });
    start.parseResult = parseGantt(start.workspace.source);
    start.gantt = fakeGantt();
    start.gantt.model.selectedTask = start.parseResult.document.tasks.find((t) => t.id === "launch");
    render(<GanttSideInspectors {...start} />);
    expect(captured.inspectors.relativeMilestoneAnchor).toBe("start");
  });

  it("applies a task edit and renames the linked WBS node when the label changed", () => {
    const p = build("build", {
      activeDocument: { id: "doc", wbsGanttLinks: [{ ganttAlias: "build", wbsAlias: "a" }] },
    });
    render(<GanttSideInspectors {...p} />);
    const value = { label: "↳ Construct" };
    captured.inspectors.onTaskApply(value);
    expect(p.gantt.actions.applyGanttTaskInspector).toHaveBeenCalledWith(value);
    expect(p.updateLinkedSource).toHaveBeenCalledTimes(1);
    const [target, next, kind, description] = p.updateLinkedSource.mock.calls[0]!;
    expect(target).toBe(p.linkedWbs);
    expect(next).toContain("Construct");
    expect(next).not.toContain("↳");
    expect([kind, description]).toEqual(["wbs", "Rename node from linked Gantt"]);
  });

  it("does not touch the WBS when the label is unchanged, unlinked, or the node is gone", () => {
    const linked = { id: "doc", wbsGanttLinks: [{ ganttAlias: "build", wbsAlias: "a" }] };
    const same = build("build", { activeDocument: linked });
    const { rerender } = render(<GanttSideInspectors {...same} />);
    captured.inspectors.onTaskApply({ label: "Build" });
    expect(same.updateLinkedSource).not.toHaveBeenCalled();
    const unlinked = build("build");
    rerender(<GanttSideInspectors {...unlinked} />);
    captured.inspectors.onTaskApply({ label: "Other" });
    const gone = build("build", {
      activeDocument: { id: "doc", wbsGanttLinks: [{ ganttAlias: "build", wbsAlias: "zzz" }] },
    });
    rerender(<GanttSideInspectors {...gone} />);
    captured.inspectors.onTaskApply({ label: "Other" });
    expect(unlinked.updateLinkedSource).not.toHaveBeenCalled();
    expect(gone.updateLinkedSource).not.toHaveBeenCalled();
    expect(gone.gantt.actions.applyGanttTaskInspector).toHaveBeenCalled();
  });

  it("asks before deleting a task that is linked to the WBS, and deletes plain tasks directly", () => {
    const linked = build("build", {
      activeDocument: { id: "doc", wbsGanttLinks: [{ ganttAlias: "build", wbsAlias: "a" }] },
    });
    const { rerender } = render(<GanttSideInspectors {...linked} />);
    captured.inspectors.onTaskDelete();
    expect(linked.gantt.pending.setDeleteTaskId).toHaveBeenCalledWith("build");
    expect(linked.gantt.actions.deleteSelectedTask).not.toHaveBeenCalled();
    const plain = build("build");
    rerender(<GanttSideInspectors {...plain} />);
    captured.inspectors.onTaskDelete();
    expect(plain.gantt.actions.deleteSelectedTask).toHaveBeenCalled();
  });

  it("passes the other inspector actions straight through and closes them cleanly", () => {
    const p = build("build");
    render(<GanttSideInspectors {...p} />);
    const i = captured.inspectors;
    i.onDependencyApply();
    i.onDependencyDelete();
    i.onDividerApply();
    i.onDividerDelete();
    i.onVerticalSeparatorApply();
    i.onVerticalSeparatorDelete();
    i.onMilestoneApply();
    const a = p.gantt.actions;
    for (const name of [
      "applyDependencyInspector",
      "deleteDependency",
      "applyDividerInspector",
      "deleteSelectedDivider",
      "applyVerticalSeparatorInspector",
      "deleteSelectedVerticalSeparator",
      "applyGanttMilestoneInspector",
    ])
      expect(a[name], name).toHaveBeenCalledTimes(1);
    i.onLegendApply([{ color: "red", label: "x" }]);
    expect(p.applyLegendInspector).toHaveBeenCalledWith([{ color: "red", label: "x" }]);
    i.onCloseTask();
    expect(p.gantt.selection.setSelectedTaskId).toHaveBeenCalledWith(undefined);
    expect(p.restorePreviousFocus).toHaveBeenCalled();
    i.onCloseDependency();
    i.onCloseDivider();
    i.onCloseVerticalSeparator();
    expect(p.gantt.selection.setSelectedDependencyIndex).toHaveBeenCalledWith(undefined);
    expect(p.gantt.selection.setSelectedDividerIndex).toHaveBeenCalledWith(undefined);
    expect(p.gantt.selection.setSelectedVerticalSeparatorIndex).toHaveBeenCalledWith(undefined);
    i.onCloseLegend();
    expect(p.closeLegendInspector).toHaveBeenCalled();
  });
});

describe("GanttSideInspectors reports dialog", () => {
  it("is absent until opened, then shows the title and baseline", async () => {
    const p = build("build");
    const { rerender } = render(<GanttSideInspectors {...p} />);
    expect(screen.queryByTestId("reports")).toBeNull();
    rerender(
      <GanttSideInspectors
        {...p}
        reportsOpen
        baselineVersion={{ label: "Kickoff", createdAt: "2025-01-01" } as never}
        reportResource="Ada"
        reportCoordinator
      />,
    );
    await screen.findByTestId("reports");
    expect(captured.reports).toMatchObject({
      diagramName: "Plan",
      documentName: "plan.puml",
      sourceIdentity: "doc",
      resource: "Ada",
      coordinator: true,
      baselineName: "Kickoff · 2025-01-01",
    });
  });

  it("falls back to the file name and an unnamed baseline", async () => {
    const p = build(undefined, { workspace: { source: "@startgantt\n@endgantt", fileName: "f.puml" } });
    render(<GanttSideInspectors {...p} reportsOpen baselineVersion={{ createdAt: "2025-02-02" } as never} />);
    await screen.findByTestId("reports");
    expect(captured.reports.diagramName).toBe("f.puml");
    expect(captured.reports.baselineName).toBe("Baseline · 2025-02-02");
  });

  it("records progress on the active document and handles a missing document", async () => {
    const p = build("build", {
      activeDocument: { id: "doc", wbsGanttLinks: [], reportingHistory: [{ id: "old" }] },
    });
    render(<GanttSideInspectors {...p} reportsOpen />);
    await screen.findByTestId("reports");
    p.tabs.getDocument.mockReturnValueOnce({ id: "doc", reportingHistory: [{ id: "old" }] });
    captured.reports.onRecordProgress({ id: "new" });
    expect(p.tabs.updateDocumentFormat).toHaveBeenCalledWith("doc", {
      reportingHistory: [{ id: "old" }, { id: "new" }],
      dirty: true,
    });
    p.tabs.getDocument.mockReturnValueOnce(undefined);
    captured.reports.onRecordProgress({ id: "x" });
    expect(p.tabs.updateDocumentFormat).toHaveBeenCalledTimes(1);
    p.tabs.getDocument.mockReturnValueOnce({ id: "doc" });
    captured.reports.onRecordProgress({ id: "first" });
    expect(p.tabs.updateDocumentFormat).toHaveBeenLastCalledWith("doc", {
      reportingHistory: [{ id: "first" }],
      dirty: true,
    });
  });

  it("opens the issues panel and suspends reports, unless the panel cannot be prepared", async () => {
    const p = build("build");
    render(<GanttSideInspectors {...p} reportsOpen />);
    await screen.findByTestId("reports");
    captured.reports.onOpenIssues();
    expect(p.setProblemsOpen).toHaveBeenCalledWith(true);
    expect(p.setReportsSuspended).toHaveBeenCalledWith(true);
    p.prepareUtilityPanel.mockReturnValue(false);
    p.setProblemsOpen.mockClear();
    captured.reports.onOpenIssues();
    expect(p.setProblemsOpen).not.toHaveBeenCalled();
    captured.reports.onClose();
    expect(p.setReportsOpen).toHaveBeenCalledWith(false);
  });
});

describe("GanttSideInspectors resource panel", () => {
  it("is absent until opened", () => {
    render(<GanttSideInspectors {...build()} />);
    expect(screen.queryByTestId("workload")).toBeNull();
  });

  it("opens a report for a resource, optionally as coordinator", () => {
    const p = build("build", { resourcePanelOpen: true });
    render(<GanttSideInspectors {...p} />);
    captured.workload.onReport("Ada");
    expect(p.setReportResource).toHaveBeenLastCalledWith("Ada");
    expect(p.setReportCoordinator).toHaveBeenLastCalledWith(false);
    expect(p.setReportsSuspended).toHaveBeenLastCalledWith(false);
    expect(p.setReportsOpen).toHaveBeenLastCalledWith(true);
    captured.workload.onReport("Bo", true);
    expect(p.setReportCoordinator).toHaveBeenLastCalledWith(true);
  });

  it("clamps capacities to at least 1 and defaults non-finite values to 100", () => {
    const p = build("build", { resourcePanelOpen: true });
    render(<GanttSideInspectors {...p} />);
    const apply = (capacity: number) => {
      p.updateResourceCapacities.mockClear();
      captured.workload.onCapacityChange("Ada", capacity);
      const updater = p.updateResourceCapacities.mock.calls[0]![0] as (
        c: Record<string, number>,
      ) => Record<string, number>;
      return updater({ Bo: 50 });
    };
    expect(apply(0)).toEqual({ Bo: 50, Ada: 1 });
    expect(apply(75)).toEqual({ Bo: 50, Ada: 75 });
    expect(apply(Number.NaN)).toEqual({ Bo: 50, Ada: 100 });
  });

  it("renames a person across the source and capacity table", () => {
    const source = "@startgantt\n[A] on {Ada} starts 2025-01-06\n[A] lasts 1 day\n@endgantt";
    const p = build(undefined, {
      resourcePanelOpen: true,
      workspace: { source, fileName: "p" },
      parseResult: parseGantt(source),
    });
    render(<GanttSideInspectors {...p} />);
    captured.workload.onRename("Ada", "Eve");
    expect(p.commitGeneratedSource).toHaveBeenCalledTimes(1);
    const [next, description] = p.commitGeneratedSource.mock.calls[0]!;
    expect(next).toContain("{Eve}");
    expect(next).not.toContain("{Ada}");
    expect(description).toBe("Rename Ada");
    expect(p.renameCapacity).toHaveBeenCalledWith("Ada", "Eve");
    const filter = p.gantt.controller.setResourceFilter.mock.calls[0]![0] as (c: string) => string;
    expect(filter("Ada")).toBe("Eve");
    expect(filter("Bo")).toBe("Bo");
    expect(p.setInteractionMessage).toHaveBeenCalledWith("Renamed Ada to Eve");
  });

  it("explains why a rename is unavailable and stops when the edit is refused", () => {
    const p = build(undefined, { resourcePanelOpen: true });
    render(<GanttSideInspectors {...p} />);
    captured.workload.onRename("Ada", "");
    expect(p.setInteractionMessage).toHaveBeenCalledWith("Person name is required");
    expect(p.commitGeneratedSource).not.toHaveBeenCalled();
    const source = "@startgantt\n[A] on {Ada} starts 2025-01-06\n[A] lasts 1 day\n@endgantt";
    const refused = build(undefined, {
      resourcePanelOpen: true,
      commitGeneratedSource: vi.fn((..._args: unknown[]) => false),
      workspace: { source, fileName: "p" },
      parseResult: parseGantt(source),
    });
    cleanup();
    render(<GanttSideInspectors {...refused} />);
    captured.workload.onRename("Ada", "Eve");
    expect(refused.renameCapacity).not.toHaveBeenCalled();
    expect(refused.setInteractionMessage).not.toHaveBeenCalled();
  });

  it("filters, selects a task (closing the panel) and closes", () => {
    const p = build("build", { resourcePanelOpen: true });
    render(<GanttSideInspectors {...p} />);
    captured.workload.onFilter("Ada");
    expect(p.gantt.controller.setResourceFilter).toHaveBeenCalledWith("Ada");
    act(() => captured.workload.onTaskSelect("build"));
    expect(p.setResourcePanelOpen).toHaveBeenCalledWith(false);
    expect(p.gantt.actions.selectTask).toHaveBeenCalledWith("build");
    captured.workload.onClose();
    expect(p.setResourcePanelOpen).toHaveBeenCalledTimes(2);
  });
});
