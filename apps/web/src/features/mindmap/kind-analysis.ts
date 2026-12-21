import {
  collectMindmapSymbolOccurrences,
  parseMindmap,
  MINDMAP_MARKDOWN_UNAVAILABLE,
} from "@plantuml-studio/diagram-mindmap";
import { mindmapBulkItems, restyleMindmapNodes } from "../../diagram-bulk-mindmap";
import { kindAnalysis } from "../../kind-analysis-types";
import { mindmapCompletions, mindmapDiagnostics, mindmapQuickFixes } from "../../mindmap-language";
import { plantUmlMindmapHighlightStyle, plantUmlMindmapMode } from "../../plantuml-mindmap-mode";
import { mindmapAiEditRange } from "./mindmap-ai";

/** Analysis slots for the mindmap kind. */
export const mindmapAnalysis = kindAnalysis({
  language: {
    mode: plantUmlMindmapMode,
    highlights: plantUmlMindmapHighlightStyle,
    completions: mindmapCompletions,
  },
  diagnostics: { diagnostics: mindmapDiagnostics, quickFixes: mindmapQuickFixes },
  symbols: (context) => collectMindmapSymbolOccurrences(context.source, parseMindmap(context.source)),
  aiRange: {
    selected: (context) => mindmapAiEditRange(context.mindmap.document, context.mindmap.selectedNodeId),
    symbol: (key, context) => mindmapAiEditRange(context.mindmap.document, key),
  },
  bulk: {
    items: mindmapBulkItems,
    // The old occurrence switch had no mindmap branch: a paste into a mindmap renames nothing.
    occurrences: () => [],
    restyle: restyleMindmapNodes,
    copyGuard(selected) {
      if (selected.some((item) => !item.deletable)) throw new Error(MINDMAP_MARKDOWN_UNAVAILABLE);
    },
    pasteGuard(source) {
      if (parseMindmap(source).nodes.some((node) => node.markdown)) throw new Error(MINDMAP_MARKDOWN_UNAVAILABLE);
    },
    pasteTree: { parse: (source) => parseMindmap(source), rootsAllowed: true },
  },
  format: {
    controlBlocks: false,
    braceBlocks: false,
    looseBraces: false,
    declarations: false,
    hooks: () => import("./kind-format").then((module) => module.mindmapFormat),
  },
});
