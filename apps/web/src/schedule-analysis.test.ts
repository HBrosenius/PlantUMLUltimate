// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { parseGantt } from "@plantuml-studio/diagram-gantt";
import {
  baselineBarGeometry,
  decorateScheduleAnalysis,
  decorateScheduleAnalysisInDocument,
  extractRenderedTaskGeometry,
  analyzeCriticalPath,
  calculateTaskVariance,
  criticalPathTaskIds,
  timelineBaselineX,
} from "./schedule-analysis";
import { resolveTaskDates } from "./gantt-schedule";
import { calculateProgressForecast } from "./gantt-progress-forecast";
import { parseGanttCalendar } from "./gantt-calendar";

describe("schedule analysis", () => {
  it("finds the longest dependency chain", () => {
    const document = parseGantt(`@startgantt
[A] lasts 3 days
[B] lasts 5 days and starts at [A]'s end
[C] lasts 2 days and starts at [A]'s end
@endgantt`).document;
    expect([...criticalPathTaskIds(document.tasks, document.dependencies)].sort()).toEqual(["a", "b"]);
    const analysis = analyzeCriticalPath(document.tasks, document.dependencies);
    expect(analysis.orderedTaskIds).toEqual(["a", "b"]);
    expect(analysis.projectDuration).toBe(8);
    expect(analysis.slackByTask.get("c")).toBe(3);
  });

  it("accounts for start/start and end/end relationship constraints", () => {
    const document = parseGantt(`@startgantt
[A] lasts 8 days
[B] lasts 8 days and starts at [A]'s start
[C] lasts 3 days and ends at [B]'s end
@endgantt`).document;
    expect([...criticalPathTaskIds(document.tasks, document.dependencies)].sort()).toEqual(["a", "b", "c"]);
  });

  it("uses resolved calendar dates for explicitly dated critical paths", () => {
    const source = `@startgantt
Project starts 2026-08-10
saturday are closed
sunday are closed
[Unified Messaging Analytics Front End] starts 2026-08-13 and ends 2026-09-24
[Unified Messaging Analytics Front End Testing] starts at [Unified Messaging Analytics Front End]'s end
[Unified Messaging Analytics Front End Testing] lasts 21 days
[Unified UnMasked Messaging Download Report Testing] starts 2026-09-16 and ends 2026-09-30
[Unified End To End Testing] starts at [Unified UnMasked Messaging Download Report Testing]'s end
[Unified End To End Testing] lasts 11 days
@endgantt`;
    const document = parseGantt(source).document;
    const calendar = parseGanttCalendar(source);
    const resolved = resolveTaskDates(document.tasks, document.dependencies, "2026-08-10", calendar);
    const analysis = analyzeCriticalPath(document.tasks, document.dependencies, resolved, calendar);
    const analytics = document.tasks.filter((task) => task.label.startsWith("Unified Messaging Analytics Front End"));
    expect(resolved.get(analytics[1]!.id)?.end).toBe("2026-10-23");
    expect([...analysis.taskIds]).toEqual(analytics.map((task) => task.id));
  });

  it("resolves a task from the latest of multiple predecessor constraints", () => {
    const source = `@startgantt
Project starts 2026-09-01
saturday are closed
sunday are closed
[Back End] starts 2026-09-01 and ends 2026-09-02
[Back End Testing] starts at [Back End]'s end
[Back End Testing] lasts 15 days
[Front End] starts 2026-09-01 and ends 2026-09-15
[Front End Testing] starts at [Front End]'s end
[Front End Testing] lasts 15 days
[Front End Testing] starts at [Back End Testing]'s end
@endgantt`;
    const document = parseGantt(source).document;
    const resolved = resolveTaskDates(document.tasks, document.dependencies, "2026-09-01", parseGanttCalendar(source));
    const frontEndTesting = document.tasks.find((task) => task.label === "Front End Testing")!;
    expect(resolved.get(frontEndTesting.id)?.start).toBe("2026-09-24");
  });

  it("counts recurring pauses over the resolved calendar span rather than counting statements", () => {
    const source = `@startgantt
Project starts 2026-09-21
saturday are closed
sunday are closed
[A] lasts 10 days
[A] pauses on monday
[A] pauses on 2026-09-21
[B] starts at [A]'s end
[B] lasts 1 day
[C] starts 2026-09-21
[C] lasts 10 days
@endgantt`;
    const document = parseGantt(source).document;
    const calendar = parseGanttCalendar(source);
    const dates = resolveTaskDates(document.tasks, document.dependencies, document.projectStart?.value, calendar);
    expect(dates.get("a")?.end).toBe("2026-10-07");
    expect(dates.get("b")?.end).toBe("2026-10-08");
    const analysis = analyzeCriticalPath(document.tasks, document.dependencies, dates, calendar);
    expect(analysis.orderedTaskIds).toEqual(["a", "b"]);
    expect(analysis.projectDuration).toBe(18);
    expect(analysis.slackByTask.get("c")).toBe(4);
    expect(analyzeCriticalPath(document.tasks, document.dependencies, undefined, calendar)).toEqual(analysis);
  });

  it("does not invent a critical path for partially unresolved or reversed schedules", () => {
    const source = "@startgantt\n[A] lasts 2 days\n[B] starts $unknown\n[B] lasts 3 days\n@endgantt";
    const document = parseGantt(source).document;
    for (const dates of [
      new Map([["a", { start: "2026-09-21", end: "2026-09-22", derived: true }]]),
      new Map([
        ["a", { start: "2026-09-23", end: "2026-09-22", derived: true }],
        ["b", { start: "2026-09-21", end: "2026-09-24", derived: true }],
      ]),
    ]) {
      const analysis = analyzeCriticalPath(document.tasks, document.dependencies, dates, parseGanttCalendar(source));
      expect(analysis.taskIds.size).toBe(0);
      expect(analysis.slackByTask.size).toBe(0);
      expect(analysis.projectDuration).toBe(0);
      expect(analysis.blockers.length).toBeGreaterThan(0);
    }
  });

  it("counts a weekend gap as one available day of slack", () => {
    const source =
      "@startgantt\nsaturday are closed\nsunday are closed\n[A] starts 2026-09-25 and lasts 1 day\n[B] starts 2026-09-28 and lasts 1 day\n@endgantt";
    const document = parseGantt(source).document;
    const calendar = parseGanttCalendar(source);
    const dates = resolveTaskDates(document.tasks, [], undefined, calendar);
    const analysis = analyzeCriticalPath(document.tasks, [], dates, calendar);
    expect(analysis.slackByTask.get("a")).toBe(1);
    expect(analysis.taskIds.has("a")).toBe(false);
  });

  it("marks a task critical when a pause blocks its apparent calendar slack", () => {
    const source =
      "@startgantt\nsaturday are closed\nsunday are closed\n[A] starts 2026-09-25 and lasts 1 day\n[B] starts 2026-09-24 and lasts 1 day\n[B] pauses on friday\n@endgantt";
    const document = parseGantt(source).document;
    const calendar = parseGanttCalendar(source);
    const dates = resolveTaskDates(document.tasks, [], undefined, calendar);
    const analysis = analyzeCriticalPath(document.tasks, [], dates, calendar);
    expect(analysis.slackByTask.get("b")).toBe(0);
    expect(analysis.taskIds.has("b")).toBe(true);
  });

  it("counts milestone slack through closed weekend days", () => {
    const source =
      "@startgantt\nsaturday are closed\nsunday are closed\n[Release] happens 2026-09-26\n[Finish] happens 2026-09-28\n@endgantt";
    const document = parseGantt(source).document;
    const calendar = parseGanttCalendar(source);
    const dates = resolveTaskDates(document.tasks, [], undefined, calendar);
    expect(dates.get("release")).toMatchObject({ start: "2026-09-26", end: "2026-09-26" });
    expect(analyzeCriticalPath(document.tasks, [], dates, calendar).slackByTask.get("release")).toBe(2);
  });

  it("keeps a milestone linked to a paused task on that task's resolved end", () => {
    const source =
      "@startgantt\nsaturday are closed\nsunday are closed\n[Build] starts 2026-09-21 and lasts 5 days\n[Build] pauses on tuesday\n[Release] happens at [Build]'s end\n@endgantt";
    const document = parseGantt(source).document;
    const calendar = parseGanttCalendar(source);
    const dates = resolveTaskDates(document.tasks, document.dependencies, undefined, calendar);
    expect(dates.get("release")).toMatchObject({ start: "2026-09-28", end: "2026-09-28" });
    const analysis = analyzeCriticalPath(document.tasks, document.dependencies, dates, calendar);
    expect(analysis.slackByTask.get("release")).toBe(0);
    expect(analysis.taskIds.has("release")).toBe(true);
  });

  it.each(["Build", "B"])("propagates criticality through an end-linked milestone using reference %s", (reference) => {
    const source = `@startgantt\nsaturday are closed\nsunday are closed\n[Build] as [B]\n[Build] starts 2026-09-21 and lasts 5 days\n[Build] pauses on tuesday\n[Release] happens at [${reference}]'s end\n[Deploy] starts at [Release]'s end and lasts 2 days\n@endgantt`;
    const document = parseGantt(source).document;
    const calendar = parseGanttCalendar(source);
    const dates = resolveTaskDates(document.tasks, document.dependencies, undefined, calendar);
    const analysis = analyzeCriticalPath(document.tasks, document.dependencies, dates, calendar);
    const build = document.tasks.find((task) => task.label === "Build")!;
    expect(dates.get("deploy")?.end).toBe("2026-09-30");
    expect(
      calculateProgressForecast(document.tasks, document.dependencies, dates, calendar, "2026-09-21").tasks.get(
        "release",
      )?.end,
    ).toBe("2026-09-28");
    expect(analysis.slackByTask.get(build.id)).toBe(0);
    expect(analysis.orderedTaskIds).toEqual([build.id, "release", "deploy"]);
    expect(analysis.chainsByTask.get(build.id)).toEqual([[build.id, "release", "deploy"]]);
  });

  it("propagates a start-linked milestone's constraint to its referenced task", () => {
    const source =
      "@startgantt\n[Build] starts 2026-09-21 and lasts 2 days\n[Release] happens at [Build]'s start\n[Deploy] starts at [Release]'s end and lasts 4 days\n@endgantt";
    const document = parseGantt(source).document;
    const calendar = parseGanttCalendar(source);
    const dates = resolveTaskDates(document.tasks, document.dependencies, undefined, calendar);
    expect(analyzeCriticalPath(document.tasks, document.dependencies, dates, calendar).slackByTask.get("build")).toBe(
      0,
    );
  });

  it("explains separate critical branches without inventing a connection", () => {
    const document = parseGantt(
      "@startgantt\n[A] lasts 1 day\n[B] starts at [A]'s end and lasts 2 days\n[C] starts at [A]'s end and lasts 2 days\n[D] lasts 3 days\n@endgantt",
    ).document;
    const analysis = analyzeCriticalPath(document.tasks, document.dependencies);
    expect(analysis.chainsByTask.get("a")).toEqual([
      ["a", "b"],
      ["a", "c"],
    ]);
    expect(analysis.chainsByTask.get("d")).toEqual([["d"]]);
  });

  it("uses actual working duration for explicit date windows", () => {
    const source =
      "@startgantt\nsaturday are closed\nsunday are closed\n[A] starts 2026-09-21 and ends 2026-09-28\n[A] pauses on tuesday\n@endgantt";
    const document = parseGantt(source).document;
    const calendar = parseGanttCalendar(source);
    const dates = resolveTaskDates(document.tasks, [], undefined, calendar);
    expect(analyzeCriticalPath(document.tasks, [], dates, calendar).durationByTask.get("a")).toBe(5);
  });

  it("distinguishes required dependency lags from usable slack in the user's chain", () => {
    const source =
      "@startgantt\nProject starts 2026-09-21\nsaturday are closed\nsunday are closed\n[Architecture] starts 2026-09-24 and lasts 6 days\n[Backend] lasts 8 days\n[Frontend] lasts 10 days\n[Testing] lasts 5 days\n[Backend] starts at [Architecture]'s end\n[Frontend] starts 4 days after [Backend]'s end\n[Testing] starts 2 days after [Frontend]'s end\n@endgantt";
    const document = parseGantt(source).document;
    const calendar = parseGanttCalendar(source);
    const dates = resolveTaskDates(document.tasks, document.dependencies, document.projectStart?.value, calendar);
    const analysis = analyzeCriticalPath(document.tasks, document.dependencies, dates, calendar);
    // "4 days after [Backend]'s end" (Tue 10-13) is Sunday 10-18, drawn on Monday, so Backend can
    // slip one day without moving Frontend; that day is slack, while Testing's lag is required.
    expect(dates.get("testing")?.end).toBe("2026-11-06");
    expect(analysis.slackByTask.get("frontend")).toBe(0);
    expect(analysis.slackByTask.get("testing")).toBe(0);
    expect(analysis.slackByTask.get("backend")).toBe(1);
    expect(analysis.slackByTask.get("architecture")).toBe(1);
    expect(analysis.freeSlackByTask.get("architecture")).toBe(0);
    expect(analysis.freeSlackByTask.get("backend")).toBe(1);
    expect(analysis.latestDatesByTask.get("architecture")).toEqual({ start: "2026-09-25", end: "2026-10-02" });
    expect(analysis.latestDatesByTask.get("backend")).toEqual({ start: "2026-10-05", end: "2026-10-14" });
    expect(analysis.latestDatesByTask.get("testing")).toEqual({ start: "2026-11-02", end: "2026-11-06" });
  });

  it("separates free slack from total slack on a noncritical chain", () => {
    const source =
      "@startgantt\nProject starts 2026-09-21\n[A] lasts 1 day\n[B] lasts 1 day and starts at [A]'s end\n[C] lasts 10 days\n@endgantt";
    const document = parseGantt(source).document;
    const analysis = analyzeCriticalPath(document.tasks, document.dependencies);
    expect(analysis.slackByTask.get("a")).toBe(8);
    expect(analysis.freeSlackByTask.get("a")).toBe(0);
    expect(analysis.freeSlackByTask.get("b")).toBe(8);
    expect(analysis.slackLimitsByTask.get("a")?.total).toContain("Dependency with 'B'");
    expect(analysis.slackLimitsByTask.get("a")?.total).toContain("latest allowable");
    expect(analysis.slackLimitsByTask.get("a")?.free).toContain("planned");
    expect(analysis.slackLimitsByTask.get("b")?.total).toContain("Project finish");
    expect(analysis.freeSlackByTask.get("c")).toBe(0);
  });

  it.each([
    "[B] starts 2 days after [A]'s start",
    "[B] ends 2 days after [A]'s end",
    "[A] starts 2 days before [B]'s start",
    "[A] ends 2 days before [B]'s end",
  ])("respects fixed successor anchors for free slack: %s", (dependency) => {
    const source = `@startgantt\nProject starts 2026-09-21\n[A] starts 2026-09-21 and ends 2026-09-21\n[B] starts 2026-09-25 and ends 2026-09-25\n[C] lasts 10 days\n${dependency}\n@endgantt`;
    const document = parseGantt(source).document;
    const analysis = analyzeCriticalPath(document.tasks, document.dependencies);
    expect(analysis.blockers).toEqual([]);
    expect(analysis.freeSlackByTask.get("a")).toBe(2);
    expect(analysis.slackByTask.get("a")).toBeGreaterThan(2);
  });

  it("counts only available workdays when free slack crosses pauses and weekends", () => {
    const source =
      "@startgantt\nProject starts 2026-09-21\nsaturday are closed\nsunday are closed\n[A] starts 2026-09-21 and lasts 2 days\n[A] pauses on tuesday\n[B] starts 2026-09-28 and lasts 1 day\n[B] starts at [A]'s end\n[C] lasts 10 days\n@endgantt";
    const document = parseGantt(source).document;
    const calendar = parseGanttCalendar(source);
    const dates = resolveTaskDates(document.tasks, document.dependencies, document.projectStart?.value, calendar);
    const analysis = analyzeCriticalPath(document.tasks, document.dependencies, dates, calendar);
    expect(analysis.freeSlackByTask.get("a")).toBe(2);
    expect(analysis.slackByTask.get("a")).toBeGreaterThan(2);
  });

  it("measures milestone free slack in calendar days", () => {
    const source =
      "@startgantt\nProject starts 2026-09-21\nsaturday are closed\nsunday are closed\n[Release] happens 2026-09-25\n[Deploy] starts 2026-09-28 and lasts 1 day\n[Deploy] starts 1 day after [Release]'s end\n[Other] lasts 10 days\n@endgantt";
    const document = parseGantt(source).document;
    const calendar = parseGanttCalendar(source);
    const dates = resolveTaskDates(document.tasks, document.dependencies, document.projectStart?.value, calendar);
    const analysis = analyzeCriticalPath(document.tasks, document.dependencies, dates, calendar);
    // "1 day after [Release]'s end" is Sunday 09-27, which PlantUML draws on Monday 09-28; Release can
    // slip one calendar day before it pushes Deploy.
    expect(analysis.freeSlackByTask.get("release")).toBe(1);
  });

  it("reports the specific resolver issue as a selectable task blocker", () => {
    const document = parseGantt("@startgantt\n[A] lasts 2 days\n@endgantt").document;
    const analysis = analyzeCriticalPath(
      document.tasks,
      [],
      new Map([["a", { derived: true, issue: "Start date cannot be resolved: $unknown" }]]),
      parseGanttCalendar(""),
    );
    expect(analysis.blockers).toEqual([{ taskId: "a", reason: "Start date cannot be resolved: $unknown" }]);
  });

  it("uses every relationship between a pair when propagating slack", () => {
    const source = `@startgantt
[A] starts 2026-09-21 and lasts 2 days
[B] starts 2026-09-23 and lasts 4 days
[B] starts at [A]'s start
[B] ends 4 days after [A]'s end
@endgantt`;
    const document = parseGantt(source).document;
    const calendar = parseGanttCalendar(source);
    const dates = resolveTaskDates(document.tasks, document.dependencies, undefined, calendar);
    expect(analyzeCriticalPath(document.tasks, document.dependencies, dates, calendar).orderedTaskIds).toEqual([
      "a",
      "b",
    ]);
  });

  it("reports movement against resolved baseline dates", () => {
    const current = new Map([["a", { start: "2026-09-03", end: "2026-09-05", derived: false }]]);
    const baseline = new Map([["a", { start: "2026-09-01", end: "2026-09-03", derived: false }]]);
    expect(calculateTaskVariance(current, baseline)).toEqual([
      { taskId: "a", kind: "changed", startDays: 2, endDays: 2 },
    ]);
  });

  it("treats equal rendered positions as unchanged across closed-day source dates", () => {
    const current = new Map([["a", { start: "2026-09-06", end: "2026-09-18", derived: false }]]);
    const baseline = new Map([["a", { start: "2026-09-05", end: "2026-09-18", derived: false }]]);
    const currentGeometry = new Map([["a", { startDate: "2026-09-07", span: 12 }]]);
    const baselineGeometry = new Map([["a", { startDate: "2026-09-07", span: 12 }]]);
    expect(calculateTaskVariance(current, baseline, currentGeometry, baselineGeometry)).toEqual([
      { taskId: "a", kind: "unchanged", startDays: 0, endDays: 0 },
    ]);
  });

  it("classifies tasks added and removed since the baseline", () => {
    const current = new Map([["new", { start: "2026-09-02", end: "2026-09-03", derived: false }]]);
    const baseline = new Map([["old", { start: "2026-09-01", end: "2026-09-02", derived: false }]]);
    expect(calculateTaskVariance(current, baseline)).toEqual([
      { taskId: "new", kind: "added", startDays: 0, endDays: 0 },
      { taskId: "old", kind: "removed", startDays: 0, endDays: 0 },
    ]);
  });

  it("resolves a stored baseline independently", () => {
    const source = "@startgantt\nProject starts 2026-09-01\n[A] lasts 2 days\n@endgantt";
    const document = parseGantt(source).document;
    expect(
      resolveTaskDates(document.tasks, document.dependencies, "2026-09-01", parseGanttCalendar(source)).get("a")?.end,
    ).toBe("2026-09-02");
  });

  it("draws baseline bars with the canonical task inset and full task height", () => {
    expect(baselineBarGeometry(50, 16, 3, 2)).toEqual({ x: 2, width: 28 });
  });

  it("scales a measured fractional PlantUML span without rounding it", () => {
    expect(baselineBarGeometry(80, 13.5, 2, 4.5)).toEqual({ x: 53, width: 56.75 });
  });

  it("anchors the ghost to its baseline timeline column instead of the current task", () => {
    const columns = [
      { date: "2026-09-01", x: 5.22 },
      { date: "2026-09-02", x: 21.22 },
    ];
    expect(timelineBaselineX(columns, "2026-09-01", 16, 2, 500)).toBe(2);
    expect(timelineBaselineX(columns, "2026-09-02", 16, 2, 500)).toBe(18);
    expect(timelineBaselineX(columns, "2026-08-31", 16, 2, 500)).toBe(500);
  });
});

describe("rendered task geometry", () => {
  const SVG = "http://www.w3.org/2000/svg";
  const resolved = (start: string, end = start) => ({ start, end }) as never;
  const header = (date: string, x: number) =>
    `<text data-timeline-header="top" data-timeline-date="${date}" data-timeline-x="${x}"/>`;
  const task = (id: string, x: number, width: number, extra = "") =>
    `<g data-task-id="${id}" data-day-width="20"><rect class="bar" x="${x}" y="5" width="${width}" height="${extra || 12}"/></g>`;
  const svgOf = (body: string) => `<svg xmlns="${SVG}">${body}</svg>`;

  it("reads each bar's span in days and height", () => {
    const geometry = extractRenderedTaskGeometry(
      svgOf(header("2026-09-21", 100) + header("2026-09-22", 120) + task("a", 100, 56)),
      new Map([["a", resolved("2026-09-21")]]),
    );
    expect(geometry.get("a")).toMatchObject({ span: 3, height: 12, startDate: "2026-09-21" });
  });

  it("finds the start date by the nearest column after correcting the common drift", () => {
    const geometry = extractRenderedTaskGeometry(
      svgOf(
        header("2026-09-21", 100) +
          header("2026-09-22", 120) +
          header("2026-09-23", 140) +
          task("a", 107, 16) +
          task("b", 147, 16),
      ),
      new Map([
        ["a", resolved("2026-09-21")],
        ["b", resolved("2026-09-23")],
      ]),
    );
    expect(geometry.get("a")!.startDate).toBe("2026-09-21");
    expect(geometry.get("b")!.startDate).toBe("2026-09-23");
  });

  it("accepts an already parsed document", () => {
    const doc = new DOMParser().parseFromString(svgOf(header("2026-09-21", 100) + task("a", 100, 36)), "image/svg+xml");
    expect(extractRenderedTaskGeometry(doc, new Map()).get("a")!.span).toBe(2);
  });

  it("omits the height when the bar has none, and skips bars without a usable width or day width", () => {
    const geometry = extractRenderedTaskGeometry(
      svgOf(
        `<g data-task-id="flat" data-day-width="20"><rect class="bar" x="0" width="16"/></g>` +
          `<g data-task-id="nowidth" data-day-width="20"><rect class="bar" x="0" width="0" height="3"/></g>` +
          `<g data-task-id="nodays"><rect class="bar" x="0" width="16" height="3"/></g>` +
          `<g data-task-id="nobar" data-day-width="20"></g>`,
      ),
      new Map(),
    );
    expect(geometry.get("flat")).toEqual({ span: 1 });
    expect(geometry.has("nowidth")).toBe(false);
    expect(geometry.has("nodays")).toBe(false);
    expect(geometry.has("nobar")).toBe(false);
  });

  it("returns nothing for missing, unparseable or header-less input", () => {
    expect(extractRenderedTaskGeometry(undefined, new Map()).size).toBe(0);
    expect(extractRenderedTaskGeometry("<svg><g></svg>", new Map()).size).toBe(0);
    const noDates = extractRenderedTaskGeometry(svgOf(task("a", 0, 16)), new Map());
    expect(noDates.get("a")).toEqual({ span: 1, height: 12 });
  });

  it("ignores headers without a numeric position", () => {
    const geometry = extractRenderedTaskGeometry(
      svgOf(
        '<text data-timeline-header="top" data-timeline-date="2026-09-21" data-timeline-x="x"/>' +
          header("2026-09-22", 120) +
          task("a", 120, 16),
      ),
      new Map(),
    );
    expect(geometry.get("a")!.startDate).toBe("2026-09-22");
  });
});

describe("task variance edge cases", () => {
  const dates = (start: string, end: string) => ({ start, end }) as never;

  it("classifies added, removed, unchanged and moved tasks", () => {
    const current = new Map([
      ["same", dates("2026-09-01", "2026-09-03")],
      ["moved", dates("2026-09-05", "2026-09-07")],
      ["new", dates("2026-09-01", "2026-09-02")],
    ]);
    const baseline = new Map([
      ["same", dates("2026-09-01", "2026-09-03")],
      ["moved", dates("2026-09-01", "2026-09-03")],
      ["gone", dates("2026-09-01", "2026-09-03")],
    ]);
    const byId = new Map(calculateTaskVariance(current, baseline).map((item) => [item.taskId, item]));
    expect(byId.get("same")).toMatchObject({ kind: "unchanged", startDays: 0, endDays: 0 });
    expect(byId.get("moved")).toMatchObject({ kind: "changed", startDays: 4, endDays: 4 });
    expect(byId.get("new")!.kind).toBe("added");
    expect(byId.get("gone")!.kind).toBe("removed");
  });

  it("prefers rendered geometry for the start and the span", () => {
    const current = new Map([["a", dates("2026-09-01", "2026-09-03")]]);
    const baseline = new Map([["a", dates("2026-09-01", "2026-09-03")]]);
    const variance = calculateTaskVariance(
      current,
      baseline,
      new Map([["a", { span: 5, startDate: "2026-09-02" }]]),
      new Map([["a", { span: 3, startDate: "2026-09-01" }]]),
    );
    expect(variance[0]).toEqual({ taskId: "a", kind: "changed", startDays: 1, endDays: 3 });
  });

  it("leaves a task out when a date is missing", () => {
    const current = new Map([["a", { start: undefined, end: undefined } as never]]);
    const baseline = new Map([["a", dates("2026-09-01", "2026-09-03")]]);
    expect(calculateTaskVariance(current, baseline)).toEqual([]);
  });
});

describe("decorating a rendered schedule", () => {
  const SVG = "http://www.w3.org/2000/svg";
  const day = (date: string, x: number) =>
    `<text data-timeline-header="top" data-timeline-date="${date}" data-timeline-x="${x}"/>`;
  const bar = (id: string, x: number) =>
    `<g class="interaction-task" data-task-id="${id}" data-day-width="20"><rect class="bar" x="${x}" y="10" width="36" height="12"/></g>`;
  const svg = (body: string, attributes = 'viewBox="0 0 400 100" height="100"') =>
    `<svg xmlns="${SVG}" ${attributes}>${day("2026-09-21", 100)}${day("2026-09-22", 120)}${day("2026-09-23", 140)}${body}</svg>`;
  const times = (start: string, end: string) => ({ start, end }) as never;
  const parse = (text: string) => new DOMParser().parseFromString(text, "image/svg+xml");

  it("returns the SVG unchanged when nothing is critical and nothing moved", () => {
    const text = svg(bar("a", 100));
    const same = decorateScheduleAnalysis(
      text,
      new Set(),
      [
        { taskId: "a", kind: "unchanged", startDays: 0, endDays: 0 },
        { taskId: "b", kind: "added", startDays: 0, endDays: 0 },
      ],
      new Map(),
      new Map(),
    );
    expect(same).toBe(text);
  });

  it("returns the input when it cannot be parsed", () => {
    expect(decorateScheduleAnalysis("<svg><g></svg>", new Set(["a"]), [], new Map(), new Map())).toBe("<svg><g></svg>");
  });

  it("marks critical tasks and the dependency paths between two critical tasks", () => {
    const body =
      bar("a", 100) +
      bar("b", 140) +
      '<path data-predecessor-task-id="a" data-successor-task-id="b"/>' +
      '<path data-predecessor-task-id="a" data-successor-task-id="z"/>' +
      '<path data-predecessor-task-id="a"/>';
    const out = parse(decorateScheduleAnalysis(svg(body), new Set(["a", "b"]), [], new Map(), new Map()));
    expect(out.querySelectorAll('g[data-critical-path="true"]')).toHaveLength(2);
    expect(out.querySelectorAll('path[data-critical-path="true"]')).toHaveLength(1);
  });

  it("draws a baseline bar behind the interaction layer for a moved task", () => {
    const out = parse(
      decorateScheduleAnalysis(
        svg(bar("a", 140)),
        new Set(),
        [{ taskId: "a", kind: "changed", startDays: 2, endDays: 2 }],
        new Map([["a", times("2026-09-23", "2026-09-24")]]),
        new Map([["a", times("2026-09-21", "2026-09-22")]]),
      ),
    );
    const marker = out.querySelector(".baseline-bar")!;
    expect(marker.getAttribute("data-baseline-task-id")).toBe("a");
    expect(marker.getAttribute("data-baseline-dates")).toBe("2026-09-21 – 2026-09-22");
    expect(marker.getAttribute("data-baseline-visible")).toBe("true");
    expect(marker.getAttribute("x")).toBe("100");
    expect(marker.getAttribute("width")).toBe("36");
    expect(marker.nextElementSibling?.classList.contains("interaction-task")).toBe(true);
    expect(marker.querySelector("title")!.textContent).toBe("Baseline: 2026-09-21 – 2026-09-22");
  });

  it("appends the baseline bar to the root when there is no interaction layer, and flags a baseline start off the timeline", () => {
    const body =
      '<g data-task-id="a" data-day-width="20"><rect class="bar" x="140" y="10" width="36" height="12"/></g>';
    const out = parse(
      decorateScheduleAnalysis(
        svg(body),
        new Set(),
        [{ taskId: "a", kind: "changed", startDays: 1, endDays: 1 }],
        new Map([["a", times("2026-09-23", "2026-09-24")]]),
        new Map([["a", times("2026-08-01", "2026-08-02")]]),
        new Map([["a", { span: 2, startDate: "2026-08-01" }]]),
      ),
    );
    const marker = out.querySelector(".baseline-bar")!;
    expect(marker.getAttribute("data-baseline-visible")).toBe("false");
    expect(out.documentElement.lastElementChild).toBe(marker);
  });

  it("does not draw baseline bars for tasks without bars or complete dates", () => {
    const doc = parse(svg(bar("a", 100) + '<g data-task-id="b" data-day-width="20"></g>'));
    decorateScheduleAnalysisInDocument(
      doc,
      new Set(["a"]),
      [
        { taskId: "a", kind: "changed", startDays: 1, endDays: 1 },
        { taskId: "b", kind: "changed", startDays: 1, endDays: 1 },
      ],
      new Map([
        ["a", times("2026-09-23", "2026-09-24")],
        ["b", times("2026-09-23", "2026-09-24")],
      ]),
      new Map([
        ["a", { start: "2026-09-21" } as never],
        ["b", times("2026-09-21", "2026-09-22")],
      ]),
    );
    expect(doc.querySelector(".baseline-bar")).toBeNull();
  });

  it("adds a lane for baseline tasks that were removed and grows the SVG to fit it", () => {
    const doc = parse(svg(bar("a", 100)));
    decorateScheduleAnalysisInDocument(
      doc,
      new Set(["a"]),
      [
        { taskId: "gone", kind: "removed", startDays: 0, endDays: 0 },
        { taskId: "ghost", kind: "removed", startDays: 0, endDays: 0 },
      ],
      new Map([["a", times("2026-09-21", "2026-09-22")]]),
      new Map([["gone", times("2026-09-22", "2026-09-23")]]),
      new Map([["gone", { span: 2, startDate: "2026-09-22", height: 10 }]]),
      new Map([["gone", "Removed work"]]),
    );
    const lane = doc.querySelector(".removed-baseline-lane")!;
    expect(lane.querySelector(".removed-baseline-heading")!.textContent).toBe("Removed baseline tasks");
    expect(lane.querySelector(".removed-baseline-label")!.textContent).toBe("Removed work");
    const marker = lane.querySelector(".removed-baseline-bar")!;
    expect(marker.getAttribute("x")).toBe("120");
    expect(marker.getAttribute("width")).toBe("36");
    expect(marker.getAttribute("height")).toBe("10");
    // One drawn row: 22 for the heading plus 19 per removed task that has geometry.
    expect(doc.documentElement.getAttribute("viewBox")).toBe("0 0 400 141");
    expect(doc.documentElement.getAttribute("height")).toBe("141");
  });

  it("falls back to the task id as a label and a default height, and leaves a SVG without a viewBox alone", () => {
    const doc = parse(svg(bar("a", 100)));
    decorateScheduleAnalysisInDocument(
      doc,
      new Set(["a"]),
      [{ taskId: "gone", kind: "removed", startDays: 0, endDays: 0 }],
      new Map(),
      new Map([["gone", times("2026-09-22", "2026-09-23")]]),
      new Map([["gone", { span: 1 }]]),
    );
    expect(doc.querySelector(".removed-baseline-label")!.textContent).toBe("gone");
    expect(doc.querySelector(".removed-baseline-bar")!.getAttribute("height")).toBe("13");
    const flat = parse(svg(bar("a", 100), ""));
    decorateScheduleAnalysisInDocument(
      flat,
      new Set(["a"]),
      [{ taskId: "gone", kind: "removed", startDays: 0, endDays: 0 }],
      new Map(),
      new Map([["gone", times("2026-09-22", "2026-09-23")]]),
      new Map([["gone", { span: 1 }]]),
    );
    expect(flat.querySelector(".removed-baseline-lane")).toBeNull();
  });
});
