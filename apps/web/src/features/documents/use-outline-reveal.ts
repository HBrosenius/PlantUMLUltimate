import type { DiagramOutlineEntry } from "../../diagram-outline";
import type { SemanticSymbolOccurrence } from "../../semantic-symbol-provider";

interface UseOutlineRevealOptions {
  /** Switches a diagram-only view to split view so the revealed source is visible. */
  showSourceView(): void;
  setOutlineReveal(reveal: { entry: DiagramOutlineEntry }): void;
  setSourceSymbol(symbol: Pick<SemanticSymbolOccurrence, "kind" | "key">): void;
  setSourceSymbolPosition(position: number): void;
  setSelectionRequest(range: { from: number; to: number }): void;
  setSelectedTaskId(taskId: string | undefined): void;
  setSelectedDividerIndex(index: number | undefined): void;
  setSelectedVerticalSeparatorIndex(index: number | undefined): void;
  setSelectedDependencyIndex(index: number | undefined): void;
  selectTask(id: string): void;
  selectSequenceParticipant(id: string): void;
  selectSequenceMessage(id: string): void;
  selectSequenceStructure(id: string): void;
  selectUseCaseObject(id: string): void;
  selectClassObject(id: string): void;
  selectActivityObject(id: string): void;
  selectWbsNode(id: string): void;
  selectWbsRelationship(id: string): void;
  selectC4FromOutline(id: string): void;
  selectStateFromOutline(id: string): void;
}

/** Selecting the diagram object behind an outline entry or symbol occurrence, and revealing its source. */
export function useOutlineReveal({
  showSourceView,
  setOutlineReveal,
  setSourceSymbol,
  setSourceSymbolPosition,
  setSelectionRequest,
  setSelectedTaskId,
  setSelectedDividerIndex,
  setSelectedVerticalSeparatorIndex,
  setSelectedDependencyIndex,
  selectTask,
  selectSequenceParticipant,
  selectSequenceMessage,
  selectSequenceStructure,
  selectUseCaseObject,
  selectClassObject,
  selectActivityObject,
  selectWbsNode,
  selectWbsRelationship,
  selectC4FromOutline,
  selectStateFromOutline,
}: UseOutlineRevealOptions) {
  const revealOutlineOccurrence = (occurrence: SemanticSymbolOccurrence, showSource = true) => {
    if (showSource) showSourceView();
    setSourceSymbol({ kind: occurrence.kind, key: occurrence.key });
    setSourceSymbolPosition(occurrence.range.from);
    setSelectionRequest({ ...occurrence.range });
    switch (occurrence.kind) {
      case "task":
        selectTask(occurrence.key);
        break;
      case "participant":
        selectSequenceParticipant(occurrence.key);
        break;
      case "actor":
      case "usecase":
      case "usecase-package":
        selectUseCaseObject(occurrence.key);
        break;
      case "class-entity":
      case "class-package":
        selectClassObject(occurrence.key);
        break;
      case "activity-action":
      case "activity-partition":
        selectActivityObject(occurrence.key);
        break;
      case "wbs-node":
        selectWbsNode(occurrence.key);
        break;
    }
  };

  const revealOutlineEntry = (entry: DiagramOutlineEntry, showSource = true) => {
    setOutlineReveal({ entry });
    if (showSource) showSourceView();
    setSelectionRequest({ ...entry.range });
    switch (entry.target.type) {
      case "semantic":
        revealOutlineOccurrence(entry.target.occurrence, showSource);
        break;
      case "gantt-dependency":
        setSelectedTaskId(undefined);
        setSelectedDividerIndex(undefined);
        setSelectedVerticalSeparatorIndex(undefined);
        setSelectedDependencyIndex(entry.target.index);
        break;
      case "gantt-divider":
        setSelectedTaskId(undefined);
        setSelectedDependencyIndex(undefined);
        setSelectedVerticalSeparatorIndex(undefined);
        setSelectedDividerIndex(entry.target.index);
        break;
      case "gantt-separator":
        setSelectedTaskId(undefined);
        setSelectedDependencyIndex(undefined);
        setSelectedDividerIndex(undefined);
        setSelectedVerticalSeparatorIndex(entry.target.index);
        break;
      case "sequence-message":
        selectSequenceMessage(entry.target.id);
        break;
      case "sequence-structure":
        selectSequenceStructure(entry.target.id);
        break;
      case "usecase-object":
        selectUseCaseObject(entry.target.id);
        break;
      case "class-object":
        selectClassObject(entry.target.id);
        break;
      case "activity-object":
        selectActivityObject(entry.target.id);
        break;
      case "wbs-relationship":
        selectWbsRelationship(entry.target.id);
        break;
      case "c4-element":
        selectC4FromOutline(entry.target.id);
        break;
      case "state-object":
        selectStateFromOutline(entry.target.id);
        break;
    }
  };
  return { revealOutlineEntry };
}
