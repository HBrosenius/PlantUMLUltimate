import { memoStable } from "../memo-stable";
import { usesClassModel } from "@plantuml-studio/review-core";
import { BulkDiagramInspector } from "../BulkDiagramInspector";
import { BulkTaskInspector } from "../BulkTaskInspector";
import {
  moveTasksByDays,
  setTasksColor,
  setTasksCompletion,
  setTasksResource,
  deleteTasks,
} from "../gantt-bulk-operations";
import type { UseCaseWorkspace } from "../features/usecase/use-usecase-workspace";
import type { ActivityWorkspace } from "../features/activity/use-activity-workspace";
import type { ClassWorkspace } from "../features/class/use-class-workspace";
import type { SequenceWorkspace } from "../features/sequence/use-sequence-workspace";
import type { GanttWorkspace } from "../features/gantt/use-gantt-workspace";
import type { WbsWorkspace } from "../features/wbs/use-wbs-workspace";
import type { ActivitySettings } from "../activity-settings";
import type {} from "../../../../packages/diagram-class/src/operations";
import type {} from "../../../../packages/diagram-class/src/model";
import type { ClassSettings } from "../class-settings";
import type {} from "../SequenceMessageInspector";
import type {} from "../SequenceParticipantInspector";
import type { SequenceSettings } from "../sequence-settings";
import type {} from "../../../../packages/diagram-sequence/src/index";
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
  classDiagram: ClassWorkspace;
  sequence: SequenceWorkspace;
  wbs: WbsWorkspace;
  gantt: GanttWorkspace;
  activityInspectorSettings: ActivitySettings;
  classDialogKind: ClassDialogKind | undefined;
  classInspectorSettings: ClassSettings;
  diagramMulti: ReturnType<typeof useDiagramMultiSelection>;
  dismissAllInspectors: () => void;
  parseResult: DiagramParseResult<GanttDocument>;
  resourceNames: string[];
  sequenceInspectorSettings: SequenceSettings;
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

export const DiagramInspectors = memoStable(function DiagramInspectors({
  activity,
  classDiagram,
  sequence,
  wbs,
  gantt,
  activityInspectorSettings,
  classDialogKind,
  classInspectorSettings,
  diagramMulti,
  dismissAllInspectors,
  parseResult,
  resourceNames,
  sequenceInspectorSettings,
  setSelectionRequest,
  tabs,
  update,
  useCase,
  useCaseInspectorSettings,
  viewMode,
  workspace,
}: DiagramInspectorsProps) {
  const { setSelectedTaskId } = gantt.selection;
  const { selectedTaskIds, multipleTasksSelected } = gantt.model;
  const { applyBulkTaskChange, copySelectedTasks, duplicateSelectedTasks } = gantt.actions;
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
          settingsOpen={classDiagram.controller.settingsOpen}
          settings={classInspectorSettings}
          document={classDiagram.document}
          selectedEntity={diagramMulti.multiple ? undefined : classDiagram.controller.selectedEntity}
          selectedRelationship={diagramMulti.multiple ? undefined : classDiagram.controller.selectedRelationship}
          selectedPackage={diagramMulti.multiple ? undefined : classDiagram.controller.selectedPackage}
          selectedNote={diagramMulti.multiple ? undefined : classDiagram.controller.selectedNote}
          onSettingsChange={classDiagram.actions.applyClassSettings}
          onEntityChange={classDiagram.actions.applyClassEntity}
          onEntityPackageChange={classDiagram.actions.moveSelectedClassEntity}
          onEntityDelete={classDiagram.actions.removeClassEntity}
          onMemberAdd={classDiagram.actions.addClassMember}
          onMemberChange={classDiagram.actions.applyClassMember}
          onMemberDelete={classDiagram.actions.removeClassMember}
          onMemberMove={classDiagram.actions.moveClassMember}
          onMemberReveal={(member) => {
            if (viewMode === "diagram") update("viewMode", "split");
            setSelectionRequest({ ...member.sourceRange });
          }}
          onRelationshipChange={classDiagram.actions.applyClassRelationship}
          onRelationshipDelete={classDiagram.actions.removeClassRelationship}
          onPackageChange={classDiagram.actions.applyClassPackage}
          onPackageParentChange={classDiagram.actions.moveSelectedClassPackage}
          onPackageDelete={classDiagram.actions.removeClassPackage}
          onNoteChange={classDiagram.actions.applyClassNote}
          onNoteDelete={classDiagram.actions.removeClassNote}
          onCloseSettings={classDiagram.controller.closeSettings}
          onCloseSelection={classDiagram.controller.clearSelection}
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
          document={classDiagram.document}
          onAddEntity={classDiagram.actions.addClassEntity}
          onAddRelationship={classDiagram.actions.addClassRelationship}
          onAddPackage={classDiagram.actions.addClassPackage}
          onAddNote={classDiagram.actions.addClassNote}
          onClose={() => classDialogKind && classDiagram.closeDialog(classDialogKind)}
        />
      )}
      {workspace.diagramKind === "sequence" && (
        <SequenceInspectors
          settingsOpen={sequence.controller.settingsOpen}
          settings={sequenceInspectorSettings}
          selectedParticipant={diagramMulti.multiple ? undefined : sequence.controller.selectedParticipant}
          selectedMessage={diagramMulti.multiple ? undefined : sequence.controller.selectedMessage}
          selectedStructure={diagramMulti.multiple ? undefined : sequence.controller.selectedStructure}
          participants={sequence.participantNames}
          participantOrder={sequence.document.participants}
          onParticipantReorder={sequence.actions.reorderSequenceParticipant}
          anchors={sequence.messageAnchors}
          onSettingsApply={sequence.actions.applySequenceSettings}
          onParticipantApply={sequence.actions.applySequenceParticipant}
          onParticipantDelete={sequence.actions.removeSequenceParticipant}
          onMessageApply={sequence.actions.applySequenceMessage}
          onMessageDelete={sequence.actions.removeSequenceMessage}
          onStructureApply={sequence.actions.applySequenceStructure}
          onStructureDelete={sequence.actions.removeSequenceStructure}
          onCloseSettings={sequence.controller.closeSettings}
          onCloseParticipant={() => sequence.controller.setSelectedParticipantId(undefined)}
          onCloseMessage={() => sequence.controller.setSelectedMessageId(undefined)}
          onCloseStructure={() => sequence.controller.setSelectedStructureId(undefined)}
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
              wbs.controller.clearSelectedNode();
              wbs.controller.clearSelectedRelationship();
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
});
