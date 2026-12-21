import {
  collectUseCaseSymbolOccurrences,
  insertUseCaseElement,
  parseUseCase,
  updateUseCaseElement,
  updateUseCaseRelationship,
} from "@plantuml-studio/diagram-usecase";
import { bulkCollector, endLine, mergeRanges } from "../../diagram-bulk-shared";
import { kindAnalysis } from "../../kind-analysis-types";
import { plantUmlUseCaseHighlightStyle, plantUmlUseCaseMode } from "../../plantuml-usecase-mode";
import {
  getUseCaseQuickFixes,
  useCaseCompletions,
  useCaseDiagnostics as collectUseCaseDiagnostics,
} from "../../usecase-language";
import { usecaseAiEditRange, usecaseAiSelectionRange } from "./usecase-ai";

/** Analysis slots for the use case kind. */
export const usecaseAnalysis = kindAnalysis({
  language: { mode: plantUmlUseCaseMode, highlights: plantUmlUseCaseHighlightStyle, completions: useCaseCompletions },
  diagnostics: { diagnostics: collectUseCaseDiagnostics, quickFixes: getUseCaseQuickFixes },
  symbols: (context) => collectUseCaseSymbolOccurrences(context.source, context.useCase),
  aiRange: {
    selected: (context) => usecaseAiSelectionRange(context.useCaseSelection),
    symbol: (key, context) => usecaseAiEditRange(context.useCaseDocument, key),
  },
  bulk: {
    items(source) {
      const { items, add } = bulkCollector();
      const doc = parseUseCase(source);
      doc.elements.forEach((item) => add("data-usecase-object-id", item, true, true));
      doc.packages.forEach((item) =>
        add("data-usecase-object-id", item, true, true, item.sourceRange, undefined, item.openRange),
      );
      doc.relationships.forEach((item) =>
        add("data-usecase-object-id", item, true, false, item.sourceRange, (color) =>
          updateUseCaseRelationship(source, doc, item, { ...item, color }),
        ),
      );
      doc.notes.forEach((item) => add("data-usecase-object-id", item));
      return items;
    },
    occurrences: (source) => collectUseCaseSymbolOccurrences(source, parseUseCase(source)),
    materialize(source, selected, mode, value, color) {
      let materialized = source;
      for (const selectedItem of selected) {
        const doc = parseUseCase(materialized);
        const element = doc.elements.find((element) => element.id === selectedItem.id);
        if (element?.implicit)
          materialized = updateUseCaseElement(materialized, doc, element, {
            ...element,
            [mode]: mode === "color" ? color : value,
          });
      }
      return materialized;
    },
    copyPlan(source, selected) {
      const implicit = parseUseCase(source).elements.filter(
        (item) => item.implicit && selected.some((selected) => selected.id === item.id),
      );
      return {
        implicit: implicit.map((item) => ({ id: item.id, text: insertUseCaseElement("", item).trimEnd() })),
        related(ranges, includes) {
          // Keep edges and attached notes between the copied declarations, without pulling external elements in.
          const doc = parseUseCase(source);
          const ids = new Set([
            ...implicit.map((item) => item.id),
            ...doc.elements.filter((item) => includes(item.sourceRange)).map((item) => item.id),
          ]);
          const edges = doc.relationships.filter((item) => ids.has(item.from) && ids.has(item.to));
          return mergeRanges([
            ...ranges,
            ...edges.map((item) => endLine(source, item.sourceRange)),
            ...doc.notes
              .filter((item) => item.targetIds.length > 0 && item.targetIds.every((id) => ids.has(id)))
              .map((item) => endLine(source, item.sourceRange)),
          ]);
        },
      };
    },
  },
  format: { controlBlocks: false, braceBlocks: true, looseBraces: false, declarations: true },
});
