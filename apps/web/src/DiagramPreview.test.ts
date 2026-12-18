import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseGantt } from "@plantuml-studio/diagram-gantt";
import { analyzeCriticalPath } from "./schedule-analysis";
import type { GanttTask } from "@plantuml-studio/diagram-gantt";
import { resizeTaskFeedback, svgScreenScale, taskHoverDetails } from "./DiagramPreview";
import { formatTimelineDate, timelineDateRangeOnScreen } from "./timeline-visible-range";
import { trackWindowPointerDrag } from "./pointer-drag";

const task: GanttTask = {
  id: "build",
  label: "Build",
  labelRange: { from: 0, to: 5 },
  sourceRange: { from: 0, to: 20 },
  declarations: [],
  start: { value: "2026-09-03", range: { from: 0, to: 10 }, resolved: true },
  duration: { value: 4, unit: "day", range: { from: 0, to: 1 } },
};

describe("resizeTaskFeedback", () => {
  it("shows the resulting inclusive end date and duration", () => {
    expect(resizeTaskFeedback(task, 2)).toBe("Ends 2026-09-08 · 6 days (+2)");
    expect(resizeTaskFeedback(task, -1)).toBe("Ends 2026-09-05 · 3 days (-1)");
  });

  it("falls back to duration when no explicit ISO start exists", () => {
    const { start: _start, ...relativeTask } = task;
    expect(resizeTaskFeedback(relativeTask, 3)).toBe("Duration · 7 days (+3)");
  });
});

describe("svgScreenScale", () => {
  it("converts canonical SVG units to responsive screen pixels", () => {
    const svg = {
      getAttribute: () => "0 0 400 200",
      getBoundingClientRect: () => ({ width: 600 }),
    } as unknown as SVGSVGElement;
    expect(svgScreenScale(svg)).toBe(1.5);
  });

  it("uses the complete expanded viewBox when annotations widen the SVG", () => {
    const svg = {
      getAttribute: (name: string) =>
        name === "viewBox" ? "0 0 800 240" : name === "data-timeline-width" ? "400" : null,
      getBoundingClientRect: () => ({ width: 1200 }),
    } as unknown as SVGSVGElement;
    expect(svgScreenScale(svg)).toBe(1.5);
  });
});

describe("taskHoverDetails", () => {
  it("shows total and free slack independently, including zero values", () => {
    const document = parseGantt(
      "@startgantt\n[A] lasts 1 day\n[B] lasts 1 day and starts at [A]'s end\n[C] lasts 10 days\n@endgantt",
    ).document;
    const analysis = analyzeCriticalPath(document.tasks, document.dependencies);
    expect(
      taskHoverDetails(document.tasks[0], document.dependencies, document.tasks, undefined, analysis)?.slack,
    ).toEqual({ total: "8 working days", free: "0 working days" });
  });

  it("shows unavailable slack when the schedule is rejected", () => {
    const analysis = analyzeCriticalPath(
      [task],
      [],
      new Map([[task.id, { derived: true, issue: "Dependency conflict" }]]),
    );
    expect(taskHoverDetails(task, [], [task], undefined, analysis)?.slack).toEqual({
      total: "Unavailable",
      free: "Unavailable",
    });
    expect(taskHoverDetails(task, [], [task])?.slack).toBeUndefined();
  });

  it.each([
    { derived: true, issue: "End date cannot be resolved: $unknown" },
    { derived: true, start: "2026-09-03" },
    { derived: false, start: "2026-09-03", end: "2026-09-06", issue: "Dependency conflict" },
  ])("does not invent hover dates for rejected or incomplete schedules: %j", (resolved) => {
    const details = taskHoverDetails(task, [], [task], resolved)!;
    expect(details.dates).toContain("Schedule unresolved:");
    expect(details.dates).toContain(resolved.issue ?? "Task dates cannot be resolved");
    expect(details.dates).not.toContain("→");
  });

  it("uses the resolved calendar span when dates are available", () => {
    expect(taskHoverDetails(task, [], [task], { start: "2026-09-07", end: "2026-09-14", derived: true })?.dates).toBe(
      "2026-09-07 → 2026-09-14",
    );
  });

  it("summarizes dates, allocation, and connected tasks", () => {
    const build = { ...task, resources: [{ value: "Alice", allocation: 50, range: { from: 0, to: 5 } }] };
    const testTask: GanttTask = {
      id: "test",
      label: "Test",
      labelRange: { from: 0, to: 4 },
      sourceRange: { from: 0, to: 10 },
      declarations: [],
    };
    const details = taskHoverDetails(
      build,
      [
        {
          predecessorTaskId: "build",
          successorTaskId: "test",
          predecessor: { value: "Build", range: { from: 0, to: 5 } },
          successor: { value: "Test", range: { from: 0, to: 4 } },
          relation: "start-after-end",
          sourceRange: { from: 0, to: 10 },
        },
      ],
      [build, testTask],
    );
    expect(details).toMatchObject({
      dates: "2026-09-03 → 2026-09-10",
      resources: "Alice 50%",
      successors: [{ id: "test", label: "Test" }],
    });
  });
});

describe("trackWindowPointerDrag", () => {
  beforeEach(() => {
    // Moves wait for an animation frame; these tests only assert what the drag does on release and cancel.
    vi.stubGlobal("window", { requestAnimationFrame: () => 1, cancelAnimationFrame: () => undefined });
  });
  afterEach(() => vi.unstubAllGlobals());
  const setup = (capture?: boolean) => {
    const target = new EventTarget();
    const handlers = { move: vi.fn(), end: vi.fn(), cancel: vi.fn(), capture: capture ?? false };
    const dispose = trackWindowPointerDrag(handlers, target as unknown as Window);
    return { target, handlers, dispose };
  };

  it("applies the gesture on pointerup and stops listening", () => {
    const { target, handlers } = setup(true);
    target.dispatchEvent(new Event("pointermove"));
    target.dispatchEvent(new Event("pointerup"));
    target.dispatchEvent(new Event("pointermove"));
    target.dispatchEvent(new Event("pointerup"));
    target.dispatchEvent(new Event("pointercancel"));
    expect(handlers.move).toHaveBeenCalledTimes(1);
    expect(handlers.end).toHaveBeenCalledTimes(1);
    expect(handlers.cancel).not.toHaveBeenCalled();
  });

  it("aborts without applying on pointercancel so a later pointerup is ignored", () => {
    const { target, handlers } = setup();
    target.dispatchEvent(new Event("pointermove"));
    target.dispatchEvent(new Event("pointercancel"));
    target.dispatchEvent(new Event("pointerup"));
    expect(handlers.cancel).toHaveBeenCalledTimes(1);
    expect(handlers.end).not.toHaveBeenCalled();
  });

  it("disposing mid-drag (unmount) aborts and removes listeners", () => {
    const { target, handlers, dispose } = setup();
    dispose();
    dispose();
    target.dispatchEvent(new Event("pointermove"));
    target.dispatchEvent(new Event("pointerup"));
    expect(handlers.cancel).toHaveBeenCalledTimes(1);
    expect(handlers.move).not.toHaveBeenCalled();
    expect(handlers.end).not.toHaveBeenCalled();
  });
});

describe("timelineDateRangeOnScreen", () => {
  // A stand-in SVG: the helper only reads the date attribute and screen box of each top header.
  function svgWith(headers: Array<[date: string, left: number]>) {
    const elements = headers.map(([date, left]) => ({
      getAttribute: (name: string) => (name === "data-timeline-date" ? date : null),
      getBoundingClientRect: () => ({ left, width: 20 }),
    }));
    return { querySelectorAll: () => elements } as unknown as SVGSVGElement;
  }

  it("returns the first and last header dates whose centre is on screen", () => {
    const svg = svgWith([
      ["2026-11-18", 140],
      ["2026-11-16", 0],
      ["2026-11-17", 70],
      ["2026-11-19", 300],
    ]);
    expect(timelineDateRangeOnScreen(svg, { left: 5, right: 200 })).toEqual({ from: "2026-11-16", to: "2026-11-18" });
  });

  it("returns nothing without a timeline on screen", () => {
    expect(timelineDateRangeOnScreen(svgWith([["2026-11-16", 500]]), { left: 0, right: 200 })).toBeUndefined();
    expect(timelineDateRangeOnScreen(null, { left: 0, right: 200 })).toBeUndefined();
  });
});

describe("formatTimelineDate", () => {
  it("shows a short calendar date and keeps unparseable values", () => {
    expect(formatTimelineDate("2026-11-16")).toBe(
      new Date(Date.UTC(2026, 10, 16)).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      }),
    );
    expect(formatTimelineDate("week 47")).toBe("week 47");
  });
});
