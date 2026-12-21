import { collectC4SymbolOccurrences } from "@plantuml-studio/diagram-c4";
import { c4Completions, c4Diagnostics, c4QuickFixes } from "../../c4-language";
import { c4BulkItems, changeC4Tags, copyC4Items } from "../../diagram-bulk-c4";
import { kindAnalysis } from "../../kind-analysis-types";
import { plantUmlC4HighlightStyle, plantUmlC4Mode } from "../../plantuml-c4-mode";
import { c4AiEditRange } from "./c4-forms";

/** Analysis slots for the C4 kind. */
export const c4Analysis = kindAnalysis({
  language: { mode: plantUmlC4Mode, highlights: plantUmlC4HighlightStyle, completions: c4Completions },
  diagnostics: { diagnostics: c4Diagnostics, quickFixes: c4QuickFixes },
  symbols: (context) => collectC4SymbolOccurrences(context.source),
  aiRange: {
    selected: (context) => c4AiEditRange(context.c4.document, context.c4.selectedKey),
    symbol: (key, context) => c4AiEditRange(context.c4.document, key),
  },
  bulk: {
    items: c4BulkItems,
    occurrences: (source) => collectC4SymbolOccurrences(source),
    changeTags: changeC4Tags,
    copyWhole: copyC4Items,
  },
  format: { controlBlocks: false, braceBlocks: true, looseBraces: false, declarations: true },
});
