import {
  collectWbsSymbolOccurrences,
  parseWbs,
  updateWbsNode,
  updateWbsRelationshipColor,
} from "@plantuml-studio/diagram-wbs";
import { bulkCollector, endLine, mergeRanges } from "../../diagram-bulk-shared";
import { kindAnalysis } from "../../kind-analysis-types";
import { plantUmlWbsHighlightStyle, plantUmlWbsMode } from "../../plantuml-wbs-mode";
import { wbsCompletions, wbsDiagnostics, wbsQuickFixes } from "../../wbs-language";
import { treeAiEditRange } from "../mindmap/mindmap-ai";

/** Analysis slots for the WBS kind. */
export const wbsAnalysis = kindAnalysis({
  language: { mode: plantUmlWbsMode, highlights: plantUmlWbsHighlightStyle, completions: wbsCompletions },
  diagnostics: { diagnostics: wbsDiagnostics, quickFixes: (source) => wbsQuickFixes(source) },
  symbols: (context) => collectWbsSymbolOccurrences(context.source, context.wbs),
  aiRange: {
    selected: (context) => treeAiEditRange(context.wbs.document, context.wbs.selectedNodeId),
    symbol: (key, context) => treeAiEditRange(context.wbs.document, key),
  },
  bulk: {
    items(source) {
      const { items, add } = bulkCollector();
      const doc = parseWbs(source);
      doc.nodes.forEach((item) =>
        add("data-wbs-node-id", item, true, true, item.subtreeRange, (color) =>
          updateWbsNode(source, item, {
            label: item.label,
            color,
            ...(item.textColor ? { textColor: item.textColor } : {}),
            ...(item.stereotype ? { stereotype: item.stereotype } : {}),
            ...(item.link ? { link: item.link } : {}),
            ...(item.icon ? { icon: item.icon } : {}),
          }),
        ),
      );
      doc.relationships.forEach((item) =>
        add("data-wbs-relationship-id", item, true, false, item.sourceRange, (color) =>
          updateWbsRelationshipColor(source, item, color),
        ),
      );
      return items;
    },
    occurrences: (source) => collectWbsSymbolOccurrences(source, parseWbs(source)),
    stereotype(source, item, value) {
      const node = parseWbs(source).nodes.find((node) => node.id === item.id)!;
      const { side: _side, ...input } = node;
      return updateWbsNode(source, node, { ...input, stereotype: value });
    },
    copyPlan(source) {
      return {
        implicit: [],
        related(ranges, includes) {
          const doc = parseWbs(source);
          const aliases = new Set(doc.nodes.filter((item) => includes(item.sourceRange)).map((item) => item.alias));
          return mergeRanges([
            ...ranges,
            ...doc.relationships
              .filter((item) => aliases.has(item.from) && aliases.has(item.to))
              .map((item) => endLine(source, item.sourceRange)),
          ]);
        },
      };
    },
    pasteTree: { parse: (source) => parseWbs(source), rootsAllowed: false },
  },
  format: {
    controlBlocks: false,
    braceBlocks: false,
    looseBraces: false,
    declarations: false,
    hooks: () => import("./kind-format").then((module) => module.wbsFormat),
  },
});
