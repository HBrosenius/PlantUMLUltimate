import type { ActivityDocument } from "@plantuml-studio/diagram-activity";
import type { TextRange } from "@plantuml-studio/language-core";

/** The selected Activity object; the AI edit focuses on its source lines (a partition includes its content). */
export interface ActivityAiSelection {
  action?: { sourceRange: TextRange } | undefined;
  terminal?: { sourceRange: TextRange } | undefined;
  partition?: { sourceRange: TextRange } | undefined;
  note?: { sourceRange: TextRange } | undefined;
  control?: { sourceRange: TextRange } | undefined;
  arrow?: { sourceRange: TextRange } | undefined;
}

export const activityAiSelectionRange = (selection: ActivityAiSelection): TextRange | undefined =>
  (
    selection.action ??
    selection.terminal ??
    selection.partition ??
    selection.note ??
    selection.control ??
    selection.arrow
  )?.sourceRange;

/** The source lines of the action or partition a right-click on a symbol points at. Undefined when unknown. */
export function activityAiEditRange(document: ActivityDocument, key: string): TextRange | undefined {
  return (
    document.nodes.find((item) => item.id === key)?.sourceRange ??
    document.partitions.find((item) => item.id === key)?.sourceRange
  );
}
