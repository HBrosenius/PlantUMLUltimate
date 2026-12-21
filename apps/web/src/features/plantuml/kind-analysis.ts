import { kindAnalysis } from "../../kind-analysis-types";
import {
  plantUmlGenericCompletions,
  plantUmlGenericHighlightStyle,
  plantUmlGenericMode,
} from "../../plantuml-generic-mode";

/** The generic kind has editor support only: no diagnostics, symbols, AI range, bulk operations or formatter of its own. */
export const plantumlAnalysis = kindAnalysis({
  language: {
    mode: plantUmlGenericMode,
    highlights: plantUmlGenericHighlightStyle,
    completions: plantUmlGenericCompletions,
  },
  diagnostics: "none",
  symbols: "none",
  aiRange: "none",
  bulk: "none",
  format: { unavailable: "This diagram type's" },
});
