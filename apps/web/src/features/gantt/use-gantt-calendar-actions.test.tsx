// @vitest-environment jsdom

import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { parseProjectSettings, type ProjectSettings } from "../../project-settings";
import { useGanttCalendarActions } from "./use-gantt-calendar-actions";

const SOURCE = `@startgantt
Project starts 2026-10-05
[Design] starts 2026-10-05
[Design] lasts 3 days
@endgantt`;

function setup(source = SOURCE, highlightDate: string | undefined = undefined, commitOk = true) {
  const commit = vi.fn(() => commitOk);
  const fns = { commit, setHighlightDate: vi.fn(), closeDateMenu: vi.fn(), report: vi.fn() };
  const { result } = renderHook(() => useGanttCalendarActions({ source, highlightDate, ...fns }));
  return { actions: result.current, ...fns };
}

const committed = (commit: ReturnType<typeof vi.fn>) => commit.mock.calls[0]![0] as string;

describe("useGanttCalendarActions", () => {
  describe("highlighting a date", () => {
    it("adds a coloured one-day rule, clears the pick and reports", () => {
      const { actions, commit, setHighlightDate, report } = setup(SOURCE, "2026-10-07");
      actions.applyTimelineDateHighlight("LightYellow");
      expect(commit).toHaveBeenCalledWith(expect.any(String), "Highlight 2026-10-07");
      expect(committed(commit)).toContain("2026-10-07 is colored in LightYellow");
      expect(setHighlightDate).toHaveBeenCalledWith(undefined);
      expect(report).toHaveBeenCalledWith("Highlighted 2026-10-07");
    });

    it("recolours an existing highlight instead of adding another", () => {
      const first = setup(SOURCE, "2026-10-07");
      first.actions.applyTimelineDateHighlight("LightYellow");
      const withRule = committed(first.commit);
      const { actions, commit } = setup(withRule, "2026-10-07");
      actions.applyTimelineDateHighlight("Pink");
      const next = committed(commit);
      expect(next).toContain("is colored in Pink");
      expect(next).not.toContain("LightYellow");
      expect(parseProjectSettings(next).dateRules).toHaveLength(1);
    });

    it("does nothing without a picked date, and keeps the pick when the commit is refused", () => {
      const none = setup(SOURCE, undefined);
      none.actions.applyTimelineDateHighlight("Pink");
      expect(none.commit).not.toHaveBeenCalled();
      const refused = setup(SOURCE, "2026-10-07", false);
      refused.actions.applyTimelineDateHighlight("Pink");
      expect(refused.setHighlightDate).not.toHaveBeenCalled();
      expect(refused.report).not.toHaveBeenCalled();
    });

    it("clears an existing highlight", () => {
      const first = setup(SOURCE, "2026-10-07");
      first.actions.applyTimelineDateHighlight("Pink");
      const { actions, commit, setHighlightDate, report } = setup(committed(first.commit), "2026-10-07");
      actions.clearTimelineDateHighlight();
      expect(commit).toHaveBeenCalledWith(expect.any(String), "Clear highlight 2026-10-07");
      expect(committed(commit)).not.toContain("colored");
      expect(setHighlightDate).toHaveBeenCalledWith(undefined);
      expect(report).toHaveBeenCalledWith("Cleared highlight for 2026-10-07");
    });

    it("only drops the pick when the date has no highlight, or does nothing without a pick", () => {
      const { actions, commit, setHighlightDate, report } = setup(SOURCE, "2026-10-07");
      actions.clearTimelineDateHighlight();
      expect(commit).not.toHaveBeenCalled();
      expect(setHighlightDate).toHaveBeenCalledWith(undefined);
      expect(report).not.toHaveBeenCalled();
      const none = setup(SOURCE, undefined);
      none.actions.clearTimelineDateHighlight();
      expect(none.setHighlightDate).not.toHaveBeenCalled();
    });

    it("keeps the pick when the clear commit is refused", () => {
      const first = setup(SOURCE, "2026-10-07");
      first.actions.applyTimelineDateHighlight("Pink");
      const { actions, setHighlightDate } = setup(committed(first.commit), "2026-10-07", false);
      actions.clearTimelineDateHighlight();
      expect(setHighlightDate).not.toHaveBeenCalled();
    });
  });

  describe("closing a date", () => {
    it("marks the date closed and closes the menu", () => {
      const { actions, commit, closeDateMenu, report } = setup();
      actions.applyTimelineDateClosed("2026-10-08");
      expect(commit).toHaveBeenCalledWith(expect.any(String), "Close 2026-10-08");
      expect(committed(commit)).toContain("2026-10-08 is closed");
      expect(closeDateMenu).toHaveBeenCalledOnce();
      expect(report).toHaveBeenCalledWith("Marked 2026-10-08 as a closed day");
    });

    it("turns an open-day exception into a closed day rather than duplicating", () => {
      const withOpen = SOURCE.replace("@endgantt", "2026-10-10 is open\n@endgantt");
      const { actions, commit } = setup(withOpen);
      actions.applyTimelineDateClosed("2026-10-10");
      const rules = parseProjectSettings(committed(commit)).dateRules;
      expect(rules).toHaveLength(1);
      expect(rules[0]!.state).toBe("closed");
    });

    it("leaves the menu open when the commit is refused", () => {
      const { actions, closeDateMenu, report } = setup(SOURCE, undefined, false);
      actions.applyTimelineDateClosed("2026-10-08");
      expect(closeDateMenu).not.toHaveBeenCalled();
      expect(report).not.toHaveBeenCalled();
    });
  });

  describe("clearing a date setting", () => {
    const closed = SOURCE.replace("@endgantt", "2026-10-08 is closed\n@endgantt");

    it("removes the rule for the date", () => {
      const { actions, commit, closeDateMenu, report } = setup(closed);
      actions.clearTimelineDateSetting("2026-10-08");
      expect(commit).toHaveBeenCalledWith(expect.any(String), "Clear date setting 2026-10-08");
      expect(committed(commit)).not.toContain("is closed");
      expect(closeDateMenu).toHaveBeenCalledOnce();
      expect(report).toHaveBeenCalledWith("Cleared the date setting for 2026-10-08");
    });

    it("just closes the menu when the date has no rule", () => {
      const { actions, commit, closeDateMenu, report } = setup(closed);
      actions.clearTimelineDateSetting("2026-11-01");
      expect(commit).not.toHaveBeenCalled();
      expect(closeDateMenu).toHaveBeenCalledOnce();
      expect(report).not.toHaveBeenCalled();
    });

    it("leaves the menu open when the commit is refused", () => {
      const { actions, closeDateMenu } = setup(closed, undefined, false);
      actions.clearTimelineDateSetting("2026-10-08");
      expect(closeDateMenu).not.toHaveBeenCalled();
    });
  });

  describe("applyProjectSettings", () => {
    const settings = (over: Partial<ProjectSettings> = {}): ProjectSettings => ({
      ...parseProjectSettings(SOURCE),
      ...over,
    });

    it("reports a problem and commits nothing", () => {
      const { actions, commit, report } = setup();
      actions.applyProjectSettings(settings({ scaleZoom: "0" }));
      expect(report).toHaveBeenCalledWith("Time-axis spacing must be a positive whole number");
      expect(commit).not.toHaveBeenCalled();
    });

    it("commits updated settings as one change", () => {
      const { actions, commit, report } = setup();
      actions.applyProjectSettings(settings({ scale: "weekly", showLegend: false }));
      expect(commit).toHaveBeenCalledWith(expect.any(String), "Update project calendar");
      expect(committed(commit)).toContain("weekly");
      expect(report).toHaveBeenCalledWith("Updated project calendar");
    });

    it("keeps the legend when asked, and marks it hidden when not", () => {
      const withLegend = setup();
      withLegend.actions.applyProjectSettings(settings({ showLegend: true }));
      expect(committed(withLegend.commit)).not.toContain("legend hidden");
      const without = setup(committed(withLegend.commit));
      without.actions.applyProjectSettings(settings({ showLegend: false }));
      expect(committed(without.commit)).toContain("legend hidden");
    });

    it("stays quiet when the commit is refused", () => {
      const { actions, report } = setup(SOURCE, undefined, false);
      actions.applyProjectSettings(settings());
      expect(report).not.toHaveBeenCalled();
    });
  });
});
