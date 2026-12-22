import type { DiagramDialogsProps } from "./DiagramDialogs";

type Props = DiagramDialogsProps;

/** Members of `useDialogFlags` the diagram dialogs read, plus the two setters behind the settings shortcuts. */
type DialogFlags = Pick<
  Props,
  | "openWorkOpen"
  | "openGitHubOpen"
  | "openGitLabOpen"
  | "proposeGitOpen"
  | "proposeNewGitHubOpen"
  | "proposeNewGitLabOpen"
  | "setOpenWorkOpen"
  | "setOpenGitHubOpen"
  | "setOpenGitLabOpen"
  | "setProposeGitOpen"
  | "setProposeNewGitHubOpen"
  | "setProposeNewGitLabOpen"
> & {
  setSettingsCategory: (category: string) => void;
  setSettingsOpen: (open: boolean) => void;
};

/**
 * The grouped inputs `App` hands over. Groups that are whole hook results (`files`, `collaborationState`,
 * `projectState`, `flags`, `dialogKinds`) are `Pick`s of the prop names they feed, so the hook's return value is
 * assignable as is and the builder, not `App`, decides which members reach the dialogs.
 */
export interface DiagramDialogsInputs extends Pick<
  Props,
  | "activeDocument"
  | "applyWbsRelink"
  | "closeDialog"
  | "closeNewDocumentDialog"
  | "closedDayFocus"
  | "commandReadOnly"
  | "commands"
  | "commitGeneratedSource"
  | "commitSource"
  | "createDocument"
  | "diagramMulti"
  | "dialog"
  | "mapWbsProjectEdit"
  | "narrow"
  | "newDocumentOpen"
  | "openDialog"
  | "openLinkedGanttTask"
  | "parseResult"
  | "projectInspectorOpen"
  | "restorePreviousFocus"
  | "selectedWbsNodeLink"
  | "setInteractionMessage"
  | "setProjectInspectorOpen"
  | "setStarterDraft"
  | "starterDraft"
  | "tabs"
  | "updateLinkedSource"
  | "wbsDependencyWarnings"
  | "wbsGanttTargets"
  | "workspace"
> {
  /** Return value of `useDocumentFiles`. */
  files: Pick<Props, "importDocumentFile" | "openDocument">;
  /** Return value of `useCollaborationLifecycle`. */
  collaborationState: Pick<Props, "collaboration" | "collaborationAppliesToActiveDiagram">;
  /** Return value of `useProjectState`. */
  projectState: Pick<
    Props,
    | "activeInLegacyProject"
    | "activeInSingleFileProject"
    | "addProjectDiagram"
    | "portable"
    | "project"
    | "singleFileProject"
    | "usingSingleFileProject"
  >;
  /** Return value of `useDialogFlags`. */
  flags: DialogFlags;
  /** Return value of `useDialogKinds`. */
  dialogKinds: Pick<Props, "activityDialogKind" | "ganttDialogKind" | "sequenceDialog">;
  /** The per-kind workspaces and editors, each handed to the dialogs whole. */
  editors: Pick<Props, "activity" | "c4" | "gantt" | "mindmap" | "sequence" | "state" | "useCase" | "wbs">;
  /** The outline dock and find state. */
  outline: Pick<
    Props,
    | "diagramOutlineEntries"
    | "outlineMode"
    | "outlineWide"
    | "revealOutlineEntry"
    | "setOutlineMatches"
    | "setOutlineMode"
  >;
  /** Linked WBS/Gantt documents and the preview they open. */
  linked: Pick<
    Props,
    "linkedDiagramActions" | "linkedGantt" | "linkedWbs" | "linkedWorkPreview" | "setLinkedWorkPreview"
  >;
}

/**
 * Flattens the grouped inputs into `DiagramDialogs`' props. Pure and member-by-member on purpose: the component is
 * `memoStable`, so each value must keep its identity from render to render, which a plain pick of hook members does.
 * Only the two settings shortcuts are created here (function props, which `memoStable` already keeps stable).
 */
export function buildDiagramDialogsProps(inputs: DiagramDialogsInputs): DiagramDialogsProps {
  const { files, collaborationState, projectState, flags, dialogKinds, editors, outline, linked } = inputs;
  return {
    activeDocument: inputs.activeDocument,
    activeInLegacyProject: projectState.activeInLegacyProject,
    activeInSingleFileProject: projectState.activeInSingleFileProject,
    activity: editors.activity,
    sequence: editors.sequence,
    wbs: editors.wbs,
    gantt: editors.gantt,
    activityDialogKind: dialogKinds.activityDialogKind,
    useCase: editors.useCase,
    addProjectDiagram: projectState.addProjectDiagram,
    applyWbsRelink: inputs.applyWbsRelink,
    closeDialog: inputs.closeDialog,
    closeNewDocumentDialog: inputs.closeNewDocumentDialog,
    closedDayFocus: inputs.closedDayFocus,
    collaboration: collaborationState.collaboration,
    collaborationAppliesToActiveDiagram: collaborationState.collaborationAppliesToActiveDiagram,
    commandReadOnly: inputs.commandReadOnly,
    commands: inputs.commands,
    commitGeneratedSource: inputs.commitGeneratedSource,
    commitSource: inputs.commitSource,
    createDocument: inputs.createDocument,
    diagramMulti: inputs.diagramMulti,
    diagramOutlineEntries: outline.diagramOutlineEntries,
    dialog: inputs.dialog,
    ganttDialogKind: dialogKinds.ganttDialogKind,
    importDocumentFile: files.importDocumentFile,
    linkedDiagramActions: linked.linkedDiagramActions,
    linkedGantt: linked.linkedGantt,
    linkedWbs: linked.linkedWbs,
    c4: editors.c4,
    state: editors.state,
    mindmap: editors.mindmap,
    linkedWorkPreview: linked.linkedWorkPreview,
    mapWbsProjectEdit: inputs.mapWbsProjectEdit,
    narrow: inputs.narrow,
    newDocumentOpen: inputs.newDocumentOpen,
    openDialog: inputs.openDialog,
    openDocument: files.openDocument,
    openLinkedGanttTask: inputs.openLinkedGanttTask,
    openWorkOpen: flags.openWorkOpen,
    openGitHubOpen: flags.openGitHubOpen,
    openGitLabOpen: flags.openGitLabOpen,
    proposeGitOpen: flags.proposeGitOpen,
    proposeNewGitHubOpen: flags.proposeNewGitHubOpen,
    proposeNewGitLabOpen: flags.proposeNewGitLabOpen,
    outlineMode: outline.outlineMode,
    outlineWide: outline.outlineWide,
    parseResult: inputs.parseResult,
    portable: projectState.portable,
    project: projectState.project,
    projectInspectorOpen: inputs.projectInspectorOpen,
    restorePreviousFocus: inputs.restorePreviousFocus,
    revealOutlineEntry: outline.revealOutlineEntry,
    selectedWbsNodeLink: inputs.selectedWbsNodeLink,
    sequenceDialog: dialogKinds.sequenceDialog,
    setInteractionMessage: inputs.setInteractionMessage,
    setLinkedWorkPreview: linked.setLinkedWorkPreview,
    setOpenWorkOpen: flags.setOpenWorkOpen,
    setOpenGitHubOpen: flags.setOpenGitHubOpen,
    setOpenGitLabOpen: flags.setOpenGitLabOpen,
    setProposeGitOpen: flags.setProposeGitOpen,
    setProposeNewGitHubOpen: flags.setProposeNewGitHubOpen,
    setProposeNewGitLabOpen: flags.setProposeNewGitLabOpen,
    openGitHubSettings: () => {
      flags.setSettingsCategory("GitHub");
      flags.setSettingsOpen(true);
    },
    openGitLabSettings: () => {
      flags.setSettingsCategory("GitLab");
      flags.setSettingsOpen(true);
    },
    setOutlineMatches: outline.setOutlineMatches,
    setOutlineMode: outline.setOutlineMode,
    setProjectInspectorOpen: inputs.setProjectInspectorOpen,
    setStarterDraft: inputs.setStarterDraft,
    singleFileProject: projectState.singleFileProject,
    starterDraft: inputs.starterDraft,
    tabs: inputs.tabs,
    updateLinkedSource: inputs.updateLinkedSource,
    usingSingleFileProject: projectState.usingSingleFileProject,
    wbsDependencyWarnings: inputs.wbsDependencyWarnings,
    wbsGanttTargets: inputs.wbsGanttTargets,
    workspace: inputs.workspace,
  };
}
