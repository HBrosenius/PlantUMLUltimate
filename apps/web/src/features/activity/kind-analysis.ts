import {
  collectActivitySymbolOccurrences,
  parseActivity,
  updateActivityAction,
  updateActivityArrow,
} from "@plantuml-studio/diagram-activity";
import { activityCompletions, activityDiagnostics, activityQuickFixes } from "../../activity-language";
import { bulkCollector } from "../../diagram-bulk-shared";
import { kindAnalysis } from "../../kind-analysis-types";
import { plantUmlActivityHighlightStyle, plantUmlActivityMode } from "../../plantuml-activity-mode";
import { activityAiEditRange, activityAiSelectionRange } from "./activity-ai";

/** Analysis slots for the activity kind. Its formatter is not available yet. */
export const activityAnalysis = kindAnalysis({
  language: {
    mode: plantUmlActivityMode,
    highlights: plantUmlActivityHighlightStyle,
    completions: activityCompletions,
  },
  diagnostics: { diagnostics: activityDiagnostics, quickFixes: activityQuickFixes },
  symbols: (context) => collectActivitySymbolOccurrences(context.source, context.activity),
  aiRange: {
    selected: (context) => activityAiSelectionRange(context.activitySelection),
    symbol: (key, context) => activityAiEditRange(context.activityDocument, key),
  },
  bulk: {
    items(source) {
      const { items, add } = bulkCollector();
      const doc = parseActivity(source);
      doc.nodes.forEach((item) =>
        add(
          "data-activity-object-id",
          item,
          item.kind === "action",
          item.kind === "action",
          item.sourceRange,
          (color) => updateActivityAction(source, item, { ...item, color }),
        ),
      );
      doc.partitions.forEach((item) =>
        add("data-activity-object-id", item, true, false, item.sourceRange, undefined, item.openRange),
      );
      doc.notes.forEach((item) => add("data-activity-object-id", item));
      doc.arrows.forEach((item) =>
        add("data-activity-object-id", item, true, false, item.sourceRange, (color) =>
          updateActivityArrow(source, item, { ...item, color }),
        ),
      );
      const ends: Record<string, string> = {
        if: "endif",
        switch: "endswitch",
        fork: "end-fork",
        split: "end-split",
        repeat: "repeat-while",
        while: "endwhile",
      };
      doc.controls.forEach((item, index) => {
        let depth = 0;
        let range = item.sourceRange;
        if (ends[item.kind]) {
          for (const next of doc.controls.slice(index + 1)) {
            if (next.kind === item.kind) depth++;
            if (next.kind === ends[item.kind]) {
              if (depth) depth--;
              else {
                range = { from: range.from, to: next.sourceRange.to };
                break;
              }
            }
          }
        }
        add("data-activity-object-id", item, false, false, range);
      });
      for (const control of doc.controls) {
        if (ends[control.kind]) continue;
        const item = items.find((item) => item.id === control.id)!;
        const enclosing = items
          .filter(
            (candidate) =>
              candidate.copyRange.from <= item.range.from &&
              candidate.copyRange.to >= item.range.to &&
              candidate.copyRange.to > candidate.range.to,
          )
          .sort((a, b) => a.copyRange.to - a.copyRange.from - (b.copyRange.to - b.copyRange.from))[0];
        if (enclosing) item.copyRange = enclosing.copyRange;
      }
      return items;
    },
    // The old occurrence switch had no activity branch: a paste into an activity diagram renames nothing.
    occurrences: () => [],
    stereotype(source, item, value) {
      const node = parseActivity(source).nodes.find((node) => node.id === item.id)!;
      return updateActivityAction(source, node, { ...node, stereotype: value });
    },
  },
  format: { unavailable: "Activity" },
});
