import { usesClassModel } from "@plantuml-studio/review-core";
import { BulkDiagramInspector } from "../BulkDiagramInspector";
import { BulkTaskInspector } from "../BulkTaskInspector";
import {
  moveTasksByDays,
  setTasksColor,
  setTasksCompletion,
  setTasksResource,
  deleteTasks,
  type BulkTaskResult,
} from "../gantt-bulk-operations";
import type { UseCaseWorkspace } from "../features/usecase/use-usecase-workspace";
import type { ActivityWorkspace } from "../features/activity/use-activity-workspace";
import type { ActivitySettings } from "../activity-settings";
import type {
  ClassEntityInput,
  ClassMemberInput,
  ClassNoteInput,
  ClassPackageInput,
  ClassRelationshipInput,
} from "../../../../packages/diagram-class/src/operations";
import type {
  ClassMember,
  ClassDocument,
  ClassEntity,
  ClassNote,
  ClassPackage,
  ClassRelationship,
} from "../../../../packages/diagram-class/src/model";
import type { ClassSettings } from "../class-settings";
import type { SequenceMessageInspectorValue } from "../SequenceMessageInspector";
import type { SequenceParticipantInspectorValue } from "../SequenceParticipantInspector";
import type { SequenceSettings } from "../sequence-settings";
import type {
  SequenceStructureInput,
  SequenceMessage,
  SequenceParticipant,
  SequenceStructure,
  SequenceDocument,
} from "../../../../packages/diagram-sequence/src/index";
import type { UseCaseSettings } from "../usecase-settings";
import type { ClassDialogKind } from "../features/class/ClassDialogs";
import type { useDiagramMultiSelection } from "../use-diagram-multi-selection";
import type { DiagramParseResult } from "../../../../packages/language-core/src/index";
import type { GanttDocument } from "../../../../packages/diagram-gantt/src/model";
import type { Dispatch, SetStateAction, ComponentProps } from "react";
import type { DocumentSnapshot, WorkspaceSession, WorkspaceSnapshot } from "../workspace-storage";
import type { ViewMode } from "../model";
import { FeatureErrorBoundary } from "../FeatureErrorBoundary";
import { lazyFeature } from "../lazy-feature";

const UseCaseInspectors = lazyFeature<
  ComponentProps<typeof import("../features/usecase/UseCaseInspectors").UseCaseInspectors>
>(
  () => import("../features/usecase/UseCaseInspectors").then((module) => ({ default: module.UseCaseInspectors })),
  "use case inspectors",
  { silent: true },
);

const ClassInspectors = lazyFeature<ComponentProps<typeof import("../features/class/ClassInspectors").ClassInspectors>>(
  () => import("../features/class/ClassInspectors").then((module) => ({ default: module.ClassInspectors })),
  "class inspectors",
  { silent: true },
);

const ActivityInspectors = lazyFeature<
  ComponentProps<typeof import("../features/activity/ActivityInspectors").ActivityInspectors>
>(
  () => import("../features/activity/ActivityInspectors").then((module) => ({ default: module.ActivityInspectors })),
  "activity inspectors",
  { silent: true },
);

const ClassDialogs = lazyFeature<ComponentProps<typeof import("../features/class/ClassDialogs").ClassDialogs>>(
  () => import("../features/class/ClassDialogs").then((module) => ({ default: module.ClassDialogs })),
  "class forms",
  { silent: true },
);

const SequenceInspectors = lazyFeature<
  ComponentProps<typeof import("../features/sequence/SequenceInspectors").SequenceInspectors>
>(
  () => import("../features/sequence/SequenceInspectors").then((module) => ({ default: module.SequenceInspectors })),
  "sequence inspectors",
  { silent: true },
);

export interface DiagramInspectorsProps {
  activity: ActivityWorkspace;
  activityInspectorSettings: ActivitySettings;
  addClassEntity: (value: ClassEntityInput) => void;
  addClassMember: (value: ClassMemberInput) => void;
  addClassNote: (value: ClassNoteInput) => void;
  addClassPackage: (value: ClassPackageInput) => void;
  addClassRelationship: (value: ClassRelationshipInput) => void;
  applyBulkTaskChange: (verb: string, result: BulkTaskResult, keepSelection?: boolean) => void;
  applyClassEntity: (value: ClassEntityInput) => void;
  applyClassMember: (member: ClassMember, value: ClassMemberInput) => boolean;
  applyClassNote: (value: ClassNoteInput) => void;
  applyClassPackage: (value: ClassPackageInput) => void;
  applyClassRelationship: (value: ClassRelationshipInput) => void;
  applyClassSettings: (value: ClassSettings) => void;
  applySequenceMessage: (value: SequenceMessageInspectorValue) => void;
  applySequenceParticipant: (value: SequenceParticipantInspectorValue) => void;
  applySequenceSettings: (value: SequenceSettings) => void;
  applySequenceStructure: (value: SequenceStructureInput) => void;
  classDialogKind: ClassDialogKind | undefined;
  classDocument: ClassDocument;
  classInspectorSettings: ClassSettings;
  classSettingsOpen: boolean;
  clearSelectedClassObject: () => void;
  clearSelectedWbsNode: () => void;
  clearSelectedWbsRelationship: () => void;
  closeClassDialog: (kind: ClassDialogKind) => void;
  closeClassSettings: () => void;
  closeSequenceSettings: () => void;
  copySelectedTasks: () => void;
  diagramMulti: ReturnType<typeof useDiagramMultiSelection>;
  dismissAllInspectors: () => void;
  duplicateSelectedTasks: () => void;
  moveClassMember: (member: ClassMember, direction: -1 | 1) => void;
  moveSelectedClassEntity: (id?: string) => void;
  moveSelectedClassPackage: (parentId?: string) => void;
  multipleTasksSelected: boolean;
  parseResult: DiagramParseResult<GanttDocument>;
  removeClassEntity: () => void;
  removeClassMember: (member: ClassMember) => void;
  removeClassNote: () => void;
  removeClassPackage: () => void;
  removeClassRelationship: () => void;
  removeSequenceMessage: () => void;
  removeSequenceParticipant: () => void;
  removeSequenceStructure: () => void;
  resourceNames: string[];
  selectedClassEntity: ClassEntity | undefined;
  selectedClassNote: ClassNote | undefined;
  selectedClassPackage: ClassPackage | undefined;
  selectedClassRelationship: ClassRelationship | undefined;
  selectedSequenceMessage: SequenceMessage | undefined;
  selectedSequenceParticipant: SequenceParticipant | undefined;
  selectedSequenceStructure: SequenceStructure | undefined;
  selectedTaskIds: string[];
  sequenceInspectorSettings: SequenceSettings;
  sequenceMessageAnchors: string[];
  sequenceParticipantNames: string[];
  sequenceSettingsOpen: boolean;
  setSelectedSequenceMessageId: (id: string | undefined, updatedDocument?: SequenceDocument) => void;
  setSelectedSequenceParticipantId: Dispatch<SetStateAction<string | undefined>>;
  setSelectedSequenceStructureId: Dispatch<SetStateAction<string | undefined>>;
  setSelectedTaskId: (value: SetStateAction<string | undefined>) => void;
  setSelectionRequest: Dispatch<SetStateAction<{ from: number; to: number } | undefined>>;
  tabs: {
    documents: DocumentSnapshot[];
    activeId: string;
    addDocument: (input?: Partial<Omit<DocumentSnapshot, "id">>) => string;
    closeDocument: (id: string) => void;
    activateDocument: (id: string) => void;
    duplicateDocument: (id: string) => string;
    closeOtherDocuments: (id: string) => void;
    reorderDocument: (draggedId: string, targetId: string) => void;
    restoreSession: (next: WorkspaceSession) => void;
    setDocumentHistoryId: (id: string, historyId: string) => void;
    setDocumentBaselineVersionId: (id: string, baselineVersionId?: string) => void;
    replaceDocumentFromFile: (
      id: string,
      input: Pick<DocumentSnapshot, "source" | "fileName" | "diagramKind">,
      dirty?: boolean,
    ) => void;
    updateDocumentSource: (id: string, source: string, diagramKind: DocumentSnapshot["diagramKind"]) => void;
    updateDocumentFormat: (id: string, patch: Partial<DocumentSnapshot>, flushRecovery?: boolean) => void;
    getDocument: (id: string) => DocumentSnapshot | undefined;
    setOnboarded: () => void;
    session: WorkspaceSession;
  };
  update: <K extends keyof WorkspaceSnapshot>(key: K, value: WorkspaceSnapshot[K]) => void;
  useCase: UseCaseWorkspace;
  useCaseInspectorSettings: UseCaseSettings;
  viewMode: ViewMode;
  workspace: WorkspaceSnapshot;
}

export function DiagramInspectors({
  activity,
  activityInspectorSettings,
  addClassEntity,
  addClassMember,
  addClassNote,
  addClassPackage,
  addClassRelationship,
  applyBulkTaskChange,
  applyClassEntity,
  applyClassMember,
  applyClassNote,
  applyClassPackage,
  applyClassRelationship,
  applyClassSettings,
  applySequenceMessage,
  applySequenceParticipant,
  applySequenceSettings,
  applySequenceStructure,
  classDialogKind,
  classDocument,
  classInspectorSettings,
  classSettingsOpen,
  clearSelectedClassObject,
  clearSelectedWbsNode,
  clearSelectedWbsRelationship,
  closeClassDialog,
  closeClassSettings,
  closeSequenceSettings,
  copySelectedTasks,
  diagramMulti,
  dismissAllInspectors,
  duplicateSelectedTasks,
  moveClassMember,
  moveSelectedClassEntity,
  moveSelectedClassPackage,
  multipleTasksSelected,
  parseResult,
  removeClassEntity,
  removeClassMember,
  removeClassNote,
  removeClassPackage,
  removeClassRelationship,
  removeSequenceMessage,
  removeSequenceParticipant,
  removeSequenceStructure,
  resourceNames,
  selectedClassEntity,
  selectedClassNote,
  selectedClassPackage,
  selectedClassRelationship,
  selectedSequenceMessage,
  selectedSequenceParticipant,
  selectedSequenceStructure,
  selectedTaskIds,
  sequenceInspectorSettings,
  sequenceMessageAnchors,
  sequenceParticipantNames,
  sequenceSettingsOpen,
  setSelectedSequenceMessageId,
  setSelectedSequenceParticipantId,
  setSelectedSequenceStructureId,
  setSelectedTaskId,
  setSelectionRequest,
  tabs,
  update,
  useCase,
  useCaseInspectorSettings,
  viewMode,
  workspace,
}: DiagramInspectorsProps) {
  return (
    <>
      {workspace.diagramKind === "usecase" && (
        <UseCaseInspectors
          settingsOpen={useCase.controller.settingsOpen}
          settings={useCaseInspectorSettings}
          selectedElement={diagramMulti.multiple ? undefined : useCase.controller.selectedElement}
          selectedRelationship={diagramMulti.multiple ? undefined : useCase.controller.selectedRelationship}
          selectedPackage={diagramMulti.multiple ? undefined : useCase.controller.selectedPackage}
          selectedNote={diagramMulti.multiple ? undefined : useCase.controller.selectedNote}
          elements={useCase.document.elements}
          packages={useCase.document.packages}
          onSettingsChange={useCase.actions.applyUseCaseSettings}
          onElementChange={useCase.actions.applyUseCaseElement}
          onElementDelete={useCase.actions.removeUseCaseElement}
          onElementPackageChange={useCase.actions.moveSelectedUseCaseElementToPackage}
          onRelationshipChange={useCase.actions.applyUseCaseRelationship}
          onRelationshipDelete={useCase.actions.removeUseCaseRelationship}
          onPackageChange={useCase.actions.applyUseCasePackage}
          onPackageDelete={useCase.actions.removeUseCasePackage}
          onNoteChange={useCase.actions.applyUseCaseNote}
          onNoteDelete={useCase.actions.removeUseCaseNote}
          onCloseSettings={useCase.controller.closeSettings}
          onCloseSelection={useCase.controller.clearSelection}
        />
      )}
      {usesClassModel(workspace.diagramKind) && (
        <ClassInspectors
          componentMode={workspace.diagramKind === "component"}
          settingsOpen={classSettingsOpen}
          settings={classInspectorSettings}
          document={classDocument}
          selectedEntity={diagramMulti.multiple ? undefined : selectedClassEntity}
          selectedRelationship={diagramMulti.multiple ? undefined : selectedClassRelationship}
          selectedPackage={diagramMulti.multiple ? undefined : selectedClassPackage}
          selectedNote={diagramMulti.multiple ? undefined : selectedClassNote}
          onSettingsChange={applyClassSettings}
          onEntityChange={applyClassEntity}
          onEntityPackageChange={moveSelectedClassEntity}
          onEntityDelete={removeClassEntity}
          onMemberAdd={addClassMember}
          onMemberChange={applyClassMember}
          onMemberDelete={removeClassMember}
          onMemberMove={moveClassMember}
          onMemberReveal={(member) => {
            if (viewMode === "diagram") update("viewMode", "split");
            setSelectionRequest({ ...member.sourceRange });
          }}
          onRelationshipChange={applyClassRelationship}
          onRelationshipDelete={removeClassRelationship}
          onPackageChange={applyClassPackage}
          onPackageParentChange={moveSelectedClassPackage}
          onPackageDelete={removeClassPackage}
          onNoteChange={applyClassNote}
          onNoteDelete={removeClassNote}
          onCloseSettings={closeClassSettings}
          onCloseSelection={clearSelectedClassObject}
        />
      )}
      {workspace.diagramKind === "activity" && (
        <ActivityInspectors
          settingsOpen={activity.controller.settingsOpen}
          settings={activityInspectorSettings}
          document={activity.document}
          selectedAction={diagramMulti.multiple ? undefined : activity.controller.selectedAction}
          selectedControl={diagramMulti.multiple ? undefined : activity.controller.selectedControl}
          selectedTerminal={diagramMulti.multiple ? undefined : activity.controller.selectedTerminal}
          selectedArrow={diagramMulti.multiple ? undefined : activity.controller.selectedArrow}
          selectedPartition={diagramMulti.multiple ? undefined : activity.controller.selectedPartition}
          selectedNote={diagramMulti.multiple ? undefined : activity.controller.selectedNote}
          onSettingsChange={activity.actions.applyActivitySettings}
          onActionChange={activity.actions.applyActivityAction}
          onActionPartitionChange={activity.actions.moveActivityActionPartition}
          onActionDelete={activity.actions.removeActivityAction}
          onControlChange={activity.actions.applyActivityControl}
          onControlDelete={activity.actions.removeActivityControl}
          onTerminalDelete={activity.actions.removeActivityTerminal}
          onArrowChange={activity.actions.applyActivityArrow}
          onArrowDelete={activity.actions.removeActivityArrow}
          onPartitionChange={activity.actions.applyActivityPartition}
          onPartitionParentChange={activity.actions.moveSelectedActivityPartition}
          onPartitionDelete={activity.actions.removeActivityPartition}
          onNoteChange={activity.actions.applyActivityNote}
          onNoteDelete={activity.actions.removeActivityNote}
          onCloseSettings={activity.controller.closeSettings}
          onCloseSelection={activity.controller.clearSelection}
        />
      )}
      {usesClassModel(workspace.diagramKind) && (
        <ClassDialogs
          componentMode={workspace.diagramKind === "component"}
          active={classDialogKind}
          document={classDocument}
          onAddEntity={addClassEntity}
          onAddRelationship={addClassRelationship}
          onAddPackage={addClassPackage}
          onAddNote={addClassNote}
          onClose={() => classDialogKind && closeClassDialog(classDialogKind)}
        />
      )}
      {workspace.diagramKind === "sequence" && (
        <SequenceInspectors
          settingsOpen={sequenceSettingsOpen}
          settings={sequenceInspectorSettings}
          selectedParticipant={diagramMulti.multiple ? undefined : selectedSequenceParticipant}
          selectedMessage={diagramMulti.multiple ? undefined : selectedSequenceMessage}
          selectedStructure={diagramMulti.multiple ? undefined : selectedSequenceStructure}
          participants={sequenceParticipantNames}
          anchors={sequenceMessageAnchors}
          onSettingsApply={applySequenceSettings}
          onParticipantApply={applySequenceParticipant}
          onParticipantDelete={removeSequenceParticipant}
          onMessageApply={applySequenceMessage}
          onMessageDelete={removeSequenceMessage}
          onStructureApply={applySequenceStructure}
          onStructureDelete={removeSequenceStructure}
          onCloseSettings={closeSequenceSettings}
          onCloseParticipant={() => setSelectedSequenceParticipantId(undefined)}
          onCloseMessage={() => setSelectedSequenceMessageId(undefined)}
          onCloseStructure={() => setSelectedSequenceStructureId(undefined)}
        />
      )}
      {diagramMulti.multiple && (
        <FeatureErrorBoundary name="Inspector" resetKey={diagramMulti.selected}>
          <BulkDiagramInspector
            key={`${tabs.activeId}:${workspace.diagramKind}`}
            items={diagramMulti.selected}
            readOnly={diagramMulti.readOnly}
            onChange={diagramMulti.change}
            onCopy={diagramMulti.copy}
            onPaste={diagramMulti.paste}
            onDuplicate={diagramMulti.duplicate}
            {...(workspace.diagramKind === "mindmap"
              ? { onBoxless: diagramMulti.setBoxless, onSide: diagramMulti.setSide, onDelete: diagramMulti.remove }
              : workspace.diagramKind === "c4" || workspace.diagramKind === "state"
                ? { onDelete: diagramMulti.remove }
                : {})}
            onClose={() => {
              diagramMulti.clear();
              dismissAllInspectors();
              clearSelectedWbsNode();
              clearSelectedWbsRelationship();
            }}
          />
        </FeatureErrorBoundary>
      )}
      {multipleTasksSelected && (
        <FeatureErrorBoundary name="Inspector" resetKey={selectedTaskIds}>
          <BulkTaskInspector
            labels={selectedTaskIds.map((id) => parseResult.document.symbols.tasks.get(id)?.label ?? id)}
            resourceNames={resourceNames}
            onMove={(days) => applyBulkTaskChange("Moved", moveTasksByDays(workspace.source, selectedTaskIds, days))}
            onColor={(color) =>
              applyBulkTaskChange("Recoloured", setTasksColor(workspace.source, selectedTaskIds, color))
            }
            onCompletion={(value) =>
              applyBulkTaskChange("Updated", setTasksCompletion(workspace.source, selectedTaskIds, value))
            }
            onResource={(name) =>
              applyBulkTaskChange("Assigned", setTasksResource(workspace.source, selectedTaskIds, name))
            }
            onDuplicate={duplicateSelectedTasks}
            onCopy={copySelectedTasks}
            onDelete={() => applyBulkTaskChange("Deleted", deleteTasks(workspace.source, selectedTaskIds), false)}
            onClose={() => setSelectedTaskId(undefined)}
          />
        </FeatureErrorBoundary>
      )}
    </>
  );
}
