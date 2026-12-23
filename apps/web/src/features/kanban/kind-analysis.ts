import { parseKanban } from "@plantuml-studio/diagram-kanban";
import { kindAnalysis } from "../../kind-analysis-types";
import { plantUmlWbsHighlightStyle, plantUmlWbsMode } from "../../plantuml-wbs-mode";
import { wbsCompletions, wbsQuickFixes } from "../../wbs-language";
import { wbsAnalysis } from "../wbs/kind-analysis";

/** A board has WBS lines, so it is written, highlighted and formatted like WBS. Its problems add the column limits. */
export const kanbanAnalysis = kindAnalysis({
  language: { mode: plantUmlWbsMode, highlights: plantUmlWbsHighlightStyle, completions: wbsCompletions },
  diagnostics: {
    diagnostics: (source) =>
      parseKanban(source).diagnostics.map((item) => ({
        from: item.range.from,
        to: item.range.to,
        severity: item.severity,
        message: item.message,
        source: "PlantUML Kanban",
      })),
    quickFixes: (source) => wbsQuickFixes(source, "kanban"),
  },
  symbols: "none",
  // A board uses the WBS selection: a card with its sub-items, a column with its cards.
  aiRange: wbsAnalysis.aiRange,
  bulk: "none",
  format: {
    controlBlocks: false,
    braceBlocks: false,
    looseBraces: false,
    declarations: false,
    hooks: () => import("../wbs/kind-format").then((module) => module.wbsFormat),
  },
});
