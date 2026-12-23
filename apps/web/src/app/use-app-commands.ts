import { requestRepository } from "../features/repository/repository-entry";
import { requestAppLinkCopy } from "../features/app-link/app-link-store";
import { formatSourceUnavailableReason, supportsFormatSource } from "@plantuml-studio/review-core";
import { kindUi } from "../diagram-kinds";
import { requestKanban } from "../features/kanban/kanban-bridge";
import { runKindAction, type KindActionHandlers, type KindCommand } from "../kind-ui-types";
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
    const kindMenus = kindUi(workspace.diagramKind).menus;
    const kindHandlers: KindActionHandlers = {
      openDialog,
      "project-inspector": openProjectInspector,
      "legend-inspector": () => setLegendInspectorOpen(true),
      reports: openReports,
      "resource-panel": openResourcePanel,
      jira: () => setJiraDialogOpen(true),
      "sequence-settings": openSequenceSettings,
      "usecase-settings": openUseCaseSettingsFromToolbar,
      "class-settings": openClassSettingsFromToolbar,
      "activity-settings": openActivitySettingsFromToolbar,
      "c4-settings": openC4SettingsFromToolbar,
      "state-settings": openStateSettingsFromToolbar,
      "mindmap-settings": openMindmapSettings,
      "wbs-settings": openWbsSettings,
      "copy-board": () => requestKanban("copy"),
    };
    const kindCommandContext = { readOnly: commandReadOnly, taskCount: dependencyTaskCount };
    const toCommand = (command: KindCommand): Command => ({
      id: command.id,
      label: command.label,
      category: command.category,
      ...(command.key ? { shortcut: optionShortcut(command.key) } : {}),
      ...(command.enabled ? { enabled: command.enabled(kindCommandContext) } : {}),
      run: () => runKindAction(command, kindHandlers),
    });
    const diagramCommands = kindMenus.commands.lead.map(toCommand);
    const creationCommands = kindMenus.commands.creation.map(toCommand);
    const planCommands = kindMenus.commands.plan.map(toCommand);
    const settingsAction = kindMenus.settings.command;
    const settingsCommand = settingsAction ? () => runKindAction({ action: settingsAction }, kindHandlers) : undefined;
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
      ...planCommands,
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
      ...(openFromGitLab ? (["github", "gitlab"] as const) : (["github"] as const)).map((host) => ({
        id: `file.open-${host}-repository`,
        label: `Open repository from ${host === "github" ? "GitHub" : "GitLab"}…`,
        category: "File",
        run: () => requestRepository(host),
      })),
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
      { id: "export.copy-app-link", label: "Copy app link", category: "Export", run: requestAppLinkCopy },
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
