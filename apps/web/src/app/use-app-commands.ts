import { formatSourceUnavailableReason, supportsFormatSource, usesClassModel } from "@plantuml-studio/review-core";
import type { DiagramKind } from "../model";
import { useMemo, type Dispatch, type SetStateAction } from "react";
import { useStableList } from "../use-stable-value";
import { diagramAcceptsIcons } from "../icon-picker";
import { aiEditSupports } from "../features/ai-edits/use-ai-edit-launcher";
import type { Command } from "@plantuml-studio/editor-core";
import { modShortcut, optionShortcut } from "../platform-shortcuts";
import { MAX_DIAGRAM_ZOOM, MIN_DIAGRAM_ZOOM } from "../diagram-zoom";
import type { SourceHistory } from "../../../../packages/editor-core/src/history";
import type { ActiveCollaboration } from "../use-collaboration-lifecycle";
import type { AppDialog } from "../use-app-dialog";
import type { VirtualProject } from "../projects/project-index";
import type { RenderResult, ViewMode } from "../model";
import type { DocumentSnapshot, WorkspaceSession, WorkspaceSnapshot } from "../workspace-storage";

export interface useAppCommandsInputs {
  askAi: () => void;
  activateTab: (id: string) => void;
  activeHistory: SourceHistory;
  backupWorkspace: () => Promise<void>;
  /** Where the rename command applies (the cursor, read when needed), or undefined when it does not. */
  renameCommandTarget: () => number | undefined;
  closeTab: (id: string) => void;
  collaboration: ActiveCollaboration | undefined;
  commandReadOnly: boolean;
  copyConfluence: () => Promise<void>;
  copyImage: () => Promise<void>;
  copyMarkdown: () => Promise<void>;
  dependencyTaskCount: number;
  exportPdf: () => Promise<void>;
  exportPng: () => Promise<void>;
  exportSnapshot: () => Promise<void>;
  exportReady: boolean;
  exportSource: () => void;
  exportSvg: () => void;
  newDocument: () => void;
  openActivitySettingsFromToolbar: () => void;
  openC4SettingsFromToolbar: () => void;
  openStateSettingsFromToolbar: () => void;
  openClassSettingsFromToolbar: () => void;
  openDialog: (next: AppDialog) => void;
  openDocument: () => Promise<void>;
  openFromGitHub: () => void;
  /** Set only once a GitLab token is set. */
  openFromGitLab: (() => void) | undefined;
  /** Set only for a tab opened from a Git host. */
  proposeOnGit: (() => void) | undefined;
  /** The name of that host, "GitHub" or "GitLab". */
  gitHostName: string;
  /** Set only for a tab that is not linked to a Git host yet. */
  proposeNewOnGitHub: (() => void) | undefined;
  /** Set only for such a tab once a GitLab token is set. */
  proposeNewOnGitLab: (() => void) | undefined;
  openFormatSource: () => void;
  openProjectInspector: () => void;
  openReports: () => void;
  openResourcePanel: () => void;
  openSequenceSettings: () => void;
  openTasksView: () => void;
  openUseCaseSettingsFromToolbar: () => void;
  openVersionHistory: () => Promise<void>;
  openWbsSettings: () => void;
  openMindmapSettings: () => void;
  project: VirtualProject | undefined;
  redo: (steps?: unknown) => void;
  requestSymbolRename: (position: number) => boolean;
  restoreWorkspace: () => Promise<void>;
  result: RenderResult | undefined;
  saveCurrentDocument: () => Promise<void>;
  saveCurrentDocumentAs: () => Promise<void>;
  setCollaborationDialogOpen: Dispatch<SetStateAction<boolean>>;
  setDocumentSettingsOpen: Dispatch<SetStateAction<boolean>>;
  setJiraDialogOpen: Dispatch<SetStateAction<boolean>>;
  setLegendInspectorOpen: Dispatch<SetStateAction<boolean>>;
  setProblemsOpen: (value: SetStateAction<boolean>) => void;
  setSettingsCategory: Dispatch<SetStateAction<string>>;
  setSettingsOpen: Dispatch<SetStateAction<boolean>>;
  showDocumentNavigator: () => void;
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
  undo: (steps?: unknown) => void;
  update: <K extends keyof WorkspaceSnapshot>(key: K, value: WorkspaceSnapshot[K]) => void;
  viewMode: ViewMode;
  viewModes: ViewMode[];
  workspace: WorkspaceSnapshot;
}

export function useAppCommands({
  askAi,
  activateTab,
  activeHistory,
  backupWorkspace,
  renameCommandTarget,
  closeTab,
  collaboration,
  commandReadOnly,
  copyConfluence,
  copyImage,
  copyMarkdown,
  dependencyTaskCount,
  exportPdf,
  exportPng,
  exportSnapshot,
  exportReady,
  exportSource,
  exportSvg,
  newDocument,
  openActivitySettingsFromToolbar,
  openC4SettingsFromToolbar,
  openStateSettingsFromToolbar,
  openClassSettingsFromToolbar,
  openDialog,
  openDocument,
  openFromGitHub,
  openFromGitLab,
  proposeOnGit,
  gitHostName,
  proposeNewOnGitHub,
  proposeNewOnGitLab,
  openFormatSource,
  openProjectInspector,
  openReports,
  openResourcePanel,
  openSequenceSettings,
  openTasksView,
  openUseCaseSettingsFromToolbar,
  openVersionHistory,
  openWbsSettings,
  openMindmapSettings,
  project,
  redo,
  requestSymbolRename,
  restoreWorkspace,
  result,
  saveCurrentDocument,
  saveCurrentDocumentAs,
  setCollaborationDialogOpen,
  setDocumentSettingsOpen,
  setJiraDialogOpen,
  setLegendInspectorOpen,
  setProblemsOpen,
  setSettingsCategory,
  setSettingsOpen,
  showDocumentNavigator,
  tabs,
  undo,
  update,
  viewMode,
  viewModes,
  workspace,
}: useAppCommandsInputs) {
  const commands = useMemo<Command[]>(() => {
    const revealViewCommand = (eventName: string, targetView: "code" | "diagram") => {
      if (viewMode !== "split") update("viewMode", targetView);
      requestAnimationFrame(() => window.dispatchEvent(new Event(eventName)));
    };
    const diagramCommands: Command[] =
      workspace.diagramKind === "gantt"
        ? [
            {
              id: "edit.add-task",
              label: "Add task…",
              category: "Edit",
              shortcut: optionShortcut("T"),
              run: () => openDialog({ kind: "add-task" }),
            },
            {
              id: "edit.add-dependency",
              label: "Add dependency…",
              category: "Insert",
              enabled: !commandReadOnly && dependencyTaskCount >= 2,
              run: () => openDialog({ kind: "add-dependency" }),
            },
            {
              id: "edit.add-milestone",
              label: "Add milestone…",
              category: "Edit",
              shortcut: optionShortcut("M"),
              run: () => openDialog({ kind: "add-milestone" }),
            },
            {
              id: "edit.add-divider",
              label: "Add divider…",
              category: "Edit",
              shortcut: optionShortcut("D"),
              run: () => openDialog({ kind: "add-divider" }),
            },
            { id: "edit.project-calendar", label: "Calendar & schedule…", category: "Edit", run: openProjectInspector },
            { id: "edit.legend", label: "Legend labels…", category: "Edit", run: () => setLegendInspectorOpen(true) },
            {
              id: "view.reports",
              label: "Reports…",
              category: "View",
              run: openReports,
            },
            { id: "view.resource-workload", label: "Resource workload…", category: "View", run: openResourcePanel },
            {
              id: "view.delivery-scenario",
              label: "What-if scenario…",
              category: "View",
              run: () => openDialog({ kind: "delivery-scenario" }),
            },
          ]
        : workspace.diagramKind === "mindmap"
          ? [
              {
                id: "edit.add-mindmap-node",
                label: "Add mindmap node…",
                category: "Edit",
                shortcut: optionShortcut("N"),
                run: () => openDialog({ kind: "add-mindmap-node" }),
              },
              {
                id: "edit.mindmap-settings",
                label: "Mindmap settings…",
                category: "Edit",
                run: openMindmapSettings,
              },
            ]
          : workspace.diagramKind === "wbs"
            ? [
                {
                  id: "edit.add-wbs-node",
                  label: "Add WBS node…",
                  category: "Edit",
                  shortcut: optionShortcut("N"),
                  run: () => openDialog({ kind: "add-wbs-node" }),
                },
                {
                  id: "edit.wbs-settings",
                  label: "WBS settings…",
                  category: "Edit",
                  run: openWbsSettings,
                },
              ]
            : workspace.diagramKind === "sequence"
              ? [
                  {
                    id: "edit.add-participant",
                    label: "Add participant…",
                    category: "Edit",
                    shortcut: optionShortcut("P"),
                    run: () => openDialog({ kind: "add-sequence-participant" }),
                  },
                  {
                    id: "edit.add-message",
                    label: "Add message…",
                    category: "Edit",
                    shortcut: optionShortcut("M"),
                    run: () => openDialog({ kind: "add-sequence-message" }),
                  },
                  {
                    id: "edit.add-fragment",
                    label: "Add combined fragment…",
                    category: "Edit",
                    run: () => openDialog({ kind: "add-sequence-structure", structureKind: "fragment" }),
                  },
                  {
                    id: "edit.add-activation",
                    label: "Add activation…",
                    category: "Edit",
                    run: () => openDialog({ kind: "add-sequence-structure", structureKind: "activation" }),
                  },
                  {
                    id: "edit.add-note",
                    label: "Add Sequence note…",
                    category: "Edit",
                    run: () => openDialog({ kind: "add-sequence-structure", structureKind: "note" }),
                  },
                ]
              : [];
    const creationCommands: Command[] =
      workspace.diagramKind === "usecase"
        ? [
            {
              id: "edit.add-usecase-actor",
              label: "Add actor…",
              category: "Edit",
              run: () => openDialog({ kind: "add-usecase-element", elementKind: "actor" }),
            },
            {
              id: "edit.add-usecase",
              label: "Add use case…",
              category: "Edit",
              run: () => openDialog({ kind: "add-usecase-element", elementKind: "usecase" }),
            },
            ...(["relationship", "package", "note"] as const).map((kind) => ({
              id: `edit.add-usecase-${kind}`,
              label: `Add ${kind}…`,
              category: "Edit",
              run: () => openDialog({ kind: `add-usecase-${kind}` }),
            })),
          ]
        : usesClassModel(workspace.diagramKind)
          ? (["entity", "relationship", "package", "note"] as const).map((kind) => ({
              id: `edit.add-class-${kind}`,
              label: `Add ${kind}…`,
              category: "Edit",
              run: () => openDialog({ kind: `add-class-${kind}` }),
            }))
          : workspace.diagramKind === "activity"
            ? (["action", "partition", "note", "structure", "terminal", "arrow"] as const).map((kind) => ({
                id: `edit.add-activity-${kind}`,
                label: `Add ${kind}…`,
                category: "Edit",
                run: () => openDialog({ kind: `add-activity-${kind}` }),
              }))
            : workspace.diagramKind === "sequence"
              ? (["separator", "reference", "box"] as const).map((kind) => ({
                  id: `edit.add-sequence-${kind}`,
                  label: `Add Sequence ${kind}…`,
                  category: "Edit",
                  run: () => openDialog({ kind: "add-sequence-structure", structureKind: kind }),
                }))
              : workspace.diagramKind === "c4"
                ? [
                    ...(["person", "system", "container", "component"] as const).map((elementKind) => ({
                      id: `edit.add-c4-${elementKind}`,
                      label: `Add ${elementKind}…`,
                      category: "Edit",
                      run: () => openDialog({ kind: "add-c4-element", elementKind }),
                    })),
                    {
                      id: "edit.add-c4-boundary",
                      label: "Add boundary…",
                      category: "Edit",
                      run: () => openDialog({ kind: "add-c4-boundary" }),
                    },
                    {
                      id: "edit.add-c4-relationship",
                      label: "Add relationship…",
                      category: "Edit",
                      run: () => openDialog({ kind: "add-c4-relationship" }),
                    },
                  ]
                : workspace.diagramKind === "state"
                  ? (
                      [
                        ["state", "Add state…", { kind: "add-state-node", nodeKind: "state" }],
                        ["composite", "Add composite state…", { kind: "add-state-node", nodeKind: "composite" }],
                        ["initial", "Add initial state…", { kind: "add-state-transition", from: "[*]" }],
                        ["final", "Add final state…", { kind: "add-state-transition", to: "[*]" }],
                        ["choice", "Add choice…", { kind: "add-state-node", nodeKind: "choice" }],
                        ["forkjoin", "Add fork or join…", { kind: "add-state-node", nodeKind: "fork" }],
                        ["transition", "Add transition…", { kind: "add-state-transition" }],
                        ["note", "Add state note…", { kind: "add-state-note" }],
                        ["history", "Add history…", { kind: "add-state-history" }],
                        ["deephistory", "Add deep history…", { kind: "add-state-history", deep: true }],
                        ["entrypoint", "Add entry point…", { kind: "add-state-node", nodeKind: "entryPoint" }],
                        ["exitpoint", "Add exit point…", { kind: "add-state-node", nodeKind: "exitPoint" }],
                      ] as const
                    ).map(([id, label, dialog]) => ({
                      id: `edit.add-state-${id}`,
                      label,
                      category: "Edit",
                      run: () => openDialog(dialog),
                    }))
                  : [];
    const settingsCommandFor = (kind: DiagramKind) => {
      switch (kind) {
        case "sequence":
          return openSequenceSettings;
        case "usecase":
          return openUseCaseSettingsFromToolbar;
        case "class":
        case "component":
          return openClassSettingsFromToolbar;
        case "activity":
          return openActivitySettingsFromToolbar;
        case "c4":
          return openC4SettingsFromToolbar;
        case "state":
          return openStateSettingsFromToolbar;
        case "gantt":
        case "mindmap":
        case "wbs":
        case "plantuml":
          return undefined;
      }
    };
    const settingsCommand = settingsCommandFor(workspace.diagramKind);
    return [
      { id: "file.version-history", label: "Version history…", category: "File", run: () => void openVersionHistory() },
      {
        id: "file.document-settings",
        label: "Document settings…",
        category: "Document",
        run: () => setDocumentSettingsOpen(true),
      },
      {
        id: "file.close-tab",
        label: "Close tab",
        category: "File",
        shortcut: modShortcut("W"),
        run: () => closeTab(tabs.activeId),
      },
      ...([-1, 1] as const).map((direction) => ({
        id: direction === 1 ? "view.next-tab" : "view.previous-tab",
        label: direction === 1 ? "Next tab" : "Previous tab",
        category: "View",
        enabled: tabs.documents.length > 1,
        run: () => {
          const index = tabs.documents.findIndex((tab) => tab.id === tabs.activeId);
          const next = tabs.documents[(index + direction + tabs.documents.length) % tabs.documents.length];
          if (next) activateTab(next.id);
        },
      })),
      {
        id: "view.fit",
        label: "Fit diagram",
        category: "View",
        enabled: !!result?.svg,
        run: () => revealViewCommand("fit-active-diagram", "diagram"),
      },
      {
        id: "edit.go-to-line",
        label: "Go to line…",
        category: "Edit",
        run: () => revealViewCommand("go-to-source-line", "code"),
      },
      {
        id: "edit.format-source",
        label: "Format source…",
        category: "Edit",
        enabled: !commandReadOnly && supportsFormatSource(workspace.diagramKind),
        disabledReason: formatSourceUnavailableReason(workspace.diagramKind),
        run: openFormatSource,
      },
      {
        id: "edit.ask-ai",
        label: "Ask AI to change the selection…",
        category: "Edit",
        enabled: !commandReadOnly && aiEditSupports(workspace.diagramKind),
        run: askAi,
      },
      {
        id: "edit.rename-symbol",
        label: "Rename symbol at cursor…",
        category: "Edit",
        // Read when the palette renders or the command runs, so cursor moves do not rebuild the commands.
        get enabled() {
          return renameCommandTarget() !== undefined;
        },
        run: () => {
          const position = renameCommandTarget();
          if (position !== undefined) requestSymbolRename(position);
        },
      },
      ...(settingsCommand
        ? [
            {
              id: "edit.diagram-settings",
              label: "Diagram settings…",
              category: "Edit",
              enabled: !commandReadOnly,
              run: settingsCommand,
            },
          ]
        : []),
      ...(workspace.diagramKind === "gantt"
        ? [{ id: "plan.jira", label: "Jira…", category: "Plan", run: () => setJiraDialogOpen(true) }]
        : []),
      ...(diagramAcceptsIcons(workspace.diagramKind)
        ? [
            {
              id: "edit.insert-icon",
              label: "Insert icon…",
              category: "Insert",
              enabled: !commandReadOnly,
              run: () => openDialog({ kind: "insert-icon" }),
            },
          ]
        : []),
      ...creationCommands.map((command) => ({ ...command, enabled: !commandReadOnly })),
      { id: "file.new", label: "New diagram", category: "File", shortcut: modShortcut("N"), run: newDocument },
      { id: "file.open", label: "Open…", category: "File", shortcut: modShortcut("O"), run: openDocument },
      { id: "file.open-github", label: "Open from GitHub…", category: "File", run: openFromGitHub },
      ...(openFromGitLab
        ? [{ id: "file.open-gitlab", label: "Open from GitLab…", category: "File", run: openFromGitLab }]
        : []),
      ...(proposeOnGit
        ? [
            {
              id: gitHostName === "GitLab" ? "file.propose-gitlab" : "file.propose-github",
              label: `Propose change on ${gitHostName}…`,
              category: "File",
              run: proposeOnGit,
            },
          ]
        : []),
      ...(proposeNewOnGitHub
        ? [
            {
              id: "file.propose-new-github",
              label: "Propose as new file on GitHub…",
              category: "File",
              run: proposeNewOnGitHub,
            },
          ]
        : []),
      ...(proposeNewOnGitLab
        ? [
            {
              id: "file.propose-new-gitlab",
              label: "Propose as new file on GitLab…",
              category: "File",
              run: proposeNewOnGitLab,
            },
          ]
        : []),
      { id: "file.save", label: "Save", category: "File", shortcut: modShortcut("S"), run: saveCurrentDocument },
      {
        id: "settings.open",
        label: "Settings…",
        category: "View",
        run: () => {
          setSettingsCategory("Editor & navigation");
          setSettingsOpen(true);
        },
      },
      ...(["light", "dark", "system"] as const).map((theme) => ({
        id: `appearance.${theme}`,
        label: `App theme: ${theme}`,
        category: "Appearance",
        run: () => update("theme", theme),
      })),
      { id: "view.issues", label: "Issues", category: "View", run: () => setProblemsOpen(true) },
      { id: "file.save-as", label: "Save as…", category: "File", run: saveCurrentDocumentAs },
      ...(project
        ? [
            {
              id: "project.connections",
              label: "Diagram connections",
              category: "Document",
              run: showDocumentNavigator,
            },
          ]
        : []),
      { id: "file.backup", label: "Back up workspace", category: "File", run: backupWorkspace },
      { id: "file.restore", label: "Restore workspace…", category: "File", run: () => void restoreWorkspace() },
      {
        id: "collaboration.open",
        label: collaboration ? "Show collaboration room" : "Start collaboration…",
        category: "Collaboration",
        run: () => setCollaborationDialogOpen(true),
      },
      {
        id: "view.diagram-outline",
        label: "Diagram outline…",
        category: "View",
        shortcut: modShortcut("O", true),
        run: () => openDialog({ kind: "diagram-outline" }),
      },
      ...diagramCommands.map((command) => ({
        ...command,
        enabled: command.category === "Edit" ? !commandReadOnly : command.enabled,
      })),
      {
        id: "help.reference",
        label: "Help & keyboard shortcuts",
        category: "Help",
        shortcut: "?",
        run: () => openDialog({ kind: "help" }),
      },
      {
        id: "edit.undo",
        label: "Undo",
        category: "Edit",
        shortcut: modShortcut("Z"),
        enabled: activeHistory.canUndo,
        run: undo,
      },
      {
        id: "edit.redo",
        label: "Redo",
        category: "Edit",
        shortcut: modShortcut("Z", true),
        enabled: activeHistory.canRedo,
        run: redo,
      },
      ...(workspace.diagramKind === "gantt"
        ? [{ id: "view.tasks", label: "Tasks view", category: "View", run: openTasksView }]
        : []),
      ...viewModes.map((mode) => ({
        id: `view.${mode}`,
        label: `${mode[0]!.toUpperCase()}${mode.slice(1)} view`,
        category: "View",
        shortcut: modShortcut(String(mode === "code" ? 1 : mode === "split" ? 2 : mode === "diagram" ? 3 : 4)),
        run: () => update("viewMode", mode),
      })),
      {
        id: "view.zoom-in",
        label: "Zoom in",
        category: "View",
        run: () => update("zoom", Math.min(MAX_DIAGRAM_ZOOM, workspace.zoom + 0.1)),
      },
      {
        id: "view.zoom-out",
        label: "Zoom out",
        category: "View",
        run: () => update("zoom", Math.max(MIN_DIAGRAM_ZOOM, workspace.zoom - 0.1)),
      },
      { id: "export.source", label: "Export source", category: "Export", run: exportSource },
      {
        id: "export.svg",
        label: "Export SVG",
        category: "Export",
        enabled: exportReady,
        run: exportSvg,
      },
      {
        id: "export.png",
        label: "Export PNG",
        category: "Export",
        enabled: exportReady,
        run: exportPng,
      },
      {
        id: "export.pdf",
        label: "Export PDF",
        category: "Export",
        enabled: exportReady,
        run: exportPdf,
      },
      {
        id: "export.snapshot",
        label: "Export snapshot (HTML)",
        category: "Export",
        enabled: exportReady,
        run: exportSnapshot,
      },
      {
        id: "export.copy-image",
        label: "Copy diagram image",
        category: "Export",
        enabled: exportReady,
        run: copyImage,
      },
      { id: "export.copy-markdown", label: "Copy as Markdown", category: "Export", run: copyMarkdown },
      { id: "export.copy-confluence", label: "Copy for Confluence", category: "Export", run: copyConfluence },
    ];
  }, [
    setDocumentSettingsOpen,
    setSettingsCategory,
    setSettingsOpen,
    commandReadOnly,
    openFormatSource,
    renameCommandTarget,
    requestSymbolRename,
    viewMode,
    dependencyTaskCount,
    activateTab,
    closeTab,
    tabs.documents,
    openVersionHistory,
    openSequenceSettings,
    openUseCaseSettingsFromToolbar,
    openC4SettingsFromToolbar,
    openStateSettingsFromToolbar,
    openClassSettingsFromToolbar,
    openActivitySettingsFromToolbar,
    setJiraDialogOpen,
    setProblemsOpen,
    activeHistory,
    backupWorkspace,
    collaboration,
    copyConfluence,
    copyImage,
    copyMarkdown,
    exportReady,
    exportPdf,
    exportPng,
    exportSnapshot,
    exportSource,
    exportSvg,
    newDocument,
    openDocument,
    openFromGitHub,
    openFromGitLab,
    proposeOnGit,
    gitHostName,
    proposeNewOnGitHub,
    proposeNewOnGitLab,
    openDialog,
    openWbsSettings,
    openMindmapSettings,
    openProjectInspector,
    openResourcePanel,
    openReports,
    project,
    redo,
    restoreWorkspace,
    result,
    tabs.activeId,
    saveCurrentDocument,
    saveCurrentDocumentAs,
    setCollaborationDialogOpen,
    showDocumentNavigator,
    setLegendInspectorOpen,
    undo,
    update,
    viewModes,
    openTasksView,
    workspace.zoom,
    workspace.diagramKind,
  ]);

  // The palette items close over the current state; stable items let the dialogs that receive them skip renders.
  return { commands: useStableList(commands) };
}
