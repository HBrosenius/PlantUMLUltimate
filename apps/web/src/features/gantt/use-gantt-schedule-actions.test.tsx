// @vitest-environment jsdom

import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { parseGantt } from "@plantuml-studio/diagram-gantt";
import type { MilestoneInspectorValue } from "../../MilestoneInspector";
import type { TaskInspectorValue } from "../../TaskInspector";
import { useGanttScheduleActions } from "./use-gantt-schedule-actions";

const SOURCE = `@startgantt
Project starts 2026-10-05
[Design] starts 2026-10-05
[Design] lasts 3 days
[Build] starts 2026-10-08
[Build] lasts 5 days
[Test] lasts 2 days
[Test] starts at [Build]'s end
@endgantt`;

const DATED = `@startgantt
Project starts 2026-10-05
[Build] starts 2026-10-08
[Build] lasts 5 days
[Test] starts 2026-10-13
[Test] lasts 2 days
[Test] starts at [Build]'s end
@endgantt`;

const JIRA = `@startgantt
Project starts 2026-09-01
[Imported] as [jira_42875] on {Minna Wilkinson:100%} lasts 1 day
[jira_42875] links to [[https://acme.atlassian.net/browse/MES-1 MES-1]]
@endgantt`;

const DATES = new Map([
  ["design", { start: "2026-10-05", end: "2026-10-07" }],
  ["build", { start: "2026-10-08", end: "2026-10-12" }],
  ["test", { start: "2026-10-13", end: "2026-10-14" }],
]);

interface Overrides {
  source?: string;
  selectedTaskId?: string;
  scheduleMode?: "ask" | "cascade" | "single";
  commitOk?: boolean;
  dates?: ReadonlyMap<string, { start?: string; end?: string }>;
}

function setup(over: Overrides = {}) {
  const source = over.source ?? SOURCE;
  const fns = {
    commit: vi.fn((_source: string, _description: string) => over.commitOk ?? true),
    showSchedulePreview: vi.fn(),
    selectTask: vi.fn(),
    rememberSelectedTask: vi.fn(),
    mapProjectRename: vi.fn(() => Promise.resolve()),
    report: vi.fn(),
  };
  const { result } = renderHook(() =>
    useGanttScheduleActions({
      source,
      document: parseGantt(source).document,
      selectedTaskId: over.selectedTaskId,
      resolvedTaskDates: over.dates ?? DATES,
      scheduleMode: over.scheduleMode ?? "single",
      ...fns,
    }),
  );
  return { actions: result.current, ...fns, committed: () => fns.commit.mock.calls[0]![0] as string };
}

const baseValue = (over: Partial<TaskInspectorValue> = {}): TaskInspectorValue => ({
  label: "Design",
  startDate: "2026-10-05",
  endDate: "",
  duration: "3",
  durationUnit: "day",
  scheduleMode: "duration",
  completion: "",
  color: "",
  pauses: [],
  links: [],
  sameRowTaskId: "",
  predecessorId: "",
  dependencyRelation: "start-after-end",
  resources: [],
  note: "",
  notePosition: "bottom",
  ...over,
});

describe("useGanttScheduleActions: moving and resizing", () => {
  it("moves a task with no dependents in one commit", () => {
    const { actions, commit, committed } = setup();
    actions.moveTask("design", 2);
    expect(commit).toHaveBeenCalledWith(expect.any(String), "Move Design 2 days");
    expect(committed()).toContain("[Design] starts 2026-10-07");
  });

  it("ignores an unknown task", () => {
    const { actions, commit, report } = setup();
    actions.moveTask("ghost", 1);
    actions.resizeTask("ghost", 1);
    actions.reorderDiagramTask("ghost");
    expect(commit).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
  });

  it("moves dependents too when the mode is cascade", () => {
    const { actions, commit } = setup({ source: DATED, scheduleMode: "cascade" });
    actions.moveTask("build", 1);
    expect(commit).toHaveBeenCalledWith(expect.any(String), "Move Build with dependents");
    expect(commit.mock.calls[0]![0]).toContain("[Test] starts 2026-10-14");
  });

  it("moves only the task when the mode is single", () => {
    const { actions, commit, committed } = setup({ source: DATED, scheduleMode: "single" });
    actions.moveTask("build", 1);
    expect(commit).toHaveBeenCalledWith(expect.any(String), "Move Build");
    expect(committed()).toContain("[Build] starts 2026-10-09");
    expect(committed()).toContain("[Test] starts 2026-10-13");
  });

  it("asks first when there are dependents, offering both results and the date changes", () => {
    const { actions, commit, showSchedulePreview } = setup({ source: DATED, scheduleMode: "ask" });
    actions.moveTask("build", 1);
    expect(commit).not.toHaveBeenCalled();
    const preview = showSchedulePreview.mock.calls[0]![0];
    expect(preview).toMatchObject({ taskLabel: "Build", days: 1, action: "Move", conflicts: [] });
    expect(preview.singleSource).not.toBe(preview.cascadeSource);
    expect(preview.affected).toHaveLength(1);
    expect(preview.affected[0]).toEqual({ id: "test", label: "Test", oldDate: "2026-10-13", newDate: "2026-10-14" });
    expect(preview.cascadeSource).toContain("[Test] starts 2026-10-14");
  });

  it("moves a task that follows a predecessor by changing the dependency offset", () => {
    const { actions, committed } = setup();
    actions.moveTask("test", 2);
    expect(committed()).toContain("[Test] starts 2 days after [Build]'s end");
  });

  it("moves a task backwards by switching the dependency to before", () => {
    const { actions, committed } = setup();
    actions.moveTask("test", -1);
    expect(committed()).toContain("1 day before [Build]'s end");
  });

  it("resizes a task and reports its calendar days", () => {
    const { actions, commit, committed } = setup();
    actions.resizeTask("design", 1);
    expect(commit).toHaveBeenCalledWith(expect.any(String), "Resize Design 1 days");
    expect(committed()).toContain("[Design] lasts 4 days");
  });

  it("resizes using calendar days for the description", () => {
    const { actions, commit } = setup();
    actions.resizeTask("design", 1, 3);
    expect(commit).toHaveBeenCalledWith(expect.any(String), "Resize Design 3 days");
  });

  it("reports why a resize is unavailable", () => {
    const { actions, commit, report } = setup();
    actions.resizeTask("design", -3);
    expect(commit).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledWith(expect.any(String));
  });

  it("materializes dates when moving a Jira task", () => {
    const { actions, commit, committed } = setup({ source: JIRA });
    actions.moveTask("jira_42875", 2);
    expect(commit).toHaveBeenCalledWith(expect.any(String), "Move Imported 2 days");
    expect(committed()).toContain("[jira_42875] starts 2026-09-03");
  });

  it("materializes the due date when resizing a Jira task", () => {
    const { actions, committed, commit } = setup({ source: JIRA });
    actions.resizeTask("jira_42875", 3, 3);
    expect(commit).toHaveBeenCalledWith(expect.any(String), "Resize Imported 3 days");
    expect(committed()).toContain("[jira_42875] ends 2026-09-04");
  });

  it("reports a Jira task whose dates cannot be changed", () => {
    const noDates = JIRA.replace("Project starts 2026-09-01\n", "");
    const { actions, commit, report } = setup({ source: noDates });
    actions.moveTask("jira_42875", 2);
    actions.resizeTask("jira_42875", 2);
    expect(commit).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledTimes(2);
  });
});

describe("useGanttScheduleActions: reordering", () => {
  it("moves a task before another and says so", () => {
    const { actions, committed, report } = setup();
    actions.reorderDiagramTask("test", "design");
    expect(committed().indexOf("[Test] lasts")).toBeLessThan(committed().indexOf("[Design] starts"));
    expect(report).toHaveBeenCalledWith("Moved Test before Design");
  });

  it("moves a task to the end without a target", () => {
    const { actions, commit, report } = setup();
    actions.reorderDiagramTask("design");
    expect(commit).toHaveBeenCalledWith(expect.any(String), "Reorder Design");
    expect(report).toHaveBeenCalledWith("Moved Design to the end");
  });

  it("stays quiet when the commit is refused", () => {
    const { actions, report } = setup({ commitOk: false });
    actions.reorderDiagramTask("design");
    expect(report).not.toHaveBeenCalled();
  });
});

describe("useGanttScheduleActions: task inspector", () => {
  it("does nothing without a selected task", () => {
    const { actions, commit, report } = setup();
    actions.applyTaskInspector(baseValue());
    expect(commit).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
  });

  it("rejects a bad duration or completion before touching the source", () => {
    const { actions, commit, report } = setup({ selectedTaskId: "design" });
    actions.applyTaskInspector(baseValue({ duration: "0" }));
    actions.applyTaskInspector(baseValue({ duration: "1.5" }));
    actions.applyTaskInspector(baseValue({ completion: "101" }));
    actions.applyTaskInspector(baseValue({ completion: "-1" }));
    expect(report.mock.calls.map(([message]) => message)).toEqual([
      "Duration must be a positive whole number",
      "Duration must be a positive whole number",
      "Completion must be between 0 and 100",
      "Completion must be between 0 and 100",
    ]);
    expect(commit).not.toHaveBeenCalled();
  });

  it("ignores a selected task that no longer exists", () => {
    const { actions, commit } = setup({ selectedTaskId: "ghost" });
    actions.applyTaskInspector(baseValue());
    expect(commit).not.toHaveBeenCalled();
  });

  it("renames the task and keeps the selection on the new name", () => {
    const { actions, commit, committed, selectTask, rememberSelectedTask, report, mapProjectRename } = setup({
      selectedTaskId: "design",
    });
    actions.applyTaskInspector(baseValue({ label: "Architecture" }));
    expect(committed()).toContain("[Architecture] starts 2026-10-05");
    expect(committed()).not.toContain("[Design]");
    expect(commit).toHaveBeenCalledWith(expect.any(String), "Update Architecture");
    expect(selectTask).toHaveBeenLastCalledWith("architecture");
    expect(rememberSelectedTask).toHaveBeenLastCalledWith("architecture");
    expect(mapProjectRename).toHaveBeenCalledWith(
      "gantt-task",
      expect.any(Number),
      expect.objectContaining({ symbolKey: "Architecture" }),
      committed(),
    );
    expect(report).toHaveBeenCalledWith("Updated Architecture");
  });

  it("writes duration, completion and colour declarations", () => {
    const { actions, committed } = setup({ selectedTaskId: "design" });
    actions.applyTaskInspector(
      baseValue({ duration: "2", durationUnit: "week", completion: "40", color: " LightBlue " }),
    );
    const text = committed();
    expect(text).toContain("[Design] lasts 2 weeks");
    expect(text).toContain("[Design] is 40% completed");
    expect(text).toContain("[Design] is colored in LightBlue");
  });

  it("uses the singular unit for one", () => {
    const { actions, committed } = setup({ selectedTaskId: "design" });
    actions.applyTaskInspector(baseValue({ duration: "1", durationUnit: "month" }));
    expect(committed()).toContain("lasts 1 month");
    expect(committed()).not.toContain("1 months");
  });

  it("switches to an end date", () => {
    const { actions, committed } = setup({ selectedTaskId: "design" });
    actions.applyTaskInspector(baseValue({ scheduleMode: "end", endDate: "2026-10-09", duration: "" }));
    expect(committed()).toContain("[Design] ends 2026-10-09");
    expect(committed()).not.toContain("[Design] lasts");
  });

  it("changes the start date", () => {
    const { actions, committed } = setup({ selectedTaskId: "design" });
    actions.applyTaskInspector(baseValue({ startDate: "2026-10-06" }));
    expect(committed()).toContain("[Design] starts 2026-10-06");
  });

  it("adds, writes pauses, links, resources and a note in one commit", () => {
    const { actions, commit, committed } = setup({ selectedTaskId: "design" });
    actions.applyTaskInspector(
      baseValue({
        pauses: [
          { id: "1", value: " 2026-10-06 " },
          { id: "2", value: "  " },
        ],
        links: [
          { id: "1", url: " https://example.com/spec ", label: "Spec" },
          { id: "2", url: "", label: "dropped" },
        ],
        resources: [{ id: "1", name: " Ada ", allocation: "50" }],
        note: "Check with legal",
        notePosition: "right",
      }),
    );
    expect(commit).toHaveBeenCalledOnce();
    const text = committed();
    expect(text).toContain("[Design] pauses on 2026-10-06");
    expect(text).toContain("https://example.com/spec");
    expect(text).not.toContain("dropped");
    expect(text).toContain("{Ada:50%}");
    expect(text).toContain("Check with legal");
  });

  it("makes the task follow a predecessor, adding the dependency line", () => {
    const { actions, committed } = setup({ selectedTaskId: "design" });
    actions.applyTaskInspector(baseValue({ predecessorId: "test", dependencyRelation: "start-after-end" }));
    expect(committed()).toContain("[Design] starts at [Test]'s end");
  });

  it("makes the task end with a predecessor's start", () => {
    const { actions, committed } = setup({ selectedTaskId: "design" });
    actions.applyTaskInspector(baseValue({ predecessorId: "test", dependencyRelation: "end-after-start" }));
    expect(committed()).toContain("[Design] ends at [Test]'s start");
  });

  it("re-points an existing dependency at another predecessor", () => {
    const { actions, committed } = setup({ selectedTaskId: "test" });
    actions.applyTaskInspector(baseValue({ label: "Test", duration: "2", predecessorId: "design", startDate: "" }));
    expect(committed()).toContain("[Test] starts at [Design]'s end");
    expect(committed()).not.toContain("[Build]'s end");
  });

  it("drops the dependency when the predecessor is cleared", () => {
    const { actions, committed } = setup({ selectedTaskId: "test" });
    actions.applyTaskInspector(baseValue({ label: "Test", duration: "2", predecessorId: "", startDate: "2026-10-20" }));
    expect(committed()).not.toContain("[Build]'s end");
    expect(committed()).toContain("[Test] starts 2026-10-20");
  });

  it("places a task on the same row", () => {
    const { actions, committed } = setup({ selectedTaskId: "design" });
    actions.applyTaskInspector(baseValue({ sameRowTaskId: "test" }));
    expect(committed()).toContain("[Design] displays on same row as [Test]");
  });

  it("restores the selection and stays quiet when the commit is refused", () => {
    const { actions, selectTask, rememberSelectedTask, report } = setup({
      selectedTaskId: "design",
      commitOk: false,
    });
    actions.applyTaskInspector(baseValue({ label: "Architecture" }));
    expect(selectTask).toHaveBeenLastCalledWith("design");
    expect(rememberSelectedTask).toHaveBeenLastCalledWith("design");
    expect(report).not.toHaveBeenCalled();
  });

  it("reports a rename the source cannot take", () => {
    const { actions, commit, report } = setup({ selectedTaskId: "design" });
    actions.applyTaskInspector(baseValue({ label: "Build" }));
    expect(commit).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledWith(expect.any(String));
  });
});

describe("useGanttScheduleActions: milestone inspector", () => {
  const MILESTONES = `@startgantt
Project starts 2026-10-05
[Kickoff] happens 2026-10-05
@endgantt`;
  const previous: MilestoneInspectorValue = {
    label: "Kickoff",
    mode: "fixed",
    date: "2026-10-05",
    referenceLabel: "",
    referenceAnchor: "end",
    color: "",
    note: "",
    notePosition: "bottom",
  };

  it("does nothing without a selection", () => {
    const { actions, commit } = setup({ source: MILESTONES });
    actions.applyMilestoneInspector({ ...previous, date: "2026-10-09" }, previous);
    expect(commit).not.toHaveBeenCalled();
  });

  it("moves the milestone, selects it and reports", () => {
    const { actions, commit, committed, selectTask, report } = setup({ source: MILESTONES, selectedTaskId: "kickoff" });
    actions.applyMilestoneInspector({ ...previous, date: "2026-10-09" }, previous);
    expect(committed()).toContain("2026-10-09");
    expect(commit).toHaveBeenCalledWith(expect.any(String), "Update Kickoff");
    expect(selectTask).toHaveBeenCalledWith("kickoff");
    expect(report).toHaveBeenCalledWith("Updated milestone Kickoff");
  });

  it("reports a missing date and commits nothing", () => {
    const { actions, commit, report } = setup({ source: MILESTONES, selectedTaskId: "kickoff" });
    actions.applyMilestoneInspector({ ...previous, date: "" }, previous);
    expect(report).toHaveBeenCalledWith("Milestone date is required");
    expect(commit).not.toHaveBeenCalled();
  });

  it("commits nothing when the values did not change", () => {
    const { actions, commit, report } = setup({ source: MILESTONES, selectedTaskId: "kickoff" });
    actions.applyMilestoneInspector(previous, previous);
    expect(commit).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
  });

  it("does not select or report when the commit is refused", () => {
    const { actions, selectTask, report } = setup({ source: MILESTONES, selectedTaskId: "kickoff", commitOk: false });
    actions.applyMilestoneInspector({ ...previous, date: "2026-10-09" }, previous);
    expect(selectTask).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
  });
});
