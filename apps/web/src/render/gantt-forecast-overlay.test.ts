// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { parseGantt } from "@plantuml-studio/diagram-gantt";
import { parseGanttCalendar } from "../gantt-calendar";
import { calculateProgressForecast } from "../gantt-progress-forecast";
import { resolveTaskDates } from "../gantt-schedule";
import { addCanonicalGanttOverlay } from "./canonical-gantt-overlay";
import type { ProgressForecast } from "../gantt-progress-forecast";
import { addGanttForecastOverlay, addGanttForecastOverlayToDocument } from "./gantt-forecast-overlay";

describe("Gantt forecast on the editable diagram", () => {
  it("removes active content while preserving encoded task identifiers", () => {
    const source = "@startgantt\nProject starts 2026-09-21\n[Build] lasts 3 days\n@endgantt";
    const gantt = parseGantt(source).document;
    const calendar = parseGanttCalendar(source);
    const plan = resolveTaskDates(gantt.tasks, gantt.dependencies, gantt.projectStart?.value, calendar);
    const forecast = calculateProgressForecast(gantt.tasks, gantt.dependencies, plan, calendar, "2026-09-22");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)">
      <script>alert(2)</script><foreignObject><div>Unsafe</div></foreignObject>
      <g data-task-id="&quot;&gt;&lt;img src=x onerror=alert(3)&gt;"><text>Safe &amp; sound</text></g>
      <rect id="safe" width="10" height="10" />
    </svg>`;
    const result = addGanttForecastOverlay(svg, forecast, "2026-09-22", calendar);
    const document = new DOMParser().parseFromString(result, "image/svg+xml");
    expect(document.querySelector("script, foreignObject, img, [onload], [onerror]")).toBeNull();
    expect(document.querySelector("g[data-task-id]")?.getAttribute("data-task-id")).toBe(
      '"><img src=x onerror=alert(3)>',
    );
    expect(document.querySelector("text")?.textContent).toBe("Safe & sound");
    expect(document.querySelector("#safe")).not.toBeNull();
  });

  it("aligns both schedules, extends the SVG, and marks the actual cause chain", () => {
    const source = `@startgantt
Project starts 2026-09-21
printscale daily
saturday are closed
sunday are closed
[Design] starts 2026-09-21
[Design] lasts 4 days
[Design] is 50% completed
[Build] starts at [Design]'s end
[Build] lasts 3 days
@endgantt`;
    const gantt = parseGantt(source).document;
    const calendar = parseGanttCalendar(source);
    const plan = resolveTaskDates(gantt.tasks, gantt.dependencies, gantt.projectStart?.value, calendar);
    const forecast = calculateProgressForecast(gantt.tasks, gantt.dependencies, plan, calendar, "2026-09-28");
    const dates = Array.from(
      { length: 10 },
      (_, index) => `<text x="${200 + index * 20}" y="10">${21 + index}</text>`,
    ).join("");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 120" width="400" height="120">
      <text x="190" y="5">September 2026</text>${dates}
      <text x="10" y="30">Design</text><rect x="190" y="20" width="80" height="16" fill="#abcdef" />
      <text x="10" y="60">Build</text><rect x="270" y="50" width="100" height="16" fill="#abcdef" />
    </svg>`;
    const planSvg = addCanonicalGanttOverlay(
      svg,
      gantt.tasks,
      gantt.dependencies,
      [],
      "",
      undefined,
      gantt.projectStart?.value,
      calendar,
    );
    const rendered = new DOMParser().parseFromString(
      addGanttForecastOverlay(planSvg, forecast, "2026-09-28", calendar, "build"),
      "image/svg+xml",
    );
    expect(rendered.querySelectorAll(".gantt-forecast-task-mark")).toHaveLength(2);
    expect(rendered.querySelector('[data-forecast-task-id="design"]')?.getAttribute("data-cause-chain")).toBe("true");
    expect(rendered.querySelector('[data-forecast-task-id="build"]')?.getAttribute("data-selected")).toBe("true");
    expect(rendered.querySelectorAll(".gantt-forecast-cause-link")).toHaveLength(1);
    expect(rendered.querySelectorAll(".gantt-forecast-missed-marker")).toHaveLength(2);
    expect(
      rendered.querySelector('[data-forecast-task-id="design"] .gantt-forecast-plan-stripe')?.getAttribute("x"),
    ).toBe("190");
    expect(
      rendered.querySelector('[data-forecast-task-id="design"] .gantt-forecast-overdue-stripe')?.getAttribute("x"),
    ).toBe("330");
    expect(rendered.querySelector(".gantt-forecast-asof-guide")?.getAttribute("x1")).toBe("330");
    expect(Number(rendered.documentElement.getAttribute("viewBox")?.split(" ")[2])).toBeGreaterThan(400);
    expect(rendered.querySelector('[data-task-id="design"] .bar')).not.toBeNull();
  });
});

describe("Gantt forecast overlay on a parsed document", () => {
  const SVG = "http://www.w3.org/2000/svg";
  const calendar = parseGanttCalendar("saturday are closed\nsunday are closed");

  const task = (overrides: Record<string, unknown> = {}) => ({
    taskId: "t",
    plannedStart: "2026-09-21",
    plannedEnd: "2026-09-23",
    start: "2026-09-21",
    end: "2026-09-23",
    completion: 0,
    missingCompletion: false,
    manualEstimate: false,
    causeTaskIds: [] as string[],
    ...overrides,
  });
  const forecastOf = (tasks: Record<string, ReturnType<typeof task>>): ProgressForecast => ({
    tasks: new Map(Object.entries(tasks)),
    missingProgress: 0,
    unavailable: 0,
  });

  /** Timeline headers one day apart, 20 user units per day, starting at x=200 on Monday 21 September. */
  const header = (day: number, x: number, position: "top" | "bottom" = "top") =>
    `<text data-timeline-header="${position}" data-timeline-date="2026-09-${day}" data-timeline-x="${x}" x="${x}" y="30" data-closed-date="true">${day}</text>`;
  const row = (id: string, x: number, y: number, width: number, extra = "") =>
    `<g class="interaction-task" data-task-id="${id}" ${extra}><rect class="bar" x="${x}" y="${y}" width="${width}" height="16"/></g>`;

  function render(
    body: string,
    forecast: ProgressForecast,
    selected?: string,
    root = 'viewBox="0 0 400 120" width="400"',
  ) {
    const doc = new DOMParser().parseFromString(`<svg xmlns="${SVG}" ${root}>${body}</svg>`, "image/svg+xml");
    addGanttForecastOverlayToDocument(doc, forecast, "2026-09-22", calendar, selected);
    return doc;
  }
  const headers = [21, 22, 23].map((d) => header(d, 200 + (d - 21) * 20)).join("");

  it("returns the input untouched when there is no DOMParser", () => {
    vi.stubGlobal("DOMParser", undefined);
    expect(addGanttForecastOverlay("<svg/>", forecastOf({}), "2026-09-22", calendar)).toBe("<svg/>");
    vi.unstubAllGlobals();
  });

  it("returns the sanitised text when the SVG cannot be parsed", () => {
    const result = addGanttForecastOverlay("<svg><g></svg>", forecastOf({}), "2026-09-22", calendar);
    expect(result).not.toContain("gantt-forecast-overlay");
  });

  it("adds nothing but the pattern definition when no task row can be matched", () => {
    const doc = render(row("other", 200, 20, 60), forecastOf({ t: task() }));
    expect(doc.querySelector(".gantt-forecast-overlay")).toBeNull();
    expect(doc.documentElement.getAttribute("data-progress-forecast")).toBe("true");
    expect(doc.querySelector("pattern")).not.toBeNull();
  });

  it.each([
    ["has no forecast dates", { start: undefined }],
    ["has no planned dates", { plannedStart: undefined }],
  ])("skips a task whose forecast %s", (_n, patch) => {
    const doc = render(row("t", 200, 20, 60), forecastOf({ t: task(patch) }));
    expect(doc.querySelector(".gantt-forecast-task-mark")).toBeNull();
  });

  it("skips a row without a bar, a task id or complete bar geometry", () => {
    const body = [
      '<g class="interaction-task" data-task-id="t"></g>',
      `<g class="interaction-task" data-task-id="u"><rect class="bar" x="1" y="1" width="x" height="3"/></g>`,
    ].join("");
    const doc = render(body, forecastOf({ t: task(), u: task() }));
    expect(doc.querySelector(".gantt-forecast-task-mark")).toBeNull();
  });

  it("falls back to the row's day width, then to the bar width over planned days", () => {
    const withAttr = render(
      row("t", 100, 20, 60, 'data-day-width="30"'),
      forecastOf({ t: task({ start: "2026-09-22", end: "2026-09-23" }) }),
    );
    const stripe = withAttr.querySelector(".gantt-forecast-result-stripe, .gantt-forecast-overdue-stripe")!;
    expect(Number(stripe.getAttribute("x"))).toBe(130);
    const byBar = render(row("t", 100, 20, 60), forecastOf({ t: task({ start: "2026-09-22", end: "2026-09-23" }) }));
    expect(Number(byBar.querySelector(".gantt-forecast-result-stripe")!.getAttribute("x"))).toBe(120);
  });

  it("derives the day width from the median spacing of the timeline headers", () => {
    const doc = render(
      headers + row("t", 200, 20, 60),
      forecastOf({ t: task({ start: "2026-09-22", end: "2026-09-22" }) }),
    );
    expect(Number(doc.querySelector(".gantt-forecast-result-stripe")!.getAttribute("x"))).toBe(220);
  });

  it("ignores headers that are out of order, undated or share a date when measuring", () => {
    const bad = [
      '<text data-timeline-header="top" data-timeline-x="5">no date</text>',
      '<text data-timeline-header="top" data-timeline-date="2026-09-21" >no x</text>',
      header(21, 200),
      header(21, 300),
    ].join("");
    const doc = render(
      bad + row("t", 200, 20, 60),
      forecastOf({ t: task({ start: "2026-09-22", end: "2026-09-22" }) }),
    );
    // No usable spacing, so the bar width over the three planned days (20) is used.
    expect(Number(doc.querySelector(".gantt-forecast-result-stripe")!.getAttribute("x"))).toBe(220);
  });

  it("marks a finished task, a missed finish and the overdue stretch", () => {
    const done = render(row("t", 200, 20, 60), forecastOf({ t: task({ completion: 100 }) }));
    expect(done.querySelector(".gantt-forecast-done-stripe")).not.toBeNull();
    expect(done.querySelector(".gantt-forecast-missed-marker")).toBeNull();
    const late = render(row("t", 200, 20, 60), forecastOf({ t: task({ end: "2026-09-25" }) }));
    expect(late.querySelector(".gantt-forecast-missed-marker")).not.toBeNull();
    expect(late.querySelector(".gantt-forecast-overdue-stripe")!.getAttribute("fill")).toMatch(
      /^url\(#gantt-forecast-overdue-\d+\)$/,
    );
    expect(late.querySelector("title")!.textContent).toContain("planned finish missed");
    expect(done.querySelector("title")!.textContent).toBe(
      "Plan 2026-09-21 to 2026-09-23; forecast 2026-09-21 to 2026-09-23",
    );
  });

  it("draws only the overdue stripe for a task that starts after its planned finish", () => {
    const doc = render(row("t", 200, 20, 60), forecastOf({ t: task({ start: "2026-09-25", end: "2026-09-26" }) }));
    expect(doc.querySelector(".gantt-forecast-result-stripe")).toBeNull();
    expect(doc.querySelector(".gantt-forecast-overdue-stripe")).not.toBeNull();
  });

  it("highlights the cause chain of the selected task, including its dependency links", () => {
    const body =
      row("a", 200, 20, 60) +
      row("b", 260, 50, 60) +
      row("c", 320, 80, 60) +
      '<path class="interaction-dependency" data-predecessor-task-id="a" data-successor-task-id="b" d="M0 0" data-original-d="M1 1"/>' +
      '<path class="interaction-dependency" data-predecessor-task-id="a" data-successor-task-id="c" d="M0 0"/>' +
      '<path class="interaction-dependency" data-predecessor-task-id="x" data-successor-task-id="b" d="M0 0"/>' +
      '<path class="interaction-dependency" d="M0 0"/>';
    const forecast = forecastOf({
      a: task({ taskId: "a" }),
      b: task({ taskId: "b", causeTaskIds: ["a"] }),
      c: task({ taskId: "c" }),
    });
    const doc = render(body, forecast, "b");
    const marked = (id: string) =>
      doc.querySelector(`[data-forecast-task-id="${id}"]`)!.getAttribute("data-cause-chain");
    expect([marked("a"), marked("b"), marked("c")]).toEqual(["true", "true", "false"]);
    expect(doc.querySelector('[data-task-id="a"]')!.getAttribute("data-forecast-cause-chain")).toBe("true");
    const links = doc.querySelectorAll(".gantt-forecast-cause-link");
    expect(links).toHaveLength(1);
    expect(links[0]!.getAttribute("d")).toBe("M1 1");
    expect(doc.querySelectorAll('.interaction-dependency[data-forecast-cause-chain="true"]')).toHaveLength(1);
  });

  it("survives a cause chain that loops back on itself", () => {
    const forecast = forecastOf({ a: task({ causeTaskIds: ["b"] }), b: task({ causeTaskIds: ["a"] }) });
    const doc = render(row("a", 200, 20, 60) + row("b", 200, 50, 60), forecast, "a");
    expect(doc.querySelectorAll(".gantt-forecast-task-mark")).toHaveLength(2);
  });

  it("draws the as-of guide across the rows and widens the viewBox to fit the forecast", () => {
    const doc = render(
      row("t", 200, 20, 60),
      forecastOf({ t: task({ start: "2026-09-21", end: "2026-10-30" }) }),
      undefined,
    );
    const guide = doc.querySelector(".gantt-forecast-asof-guide")!;
    expect(guide.getAttribute("y1")).toBe("8");
    expect(guide.getAttribute("y2")).toBe("43");
    const width = Number(doc.documentElement.getAttribute("viewBox")!.split(" ")[2]);
    expect(width).toBeGreaterThan(400);
    expect(doc.documentElement.getAttribute("width")).toBe(String(width));
    expect(doc.documentElement.getAttribute("style")).toMatch(/min-width:/);
    expect(doc.documentElement.getAttribute("data-timeline-width")).toBe("400");
  });

  it("keeps the viewBox when the forecast already fits, and tolerates a missing or odd viewBox", () => {
    const fits = render(row("t", 10, 20, 60), forecastOf({ t: task() }), undefined, 'viewBox="0 0 4000 120"');
    expect(fits.documentElement.getAttribute("viewBox")).toBe("0 0 4000 120");
    const none = render(row("t", 10, 20, 60), forecastOf({ t: task() }), undefined, "");
    expect(none.documentElement.hasAttribute("viewBox")).toBe(false);
    const odd = render(row("t", 10, 20, 60), forecastOf({ t: task() }), undefined, 'viewBox="a b c d"');
    expect(odd.documentElement.getAttribute("viewBox")).toBe("a b c d");
  });

  it("extends the date axis with labelled days, weekdays and month names", () => {
    const body =
      [28, 29, 30].map((d) => header(d, 200 + (d - 28) * 20)).join("") +
      header(30, 240, "bottom") +
      row("t", 200, 20, 60);
    const doc = render(
      body,
      forecastOf({
        t: task({ plannedStart: "2026-09-28", plannedEnd: "2026-09-30", start: "2026-09-28", end: "2026-10-12" }),
      }),
    );
    const axis = doc.querySelector(".gantt-forecast-extended-axis")!;
    expect(axis).not.toBeNull();
    const dates = [...axis.querySelectorAll("[data-timeline-date]")].map((e) => e.getAttribute("data-timeline-date"));
    expect(dates[0]).toBe("2026-10-01");
    // Closed (weekend) days keep the marker and working days lose it.
    const byDate = (d: string) => [...axis.querySelectorAll(`[data-timeline-date="${d}"]`)];
    expect(byDate("2026-10-03")[0]!.getAttribute("data-closed-date")).toBe("true");
    expect(byDate("2026-10-05")[0]!.hasAttribute("data-closed-date")).toBe(false);
    expect(byDate("2026-10-05")[0]!.getAttribute("aria-label")).toBe("Highlight 2026-10-05");
    expect(axis.querySelector(".gantt-forecast-axis-month")!.textContent).toBe("Oct 2026");
    expect(axis.querySelector(".gantt-forecast-axis-weekday")!.textContent).toBe("Th");
    expect(axis.querySelector(".gantt-forecast-axis-month")!.getAttribute("y")).toBe("5");
  });

  it("does not extend the axis without a day width or a positioned last header", () => {
    const doc = render(row("t", 200, 20, 60), forecastOf({ t: task({ end: "2026-10-30" }) }));
    expect(doc.querySelector(".gantt-forecast-extended-axis")).toBeNull();
    const noY = [21, 22].map((d) => header(d, 200 + (d - 21) * 20).replace(' y="30"', "")).join("");
    const bare = render(noY + row("t", 200, 20, 60), forecastOf({ t: task({ end: "2026-10-30" }) }));
    expect(bare.querySelector(".gantt-forecast-extended-axis")).toBeNull();
  });
});
