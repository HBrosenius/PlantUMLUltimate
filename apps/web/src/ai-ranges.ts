import type { DiagramKind } from "./model";
import { activityAiEditRange, activityAiSelectionRange } from "./features/activity/activity-ai";
import { c4AiEditRange } from "./features/c4/c4-forms";
import { classAiEditRange, classAiSelectionRange } from "./features/class/class-ai";
import { mindmapAiEditRange, treeAiEditRange } from "./features/mindmap/mindmap-ai";
import { stateAiEditRange } from "./features/state/state-forms";
import { usecaseAiEditRange, usecaseAiSelectionRange } from "./features/usecase/usecase-ai";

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

/** The source range the AI assistant should focus on for the current selection. Exhaustive per kind. */
export function selectedAiRange(kind: DiagramKind, context: AiRangeContext): AiSourceRange | undefined {
  switch (kind) {
    case "gantt":
      return context.selectedTaskRange;
    case "c4":
      return c4AiEditRange(context.c4.document, context.c4.selectedKey);
    case "state":
      return stateAiEditRange(context.state.document, context.state.selectedKey);
    case "mindmap":
      return mindmapAiEditRange(context.mindmap.document, context.mindmap.selectedNodeId);
    case "wbs":
      return treeAiEditRange(context.wbs.document, context.wbs.selectedNodeId);
    case "class":
    case "component":
      return classAiSelectionRange(context.classSelection);
    case "usecase":
      return usecaseAiSelectionRange(context.useCaseSelection);
    case "activity":
      return activityAiSelectionRange(context.activitySelection);
    case "sequence":
      return (
        context.sequence.messages.find((item) => item.id === context.sequence.selectedMessageId) ??
        context.sequence.participants.find((item) => item.id === context.sequence.selectedParticipantId)
      )?.sourceRange;
    case "plantuml":
      return undefined;
  }
}

/** The source range of one symbol (by key) for "ask the AI about this". Exhaustive per kind. */
export function symbolAiRange(kind: DiagramKind, key: string, context: AiRangeContext): AiSourceRange | undefined {
  switch (kind) {
    case "gantt":
      return context.ganttTaskRanges.get(key)?.sourceRange;
    case "c4":
      return c4AiEditRange(context.c4.document, key);
    case "state":
      return stateAiEditRange(context.state.document, key);
    case "mindmap":
      return mindmapAiEditRange(context.mindmap.document, key);
    case "wbs":
      return treeAiEditRange(context.wbs.document, key);
    case "class":
    case "component":
      return classAiEditRange(context.classDocument, key);
    case "usecase":
      return usecaseAiEditRange(context.useCaseDocument, key);
    case "activity":
      return activityAiEditRange(context.activityDocument, key);
    case "sequence":
      return context.sequence.participants.find((item) => item.id === key || item.alias === key)?.sourceRange;
    case "plantuml":
      return undefined;
  }
}
