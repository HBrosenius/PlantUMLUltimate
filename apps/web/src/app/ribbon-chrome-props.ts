import type { RibbonChromeProps } from "./RibbonChrome";

type Props = RibbonChromeProps;

/** Members of `useExportActions` (export, copy, backup, restore and the new-document action) the ribbon reads. */
type ExportActions = Pick<
  Props,
  | "backupWorkspace"
  | "copyConfluence"
  | "copyImage"
  | "copyMarkdown"
  | "exportPdf"
  | "exportPng"
  | "exportReady"
  | "exportSnapshot"
  | "exportSource"
  | "exportSvg"
  | "newDocument"
  | "restoreWorkspace"
  | "setExportDialog"
>;

/**
 * The grouped inputs `App` hands over. Groups that are whole hook results (`exportActions`, `versions`, `files`,
 * `collaborationState`, `projectState`, `flags`) are `Pick`s of the prop names they feed, so the hook's return value
 * is assignable as is and the builder, not `App`, decides which members reach the ribbon.
 */
export interface RibbonChromeInputs extends Pick<
  Props,
  | "activeDocument"
  | "activeHistory"
  | "closeDialog"
  | "commandReadOnly"
  | "commands"
  | "diagramMulti"
  | "dialog"
  | "linkedDiagramActions"
  | "linkedDiagramIssueCount"
  | "linkedWbs"
  | "narrow"
  | "openActivitySettingsFromToolbar"
  | "openClassSettingsFromToolbar"
  | "openDialog"
  | "openProjectInspector"
  | "openResourcePanel"
  | "openSequenceSettings"
  | "openUseCaseSettingsFromToolbar"
  | "openWbsSettingsFromToolbar"
  | "parseResult"
  | "projectInspectorOpen"
  | "redo"
  | "selectViewMode"
  | "setClosedDayFocus"
  | "setCollaborationDialogOpen"
  | "setDocumentSettingsOpen"
  | "setJiraDialogOpen"
  | "setLegendInspectorOpen"
  | "setOutlineMode"
  | "setProblemsOpen"
  | "setStarterDraft"
  | "showDocumentNavigator"
  | "sideInspectorOpen"
  | "tabLabels"
  | "tabs"
  | "undo"
  | "viewMode"
  | "workspace"
> {
  /** Return value of `useExportActions`. */
  exportActions: ExportActions;
  /** Return value of `useDocumentVersions`. */
  versions: Pick<Props, "openVersionHistory">;
  /** Return value of `useDocumentFiles`. */
  files: Pick<Props, "follow" | "openDocument">;
  /** Return value of `useCollaborationLifecycle`. */
  collaborationState: Pick<Props, "collaboration" | "collaborationAppliesToActiveDiagram">;
  /** Return value of `useProjectState`. */
  projectState: Pick<
    Props,
    | "activeInLegacyProject"
    | "activeInSingleFileProject"
    | "currentFileSaveState"
    | "fileCopy"
    | "fileDirty"
    | "fileSaving"
    | "project"
    | "saveCurrentDocument"
    | "saveCurrentDocumentAs"
    | "saveNeeded"
    | "singleFileProject"
  >;
  /** Return value of `useDialogFlags`. */
  flags: Pick<
    Props,
    | "openPresentation"
    | "openReports"
    | "setOpenGitHubOpen"
    | "setOpenGitLabOpen"
    | "setOpenWorkOpen"
    | "setSettingsCategory"
    | "setSettingsOpen"
  >;
  /** The Git propose openers `App` builds itself, plus whether the GitLab items show. */
  git: {
    proposeOnGit: () => void;
    proposeNewOnGitHub: () => void;
    proposeNewOnGitLab: () => void;
    gitLabEnabled: boolean;
  };
  /** The per-kind selections whose settings openers the ribbon's settings button calls. */
  selections: {
    mindmap: { openSettingsFromToolbar: () => void };
    c4: { openSettings: () => void };
    state: { openSettings: () => void };
  };
}

/**
 * Flattens the grouped inputs into `RibbonChrome`'s props. Pure and member-by-member on purpose: `RibbonChrome`
 * hands most of them to memoised menus, so each value keeps the identity it has in `App`; the builder creates no
 * new function or object.
 */
export function buildRibbonChromeProps(inputs: RibbonChromeInputs): RibbonChromeProps {
  const { exportActions, versions, files, collaborationState, projectState, flags, git, selections } = inputs;
  return {
    onProposeOnGit: git.proposeOnGit,
    onProposeNewOnGitHub: git.proposeNewOnGitHub,
    onProposeNewOnGitLab: git.proposeNewOnGitLab,
    gitLabEnabled: git.gitLabEnabled,
    activeDocument: inputs.activeDocument,
    activeHistory: inputs.activeHistory,
    activeInLegacyProject: projectState.activeInLegacyProject,
    activeInSingleFileProject: projectState.activeInSingleFileProject,
    backupWorkspace: exportActions.backupWorkspace,
    closeDialog: inputs.closeDialog,
    collaboration: collaborationState.collaboration,
    collaborationAppliesToActiveDiagram: collaborationState.collaborationAppliesToActiveDiagram,
    commandReadOnly: inputs.commandReadOnly,
    commands: inputs.commands,
    copyConfluence: exportActions.copyConfluence,
    copyImage: exportActions.copyImage,
    copyMarkdown: exportActions.copyMarkdown,
    currentFileSaveState: projectState.currentFileSaveState,
    diagramMulti: inputs.diagramMulti,
    dialog: inputs.dialog,
    exportPdf: exportActions.exportPdf,
    exportPng: exportActions.exportPng,
    exportSnapshot: exportActions.exportSnapshot,
    exportReady: exportActions.exportReady,
    exportSource: exportActions.exportSource,
    exportSvg: exportActions.exportSvg,
    fileCopy: projectState.fileCopy,
    fileDirty: projectState.fileDirty,
    fileSaving: projectState.fileSaving,
    linkedDiagramActions: inputs.linkedDiagramActions,
    linkedDiagramIssueCount: inputs.linkedDiagramIssueCount,
    linkedWbs: inputs.linkedWbs,
    narrow: inputs.narrow,
    newDocument: exportActions.newDocument,
    openActivitySettingsFromToolbar: inputs.openActivitySettingsFromToolbar,
    openClassSettingsFromToolbar: inputs.openClassSettingsFromToolbar,
    openDialog: inputs.openDialog,
    follow: files.follow,
    openDocument: files.openDocument,
    openPresentation: flags.openPresentation,
    openProjectInspector: inputs.openProjectInspector,
    openReports: flags.openReports,
    openResourcePanel: inputs.openResourcePanel,
    openSequenceSettings: inputs.openSequenceSettings,
    openUseCaseSettingsFromToolbar: inputs.openUseCaseSettingsFromToolbar,
    openVersionHistory: versions.openVersionHistory,
    openWbsSettingsFromToolbar: inputs.openWbsSettingsFromToolbar,
    openMindmapSettingsFromToolbar: selections.mindmap.openSettingsFromToolbar,
    openC4SettingsFromToolbar: selections.c4.openSettings,
    openStateSettingsFromToolbar: selections.state.openSettings,
    parseResult: inputs.parseResult,
    project: projectState.project,
    projectInspectorOpen: inputs.projectInspectorOpen,
    redo: inputs.redo,
    restoreWorkspace: exportActions.restoreWorkspace,
    saveCurrentDocument: projectState.saveCurrentDocument,
    saveCurrentDocumentAs: projectState.saveCurrentDocumentAs,
    saveNeeded: projectState.saveNeeded,
    selectViewMode: inputs.selectViewMode,
    setClosedDayFocus: inputs.setClosedDayFocus,
    setCollaborationDialogOpen: inputs.setCollaborationDialogOpen,
    setDocumentSettingsOpen: inputs.setDocumentSettingsOpen,
    setExportDialog: exportActions.setExportDialog,
    setJiraDialogOpen: inputs.setJiraDialogOpen,
    setLegendInspectorOpen: inputs.setLegendInspectorOpen,
    setOpenWorkOpen: flags.setOpenWorkOpen,
    setOpenGitHubOpen: flags.setOpenGitHubOpen,
    setOpenGitLabOpen: flags.setOpenGitLabOpen,
    setOutlineMode: inputs.setOutlineMode,
    setProblemsOpen: inputs.setProblemsOpen,
    setSettingsCategory: flags.setSettingsCategory,
    setSettingsOpen: flags.setSettingsOpen,
    setStarterDraft: inputs.setStarterDraft,
    showDocumentNavigator: inputs.showDocumentNavigator,
    sideInspectorOpen: inputs.sideInspectorOpen,
    singleFileProject: projectState.singleFileProject,
    tabLabels: inputs.tabLabels,
    tabs: inputs.tabs,
    undo: inputs.undo,
    viewMode: inputs.viewMode,
    workspace: inputs.workspace,
  };
}
