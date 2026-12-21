import type { DiagramKind } from "./model";
import { kindUi } from "./diagram-kinds";
import type { activityAiEditRange, activityAiSelectionRange } from "./features/activity/activity-ai";
import type { c4AiEditRange } from "./features/c4/c4-forms";
import type { classAiEditRange, classAiSelectionRange } from "./features/class/class-ai";
import type { mindmapAiEditRange, treeAiEditRange } from "./features/mindmap/mindmap-ai";
import type { stateAiEditRange } from "./features/state/state-forms";
import type { usecaseAiEditRange, usecaseAiSelectionRange } from "./features/usecase/usecase-ai";

export type AiSourceRange = { from: number; to: number };

type Doc<F extends (...args: never[]) => unknown> = Parameters<F>[0];

/** What the AI range lookups read from the editor state. Built by App on each render. */
export type AiRangeContext = {
  selectedTaskRange: AiSourceRange | undefined;
  ganttTaskRanges: ReadonlyMap<string, { sourceRange: AiSourceRange }>;
  c4: { document: Doc<typeof c4AiEditRange>; selectedKey: string | undefined };
  state: { document: Doc<typeof stateAiEditRange>; selectedKey: string | undefined };
  mindmap: { document: Doc<typeof mindmapAiEditRange>; selectedNodeId: string | undefined };
  wbs: { document: Doc<typeof treeAiEditRange>; selectedNodeId: string | undefined };
  classDocument: Doc<typeof classAiEditRange>;
  classSelection: Doc<typeof classAiSelectionRange>;
  useCaseDocument: Doc<typeof usecaseAiEditRange>;
  useCaseSelection: Doc<typeof usecaseAiSelectionRange>;
  activityDocument: Doc<typeof activityAiEditRange>;
  activitySelection: Doc<typeof activityAiSelectionRange>;
  sequence: {
    messages: readonly { id: string; sourceRange?: AiSourceRange }[];
    participants: readonly { id: string; alias?: string; sourceRange?: AiSourceRange }[];
    selectedMessageId: string | undefined;
    selectedParticipantId: string | undefined;
  };
};

/** The source range the AI assistant should focus on for the current selection (the kind's `aiRange` slot). */
export function selectedAiRange(kind: DiagramKind, context: AiRangeContext): AiSourceRange | undefined {
  const slot = kindUi(kind).analysis.aiRange;
  return slot === "none" ? undefined : slot.selected(context);
}

/** The source range of one symbol (by key) for "ask the AI about this" (the kind's `aiRange` slot). */
export function symbolAiRange(kind: DiagramKind, key: string, context: AiRangeContext): AiSourceRange | undefined {
  const slot = kindUi(kind).analysis.aiRange;
  return slot === "none" ? undefined : slot.symbol(key, context);
}
