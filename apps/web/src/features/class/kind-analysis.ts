import { classAiEditRange, classAiSelectionRange } from "./class-ai";
import {
  collectClassSymbolOccurrences,
  parseClassDiagram,
  updateClassRelationship,
} from "@plantuml-studio/diagram-class";
import { classCompletions, classDiagnostics, classQuickFixes } from "../../class-language";
import { bulkCollector, endLine, mergeRanges } from "../../diagram-bulk-shared";
import { kindAnalysis } from "../../kind-analysis-types";
import { plantUmlClassHighlightStyle, plantUmlClassMode } from "../../plantuml-class-mode";

/** Analysis slots for the class and component kinds (they share one editor and one parser). */
export const classAnalysis = kindAnalysis({
  language: { mode: plantUmlClassMode, highlights: plantUmlClassHighlightStyle, completions: classCompletions },
  diagnostics: { diagnostics: classDiagnostics, quickFixes: classQuickFixes },
  symbols: (context) => collectClassSymbolOccurrences(context.source, context.classDiagram),
  aiRange: {
    selected: (context) => classAiSelectionRange(context.classSelection),
    symbol: (key, context) => classAiEditRange(context.classDocument, key),
  },
  bulk: {
    items(source) {
      const { items, add } = bulkCollector();
      const doc = parseClassDiagram(source);
      doc.entities.forEach((item) =>
        add("data-class-object-id", item, true, true, item.sourceRange, undefined, item.openRange),
      );
      doc.packages.forEach((item) =>
        add("data-class-object-id", item, true, false, item.sourceRange, undefined, item.openRange),
      );
      doc.relationships.forEach((item) =>
        add("data-class-object-id", item, true, false, item.sourceRange, (color) =>
          updateClassRelationship(source, doc, item, { ...item, color }),
        ),
      );
      doc.notes.forEach((item) => add("data-class-object-id", item));
      return items;
    },
    occurrences: (source) => collectClassSymbolOccurrences(source, parseClassDiagram(source)),
    copyPlan(source) {
      return {
        implicit: [],
        related(ranges, includes) {
          // Keep edges and attached notes between the copied declarations, without pulling external elements in.
          const doc = parseClassDiagram(source);
          const ids = new Set(doc.entities.filter((item) => includes(item.sourceRange)).map((item) => item.id));
          const edges = doc.relationships.filter((item) => ids.has(item.from) && ids.has(item.to));
          const edgeIds = new Set(edges.map((item) => item.id));
          return mergeRanges([
            ...ranges,
            ...edges.map((item) => endLine(source, item.sourceRange)),
            ...doc.notes
              .filter((item) => !!item.targetId && (ids.has(item.targetId) || edgeIds.has(item.targetId)))
              .map((item) => endLine(source, item.sourceRange)),
          ]);
        },
      };
    },
  },
  format: { controlBlocks: false, braceBlocks: true, looseBraces: false, declarations: true },
});
