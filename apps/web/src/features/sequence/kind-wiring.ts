import type { DiagramOutlineEntry } from "../../diagram-outline";
import { findSequenceObjectAt } from "@plantuml-studio/diagram-sequence";
import { cssEscape as escape, rangeOf, unionRange as union } from "../../stage/stage-shape";
import {
  COMMON_MULTI_SELECT,
  kindWiring,
  type EditorCursorContext,
  type StageRestoreContext,
} from "../../kind-wiring-types";

type SequenceDocumentLike = EditorCursorContext["sequenceDocument"];

/** Selects the participant, message or structure found under a source position. Returns false when none is there. */
function selectSequenceObject(
  context: Pick<StageRestoreContext, "selectSequenceParticipant" | "selectSequenceMessage" | "selectSequenceStructure">,
  document: SequenceDocumentLike,
  position: number,
): boolean {
  const object = findSequenceObjectAt(document, position);
  if (!object) return false;
  if (document.participants.includes(object as (typeof document.participants)[number]))
    context.selectSequenceParticipant(object.id, false);
  else if ("from" in object) context.selectSequenceMessage(object.id, false);
  else context.selectSequenceStructure(object.id, false);
  return true;
}

export const sequenceWiring = kindWiring({
  outline: {
    extras: ({ sequenceDocument, sequenceStructures, entry, named }) => {
      const extras: DiagramOutlineEntry[] = [];
      sequenceDocument.messages.forEach((item) =>
        extras.push(
          entry(
            `message:${item.id}`,
            "sequence-message",
            "Message",
            item.label || `${named(item.from)} → ${named(item.to)}`,
            item.sourceRange,
            { type: "sequence-message", id: item.id },
            `${named(item.from)} → ${named(item.to)}`,
          ),
        ),
      );
      sequenceStructures.forEach((item) => {
        const typeLabel =
          "branches" in item
            ? "Fragment"
            : "placement" in item
              ? "Note"
              : "participant" in item && "kind" in item
                ? "Activation"
                : "fromAnchor" in item
                  ? "Duration"
                  : "participants" in item && "multiline" in item
                    ? "Reference"
                    : "participants" in item
                      ? "Participant box"
                      : "command" in item
                        ? "Autonumber"
                        : "participantKind" in item
                          ? "Creation"
                          : "Timeline item";
        const label =
          "text" in item
            ? item.text
            : "label" in item && item.label
              ? item.label
              : "participant" in item
                ? `${"kind" in item ? item.kind : "create"} ${item.participant}`
                : "command" in item
                  ? `${item.command} ${item.value}`.trim()
                  : typeLabel;
        extras.push(
          entry(
            `structure:${item.id}`,
            `sequence-${typeLabel.toLowerCase().replaceAll(" ", "-")}`,
            typeLabel,
            label,
            item.sourceRange,
            { type: "sequence-structure", id: item.id },
          ),
        );
      });
      return extras;
    },
  },
  editor: {
    onCursor: (c) => {
      // A source transaction reports its cursor before React has parsed the
      // new source. Let the controller reconcile selection instead of
      // looking up the new offset in the previous document.
      if (c.sourceChanged) return;
      const occurrence = c.symbolAt(c.position);
      c.trackSymbol(occurrence);
      c.setSourceHighlightedSequenceParticipantId(occurrence?.key);
      if (!selectSequenceObject(c, c.sequenceDocument, c.position) && !occurrence) c.clearSequenceSelection();
    },
  },
  selection: {
    describe: (input) => {
      if (input.message)
        return {
          kind: "sequence-message",
          id: input.message.id,
          label: input.message.label || "Message",
          range: union([rangeOf(input.message)]),
          anchor: `[data-sequence-drag-hit][data-sequence-message-id="${escape(input.message.id)}"]`,
          neighbours: "[data-sequence-drag-hit]",
        };
      if (input.participant)
        return {
          kind: "sequence-participant",
          id: input.participant.id,
          label: input.participant.label,
          range: union([rangeOf(input.participant)]),
          anchor: ".sequence-selected-participant",
          neighbours: "[data-sequence-drag-hit]",
        };
      if (input.structure)
        return {
          kind: "sequence-structure",
          id: input.structure.id,
          label: "Element",
          range: union([rangeOf(input.structure)]),
          anchor: `[data-sequence-structure-id="${escape(input.structure.id)}"]`,
        };
      return undefined;
    },
    restore: (c, position) => {
      selectSequenceObject(c, c.sequenceDocument, position);
    },
  },
  multiSelect: COMMON_MULTI_SELECT,
});
