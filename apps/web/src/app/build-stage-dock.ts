import { kindUi } from "../diagram-kinds";
import {
  type DockAction,
  type DockHandlers,
  dockActionsFor,
  type AddItem,
  type StageSelection,
} from "../stage/stage-selection";
import type { ClassMemberInput } from "../../../../packages/diagram-class/src/operations";
import type { WbsNodeInput } from "../../../../packages/diagram-wbs/src/model";
import type { WbsInsertPosition } from "../features/wbs/WbsDialogs";
import type { SemanticSymbolOccurrence } from "../semantic-symbol-provider";
import type { AppDialog } from "../use-app-dialog";
import type { DiagramParseResult } from "../../../../packages/language-core/src/index";
import type { GanttDocument } from "../../../../packages/diagram-gantt/src/model";
import type { SequenceDocument } from "../../../../packages/diagram-sequence/src/index";
import type { RefObject } from "react";
import type { WorkspaceSnapshot } from "../workspace-storage";

export interface buildStageDockInputs {
  addClassMember: (value: ClassMemberInput) => void;
  addWbsNode: (value: WbsNodeInput, position: WbsInsertPosition) => void;
  commandReadOnly: boolean;
  deleteDependency: () => void;
  deleteSelectedDivider: () => void;
  deleteSelectedTask: () => void;
  deleteSelectedVerticalSeparator: () => void;
  duplicateTaskOccurrence: (occurrence: SemanticSymbolOccurrence) => void;
  moveGanttTask: (taskId: string, days: number) => void;
  openDialog: (next: AppDialog) => void;
  parseResult: DiagramParseResult<GanttDocument>;
  removeActivityAction: () => void;
  removeActivityArrow: () => void;
  removeActivityControl: () => void;
  removeActivityNote: () => void;
  removeActivityPartition: () => void;
  removeActivityTerminal: () => void;
  removeClassEntity: () => void;
  removeClassNote: () => void;
  removeClassPackage: () => void;
  removeClassRelationship: () => void;
  removeC4Selected: () => void;
  removeStateSelected: () => void;
  removeSequenceMessage: () => void;
  removeSequenceParticipant: () => void;
  removeSequenceStructure: () => void;
  removeUseCaseElement: () => void;
  removeUseCaseNote: () => void;
  removeUseCasePackage: () => void;
  removeUseCaseRelationship: () => void;
  removeWbsNode: () => void;
  removeWbsRelationship: () => void;
  reorderSequenceMessage: (id: string, targetId: string, placement?: "before" | "after") => void;
  reorderSequenceParticipant: (id: string, targetId: string, placement?: "before" | "after") => void;
  resizeGanttTask: (taskId: string, days: number, calendarDays?: number) => void;
  sequenceDocument: SequenceDocument;
  stagePendingMessage: RefObject<{ index: number; document: unknown } | undefined>;
  stageSelection: StageSelection | undefined;
  workspace: WorkspaceSnapshot;
}

/** What the dock is outside Stage mode: shared, so its identity never changes. */
export const NO_STAGE_DOCK: { stageDockActions: DockAction[]; stageAddItems: AddItem[] } = {
  stageDockActions: [],
  stageAddItems: [],
};

export function buildStageDock({
  addClassMember,
  addWbsNode,
  commandReadOnly,
  deleteDependency,
  deleteSelectedDivider,
  deleteSelectedTask,
  deleteSelectedVerticalSeparator,
  duplicateTaskOccurrence,
  moveGanttTask,
  openDialog,
  parseResult,
  removeActivityAction,
  removeActivityArrow,
  removeActivityControl,
  removeActivityNote,
  removeActivityPartition,
  removeActivityTerminal,
  removeClassEntity,
  removeClassNote,
  removeClassPackage,
  removeClassRelationship,
  removeC4Selected,
  removeStateSelected,
  removeSequenceMessage,
  removeSequenceParticipant,
  removeSequenceStructure,
  removeUseCaseElement,
  removeUseCaseNote,
  removeUseCasePackage,
  removeUseCaseRelationship,
  removeWbsNode,
  removeWbsRelationship,
  reorderSequenceMessage,
  reorderSequenceParticipant,
  resizeGanttTask,
  sequenceDocument,
  stagePendingMessage,
  stageSelection,
  workspace,
}: buildStageDockInputs) {
  const kindMenus = kindUi(workspace.diagramKind).menus;
  const dockHandlers: DockHandlers = {
    readOnly: commandReadOnly,
    resizeTask: (id, days) => resizeGanttTask(id, days),
    moveTask: (id, days) => moveGanttTask(id, days),
    addDependency: () => openDialog({ kind: "add-dependency" }),
    duplicateTask: (id) =>
      duplicateTaskOccurrence({ kind: "task", key: id } as unknown as Parameters<typeof duplicateTaskOccurrence>[0]),
    deleteTask: deleteSelectedTask,
    deleteDependency,
    deleteDivider: deleteSelectedDivider,
    moveSequenceMessage: (id, direction) => {
      const messages = sequenceDocument.messages;
      const index = messages.findIndex((item) => item.id === id);
      const target = messages[index + direction];
      if (!target) return;
      reorderSequenceMessage(id, target.id, direction < 0 ? "before" : "after");
      // The reorder clears the selection and ids follow position: reselect the moved message once parsed.
      stagePendingMessage.current = { index: index + direction, document: sequenceDocument };
    },
    moveSequenceParticipant: (id, direction) => {
      const participants = sequenceDocument.participants;
      const index = participants.findIndex((item) => item.id === id);
      const target = participants[index + direction];
      if (target) reorderSequenceParticipant(id, target.id, direction < 0 ? "before" : "after");
    },
    deleteSequenceMessage: removeSequenceMessage,
    deleteSequenceParticipant: removeSequenceParticipant,
    deleteSequenceStructure: removeSequenceStructure,
    renameInLens: () => window.dispatchEvent(new Event("stage-focus-lens")),
    addLinked: () => {
      const relate = kindMenus.stageRelate;
      if (relate !== "none") openDialog(relate({ selection: stageSelection }));
    },
    addClassMember: () => addClassMember({ kind: "field", name: "newField", type: "String", visibility: "-" }),
    addWbsNode: (position) => addWbsNode({ label: "New item" }, position),
    remove: {
      "gantt-separator": deleteSelectedVerticalSeparator,
      "usecase-element": removeUseCaseElement,
      "usecase-package": removeUseCasePackage,
      "usecase-note": removeUseCaseNote,
      "usecase-relationship": removeUseCaseRelationship,
      "class-entity": removeClassEntity,
      "class-package": removeClassPackage,
      "class-note": removeClassNote,
      "class-relationship": removeClassRelationship,
      "activity-action": removeActivityAction,
      "activity-partition": removeActivityPartition,
      "activity-note": removeActivityNote,
      "activity-control": removeActivityControl,
      "activity-terminal": removeActivityTerminal,
      "activity-arrow": removeActivityArrow,
      "c4-element": removeC4Selected,
      "c4-boundary": removeC4Selected,
      "c4-relationship": removeC4Selected,
      "state-node": removeStateSelected,
      "state-transition": removeStateSelected,
      "state-note": removeStateSelected,
      "wbs-node": removeWbsNode,
      "wbs-relationship": removeWbsRelationship,
    },
  };
  const stageDockActions = stageSelection ? dockActionsFor(stageSelection, dockHandlers) : [];
  const taskCount = parseResult.document.tasks.length;
  const stageAddItems: AddItem[] = kindMenus.stageAdd
    .filter((item) => !item.when || item.when({ taskCount }))
    .map((item) => ({ id: item.id, label: item.label, run: () => openDialog(item.dialog) }));

  return { stageDockActions, stageAddItems };
}
