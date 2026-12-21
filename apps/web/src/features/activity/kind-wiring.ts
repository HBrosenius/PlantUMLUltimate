import type { DiagramOutlineEntry } from "../../diagram-outline";
import { findActivityObjectAt } from "@plantuml-studio/diagram-activity";
import { COMMON_MULTI_SELECT, kindWiring } from "../../kind-wiring-types";

export const activityWiring = kindWiring({
  outline: {
    extras: ({ activityDocument, entry }) => {
      const extras: DiagramOutlineEntry[] = [];
      activityDocument.controls.forEach((item) =>
        extras.push(
          entry(
            `activity:${item.id}`,
            "activity-control",
            "Control",
            item.condition ?? item.label ?? item.kind,
            item.sourceRange,
            { type: "activity-object", id: item.id },
          ),
        ),
      );
      activityDocument.notes.forEach((item) =>
        extras.push(
          entry(`activity:${item.id}`, "activity-note", "Note", item.text, item.sourceRange, {
            type: "activity-object",
            id: item.id,
          }),
        ),
      );
      activityDocument.arrows.forEach((item) =>
        extras.push(
          entry(`activity:${item.id}`, "activity-arrow", "Arrow", item.label ?? "Arrow", item.sourceRange, {
            type: "activity-object",
            id: item.id,
          }),
        ),
      );
      return extras;
    },
    hierarchy: ({ activityDocument }) => [
      ...activityDocument.partitions.map((item) => [item.id, item] as const),
      ...activityDocument.nodes.map(
        (item) => [item.id, { label: item.label ?? item.kind, parentId: item.partitionId }] as const,
      ),
    ],
  },
  editor: {
    onCursor: (c) => {
      const occurrence = c.symbolAt(c.position);
      c.trackSymbol(occurrence);
      c.selectActivityFromSource(occurrence?.key, findActivityObjectAt(c.activityDocument, c.position)?.id);
    },
  },
  selection: {
    restore: (c, position) => {
      c.selectActivityFromSource(c.symbolAt(position)?.key, findActivityObjectAt(c.activityDocument, position)?.id);
    },
  },
  multiSelect: COMMON_MULTI_SELECT,
});
