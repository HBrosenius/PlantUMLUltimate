import { ganttSymbolOccurrences } from "@plantuml-studio/diagram-gantt";
import { ganttCompletions, ganttDiagnostics, ganttQuickFixes } from "../../gantt-language";
import { kindAnalysis } from "../../kind-analysis-types";
import { plantUmlGanttHighlightStyle, plantUmlGanttMode } from "../../plantuml-gantt-mode";

/** Analysis slots for the Gantt kind. Bulk operations are not available: Gantt has its own task selection. */
export const ganttAnalysis = kindAnalysis({
  language: { mode: plantUmlGanttMode, highlights: plantUmlGanttHighlightStyle, completions: ganttCompletions },
  diagnostics: {
    diagnostics(source, parse) {
      const parsed = parse(source);
      const preserved = new Set(
        parsed.diagnostics
          .filter((item) => item.code === "unsupported-syntax")
          .map((item) => `${item.range.from}:${item.range.to}`),
      );
      return ganttDiagnostics(source, parsed).filter((item) => !preserved.has(`${item.from}:${item.to}`));
    },
    quickFixes: (source, parse) => ganttQuickFixes(source, parse(source)),
  },
  symbols: (context) => ganttSymbolOccurrences(context.source, context.gantt),
  aiRange: {
    selected: (context) => context.selectedTaskRange,
    symbol: (key, context) => context.ganttTaskRanges.get(key)?.sourceRange,
  },
  bulk: "none",
  format: {
    controlBlocks: false,
    braceBlocks: false,
    looseBraces: true,
    declarations: false,
    hooks: () => import("./kind-format").then((module) => module.ganttFormat),
  },
});
