import { hasWorkList } from "@plantuml-studio/review-core";
import type { JiraDiagramStatus } from "@plantuml-studio/jira-integration";
import { FeatureErrorBoundary } from "../FeatureErrorBoundary";
import { WorkspaceDiagramPane } from "./WorkspaceDiagramPane";
import { MobileWorkList } from "../MobileWorkList";
import { editTaskRow, editTaskRows, type TaskRowDraft } from "../gantt-task-table";
import { GanttTaskTable } from "../GanttTaskTable";
import { requestSidePanelChange } from "../side-panel-events";
import { parseWbs, updateWbsNode } from "@plantuml-studio/diagram-wbs";

import { StageView } from "../stage/StageView";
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
import type { useDiagramMultiSelection } from "../use-diagram-multi-selection";
import { memo, type RefObject, type JSX, type Dispatch, type SetStateAction } from "react";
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
import type { RenderResult, ViewMode, RenderStatus, DiagramKind } from "../model";
import type { AddItem, DockAction, StageSelection } from "../stage/stage-selection";
import { diagramFocusSelector } from "./diagram-focus";
import type { C4Editor } from "../features/c4/use-c4-editor";
import type { StateEditor } from "../features/state/use-state-editor";
import type { MindmapEditor } from "../features/mindmap/use-mindmap-editor";
import { SplitDivider } from "./SplitDivider";

export interface WorkspaceMainProps {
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
  commitLinkedGanttSchedule: (nextSource: string, description: string) => boolean;
  diagramMulti: ReturnType<typeof useDiagramMultiSelection>;
  dismissAllInspectors: () => void;
  initialDiagramFit:
    | {
        documentId: string;
        fit: boolean;
        scroll: { left: number; top: number } | undefined;
        onScrollChange: (scroll: { left: number; top: number }, flushRecovery?: boolean) => void;
      }
    | undefined;
  jiraDiagramStatuses: Map<string, JiraDiagramStatus>;
  lastDiagramFocus: RefObject<HTMLElement | SVGElement | undefined>;
  lastDiagramFocusSelector: RefObject<string | undefined>;
  linkedGanttTaskIds: Set<string>;
  linkedWbs: DocumentSnapshot | undefined;
  linkedWbsNodeIds: Set<string>;
  mapProjectRename: (
    kind: "class-entity" | "sequence-participant" | "gantt-task" | "wbs-node",
    from: number,
    declaration: { symbolKey: string; from: number; to: number },
    source: string,
    previousSymbolKey?: string,
  ) => Promise<void>;
  mobileListActive: boolean;
  mobileRevealActive: { documentId: string; kind: "gantt" | "wbs"; id: string; source: string } | undefined;
  mindmap: MindmapEditor;
  c4: C4Editor;
  state: StateEditor;
  openClassMemberMenu: (target: Element, x: number, y: number) => boolean;
  openDateActionMenu: (date: string) => void;
  openDiagramSymbolMenu: (target: Element, x: number, y: number) => boolean;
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
  projectInspectorOpen: boolean;
  rememberSelectedTask: (taskId: string | undefined) => void;
  remoteEditFlash: RemoteEditFlash | undefined;
  renderSourceEditor: (lens?: {
    visibleRange?: { from: number; to: number } | undefined;
    revealWithoutFocus?: boolean | undefined;
  }) => JSX.Element;
  resize: (event: React.PointerEvent<HTMLDivElement>) => void;
  resolvedTaskDates: Map<string, ResolvedTaskDates>;
  resourceCapacities: ResourceCapacity;
  resourceNames: string[];
  resourceWarningsEnabled: boolean;
  result: RenderResult | undefined;
  retryRender: () => void;
  selectNormalViewMode: (mode: ViewMode) => void;
  setInteractionMessage: Dispatch<SetStateAction<string | undefined>>;
  setMobileDiagramDocument: Dispatch<SetStateAction<string | undefined>>;
  setMobileReveal: Dispatch<
    SetStateAction<{ documentId: string; kind: "gantt" | "wbs"; id: string; source: string } | undefined>
  >;
  setMobileSheetOpen: Dispatch<SetStateAction<boolean>>;
  setOutlineMode: Dispatch<SetStateAction<"find" | "dock" | undefined>>;
  setSelectionRequest: Dispatch<SetStateAction<{ from: number; to: number } | undefined>>;
  setDocumentSettingsOpen: Dispatch<SetStateAction<boolean>>;
  setSettingsCategory: Dispatch<SetStateAction<string>>;
  setSettingsOpen: Dispatch<SetStateAction<boolean>>;
  setStageInspectorOpen: Dispatch<SetStateAction<boolean>>;
  setStageLensExpanded: Dispatch<SetStateAction<boolean>>;
  setTaskRowDrafts: Dispatch<SetStateAction<Record<string, TaskRowDraft[]>>>;
  setTaskTableInspector: Dispatch<SetStateAction<boolean>>;
  setTaskTablePercent: Dispatch<SetStateAction<number>>;
  sideInspectorOpen: boolean;
  stageActive: boolean;
  stageAddItems: AddItem[];
  stageDockActions: DockAction[];
  stageInspectorOpen: boolean;
  stageLensExpanded: boolean;
  stageLensFocusRef: RefObject<boolean>;
  stageSelection: StageSelection | undefined;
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
  taskRowDrafts: Record<string, TaskRowDraft[]>;
  taskTablePercent: number;
  taskViewActive: boolean;
  useCase: UseCaseWorkspace;
  update: <K extends keyof WorkspaceSnapshot>(key: K, value: WorkspaceSnapshot[K], source?: "auto") => void;
  updateLinkedSource: (
    document: { id: string; source: string },
    next: string,
    kind: DiagramKind,
    description: string,
  ) => void;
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
  workspaceElement: RefObject<HTMLElement | null>;
}

export const WorkspaceMain = memo(function WorkspaceMain({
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
  commitLinkedGanttSchedule,
  diagramMulti,
  dismissAllInspectors,
  initialDiagramFit,
  jiraDiagramStatuses,
  lastDiagramFocus,
  lastDiagramFocusSelector,
  linkedGanttTaskIds,
  linkedWbs,
  linkedWbsNodeIds,
  mapProjectRename,
  mobileListActive,
  mobileRevealActive,
  mindmap,
  c4,
  state,
  openClassMemberMenu,
  openDateActionMenu,
  openDiagramSymbolMenu,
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
  projectInspectorOpen,
  rememberSelectedTask,
  remoteEditFlash,
  renderSourceEditor,
  resize,
  resolvedTaskDates,
  resourceCapacities,
  resourceNames,
  resourceWarningsEnabled,
  result,
  retryRender,
  selectNormalViewMode,
  setInteractionMessage,
  setMobileDiagramDocument,
  setMobileReveal,
  setMobileSheetOpen,
  setOutlineMode,
  setSelectionRequest,
  setDocumentSettingsOpen,
  setSettingsCategory,
  setSettingsOpen,
  setStageInspectorOpen,
  setStageLensExpanded,
  setTaskRowDrafts,
  setTaskTableInspector,
  setTaskTablePercent,
  sideInspectorOpen,
  stageActive,
  stageAddItems,
  stageDockActions,
  stageInspectorOpen,
  stageLensExpanded,
  stageLensFocusRef,
  stageSelection,
  startInlineRename,
  status,
  tabs,
  taskRowDrafts,
  taskTablePercent,
  taskViewActive,
  update,
  useCase,
  updateLinkedSource,
  viewMode,
  wbsDependencyWarnings,
  wbsNodeCompletion,
  wbsNodeSchedule,
  workspace,
  workspaceElement,
}: WorkspaceMainProps) {
  const { selectedTaskId, setSelectedTaskId } = gantt.selection;
  const { selectTask } = gantt.actions;
  return (
    <>
      <main
        ref={workspaceElement}
        tabIndex={-1}
        className={`workspace mode-${viewMode}${taskViewActive ? " tasks-workspace" : ""}`}
        onClickCapture={diagramMulti.onClickCapture}
        onKeyDownCapture={diagramMulti.onKeyDownCapture}
        onPointerDownCapture={(event) => {
          diagramMulti.onPointerDownCapture(event);
          if (!(event.target instanceof Element) || !event.target.closest(".diagram")) return;
          const target = event.target.closest<HTMLElement | SVGElement>("[tabindex], button");
          if (target) {
            lastDiagramFocus.current = target;
            lastDiagramFocusSelector.current = diagramFocusSelector(event.target);
          }
        }}
        onFocusCapture={(event) => {
          if (!(event.target instanceof Element) || !event.target.closest(".diagram")) return;
          const target = event.target.closest<HTMLElement | SVGElement>("[tabindex], button");
          if (target) {
            lastDiagramFocus.current = target;
            lastDiagramFocusSelector.current = diagramFocusSelector(event.target);
          }
        }}
        onContextMenu={(event) => {
          if (!(event.target instanceof Element) || event.target.closest(".cm-editor")) return;
          if (
            !openClassMemberMenu(event.target, event.clientX, event.clientY) &&
            !openDiagramSymbolMenu(event.target, event.clientX, event.clientY)
          )
            return;
          event.preventDefault();
          event.stopPropagation();
        }}
        onKeyDown={(event) => {
          if (
            (event.ctrlKey || event.metaKey) &&
            !event.altKey &&
            !event.shiftKey &&
            event.key.toLowerCase() === "f" &&
            event.target instanceof Element &&
            event.target.closest(".preview, .diagram") &&
            !event.target.closest("input, textarea, [contenteditable='true']")
          ) {
            event.preventDefault();
            event.stopPropagation();
            setOutlineMode("find");
            return;
          }
          if (
            (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) ||
            !(event.target instanceof Element)
          )
            return;
          if (!openClassMemberMenu(event.target, 0, 0) && !openDiagramSymbolMenu(event.target, 0, 0)) return;
          event.preventDefault();
          event.stopPropagation();
        }}
        style={{
          gridTemplateColumns:
            viewMode === "split"
              ? taskViewActive
                ? `minmax(0, ${taskTablePercent}fr) 5px minmax(0, ${100 - taskTablePercent}fr)`
                : `min(${sideInspectorOpen || projectInspectorOpen ? Math.min(workspace.splitPercent, 35) : workspace.splitPercent}%, calc(100% - 205px)) 5px minmax(0, 1fr)`
              : undefined,
        }}
      >
        {mobileListActive && hasWorkList(workspace.diagramKind) && (
          <MobileWorkList
            key={tabs.activeId}
            kind={workspace.diagramKind}
            source={workspace.source}
            readOnly={commandReadOnly}
            onSheetChange={setMobileSheetOpen}
            onApply={(draft) => {
              if (commandReadOnly || draft.source !== workspace.source)
                return "The source or editing permission changed. Cancel and reopen this task.";
              const result = editTaskRow(workspace.source, draft);
              if ("error" in result) return result.error;
              if (!commitLinkedGanttSchedule(result.source, "Update task check-in"))
                return "The check-in could not be applied. Review source errors or editing permission.";
              setInteractionMessage(`Updated ${result.task.label} check-in`);
              return undefined;
            }}
            onDiagram={(id) => {
              dismissAllInspectors();
              setMobileDiagramDocument(tabs.activeId);
              selectNormalViewMode("diagram");
              setMobileReveal({
                documentId: tabs.activeId,
                kind: workspace.diagramKind as "gantt" | "wbs",
                id,
                source: workspace.source,
              });
              setInteractionMessage("Showing the selected item in the diagram");
            }}
          />
        )}
        {taskViewActive && viewMode !== "diagram" && (
          <GanttTaskTable
            key={tabs.activeId}
            tasks={parseResult.document.tasks}
            source={workspace.source}
            selectedTaskId={selectedTaskId}
            readOnly={Boolean(collaborationAppliesToActiveDiagram && collaboration?.role === "viewer")}
            drafts={taskRowDrafts[tabs.activeId] ?? []}
            onDraftChange={(draft) => setTaskRowDrafts((current) => ({ ...current, [tabs.activeId]: draft }))}
            onSelect={(id) => {
              if (!requestSidePanelChange()) return false;
              setTaskTableInspector(false);
              selectTask(id);
              requestAnimationFrame(() =>
                workspaceElement.current
                  ?.querySelector(`[data-task-id="${CSS.escape(id)}"]`)
                  ?.scrollIntoView({ block: "nearest", inline: "nearest" }),
              );
              return true;
            }}
            onDetails={(id) => {
              if (!requestSidePanelChange()) return;
              selectTask(id);
              setTaskTableInspector(true);
            }}
            onApply={(draft) => {
              if (!requestSidePanelChange()) return "Review the inspector draft before applying the task row.";
              const batch = editTaskRows(workspace.source, draft);
              if ("error" in batch) return batch.error;
              const edit = batch.edits[0];
              if (!edit) return undefined;
              if (!commitLinkedGanttSchedule(batch.source, `Edit ${batch.edits.length} task rows`))
                return "The row could not be applied. Review source errors or edit permissions.";
              setSelectedTaskId(edit.taskId);
              rememberSelectedTask(edit.taskId);
              let linkedSource = linkedWbs?.source;
              for (const edit of batch.edits) {
                if (edit.original.label !== edit.task.label) {
                  void mapProjectRename(
                    "gantt-task",
                    edit.original.sourceRange.from,
                    { symbolKey: edit.task.alias?.value ?? edit.task.label, ...edit.task.sourceRange },
                    batch.source,
                  );
                  const link = activeDocument.wbsGanttLinks?.find(
                    (item) => item.ganttAlias.toLowerCase() === edit.original.id,
                  );
                  const node =
                    linkedWbs &&
                    linkedSource &&
                    link &&
                    parseWbs(linkedSource).nodes.find((item) => item.alias === link.wbsAlias);
                  if (linkedSource && node)
                    linkedSource = updateWbsNode(linkedSource, node, {
                      label: edit.task.label.replace(/^(?:↳\s*)+/, "").trim(),
                      ...(node.color ? { color: node.color } : {}),
                      ...(node.textColor ? { textColor: node.textColor } : {}),
                      ...(node.stereotype ? { stereotype: node.stereotype } : {}),
                      ...(node.link ? { link: node.link } : {}),
                      ...(node.icon ? { icon: node.icon } : {}),
                      side: node.side === "left" ? "left" : "right",
                    });
                }
              }
              if (linkedWbs && linkedSource && linkedSource !== linkedWbs.source)
                updateLinkedSource(linkedWbs, linkedSource, "wbs", "Rename nodes from linked Gantt");
              setInteractionMessage(`Updated ${batch.edits.length} tasks from Tasks`);
              return undefined;
            }}
          />
        )}
        {!mobileListActive && !taskViewActive && viewMode !== "diagram" && viewMode !== "stage" && renderSourceEditor()}
        {viewMode === "split" && (
          <SplitDivider
            label={taskViewActive ? "Task table and chart divider" : "Code and diagram divider"}
            percent={taskViewActive ? taskTablePercent : workspace.splitPercent}
            onPointerDown={resize}
            onChange={(next) => (taskViewActive ? setTaskTablePercent(next) : update("splitPercent", next))}
          />
        )}
        <FeatureErrorBoundary name="Diagram preview" resetKey={`${tabs.activeId}:${activeDocument.revision ?? 0}`}>
          <WorkspaceDiagramPane
            activeDocument={activeDocument}
            activity={activity}
            classDiagram={classDiagram}
            sequence={sequence}
            wbs={wbs}
            gantt={gantt}
            baselineParseResult={baselineParseResult}
            baselineVersion={baselineVersion}
            clearBaseline={clearBaseline}
            collaboration={collaboration}
            collaborationAppliesToActiveDiagram={collaborationAppliesToActiveDiagram}
            commandReadOnly={commandReadOnly}
            commitGeneratedSource={commitGeneratedSource}
            diagramMulti={diagramMulti}
            initialDiagramFit={initialDiagramFit}
            jiraDiagramStatuses={jiraDiagramStatuses}
            linkedGanttTaskIds={linkedGanttTaskIds}
            linkedWbs={linkedWbs}
            linkedWbsNodeIds={linkedWbsNodeIds}
            mobileRevealActive={mobileRevealActive}
            mindmap={mindmap}
            c4={c4}
            state={state}
            openDateActionMenu={openDateActionMenu}
            openMember={openMember}
            openProjectInspector={openProjectInspector}
            openResourcePanel={openResourcePanel}
            openSourceBytes={openSourceBytes}
            openVersionHistory={openVersionHistory}
            parseResult={parseResult}
            parsed={parsed}
            previewClass={previewClass}
            previewSequence={previewSequence}
            previewSvg={previewSvg}
            previewWbs={previewWbs}
            projectDiagramLinks={projectDiagramLinks}
            remoteEditFlash={remoteEditFlash}
            resolvedTaskDates={resolvedTaskDates}
            resourceCapacities={resourceCapacities}
            resourceNames={resourceNames}
            resourceWarningsEnabled={resourceWarningsEnabled}
            result={result}
            retryRender={retryRender}
            setInteractionMessage={setInteractionMessage}
            setMobileReveal={setMobileReveal}
            setSelectionRequest={setSelectionRequest}
            setDocumentSettingsOpen={setDocumentSettingsOpen}
            setSettingsCategory={setSettingsCategory}
            setSettingsOpen={setSettingsOpen}
            setTaskTableInspector={setTaskTableInspector}
            startInlineRename={startInlineRename}
            status={status}
            tabs={tabs}
            taskViewActive={taskViewActive}
            update={update}
            useCase={useCase}
            viewMode={viewMode}
            wbsDependencyWarnings={wbsDependencyWarnings}
            wbsNodeCompletion={wbsNodeCompletion}
            wbsNodeSchedule={wbsNodeSchedule}
            workspace={workspace}
          />
        </FeatureErrorBoundary>
        {stageActive && (
          <StageView
            containerRef={workspaceElement}
            documentId={tabs.activeId}
            diagramKind={workspace.diagramKind}
            selection={stageSelection}
            zoom={workspace.zoom}
            onZoomChange={(zoom) => update("zoom", zoom)}
            lensExpanded={stageLensExpanded}
            onLensExpandedChange={setStageLensExpanded}
            renderSourceEditor={renderSourceEditor}
            dockActions={stageDockActions}
            addItems={stageAddItems}
            readOnly={commandReadOnly}
            inspectorOpen={stageInspectorOpen}
            onToggleInspector={() => setStageInspectorOpen((open) => !open)}
            onLensFocusChange={(focused) => {
              stageLensFocusRef.current = focused;
            }}
          />
        )}
      </main>
    </>
  );
});
