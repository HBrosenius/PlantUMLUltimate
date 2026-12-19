import { parseGantt } from "@plantuml-studio/diagram-gantt";
import { describe, expect, it } from "vitest";
import { convertMermaid } from "./mermaid-converter";

function gantt(text: string) {
  const result = convertMermaid(text);
  if (!("source" in result) || result.kind !== "gantt") throw new Error(`not converted: ${JSON.stringify(result)}`);
  expect(result.source.startsWith("@startgantt\n")).toBe(true);
  expect(result.source.endsWith("@endgantt\n")).toBe(true);
  const parsed = parseGantt(result.source);
  expect(parsed.diagnostics.filter((item) => item.severity === "error")).toEqual([]);
  expect(parsed.document.unknown).toEqual([]);
  return { ...result, parsed };
}

describe("gantt conversion", () => {
  it("converts the Mermaid documentation example", () => {
    const { source, dropped, parsed } = gantt(`gantt
    title A Gantt Diagram
    dateFormat  YYYY-MM-DD
    section Section
    A task           :a1, 2014-01-01, 30d
    Another task     :after a1, 20d
    section Another
    Task in sec      :2014-01-12, 12d
    Later task       :24d`);
    expect(source).toBe(`@startgantt
title A Gantt Diagram
-- Section --
[A task] starts 2014-01-01
[A task] lasts 30 days
[Another task] starts at [A task]'s end
[Another task] lasts 20 days
-- Another --
[Task in sec] starts 2014-01-12
[Task in sec] lasts 12 days
[Later task] starts at [Task in sec]'s end
[Later task] lasts 24 days
@endgantt
`);
    expect(dropped).toEqual([]);
    expect(parsed.document.tasks).toHaveLength(4);
    expect(parsed.document.dividers).toHaveLength(2);
  });

  it("maps done, active, crit and milestone", () => {
    const { source, dropped } = gantt(`gantt
    dateFormat YYYY-MM-DD
    section Build
    Completed task :done, des1, 2014-01-06, 2014-01-08
    Active task    :active, des2, 2014-01-09, 3d
    Critical       :crit, done, 2014-01-12, 24h
    Release        :milestone, m1, 2014-01-16, 0d
    Review         :milestone, after des2, 0d`);
    expect(source).toContain(
      "[Completed task] starts 2014-01-06\n[Completed task] lasts 2 days\n[Completed task] is 100% completed",
    );
    expect(source).toContain("[Active task] is colored in LightBlue");
    expect(source).toContain("[Critical] lasts 1 day\n[Critical] is 100% completed\n[Critical] is colored in Red");
    expect(source).toContain("[Release] happens 2014-01-16");
    expect(source).toContain("[Review] happens at [Active task]'s end");
    expect(dropped).toEqual([expect.stringContaining("active")]);
  });

  it("turns excludes into closed days and counts working days between dates", () => {
    const { source } = gantt(`gantt
    dateFormat YYYY-MM-DD
    excludes weekends
    excludes 2014-01-08
    Plan :p, 2014-01-06, 2014-01-13`);
    expect(source).toContain("sunday are closed\nsaturday are closed");
    expect(source).toContain("2014-01-08 are closed");
    expect(source).toContain("[Plan] lasts 4 days");
  });

  it("supports other date formats and reports a time of day", () => {
    const { source, dropped } = gantt(`gantt
    dateFormat DD/MM/YYYY HH:mm
    Task :a, 05/03/2026 09:00, 3d`);
    expect(source).toContain("[Task] starts 2026-03-05");
    expect(dropped).toEqual([expect.stringContaining("time of day")]);
    expect(gantt("gantt\ndateFormat MM-DD-YYYY\nT :a, 03-05-2026, 2d").source).toContain("starts 2026-03-05");
  });

  it("reports dates that do not match the format and unsupported formats", () => {
    const wrong = gantt("gantt\nT :a, 2026-03-05, 2d");
    expect(wrong.source).toContain("[T] starts 2026-03-05");
    const bad = convertMermaid("gantt\ndateFormat X\nT :a, 1700000000, 2d");
    expect("dropped" in bad && bad.dropped.join("\n")).toContain("not supported");
    const mismatch = gantt("gantt\ndateFormat DD-MM-YYYY\nT :a, 2026-03-05, 2d");
    expect(mismatch.dropped.join("\n")).toContain("does not match the date format DD-MM-YYYY");
  });

  it("converts weeks, months, years and reports hours and minutes", () => {
    const { source, dropped } = gantt(`gantt
    dateFormat YYYY-MM-DD
    A :a, 2026-01-05, 2w
    B :b, after a, 1M
    C :c, after b, 1y
    D :d, after c, 36h
    E :e, after d, 90m
    F :f, after e, 1d`);
    expect(source).toContain("[A] lasts 2 weeks");
    expect(source).toContain("[B] lasts 1 month");
    expect(source).toContain("[C] lasts 12 months");
    expect(source).toContain("[D] lasts 2 days");
    expect(source).toContain("[E] lasts 1 day");
    expect(dropped).toEqual([expect.stringMatching(/^Lines 6, 7: durations in hours/)]);
  });

  it("chains a task that starts after several tasks to the one that ends last", () => {
    const { source, dropped } = gantt(`gantt
    dateFormat YYYY-MM-DD
    A :a, 2026-01-05, 3d
    B :b, 2026-01-05, 10d
    C :c, after a b, 2d`);
    expect(source).toContain("[C] starts at [B]'s end");
    expect(dropped).toEqual([expect.stringContaining("Line 5")]);
  });

  it("starts the project at the earliest date when the first task has none", () => {
    const { source, dropped } = gantt("gantt\nFirst :2d\nSecond :a, 2026-02-02, 1d");
    expect(source).toContain("Project starts 2026-02-02");
    expect(dropped).toEqual([expect.stringContaining("project start")]);
  });

  it("names tasks uniquely and removes brackets", () => {
    const { source, dropped } = gantt("gantt\nT :a, 2026-01-05, 1d\nT :b, after a, 1d\nUse [x] :c, after b, 1d");
    expect(source).toContain("[T] starts 2026-01-05");
    expect(source).toContain("[T (2)] starts at [T]'s end");
    expect(source).toContain("[Use (x)] starts at [T (2)]'s end");
    expect(dropped.length).toBe(2);
  });

  it("reports what it cannot carry over", () => {
    const { source, dropped } = gantt(`gantt
    axisFormat %m/%d
    todayMarker off
    tickInterval 1week
    click a href "https://example.com"
    garbage line
    Task :a, 2026-01-05, until zzz
    Bad :b, after nothing, 2d`);
    expect(source).toContain("[Task] lasts 1 day");
    const text = dropped.join("\n");
    for (const line of ["Line 2", "Line 3", "Line 4", "Line 5", "Line 6", "Line 7", "Line 8"])
      expect(text).toContain(line);
  });

  it("reads inclusive end dates", () => {
    expect(gantt("gantt\ninclusiveEndDates\nT :a, 2026-01-05, 2026-01-07").source).toContain("[T] lasts 3 days");
  });

  it("handles sections only, an empty chart and tasks without a title", () => {
    expect(gantt("gantt\nsection Empty").source).toBe("@startgantt\n-- Empty --\n@endgantt\n");
    expect(gantt("gantt").source).toBe("@startgantt\n@endgantt\n");
    expect(gantt("gantt\n :a, 2026-01-05, 1d").source).toContain("[Task 1] starts 2026-01-05");
  });

  it("converts a realistic project plan", () => {
    const { source, dropped, parsed } = gantt(`%% Q1 plan
---
title: Website relaunch
---
gantt
    dateFormat YYYY-MM-DD
    excludes weekends
    section Design
    Wireframes      :done,    des1, 2026-01-05, 5d
    Visual design   :active,  des2, after des1, 10d
    Design review   :milestone, rev, after des2, 0d
    section Build
    Frontend        :crit, fe, after rev, 3w
    Backend         :be, after rev, 2w
    Integration     :crit, after fe be, 1w
    section Launch
    Go live         :milestone, 2026-03-02, 0d`);
    expect(source.split("\n").slice(0, 4)).toEqual([
      "@startgantt",
      "title Website relaunch",
      "sunday are closed",
      "saturday are closed",
    ]);
    expect(source).toContain("[Integration] starts at [Frontend]'s end");
    expect(source).toContain("-- Launch --\n[Go live] happens 2026-03-02");
    expect(dropped).toHaveLength(2); // active colour, several dependencies
    expect(parsed.document.tasks.map((task) => task.label)).toContain("Design review");
  });
});
