import { collectStateSymbolOccurrences, parseState } from "@plantuml-studio/diagram-state";
import { copyStateItems, stateBulkEntries } from "../../diagram-bulk-state";
import { kindAnalysis } from "../../kind-analysis-types";
import { plantUmlStateHighlightStyle, plantUmlStateMode } from "../../plantuml-state-mode";
import { stateCompletions, stateDiagnostics, stateQuickFixes } from "../../state-language";
import { stateAiEditRange } from "./state-forms";

/** Analysis slots for the state kind. */
export const stateAnalysis = kindAnalysis({
  language: { mode: plantUmlStateMode, highlights: plantUmlStateHighlightStyle, completions: stateCompletions },
  diagnostics: { diagnostics: stateDiagnostics, quickFixes: stateQuickFixes },
  symbols: (context) => collectStateSymbolOccurrences(context.source, parseState(context.source)),
  aiRange: {
    selected: (context) => stateAiEditRange(context.state.document, context.state.selectedKey),
    symbol: (key, context) => stateAiEditRange(context.state.document, key),
  },
  bulk: {
    items: (source) => stateBulkEntries(source).map((entry) => entry.item),
    occurrences: (source) => collectStateSymbolOccurrences(source, parseState(source)),
    copyWhole: copyStateItems,
  },
  format: { controlBlocks: false, braceBlocks: true, looseBraces: false, declarations: true },
});
