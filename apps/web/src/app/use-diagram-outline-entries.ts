import { kindUi } from "../diagram-kinds";
import type { OutlineContext, OutlineHierarchyNode } from "../kind-wiring-types";
import { useMemo } from "react";
import { type DiagramOutlineEntry, buildDiagramOutlineEntries, outlineLine } from "../diagram-outline";
import type { ActivityDocument } from "../../../../packages/diagram-activity/src/model";
import type { ClassDocument } from "../../../../packages/diagram-class/src/model";
import type { DiagramParseResult } from "../../../../packages/language-core/src/index";
import type { GanttDocument } from "../../../../packages/diagram-gantt/src/model";
import type {
  SequenceDocument,
  SequenceFragment,
  SequenceActivation,
  SequenceNote,
  SequenceTimelineItem,
  SequenceReference,
  SequenceParticipantBox,
  SequenceAutonumber,
  SequenceCreation,
  SequenceDuration,
} from "../../../../packages/diagram-sequence/src/index";
import type { SemanticSymbolOccurrence } from "../semantic-symbol-provider";
import type { UseCaseDocument } from "../../../../packages/diagram-usecase/src/model";
import type { WbsDocument } from "../../../../packages/diagram-wbs/src/model";
import type { WorkspaceSnapshot } from "../workspace-storage";

export interface useDiagramOutlineEntriesInputs {
  activityDocument: ActivityDocument;
  classDocument: ClassDocument;
  outlineVisible: boolean;
  parseResult: DiagramParseResult<GanttDocument>;
  sequenceDocument: SequenceDocument;
  sequenceStructures: (
    | SequenceFragment
    | SequenceActivation
    | SequenceNote
    | SequenceTimelineItem
    | SequenceReference
    | SequenceParticipantBox
    | SequenceAutonumber
    | SequenceCreation
    | SequenceDuration
  )[];
  symbolOccurrences: SemanticSymbolOccurrence[];
  useCaseDocument: UseCaseDocument;
  wbsDocument: WbsDocument;
  workspace: WorkspaceSnapshot;
}

export function useDiagramOutlineEntries({
  activityDocument,
  classDocument,
  outlineVisible,
  parseResult,
  sequenceDocument,
  sequenceStructures,
  symbolOccurrences,
  useCaseDocument,
  wbsDocument,
  workspace,
}: useDiagramOutlineEntriesInputs) {
  const diagramOutlineEntries = useMemo((): DiagramOutlineEntry[] => {
    if (!outlineVisible) return [];
    const source = workspace.source;
    const semantic = buildDiagramOutlineEntries(source, symbolOccurrences, workspace.diagramKind);
    const entry = (
      id: string,
      kind: string,
      typeLabel: string,
      label: string,
      range: { from: number; to: number },
      target: DiagramOutlineEntry["target"],
      group?: string,
    ): DiagramOutlineEntry => ({
      id,
      kind,
      typeLabel,
      label,
      range,
      target,
      ...(group ? { group } : {}),
      line: outlineLine(source, range),
    });
    const named = (id: string) =>
      parseResult.document.tasks.find((item) => item.id === id)?.label ??
      sequenceDocument.participants.find((item) => item.id === id)?.label ??
      useCaseDocument.elements.find((item) => item.id === id)?.label ??
      classDocument.entities.find((item) => item.id === id)?.label ??
      wbsDocument.nodes.find((item) => item.id === id)?.label ??
      id;
    const outline = kindUi(workspace.diagramKind).outline;
    const context: OutlineContext = {
      source,
      entry,
      named,
      parseResult,
      sequenceDocument,
      sequenceStructures,
      useCaseDocument,
      classDocument,
      activityDocument,
      wbsDocument,
    };
    const extras = outline.extras?.(context) ?? [];
    const contexts = new Map<string, OutlineHierarchyNode>(outline.hierarchy?.(context));
    const groupedSemantic = semantic.map((item) => {
      const key = item.target.type === "semantic" ? item.target.occurrence.key : "";
      const task = parseResult.document.tasks.find((object) => object.id === key);
      const activityNode = activityDocument.nodes.find((object) => object.id === key);
      const ancestors: string[] = [];
      const seen = new Set([key]);
      let parentId = contexts.get(key)?.parentId;
      while (parentId && !seen.has(parentId)) {
        seen.add(parentId);
        const parent = contexts.get(parentId);
        if (!parent) break;
        ancestors.unshift(parent.label);
        parentId = parent.parentId;
      }
      return {
        ...item,
        ...(task?.milestone ? { kind: "gantt-milestone", typeLabel: "Milestone" } : {}),
        ...(activityNode && activityNode.kind !== "action" ? { kind: "activity-terminal", typeLabel: "Terminal" } : {}),
        ...(ancestors.length ? { group: ancestors.join(" / "), depth: ancestors.length } : {}),
      };
    });
    return [...groupedSemantic, ...extras].sort((left, right) => left.range.from - right.range.from);
  }, [
    activityDocument,
    classDocument,
    outlineVisible,
    parseResult,
    sequenceDocument,
    sequenceStructures,
    symbolOccurrences,
    useCaseDocument,
    wbsDocument,
    workspace.diagramKind,
    workspace.source,
  ]);

  return { diagramOutlineEntries };
}
