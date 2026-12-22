import type { DocumentDialogsProps } from "./DocumentDialogs";

type Props = DocumentDialogsProps;

/**
 * The grouped inputs `App` hands over. Each group is a `Pick` of the prop names it feeds, so a hook's whole return
 * value (or a small object literal) is assignable and the builder, not `App`, decides which members reach the dialogs.
 */
export interface DocumentDialogsInputs {
  /** Return value of `useDocumentVersions`. */
  versions: Pick<
    Props,
    | "documentVersions"
    | "editDocumentVersion"
    | "recordDocumentVersion"
    | "removeDocumentVersion"
    | "restoreDocumentVersion"
    | "setBaseline"
    | "setVersionHistoryOpen"
    | "versionHistoryOpen"
  >;
  /** Return value of `useDocumentFiles`. */
  files: Pick<
    Props,
    | "applyExternalConflictMerge"
    | "configureDocumentFormat"
    | "dismissExternalConflict"
    | "externalConflict"
    | "importDocumentFile"
    | "keepLocalExternalConflict"
    | "openExternalConflictCopy"
    | "reloadExternalConflict"
  >;
  /** Return value of `useCollaborationLifecycle`. */
  collaborationState: Pick<
    Props,
    | "collaboration"
    | "collaborationAppliesToActiveDiagram"
    | "collaborationDialogOpen"
    | "leaveCollaboration"
    | "pendingCollaboration"
    | "rotateCollaborationRoom"
    | "setCollaborationDialogOpen"
    | "startCollaboration"
  >;
  /** Return value of `useProjectState`. */
  projectState: Pick<
    Props,
    | "addMissingProjectItem"
    | "addProjectDiagram"
    | "fileSaving"
    | "openMember"
    | "portable"
    | "portableWbsDiagramId"
    | "project"
    | "projectWbsGanttIssues"
    | "projectWbsGanttLinks"
    | "projectWbsGanttMissing"
    | "saveCurrentDocumentAs"
    | "singleFileProject"
    | "updateElements"
    | "updateLinks"
    | "usingSingleFileProject"
  >;
  /** Return value of `useDialogFlags`. */
  flags: {
    jiraLinkTaskId: string | undefined;
    setJiraLinkTaskId: (id: string | undefined) => void;
    settingsCategory: string;
    settingsOpen: boolean;
    setSettingsOpen: Props["setSettingsOpen"];
    setSettingsCategory: Props["setSettingsCategory"];
  };
  /** The Jira integration state the dialog reads. */
  jira: Pick<Props, "jiraBinding" | "jiraDialogOpen" | "setJiraDialogOpen" | "defaultJiraEndpoint">;
  /** Source commits, the review-apply guard and the messages edits report through. */
  editing: Pick<
    Props,
    | "aiEdit"
    | "closeAiEdit"
    | "commandReadOnly"
    | "commitGeneratedSource"
    | "commitSource"
    | "reportFileError"
    | "reviewApplyContext"
    | "setInteractionMessage"
    | "setWorkspace"
  >;
  /** Panels and flags that decide what sits beside the dialogs. */
  panels: Pick<
    Props,
    | "diagramMulti"
    | "documentSettingsOpen"
    | "projectNavigatorOpen"
    | "resourceWarningsEnabled"
    | "setDocumentSettingsOpen"
    | "setProjectNavigatorOpen"
    | "setResourceWarningsEnabled"
    | "sideInspectorOpen"
  >;
  /** WBS selection hooks the project navigator drives. */
  wbs: Pick<Props, "selectWbsNode" | "selectWbsRelationship" | "setPendingProjectWbsSelection">;
  activeDocument: Props["activeDocument"];
  closeDialog: Props["closeDialog"];
  defaultCollaborationEndpoint: Props["defaultCollaborationEndpoint"];
  dialog: Props["dialog"];
  gantt: Props["gantt"];
  /** The Gantt selection, used when the Jira link dialog has no task id of its own. */
  selectedTaskId: string | undefined;
  tabs: Props["tabs"];
  workspace: Props["workspace"];
}

/**
 * Flattens the grouped inputs into `DocumentDialogs`' props. Pure and member-by-member on purpose: the component is
 * `memoStable`, so each value must keep its identity from render to render, which a plain pick of hook members does.
 * Only `onJiraDialogClose` is created here (a function prop, which `memoStable` already keeps stable).
 */
export function buildDocumentDialogsProps(inputs: DocumentDialogsInputs): DocumentDialogsProps {
  const { versions, files, collaborationState, projectState, flags, jira, editing, panels, wbs } = inputs;
  return {
    gantt: inputs.gantt,
    activeDocument: inputs.activeDocument,
    aiEdit: editing.aiEdit,
    closeAiEdit: editing.closeAiEdit,
    addMissingProjectItem: projectState.addMissingProjectItem,
    addProjectDiagram: projectState.addProjectDiagram,
    applyExternalConflictMerge: files.applyExternalConflictMerge,
    closeDialog: inputs.closeDialog,
    collaboration: collaborationState.collaboration,
    collaborationAppliesToActiveDiagram: collaborationState.collaborationAppliesToActiveDiagram,
    collaborationDialogOpen: collaborationState.collaborationDialogOpen,
    commandReadOnly: editing.commandReadOnly,
    commitGeneratedSource: editing.commitGeneratedSource,
    commitSource: editing.commitSource,
    configureDocumentFormat: files.configureDocumentFormat,
    defaultCollaborationEndpoint: inputs.defaultCollaborationEndpoint,
    defaultJiraEndpoint: jira.defaultJiraEndpoint,
    diagramMulti: panels.diagramMulti,
    dialog: inputs.dialog,
    dismissExternalConflict: files.dismissExternalConflict,
    documentSettingsOpen: panels.documentSettingsOpen,
    documentVersions: versions.documentVersions,
    editDocumentVersion: versions.editDocumentVersion,
    externalConflict: files.externalConflict,
    fileSaving: projectState.fileSaving,
    jiraBinding: jira.jiraBinding,
    jiraLinkTaskId: flags.jiraLinkTaskId ?? inputs.selectedTaskId,
    onJiraDialogClose: () => flags.setJiraLinkTaskId(undefined),
    jiraDialogOpen: jira.jiraDialogOpen,
    importDocumentFile: files.importDocumentFile,
    setSettingsCategory: flags.setSettingsCategory,
    keepLocalExternalConflict: files.keepLocalExternalConflict,
    leaveCollaboration: collaborationState.leaveCollaboration,
    openExternalConflictCopy: files.openExternalConflictCopy,
    openMember: projectState.openMember,
    pendingCollaboration: collaborationState.pendingCollaboration,
    portable: projectState.portable,
    portableWbsDiagramId: projectState.portableWbsDiagramId,
    project: projectState.project,
    projectNavigatorOpen: panels.projectNavigatorOpen,
    projectWbsGanttIssues: projectState.projectWbsGanttIssues,
    projectWbsGanttLinks: projectState.projectWbsGanttLinks,
    projectWbsGanttMissing: projectState.projectWbsGanttMissing,
    recordDocumentVersion: versions.recordDocumentVersion,
    reloadExternalConflict: files.reloadExternalConflict,
    removeDocumentVersion: versions.removeDocumentVersion,
    reportFileError: editing.reportFileError,
    resourceWarningsEnabled: panels.resourceWarningsEnabled,
    restoreDocumentVersion: versions.restoreDocumentVersion,
    reviewApplyContext: editing.reviewApplyContext,
    rotateCollaborationRoom: collaborationState.rotateCollaborationRoom,
    saveCurrentDocumentAs: projectState.saveCurrentDocumentAs,
    selectWbsNode: wbs.selectWbsNode,
    selectWbsRelationship: wbs.selectWbsRelationship,
    setBaseline: versions.setBaseline,
    setCollaborationDialogOpen: collaborationState.setCollaborationDialogOpen,
    setDocumentSettingsOpen: panels.setDocumentSettingsOpen,
    setInteractionMessage: editing.setInteractionMessage,
    setJiraDialogOpen: jira.setJiraDialogOpen,
    setPendingProjectWbsSelection: wbs.setPendingProjectWbsSelection,
    setProjectNavigatorOpen: panels.setProjectNavigatorOpen,
    setResourceWarningsEnabled: panels.setResourceWarningsEnabled,
    setSettingsOpen: flags.setSettingsOpen,
    setVersionHistoryOpen: versions.setVersionHistoryOpen,
    setWorkspace: editing.setWorkspace,
    settingsCategory: flags.settingsCategory,
    settingsOpen: flags.settingsOpen,
    sideInspectorOpen: panels.sideInspectorOpen,
    singleFileProject: projectState.singleFileProject,
    startCollaboration: collaborationState.startCollaboration,
    tabs: inputs.tabs,
    updateElements: projectState.updateElements,
    updateLinks: projectState.updateLinks,
    usingSingleFileProject: projectState.usingSingleFileProject,
    versionHistoryOpen: versions.versionHistoryOpen,
    workspace: inputs.workspace,
  };
}
