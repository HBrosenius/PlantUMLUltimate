import { memoStable } from "../memo-stable";
import type { JiraDiagramStatus } from "@plantuml-studio/jira-integration";
import { DiagramPreview } from "../DiagramPreview";
import { DIAGRAM_CAPABILITIES } from "@plantuml-studio/review-core";
import { PreviewBootPlaceholder } from "../render/PreviewBootPlaceholder";
import { shouldShowPreviewBootPlaceholder } from "../render/preview-boot-state";
import { moveTasksByDays } from "../gantt-bulk-operations";
import { moveVerticalSeparatorByDays, applySourceEdits } from "@plantuml-studio/diagram-gantt";
import { forecastToday } from "../forecast-date";
import { prepareForecastApply } from "../gantt-apply-forecast";
import {
  SequenceDiagramPreview,
  ClassDiagramPreview,
  ActivityDiagramPreview,
  UseCaseDiagramPreview,
  MindmapDiagramPreview,
  C4DiagramPreview,
  StateDiagramPreview,
  PlantUmlPreview,
  WbsDiagramPreview,
  KanbanDiagramPreview,
} from "./lazy-previews";
import type { DocumentSnapshot, DocumentVersion, WorkspaceSession, WorkspaceSnapshot } from "../workspace-storage";
import type { UseCaseWorkspace } from "../features/usecase/use-usecase-workspace";
import type { ActivityWorkspace } from "../features/activity/use-activity-workspace";
import type { ClassWorkspace } from "../features/class/use-class-workspace";
import type { SequenceWorkspace } from "../features/sequence/use-sequence-workspace";
import type { GanttWorkspace } from "../features/gantt/use-gantt-workspace";
import type { WbsWorkspace } from "../features/wbs/use-wbs-workspace";
import type { ParseResult, GanttDocument } from "../../../../packages/diagram-gantt/src/model";
import type { ClassDocument } from "../../../../packages/diagram-class/src/model";
import type { ActiveCollaboration, RemoteEditFlash } from "../use-collaboration-lifecycle";
import type { DiagramBulkItem } from "../diagram-bulk-operations";
import type { DiagramParseResult } from "../../../../packages/language-core/src/index";
import type {
  SequenceFragment,
  SequenceActivation,
  SequenceNote,
  SequenceTimelineItem,
  SequenceReference,
  SequenceParticipantBox,
  SequenceAutonumber,
  SequenceCreation,
  SequenceDuration,
  SequenceParticipant,
  SequenceMessage,
} from "../../../../packages/diagram-sequence/src/index";
import type { WbsDocument } from "../../../../packages/diagram-wbs/src/model";
import type { ResolvedTaskDates } from "../gantt-schedule";
import type { ResourceCapacity } from "../ResourceWorkloadPanel";
import type { RenderResult, RenderStatus, ViewMode } from "../model";
import type { Dispatch, SetStateAction } from "react";
import type { C4Editor } from "../features/c4/use-c4-editor";
import type { StateEditor } from "../features/state/use-state-editor";
import type { MindmapEditor } from "../features/mindmap/use-mindmap-editor";

export interface WorkspaceDiagramPaneProps {
  activeDocument: DocumentSnapshot;
  activity: ActivityWorkspace;
  classDiagram: ClassWorkspace;
  sequence: SequenceWorkspace;
  wbs: WbsWorkspace;
  gantt: GanttWorkspace;
  baselineParseResult: ParseResult | undefined;
  baselineVersion: DocumentVersion | undefined;
  clearBaseline: () => void;
  collaboration: ActiveCollaboration | undefined;
  collaborationAppliesToActiveDiagram: boolean;
  commandReadOnly: boolean;
  commitGeneratedSource: (
    source: string,
    description: string,
    forecastChange?: {
      before: { enabled: boolean; remainingDays: Record<string, number>; asOf?: string; timeZone?: string } | undefined;
      after: { enabled: boolean; remainingDays: Record<string, number>; asOf?: string; timeZone?: string };
    },
  ) => boolean;
  diagramMulti: {
    selected: DiagramBulkItem[];
    multiple: boolean;
    clear: () => void;
    copy: () => void;
    paste: () => void;
    duplicate: () => void;
    canDuplicateAt: (range: { from: number; to: number }) => boolean;
    duplicateAt: (range: { from: number; to: number }) => void;
    change: (mode: "color" | "stereotype", value: string) => void;
    onPointerDownCapture: (event: React.PointerEvent) => void;
    onClickCapture: (event: React.MouseEvent) => void;
    onKeyDownCapture: (event: React.KeyboardEvent) => void;
    readOnly: boolean;
  };
  initialDiagramFit:
    | {
        documentId: string;
        fit: boolean;
        scroll: { left: number; top: number } | undefined;
        onScrollChange: (scroll: { left: number; top: number }, flushRecovery?: boolean) => void;
      }
    | undefined;
  jiraDiagramStatuses: Map<string, JiraDiagramStatus>;
  linkedGanttTaskIds: Set<string>;
  linkedWbs: DocumentSnapshot | undefined;
  linkedWbsNodeIds: Set<string>;
  mobileRevealActive: { documentId: string; kind: "gantt" | "wbs"; id: string; source: string } | undefined;
  mindmap: MindmapEditor;
  c4: C4Editor;
  state: StateEditor;
  openDateActionMenu: (date: string) => void;
  openMember: (documentId: string) => void;
  openProjectInspector: () => void;
  openResourcePanel: () => void;
  openSourceBytes: number;
  openVersionHistory: () => Promise<void>;
  parseResult: DiagramParseResult<GanttDocument>;
  parsed: { value: DiagramParseResult<GanttDocument>; durationMs: number };
  previewClass: ClassDocument | undefined;
  previewSequence:
    | {
        structures: (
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
        participants: SequenceParticipant[];
        messages: SequenceMessage[];
        fragments: SequenceFragment[];
        activations: SequenceActivation[];
        notes: SequenceNote[];
        timelineItems: SequenceTimelineItem[];
        references: SequenceReference[];
        boxes: SequenceParticipantBox[];
        autonumbers: SequenceAutonumber[];
        creations: SequenceCreation[];
        durations: SequenceDuration[];
      }
    | undefined;
  previewSvg: string | undefined;
  previewWbs: WbsDocument | undefined;
  projectDiagramLinks: Map<string, { documentId: string; path: string; label: string; relationship: string }[]>;
  remoteEditFlash: RemoteEditFlash | undefined;
  resolvedTaskDates: Map<string, ResolvedTaskDates>;
  resourceCapacities: ResourceCapacity;
  resourceNames: string[];
  resourceWarningsEnabled: boolean;
  result: RenderResult | undefined;
  retryRender: () => void;
  setInteractionMessage: Dispatch<SetStateAction<string | undefined>>;
  setMobileReveal: Dispatch<
    SetStateAction<{ documentId: string; kind: "gantt" | "wbs"; id: string; source: string } | undefined>
  >;
  setSelectionRequest: Dispatch<SetStateAction<{ from: number; to: number } | undefined>>;
  setDocumentSettingsOpen: Dispatch<SetStateAction<boolean>>;
  setSettingsCategory: Dispatch<SetStateAction<string>>;
  setSettingsOpen: Dispatch<SetStateAction<boolean>>;
  setTaskTableInspector: Dispatch<SetStateAction<boolean>>;
  startInlineRename: (id: string, anchor: Element) => boolean;
  status: RenderStatus;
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
  taskViewActive: boolean;
  useCase: UseCaseWorkspace;
  update: <K extends keyof WorkspaceSnapshot>(key: K, value: WorkspaceSnapshot[K], source?: "auto") => void;
  viewMode: ViewMode;
  wbsDependencyWarnings: Map<string, string>;
  wbsNodeCompletion: Map<string, number>;
  wbsNodeSchedule: Map<
    string,
    {
      label: string;
      slack: { total: string; free: string } | undefined;
      dates: string;
      duration: string;
      completion: string;
      resources: string;
      predecessors: { id: string; label: string }[];
      successors: { id: string; label: string }[];
    }
  >;
  workspace: WorkspaceSnapshot;
}

export const WorkspaceDiagramPane = memoStable(function WorkspaceDiagramPane({
  activeDocument,
  activity,
  classDiagram,
  sequence,
  wbs,
  gantt,
  baselineParseResult,
  baselineVersion,
  clearBaseline,
  collaboration,
  collaborationAppliesToActiveDiagram,
  commandReadOnly,
  commitGeneratedSource,
  diagramMulti,
  initialDiagramFit,
  jiraDiagramStatuses,
  linkedGanttTaskIds,
  linkedWbs,
  linkedWbsNodeIds,
  mobileRevealActive,
  mindmap,
  c4,
  state,
  openDateActionMenu,
  openMember,
  openProjectInspector,
  openResourcePanel,
  openSourceBytes,
  openVersionHistory,
  parseResult,
  parsed,
  previewClass,
  previewSequence,
  previewSvg,
  previewWbs,
  projectDiagramLinks,
  remoteEditFlash,
  resolvedTaskDates,
  resourceCapacities,
  resourceNames,
  resourceWarningsEnabled,
  result,
  retryRender,
  setInteractionMessage,
  setMobileReveal,
  setSelectionRequest,
  setDocumentSettingsOpen,
  setSettingsCategory,
  setSettingsOpen,
  setTaskTableInspector,
  startInlineRename,
  status,
  tabs,
  taskViewActive,
  update,
  useCase,
  viewMode,
  wbsDependencyWarnings,
  wbsNodeCompletion,
  wbsNodeSchedule,
  workspace,
}: WorkspaceDiagramPaneProps) {
  const {
    selectedTaskId,
    setSelectedTaskId,
    selectedDependencyIndex,
    setSelectedDependencyIndex,
    setSelectedDividerIndex,
    setSelectedVerticalSeparatorIndex,
    sourceHighlightedTaskId,
  } = gantt.selection;
  const {
    setFocusNoteTaskId,
    setLegendInspectorOpen,
    setLegendFocusColor,
    resourceFilter,
    setResourceFilter,
    schedulePreview,
    scheduleMode,
  } = gantt.controller;
  const { selectedTaskIds, resourceOverAllocations } = gantt.model;
  const {
    selectTask,
    toggleTaskSelection,
    applyBulkTaskChange,
    reorderDiagramDivider,
    connectTasks,
    deleteDependency,
    applyProjectSettings,
    moveGanttTask,
    resizeGanttTask,
    reorderGanttTask,
  } = gantt.actions;
  const diagramEditor = () => {
    switch (workspace.diagramKind) {
      case "gantt":
        return (
          <DiagramPreview
            initialFit={initialDiagramFit}
            svg={previewSvg}
            renderedSource={result?.source}
            sharedDates={resolvedTaskDates}
            tasks={parseResult.document.tasks}
            dependencies={parseResult.document.dependencies}
            dividers={parseResult.document.dividers}
            verticalSeparators={parseResult.document.verticalSeparators}
            source={workspace.source}
            zoom={workspace.zoom}
            onZoomChange={(zoom, source) => update("zoom", zoom, source)}
            selectedTaskId={selectedTaskId}
            highlightedTaskId={mobileRevealActive?.kind === "gantt" ? mobileRevealActive.id : sourceHighlightedTaskId}
            remoteEditTaskId={collaborationAppliesToActiveDiagram ? remoteEditFlash?.taskId : undefined}
            remoteEditColor={collaborationAppliesToActiveDiagram ? remoteEditFlash?.color : undefined}
            remoteEditName={collaborationAppliesToActiveDiagram ? remoteEditFlash?.name : undefined}
            onTaskSelect={(id) => {
              setMobileReveal(undefined);
              if (taskViewActive) setTaskTableInspector(false);
              selectTask(id);
            }}
            onTaskToggle={toggleTaskSelection}
            selectedTaskIds={selectedTaskIds}
            onTasksMove={(ids, days) => applyBulkTaskChange("Moved", moveTasksByDays(workspace.source, ids, days))}
            onNoteSelect={(taskId) => {
              selectTask(taskId);
              setFocusNoteTaskId(taskId);
            }}
            onBackgroundSelect={() => {
              setSelectedTaskId(undefined);
              setSelectedDependencyIndex(undefined);
              setFocusNoteTaskId(undefined);
            }}
            onTaskMove={moveGanttTask}
            onTaskReorder={(taskId, beforeTaskId) => {
              if (linkedWbs && activeDocument.wbsGanttLinks?.some((link) => link.ganttAlias.toLowerCase() === taskId)) {
                setInteractionMessage("Reorder linked work in the WBS; the Gantt chart updates automatically");
                return;
              }
              reorderGanttTask(taskId, beforeTaskId);
            }}
            onDividerReorder={reorderDiagramDivider}
            onVerticalSeparatorMove={(index, days) => {
              const separator = parseResult.document.verticalSeparators[index];
              if (!separator) return;
              const operation = moveVerticalSeparatorByDays(workspace.source, separator, days);
              if (operation.unavailableReason) {
                setInteractionMessage(operation.unavailableReason);
                return;
              }
              if (commitGeneratedSource(applySourceEdits(workspace.source, operation.edits), "Move vertical separator"))
                setInteractionMessage(`Moved vertical separator ${days > 0 ? "+" : ""}${days} days`);
            }}
            onVerticalSeparatorSelect={(index) => {
              setSelectedTaskId(undefined);
              setSelectedDependencyIndex(undefined);
              setSelectedDividerIndex(undefined);
              setSelectedVerticalSeparatorIndex(index);
            }}
            onDividerSelect={(index) => {
              setSelectedTaskId(undefined);
              setSelectedDependencyIndex(undefined);
              setSelectedDividerIndex(index);
              const divider = parseResult.document.dividers[index];
              if (divider) setSelectionRequest({ ...divider.sourceRange });
            }}
            onTaskResize={resizeGanttTask}
            onDependencyCreate={connectTasks}
            selectedDependencyIndex={selectedDependencyIndex}
            onDependencySelect={(index) => {
              setSelectedDependencyIndex(index);
              const dependency = index === undefined ? undefined : parseResult.document.dependencies[index];
              if (dependency) setSelectionRequest(dependency.sourceRange);
            }}
            onDependencyDelete={deleteDependency}
            onInteractionMessage={setInteractionMessage}
            resourceFilter={resourceFilter}
            resourceNames={resourceNames}
            onResourceFilterChange={setResourceFilter}
            scheduleMode={scheduleMode}
            onOpenGanttPreferences={() => {
              setSettingsCategory("Gantt");
              setSettingsOpen(true);
            }}
            onOpenDocumentSettings={() => setDocumentSettingsOpen(true)}
            onOpenCalendar={openProjectInspector}
            onProjectSettingsChange={applyProjectSettings}
            scheduleGhost={
              schedulePreview
                ? { taskIds: schedulePreview.affected.map((item) => item.id), days: schedulePreview.days }
                : undefined
            }
            projectStart={
              parseResult.document.projectStart?.resolved ? parseResult.document.projectStart.value : undefined
            }
            renderStatus={status}
            renderError={result?.error}
            onRenderRetry={retryRender}
            parseDurationMs={parsed.durationMs}
            openDocumentCount={tabs.documents.length}
            openSourceBytes={openSourceBytes}
            resourceOverAllocations={resourceOverAllocations}
            showResourceOverAllocationWarnings={resourceWarningsEnabled}
            resourceCapacities={resourceCapacities}
            onOpenResourceWorkload={openResourcePanel}
            onDateHighlightRequest={openDateActionMenu}
            onLegendEditRequest={(color) => {
              setLegendFocusColor(color);
              setLegendInspectorOpen(true);
            }}
            baselineTasks={baselineParseResult?.document.tasks}
            baselineDependencies={baselineParseResult?.document.dependencies}
            baselineSource={baselineVersion?.source}
            baselineProjectStart={
              baselineParseResult?.document.projectStart?.resolved
                ? baselineParseResult.document.projectStart.value
                : undefined
            }
            onChangeBaseline={() => void openVersionHistory()}
            onClearBaseline={clearBaseline}
            jiraTaskStatuses={jiraDiagramStatuses}
            projectLinkedTaskIds={linkedGanttTaskIds}
            projectDiagramLinks={projectDiagramLinks}
            onOpenProjectDiagram={openMember}
            progressForecast={activeDocument.progressForecast}
            onProgressForecastChange={(value) =>
              tabs.updateDocumentFormat(tabs.activeId, { progressForecast: value, dirty: true })
            }
            onApplyForecast={
              collaborationAppliesToActiveDiagram && collaboration?.role === "viewer"
                ? undefined
                : (review) => {
                    const settings = activeDocument.progressForecast;
                    const asOf = settings?.asOf ?? forecastToday(settings?.timeZone ?? "UTC");
                    if (
                      !settings?.enabled ||
                      workspace.source !== review.sourceBefore ||
                      asOf !== review.asOf ||
                      JSON.stringify(settings.remainingDays) !== JSON.stringify(review.overridesBefore)
                    ) {
                      setInteractionMessage("Forecast inputs changed. Recalculate the review before applying.");
                      return false;
                    }
                    const fresh = prepareForecastApply(
                      workspace.source,
                      asOf,
                      settings.remainingDays,
                      settings.enabled ? (settings.timeZone ?? "UTC") : undefined,
                    );
                    if (!fresh.sourceAfter || fresh.sourceAfter !== review.sourceAfter) {
                      setInteractionMessage(fresh.error ?? "Forecast changed. Recalculate the review before applying.");
                      return false;
                    }
                    const applied = commitGeneratedSource(fresh.sourceAfter, "Apply progress forecast to plan", {
                      before: settings,
                      after: { ...settings, remainingDays: fresh.overridesAfter },
                    });
                    if (applied)
                      setInteractionMessage("Applied forecast to plan. Undo restores dates and estimates together.");
                    return applied;
                  }
            }
          />
        );
      case "sequence":
        return (
          <SequenceDiagramPreview
            editingEnabled={result?.source === workspace.source}
            geometryDocument={previewSequence}
            initialFit={initialDiagramFit}
            svg={previewSvg}
            zoom={workspace.zoom}
            onZoomChange={(zoom, source) => update("zoom", zoom, source)}
            renderStatus={status}
            renderError={result?.error}
            onRenderRetry={retryRender}
            participants={sequence.document.participants}
            messages={sequence.document.messages}
            structures={sequence.structures}
            selectedParticipantId={
              diagramMulti.multiple
                ? undefined
                : (sequence.controller.selectedParticipantId ??
                  (!sequence.controller.selectedMessageId && !sequence.controller.selectedStructureId
                    ? sequence.controller.sourceHighlightedParticipantId
                    : undefined))
            }
            selectedMessageId={diagramMulti.multiple ? undefined : sequence.controller.selectedMessageId}
            selectedStructureId={diagramMulti.multiple ? undefined : sequence.controller.selectedStructureId}
            onParticipantSelect={sequence.controller.selectParticipant}
            onMessageSelect={sequence.controller.selectMessage}
            onStructureSelect={sequence.controller.selectStructure}
            onParticipantReorder={sequence.actions.reorderSequenceParticipant}
            onMessageReorder={sequence.actions.reorderSequenceMessage}
            onTimelineReorder={sequence.actions.reorderSequenceTimeline}
            onMessageReconnect={sequence.actions.reconnectSequenceMessage}
            onStructureReconnect={sequence.actions.reconnectSequenceElement}
            onMessageCreate={sequence.actions.createSequenceMessageByDrag}
            onMessageExternalize={sequence.actions.externalizeSequenceMessage}
          />
        );
      case "usecase":
        return (
          <UseCaseDiagramPreview
            onInlineRename={commandReadOnly ? undefined : startInlineRename}
            initialFit={initialDiagramFit}
            svg={previewSvg}
            zoom={workspace.zoom}
            onZoomChange={(zoom, source) => update("zoom", zoom, source)}
            renderStatus={status}
            renderError={result?.error}
            onRenderRetry={retryRender}
            document={useCase.document}
            selectedId={
              diagramMulti.multiple
                ? undefined
                : (useCase.controller.selectedObjectId ?? useCase.controller.sourceHighlightedId)
            }
            onSelect={(id) => {
              useCase.controller.selectObject(id);
              const object = [
                ...useCase.document.elements,
                ...useCase.document.packages,
                ...useCase.document.notes,
              ].find((item) => item.id === id);
              if (object) setSelectionRequest({ ...object.sourceRange });
            }}
            onRelationshipCreate={useCase.actions.createUseCaseRelationshipByDrag}
            onRelationshipReconnect={useCase.actions.reconnectUseCaseRelationshipByDrag}
            onMoveToPackage={useCase.actions.moveUseCaseElementByDrag}
            onReorder={useCase.actions.reorderUseCaseElementByDrag}
          />
        );
      case "class":
      case "component":
        return (
          <ClassDiagramPreview
            editingEnabled={result?.source === workspace.source}
            geometryDocument={previewClass}
            onInlineRename={commandReadOnly ? undefined : startInlineRename}
            initialFit={initialDiagramFit}
            diagramKind={workspace.diagramKind}
            svg={previewSvg}
            zoom={workspace.zoom}
            onZoomChange={(zoom, source) => update("zoom", zoom, source)}
            renderStatus={status}
            renderError={result?.error}
            onRenderRetry={retryRender}
            document={classDiagram.document}
            selectedId={
              diagramMulti.multiple
                ? undefined
                : classDiagram.controller.selectedRelationship
                  ? classDiagram.controller.selectedObjectId
                  : (classDiagram.controller.sourceHighlightedEntityId ?? classDiagram.controller.selectedObjectId)
            }
            highlightedMemberId={classDiagram.controller.sourceHighlightedMemberId}
            onSelect={classDiagram.controller.selectObject}
            onMemberSelect={classDiagram.controller.selectMember}
            onBackgroundSelect={classDiagram.controller.dismissInspector}
            onRelationshipCreate={classDiagram.actions.createClassRelationshipByDrag}
            onRelationshipReconnect={classDiagram.actions.reconnectClassRelationshipByDrag}
            onMoveToPackage={classDiagram.actions.moveClassEntityByDrag}
            onReorder={classDiagram.actions.reorderClassEntityByDrag}
          />
        );
      case "activity":
        return (
          <ActivityDiagramPreview
            onInlineRename={commandReadOnly ? undefined : startInlineRename}
            initialFit={initialDiagramFit}
            svg={previewSvg}
            zoom={workspace.zoom}
            onZoomChange={(zoom, source) => update("zoom", zoom, source)}
            renderStatus={status}
            renderError={result?.error}
            onRenderRetry={retryRender}
            document={activity.document}
            selectedId={
              diagramMulti.multiple
                ? undefined
                : (activity.controller.sourceHighlightedId ?? activity.controller.selectedObjectId)
            }
            onSelect={(id) => {
              activity.controller.selectObject(id);
              const object = [
                ...activity.document.nodes,
                ...activity.document.controls,
                ...activity.document.partitions,
                ...activity.document.notes,
                ...activity.document.arrows,
              ].find((item) => item.id === id);
              if (object) setSelectionRequest({ ...object.sourceRange });
            }}
            onBackgroundSelect={activity.controller.clearSelection}
            onReorder={activity.actions.reorderActivityActionByDrag}
            onConnect={activity.actions.connectActivityActionsByDrag}
            onAttachNote={activity.actions.attachActivityNoteByDrag}
          />
        );
      case "mindmap":
        return (
          <MindmapDiagramPreview
            editingEnabled={result?.source === workspace.source}
            initialFit={initialDiagramFit}
            svg={previewSvg}
            document={mindmap.document}
            selectedId={diagramMulti.multiple ? undefined : mindmap.selectedNodeId}
            zoom={workspace.zoom}
            onZoomChange={(zoom, source) => update("zoom", zoom, source)}
            renderStatus={status}
            renderError={result?.error}
            onRenderRetry={retryRender}
            onSelect={(id) => {
              mindmap.selectNode(id);
              const node = mindmap.document.nodes.find((item) => item.id === id);
              if (node) setSelectionRequest({ ...node.sourceRange });
            }}
            onInlineRename={commandReadOnly ? undefined : startInlineRename}
            onMove={mindmap.moveNode}
            onAddChild={(id) => mindmap.openAddNode("child", id)}
            onAddSibling={(id) => mindmap.openAddNode("sibling", id)}
            onDelete={(id) => mindmap.removeNode(mindmap.document.nodes.find((item) => item.id === id))}
            onEditLabel={() =>
              window.setTimeout(
                () => globalThis.document.querySelector<HTMLElement>(".mindmap-node-inspector textarea")?.focus(),
                0,
              )
            }
          />
        );
      case "c4":
        return (
          <C4DiagramPreview
            editingEnabled={result?.source === workspace.source}
            onInlineRename={commandReadOnly ? undefined : c4.startInlineRename}
            initialFit={initialDiagramFit}
            svg={previewSvg}
            zoom={workspace.zoom}
            onZoomChange={(zoom, source) => update("zoom", zoom, source)}
            renderStatus={status}
            renderError={result?.error}
            onRenderRetry={retryRender}
            document={c4.document}
            selectedKey={diagramMulti.multiple ? undefined : (c4.selectedKey ?? c4.sourceHighlightedKey)}
            onSelect={(selection) => {
              const range = c4.selectFromCanvas(selection);
              if (range) setSelectionRequest({ ...range });
            }}
            onBackgroundSelect={c4.dismissInspector}
            onDelete={c4.removeSelected}
            onRelationshipCreate={c4.connectByDrag}
            onRelationshipReconnect={c4.reconnectByDrag}
            onMove={c4.moveByDrag}
          />
        );
      case "state":
        return (
          <StateDiagramPreview
            editingEnabled={result?.source === workspace.source}
            initialFit={initialDiagramFit}
            svg={previewSvg}
            zoom={workspace.zoom}
            onZoomChange={(zoom, source) => update("zoom", zoom, source)}
            renderStatus={status}
            renderError={result?.error}
            onRenderRetry={retryRender}
            document={state.document}
            source={workspace.source}
            selectedKey={diagramMulti.multiple ? undefined : (state.selectedKey ?? state.sourceHighlightedKey)}
            onSelect={(selection) => {
              const range = state.selectFromCanvas(selection);
              if (range) setSelectionRequest({ ...range });
            }}
            onBackgroundSelect={state.dismissInspector}
            onInlineRename={commandReadOnly ? undefined : state.startInlineRename}
            onDelete={(selection) => void state.removeSelected(selection)}
            onConnect={(from, to) => void state.connectByDrag(from, to)}
            onReconnect={(id, endpoint, target) => void state.reconnectByDrag(id, endpoint, target)}
            onMove={(id, parentId) => void state.moveByDrag(id, parentId)}
            onNotice={setInteractionMessage}
          />
        );
      case "wbs":
        return (
          <WbsDiagramPreview
            editingEnabled={result?.source === workspace.source}
            geometryDocument={previewWbs}
            initialFit={initialDiagramFit}
            svg={previewSvg}
            document={wbs.document}
            dependencyWarnings={wbsDependencyWarnings}
            nodeCompletion={wbsNodeCompletion}
            nodeSchedule={wbsNodeSchedule}
            linkedNodeIds={linkedWbsNodeIds}
            selectedId={
              diagramMulti.multiple
                ? undefined
                : mobileRevealActive?.kind === "wbs"
                  ? mobileRevealActive.id
                  : (wbs.controller.sourceHighlightedNodeId ?? wbs.controller.selectedNodeId)
            }
            selectedRelationshipId={diagramMulti.multiple ? undefined : wbs.controller.selectedRelationshipId}
            zoom={workspace.zoom}
            renderStatus={status}
            renderError={result?.error}
            onRenderRetry={retryRender}
            onZoomChange={(zoom, source) => update("zoom", zoom, source)}
            onSelect={(id) => {
              setMobileReveal(undefined);
              wbs.controller.selectNode(id);
              const node = wbs.document.nodes.find((item) => item.id === id);
              if (node) setSelectionRequest({ ...node.sourceRange });
            }}
            onRelationshipSelect={(id) => {
              wbs.controller.selectRelationship(id);
              const relationship = wbs.document.relationships.find((item) => item.id === id);
              if (relationship) setSelectionRequest({ ...relationship.sourceRange });
            }}
            onMove={wbs.actions.moveWbsNode}
            onRelationshipCreate={wbs.actions.createWbsRelationship}
            onRelationshipReconnect={wbs.actions.reconnectWbsArrow}
          />
        );
      case "kanban":
        return (
          <KanbanDiagramPreview
            source={workspace.source}
            renderedSource={result?.source}
            readOnly={commandReadOnly}
            initialFit={initialDiagramFit}
            svg={previewSvg}
            selectedId={wbs.controller.sourceHighlightedNodeId ?? wbs.controller.selectedNodeId}
            zoom={workspace.zoom}
            renderStatus={status}
            renderError={result?.error}
            onRenderRetry={retryRender}
            onZoomChange={(zoom, source) => update("zoom", zoom, source)}
            onSelect={(id) => {
              setMobileReveal(undefined);
              wbs.controller.selectNode(id);
              wbs.controller.setSourceHighlightedNodeId(undefined);
              const node = wbs.document.nodes.find((item) => item.id === id);
              if (node) setSelectionRequest({ ...node.sourceRange });
            }}
            onReselect={(id) => {
              wbs.controller.selectNode(id);
              wbs.controller.setSourceHighlightedNodeId(undefined);
            }}
            commit={commitGeneratedSource}
            report={setInteractionMessage}
          />
        );
      case "plantuml":
        return (
          <PlantUmlPreview
            name={`${DIAGRAM_CAPABILITIES[workspace.diagramKind].label} diagram`}
            initialFit={initialDiagramFit}
            svg={previewSvg}
            zoom={workspace.zoom}
            renderStatus={status}
            renderError={result?.error}
            onRenderRetry={retryRender}
            onZoomChange={(zoom, source) => update("zoom", zoom, source)}
          />
        );
    }
  };
  return (
    <>
      {viewMode !== "code" && diagramEditor()}
      <PreviewBootPlaceholder
        active={
          viewMode !== "code" &&
          shouldShowPreviewBootPlaceholder({
            svg: previewSvg,
            status,
            error: result?.error,
            source: workspace.source,
          })
        }
        kind={workspace.diagramKind}
      />
    </>
  );
});
