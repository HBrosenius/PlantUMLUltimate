import {
  parseSequence,
  sequenceParticipantOccurrences,
  updateSequenceMessage,
} from "@plantuml-studio/diagram-sequence";
import { bulkCollector, endLine, mergeRanges } from "../../diagram-bulk-shared";
import { kindAnalysis } from "../../kind-analysis-types";
import { plantUmlSequenceHighlightStyle, plantUmlSequenceMode } from "../../plantuml-sequence-mode";
import { sequenceCompletions, sequenceDiagnostics, sequenceQuickFixes } from "../../sequence-language";

/** Analysis slots for the sequence kind. */
export const sequenceAnalysis = kindAnalysis({
  language: {
    mode: plantUmlSequenceMode,
    highlights: plantUmlSequenceHighlightStyle,
    completions: sequenceCompletions,
  },
  diagnostics: { diagnostics: sequenceDiagnostics, quickFixes: sequenceQuickFixes },
  symbols: (context) => sequenceParticipantOccurrences(context.source, context.sequence),
  aiRange: {
    selected: ({ sequence }) =>
      (
        sequence.messages.find((item) => item.id === sequence.selectedMessageId) ??
        sequence.participants.find((item) => item.id === sequence.selectedParticipantId)
      )?.sourceRange,
    symbol: (key, { sequence }) =>
      sequence.participants.find((item) => item.id === key || item.alias === key)?.sourceRange,
  },
  bulk: {
    items(source) {
      const { items, add } = bulkCollector();
      const doc = parseSequence(source);
      doc.participants.forEach((item) => add("data-sequence-participant-id", item, true, true));
      doc.messages.forEach((item) =>
        add("data-sequence-message-id", item, true, false, item.sourceRange, (color) => {
          let styled = false;
          const arrow = item.arrow.replace(/\[([^\]]*)\]/g, (_match, values: string) => {
            const modifiers = values.split(",").filter((value) => !value.trim().startsWith("#"));
            if (color && !styled) modifiers.push(color);
            styled = true;
            return modifiers.length ? `[${modifiers.join(",")}]` : "";
          });
          const at = arrow.indexOf("-");
          return updateSequenceMessage(source, item, {
            ...item,
            arrow: color && !styled && at >= 0 ? `${arrow.slice(0, at + 1)}[${color}]${arrow.slice(at + 1)}` : arrow,
          });
        }),
      );
      [
        ...doc.fragments,
        ...doc.notes,
        ...doc.activations,
        ...doc.timelineItems,
        ...doc.references,
        ...doc.boxes,
        ...doc.autonumbers,
        ...doc.creations,
        ...doc.durations,
      ].forEach((item) => add("data-sequence-structure-id", item, "color" in item || "text" in item, false));
      return items;
    },
    occurrences(source) {
      const doc = parseSequence(source);
      return sequenceParticipantOccurrences(source, doc).map((item) => {
        const participant = doc.participants.find((participant) => participant.id === item.key);
        const declared =
          participant &&
          /^(?:participant|actor|boundary|control|entity|database|collections|queue)\b/i.test(
            source.slice(participant.sourceRange.from, participant.sourceRange.to).trim(),
          );
        return {
          ...item,
          role:
            item.role === "declaration" && !declared && item.kind === "participant"
              ? ("reference" as const)
              : item.role,
          declaration: participant?.alias === item.value ? ("alias" as const) : ("label" as const),
        };
      });
    },
    copyPlan(source) {
      return {
        implicit: [],
        related(ranges, includes) {
          const doc = parseSequence(source);
          const ids = new Set(doc.participants.filter((item) => includes(item.sourceRange)).map((item) => item.id));
          return mergeRanges([
            ...ranges,
            ...doc.messages
              .filter((item) => ids.has(item.from.toLowerCase()) && ids.has(item.to.toLowerCase()))
              .map((item) => endLine(source, item.sourceRange)),
          ]);
        },
      };
    },
  },
  format: { controlBlocks: true, braceBlocks: false, looseBraces: false, declarations: true },
});
