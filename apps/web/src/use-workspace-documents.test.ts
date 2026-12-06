import { afterEach, describe, expect, it, vi } from "vitest";
import { parseGantt } from "@plantuml-studio/diagram-gantt";
import { parseGanttCalendar } from "./gantt-calendar";
import { resolveTaskDates } from "./gantt-schedule";
import {
  DEFAULT_ACTIVITY_SOURCE,
  DEFAULT_CLASS_SOURCE,
  DEFAULT_COMPONENT_SOURCE,
  DEFAULT_SEQUENCE_SOURCE,
  createDefaultGanttSource,
  DEFAULT_USECASE_SOURCE,
  DEFAULT_WBS_SOURCE,
} from "./model";
import { diagramKindDisplayName, starterSource } from "./use-workspace-documents";

describe("new workspace documents", () => {
  it("maps every diagram kind to its starter source", () => {
    expect(
      ["gantt", "sequence", "usecase", "class", "component", "activity", "wbs"].map((kind) =>
        starterSource(kind as Parameters<typeof starterSource>[0]),
      ),
    ).toEqual([
      createDefaultGanttSource(),
      DEFAULT_SEQUENCE_SOURCE,
      DEFAULT_USECASE_SOURCE,
      DEFAULT_CLASS_SOURCE,
      DEFAULT_COMPONENT_SOURCE,
      DEFAULT_ACTIVITY_SOURCE,
      DEFAULT_WBS_SOURCE,
    ]);
  });

  it("uses product-facing diagram names", () => {
    expect(diagramKindDisplayName("usecase")).toBe("Use Case");
    expect(diagramKindDisplayName("wbs")).toBe("WBS");
    expect(diagramKindDisplayName("gantt")).toBe("Gantt");
    expect(diagramKindDisplayName("c4")).toBe("C4");
  });
});

describe("Gantt starter dates", () => {
  afterEach(() => vi.useRealTimers());

  it.each([
    [new Date(2026, 9, 6, 12), "2026-09-29"],
    [new Date(2026, 0, 3, 23, 59), "2025-12-29"],
    [new Date(2024, 2, 5, 0, 1), "2024-02-27"],
  ])(
    "uses calendar offsets across month and year boundaries, moving weekend dates to Monday, for %s",
    (today, start) => {
      const source = createDefaultGanttSource(today);
      expect(source).toContain(`Project starts ${start}`);
      expect(source).toContain(`[Architecture] on {Alice} starts ${start}`);
      expect(source).toContain("today is colored in #AAF");
      expect(source).toContain("saturday are closed\nsunday are closed");
    },
  );

  it.each([
    ["Monday", new Date(2026, 10, 2, 12)],
    ["Friday", new Date(2026, 10, 6, 12)],
    ["Saturday", new Date(2026, 10, 7, 12)],
    ["Sunday", new Date(2026, 10, 8, 12)],
  ])("shows dependencies, people and a milestone, cleanly parsed and scheduled, on a %s", (_day, today) => {
    const source = createDefaultGanttSource(today);
    const { document, diagnostics } = parseGantt(source);
    expect(diagnostics).toEqual([]);
    expect(document.tasks.length).toBeGreaterThanOrEqual(5);
    expect(document.tasks.length).toBeLessThanOrEqual(6);
    expect(document.dependencies.length).toBeGreaterThanOrEqual(2);
    expect(document.tasks.some((task) => (task.resources?.length ?? 0) > 0)).toBe(true);
    expect(document.tasks.some((task) => task.milestone)).toBe(true);
    const dates = resolveTaskDates(
      document.tasks,
      document.dependencies,
      document.projectStart?.value,
      parseGanttCalendar(source),
    );
    for (const task of document.tasks) {
      const resolved = dates.get(task.id);
      expect(resolved?.issue).toBeUndefined();
      for (const date of [resolved?.start, resolved?.end]) {
        expect(date).toBeDefined();
        expect([1, 2, 3, 4, 5]).toContain(new Date(`${date}T00:00:00Z`).getUTCDay());
      }
    }
  });

  it("never starts a sample task on a closed weekend day", () => {
    for (let day = 1; day <= 14; day += 1) {
      const source = createDefaultGanttSource(new Date(2026, 10, day, 12));
      for (const [, date] of source.matchAll(/starts (\d{4}-\d{2}-\d{2})/g)) {
        expect([1, 2, 3, 4, 5]).toContain(new Date(`${date}T00:00:00Z`).getUTCDay());
      }
    }
  });

  it("uses the current date each time a Gantt diagram is created", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 9, 6, 23, 59));
    const first = starterSource("gantt");
    expect(first).toContain("Project starts 2026-09-29");
    vi.setSystemTime(new Date(2026, 9, 7, 0, 1));
    expect(starterSource("gantt")).toContain("Project starts 2026-09-30");
    expect(first).toContain("Project starts 2026-09-29");
  });
});
