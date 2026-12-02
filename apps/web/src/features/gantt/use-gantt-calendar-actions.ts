import { useCallback } from "react";
import { parseGantt } from "@plantuml-studio/diagram-gantt";
import { removeLegend, synchronizeLegend } from "../../legend";
import {
  parseProjectSettings,
  projectSettingsProblem,
  updateProjectSettings,
  type ProjectSettings,
} from "../../project-settings";

interface Options {
  source: string;
  highlightDate: string | undefined;
  commit(source: string, description: string): boolean;
  setHighlightDate(date: string | undefined): void;
  closeDateMenu(): void;
  report(message: string): void;
}

export function useGanttCalendarActions(options: Options) {
  const { source, highlightDate, commit, setHighlightDate, closeDateMenu, report } = options;

  const applyTimelineDateHighlight = useCallback(
    (color: string) => {
      if (!highlightDate) return;
      const settings = parseProjectSettings(source);
      const existing = settings.dateRules.find(
        (rule) => rule.state === "colored" && rule.from === highlightDate && rule.to === highlightDate,
      );
      settings.dateRules = existing
        ? settings.dateRules.map((rule) => (rule.id === existing.id ? { ...rule, color } : rule))
        : [
            ...settings.dateRules,
            {
              id: `highlight-${highlightDate}`,
              from: highlightDate,
              to: highlightDate,
              state: "colored",
              color,
            },
          ];
      if (!commit(updateProjectSettings(source, settings), `Highlight ${highlightDate}`)) return;
      setHighlightDate(undefined);
      report(`Highlighted ${highlightDate}`);
    },
    [commit, highlightDate, report, setHighlightDate, source],
  );

  const clearTimelineDateHighlight = useCallback(() => {
    if (!highlightDate) return;
    const settings = parseProjectSettings(source);
    const remaining = settings.dateRules.filter(
      (rule) => !(rule.state === "colored" && rule.from === highlightDate && rule.to === highlightDate),
    );
    if (remaining.length === settings.dateRules.length) {
      setHighlightDate(undefined);
      return;
    }
    settings.dateRules = remaining;
    if (!commit(updateProjectSettings(source, settings), `Clear highlight ${highlightDate}`)) return;
    setHighlightDate(undefined);
    report(`Cleared highlight for ${highlightDate}`);
  }, [commit, highlightDate, report, setHighlightDate, source]);

  const applyTimelineDateClosed = useCallback(
    (date: string) => {
      const settings = parseProjectSettings(source);
      const existing = settings.dateRules.find(
        (rule) => rule.from === date && rule.to === date && rule.state !== "colored",
      );
      settings.dateRules = existing
        ? settings.dateRules.map((rule) => (rule.id === existing.id ? { ...rule, state: "closed" } : rule))
        : [...settings.dateRules, { id: `closed-${date}`, from: date, to: date, state: "closed" as const }];
      if (!commit(updateProjectSettings(source, settings), `Close ${date}`)) return;
      closeDateMenu();
      report(`Marked ${date} as a closed day`);
    },
    [closeDateMenu, commit, report, source],
  );

  const clearTimelineDateSetting = useCallback(
    (date: string) => {
      const settings = parseProjectSettings(source);
      const remaining = settings.dateRules.filter((rule) => !(rule.from === date && rule.to === date));
      if (remaining.length === settings.dateRules.length) {
        closeDateMenu();
        return;
      }
      settings.dateRules = remaining;
      if (!commit(updateProjectSettings(source, settings), `Clear date setting ${date}`)) return;
      closeDateMenu();
      report(`Cleared the date setting for ${date}`);
    },
    [closeDateMenu, commit, report, source],
  );

  const applyProjectSettings = useCallback(
    (value: ProjectSettings) => {
      const problem = projectSettingsProblem(value);
      if (problem) {
        report(problem);
        return;
      }
      const settingsSource = updateProjectSettings(source, value);
      const nextSource = value.showLegend
        ? synchronizeLegend(settingsSource, parseGantt(settingsSource).document.tasks)
        : removeLegend(settingsSource);
      // The inspector stays open: edits apply as they are made and Undo reverts each one.
      if (!commit(nextSource, "Update project calendar")) return;
      report("Updated project calendar");
    },
    [commit, report, source],
  );

  return {
    applyTimelineDateHighlight,
    clearTimelineDateHighlight,
    applyTimelineDateClosed,
    clearTimelineDateSetting,
    applyProjectSettings,
  };
}
