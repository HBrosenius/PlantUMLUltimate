// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_DIAGRAM_ZOOM, MIN_DIAGRAM_ZOOM } from "../diagram-zoom";
import { useAppCommands, type useAppCommandsInputs } from "./use-app-commands";

function setup(overrides: Record<string, unknown> = {}) {
  const fns = {
    askAi: vi.fn(),
    activateTab: vi.fn(),
    backupWorkspace: vi.fn(),
    closeTab: vi.fn(),
    copyConfluence: vi.fn(),
    copyImage: vi.fn(),
    copyMarkdown: vi.fn(),
    exportPdf: vi.fn(),
    exportPng: vi.fn(),
    exportSnapshot: vi.fn(),
    exportSource: vi.fn(),
    exportSvg: vi.fn(),
    newDocument: vi.fn(),
    openActivitySettingsFromToolbar: vi.fn(),
    openC4SettingsFromToolbar: vi.fn(),
    openStateSettingsFromToolbar: vi.fn(),
    openClassSettingsFromToolbar: vi.fn(),
    openDialog: vi.fn(),
    openDocument: vi.fn(),
    openFromGitHub: vi.fn(),
    openFormatSource: vi.fn(),
    openProjectInspector: vi.fn(),
    openReports: vi.fn(),
    openResourcePanel: vi.fn(),
    openSequenceSettings: vi.fn(),
    openTasksView: vi.fn(),
    openUseCaseSettingsFromToolbar: vi.fn(),
    openVersionHistory: vi.fn(async () => {}),
    openWbsSettings: vi.fn(),
    openMindmapSettings: vi.fn(),
    redo: vi.fn(),
    requestSymbolRename: vi.fn(),
    restoreWorkspace: vi.fn(async () => {}),
    saveCurrentDocument: vi.fn(),
    saveCurrentDocumentAs: vi.fn(),
    setCollaborationDialogOpen: vi.fn(),
    setDocumentSettingsOpen: vi.fn(),
    setJiraDialogOpen: vi.fn(),
    setLegendInspectorOpen: vi.fn(),
    setProblemsOpen: vi.fn(),
    setSettingsCategory: vi.fn(),
    setSettingsOpen: vi.fn(),
    showDocumentNavigator: vi.fn(),
    undo: vi.fn(),
    update: vi.fn(),
  };
  const props = {
    ...fns,
    activeHistory: { canUndo: true, canRedo: false },
    renameCommandTarget: vi.fn(() => undefined as number | undefined),
    collaboration: undefined,
    commandReadOnly: false,
    dependencyTaskCount: 0,
    exportReady: true,
    gitHostName: "GitHub",
    openFromGitLab: undefined,
    proposeOnGit: undefined,
    proposeNewOnGitHub: undefined,
    proposeNewOnGitLab: undefined,
    project: undefined,
    result: { svg: "<svg/>" },
    tabs: { activeId: "b", documents: [{ id: "a" }, { id: "b" }, { id: "c" }] },
    viewMode: "split",
    viewModes: ["code", "split", "diagram"],
    workspace: { diagramKind: "sequence", zoom: 1 },
    ...overrides,
  };
  const hook = renderHook(() => useAppCommands(props as unknown as useAppCommandsInputs));
  const commands = hook.result.current.commands;
  const find = (id: string) => commands.find((c) => c.id === id);
  const get = (id: string) => {
    const c = find(id);
    if (!c) throw new Error(`no command ${id}`);
    return c;
  };
  return { ...fns, props, hook, commands, find, get, ids: commands.map((c) => c.id) };
}

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    cb(0);
    return 0;
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("useAppCommands common commands", () => {
  it("has unique ids", () => {
    const s = setup();
    expect(new Set(s.ids).size).toBe(s.ids.length);
  });

  it("runs the file commands", async () => {
    const s = setup();
    s.get("file.new").run();
    s.get("file.open").run();
    s.get("file.open-github").run();
    s.get("file.save").run();
    s.get("file.save-as").run();
    s.get("file.backup").run();
    await s.get("file.restore").run();
    await s.get("file.version-history").run();
    s.get("file.document-settings").run();
    s.get("file.close-tab").run();
    expect(s.newDocument).toHaveBeenCalled();
    expect(s.openDocument).toHaveBeenCalled();
    expect(s.openFromGitHub).toHaveBeenCalled();
    expect(s.saveCurrentDocument).toHaveBeenCalled();
    expect(s.saveCurrentDocumentAs).toHaveBeenCalled();
    expect(s.backupWorkspace).toHaveBeenCalled();
    expect(s.restoreWorkspace).toHaveBeenCalled();
    expect(s.openVersionHistory).toHaveBeenCalled();
    expect(s.setDocumentSettingsOpen).toHaveBeenCalledWith(true);
    expect(s.closeTab).toHaveBeenCalledWith("b");
  });

  it("cycles tabs forwards and backwards with wrap-around, and disables cycling for one tab", () => {
    const s = setup();
    s.get("view.next-tab").run();
    expect(s.activateTab).toHaveBeenLastCalledWith("c");
    s.get("view.previous-tab").run();
    expect(s.activateTab).toHaveBeenLastCalledWith("a");
    const last = setup({ tabs: { activeId: "c", documents: [{ id: "a" }, { id: "b" }, { id: "c" }] } });
    last.get("view.next-tab").run();
    expect(last.activateTab).toHaveBeenLastCalledWith("a");
    const one = setup({ tabs: { activeId: "a", documents: [{ id: "a" }] } });
    expect(one.get("view.next-tab").enabled).toBe(false);
    expect(s.get("view.next-tab").enabled).toBe(true);
  });

  it("opens settings on the editor category, and toggles the other panels", () => {
    const s = setup();
    s.get("settings.open").run();
    expect(s.setSettingsCategory).toHaveBeenCalledWith("Editor & navigation");
    expect(s.setSettingsOpen).toHaveBeenCalledWith(true);
    s.get("view.issues").run();
    expect(s.setProblemsOpen).toHaveBeenCalledWith(true);
    s.get("collaboration.open").run();
    expect(s.setCollaborationDialogOpen).toHaveBeenCalledWith(true);
    s.get("view.diagram-outline").run();
    expect(s.openDialog).toHaveBeenLastCalledWith({ kind: "diagram-outline" });
    s.get("help.reference").run();
    expect(s.openDialog).toHaveBeenLastCalledWith({ kind: "help" });
  });

  it.each(["light", "dark", "system"])("sets the %s app theme", (theme) => {
    const s = setup();
    s.get(`appearance.${theme}`).run();
    expect(s.update).toHaveBeenCalledWith("theme", theme);
  });

  it("names the collaboration command by whether a room is open", () => {
    expect(setup().get("collaboration.open").label).toBe("Start collaboration…");
    expect(setup({ collaboration: {} }).get("collaboration.open").label).toBe("Show collaboration room");
  });

  it("offers diagram connections only inside a project", () => {
    expect(setup().find("project.connections")).toBeUndefined();
    const s = setup({ project: {} });
    s.get("project.connections").run();
    expect(s.showDocumentNavigator).toHaveBeenCalled();
  });

  it("reflects history in undo and redo", () => {
    const s = setup();
    expect(s.get("edit.undo").enabled).toBe(true);
    expect(s.get("edit.redo").enabled).toBe(false);
    s.get("edit.undo").run();
    s.get("edit.redo").run();
    expect(s.undo).toHaveBeenCalled();
    expect(s.redo).toHaveBeenCalled();
  });

  it("builds a view command per mode with its number shortcut", () => {
    const s = setup({ viewModes: ["code", "split", "diagram", "stage"] });
    expect(["code", "split", "diagram", "stage"].map((m) => s.get(`view.${m}`).label)).toEqual([
      "Code view",
      "Split view",
      "Diagram view",
      "Stage view",
    ]);
    s.get("view.stage").run();
    expect(s.update).toHaveBeenCalledWith("viewMode", "stage");
    expect(s.get("view.code").shortcut).toMatch(/1$/);
    expect(s.get("view.stage").shortcut).toMatch(/4$/);
  });

  it("zooms in and out within the limits", () => {
    const s = setup({ workspace: { diagramKind: "sequence", zoom: 1 } });
    s.get("view.zoom-in").run();
    expect(s.update).toHaveBeenLastCalledWith("zoom", 1.1);
    s.get("view.zoom-out").run();
    expect(s.update).toHaveBeenLastCalledWith("zoom", 0.9);
    const top = setup({ workspace: { diagramKind: "sequence", zoom: MAX_DIAGRAM_ZOOM } });
    top.get("view.zoom-in").run();
    expect(top.update).toHaveBeenLastCalledWith("zoom", MAX_DIAGRAM_ZOOM);
    const bottom = setup({ workspace: { diagramKind: "sequence", zoom: MIN_DIAGRAM_ZOOM } });
    bottom.get("view.zoom-out").run();
    expect(bottom.update).toHaveBeenLastCalledWith("zoom", MIN_DIAGRAM_ZOOM);
  });
});

describe("useAppCommands exports", () => {
  it("wires the export and copy commands", () => {
    const s = setup();
    for (const [id, fn] of [
      ["export.source", s.exportSource],
      ["export.svg", s.exportSvg],
      ["export.png", s.exportPng],
      ["export.pdf", s.exportPdf],
      ["export.snapshot", s.exportSnapshot],
      ["export.copy-image", s.copyImage],
      ["export.copy-markdown", s.copyMarkdown],
      ["export.copy-confluence", s.copyConfluence],
    ] as const) {
      s.get(id).run();
      expect(fn).toHaveBeenCalledTimes(1);
    }
  });

  it("disables rendered-output exports until a valid render exists", () => {
    const off = setup({ exportReady: false });
    for (const id of ["export.svg", "export.png", "export.pdf", "export.snapshot", "export.copy-image"])
      expect(off.get(id).enabled).toBe(false);
    expect(off.get("export.source").enabled).toBeUndefined();
    expect(setup().get("export.svg").enabled).toBe(true);
  });
});

describe("useAppCommands git commands", () => {
  it("offers GitLab and propose commands only when available", () => {
    const none = setup();
    expect(none.ids.filter((id) => /gitlab|propose/.test(id))).toEqual([]);
    const gl = vi.fn();
    const s = setup({
      openFromGitLab: gl,
      proposeOnGit: vi.fn(),
      gitHostName: "GitLab",
      proposeNewOnGitHub: vi.fn(),
      proposeNewOnGitLab: vi.fn(),
    });
    s.get("file.open-gitlab").run();
    expect(gl).toHaveBeenCalled();
    expect(s.get("file.propose-gitlab").label).toBe("Propose change on GitLab…");
    expect(s.find("file.propose-github")).toBeUndefined();
    expect(s.get("file.propose-new-github")).toBeDefined();
    expect(s.get("file.propose-new-gitlab")).toBeDefined();
    const gh = setup({ proposeOnGit: vi.fn() });
    expect(gh.get("file.propose-github").label).toBe("Propose change on GitHub…");
  });
});

describe("useAppCommands view and edit helpers", () => {
  it("reveals the diagram or code, switching view unless already split", () => {
    const fired: string[] = [];
    const listen = (e: Event) => fired.push(e.type);
    window.addEventListener("fit-active-diagram", listen);
    window.addEventListener("go-to-source-line", listen);
    const split = setup();
    split.get("view.fit").run();
    split.get("edit.go-to-line").run();
    expect(split.update).not.toHaveBeenCalled();
    const code = setup({ viewMode: "code" });
    code.get("view.fit").run();
    expect(code.update).toHaveBeenCalledWith("viewMode", "diagram");
    const diagram = setup({ viewMode: "diagram" });
    diagram.get("edit.go-to-line").run();
    expect(diagram.update).toHaveBeenCalledWith("viewMode", "code");
    window.removeEventListener("fit-active-diagram", listen);
    window.removeEventListener("go-to-source-line", listen);
    expect(fired).toEqual(["fit-active-diagram", "go-to-source-line", "fit-active-diagram", "go-to-source-line"]);
  });

  it("enables Fit only with a rendered SVG", () => {
    expect(setup().get("view.fit").enabled).toBe(true);
    expect(setup({ result: undefined }).get("view.fit").enabled).toBe(false);
  });

  it("limits format, AI and settings commands in read-only mode", () => {
    const rw = setup({ workspace: { diagramKind: "sequence", zoom: 1 } });
    const ro = setup({ commandReadOnly: true, workspace: { diagramKind: "sequence", zoom: 1 } });
    for (const id of ["edit.format-source", "edit.ask-ai", "edit.diagram-settings"]) {
      expect(rw.get(id).enabled).toBe(true);
      expect(ro.get(id).enabled).toBe(false);
    }
    rw.get("edit.format-source").run();
    rw.get("edit.ask-ai").run();
    expect(rw.openFormatSource).toHaveBeenCalled();
    expect(rw.askAi).toHaveBeenCalled();
  });

  it("explains why formatting is unavailable and turns it off for unsupported kinds", () => {
    const s = setup({ workspace: { diagramKind: "plantuml", zoom: 1 } });
    expect(s.get("edit.format-source").enabled).toBe(false);
    expect(s.get("edit.format-source").disabledReason).toBeTruthy();
  });

  it("reads the rename target when rendering, and renames only when there is one", () => {
    const s = setup();
    const target = s.props.renameCommandTarget;
    expect(s.get("edit.rename-symbol").enabled).toBe(false);
    s.get("edit.rename-symbol").run();
    expect(s.requestSymbolRename).not.toHaveBeenCalled();
    target.mockReturnValue(12);
    // The target is read again on re-render without rebuilding the command list.
    s.hook.rerender();
    const renamed = s.hook.result.current.commands.find((c) => c.id === "edit.rename-symbol")!;
    expect(renamed.enabled).toBe(true);
    renamed.run();
    expect(s.requestSymbolRename).toHaveBeenCalledWith(12);
    target.mockReturnValue(0);
    renamed.run();
    expect(s.requestSymbolRename).toHaveBeenLastCalledWith(0);
  });

  it("offers an icon command only for kinds that accept icons", () => {
    const withIcons = [
      "sequence",
      "usecase",
      "class",
      "component",
      "activity",
      "c4",
      "state",
      "wbs",
      "mindmap",
      "gantt",
    ].filter((kind) => setup({ workspace: { diagramKind: kind, zoom: 1 } }).find("edit.insert-icon"));
    expect(withIcons.length).toBeGreaterThan(0);
    const first = setup({ workspace: { diagramKind: withIcons[0], zoom: 1 } });
    first.get("edit.insert-icon").run();
    expect(first.openDialog).toHaveBeenCalledWith({ kind: "insert-icon" });
    expect(setup({ workspace: { diagramKind: "plantuml", zoom: 1 } }).find("edit.insert-icon")).toBeUndefined();
  });
});

describe("useAppCommands per-diagram commands", () => {
  const ws = (diagramKind: string) => ({ workspace: { diagramKind, zoom: 1 } });

  it("offers the Gantt commands and gates dependencies on two tasks", () => {
    const s = setup({ ...ws("gantt"), dependencyTaskCount: 1 });
    expect(s.get("edit.add-dependency").enabled).toBe(false);
    expect(setup({ ...ws("gantt"), dependencyTaskCount: 2 }).get("edit.add-dependency").enabled).toBe(true);
    expect(
      setup({ ...ws("gantt"), dependencyTaskCount: 5, commandReadOnly: true }).get("edit.add-dependency").enabled,
    ).toBe(false);
    s.get("edit.add-task").run();
    expect(s.openDialog).toHaveBeenLastCalledWith({ kind: "add-task" });
    s.get("edit.add-milestone").run();
    expect(s.openDialog).toHaveBeenLastCalledWith({ kind: "add-milestone" });
    s.get("edit.add-divider").run();
    expect(s.openDialog).toHaveBeenLastCalledWith({ kind: "add-divider" });
    s.get("edit.project-calendar").run();
    s.get("edit.legend").run();
    s.get("view.reports").run();
    s.get("view.resource-workload").run();
    s.get("view.delivery-scenario").run();
    s.get("view.tasks").run();
    s.get("plan.jira").run();
    expect(s.openProjectInspector).toHaveBeenCalled();
    expect(s.setLegendInspectorOpen).toHaveBeenCalledWith(true);
    expect(s.openReports).toHaveBeenCalled();
    expect(s.openResourcePanel).toHaveBeenCalled();
    expect(s.openDialog).toHaveBeenLastCalledWith({ kind: "delivery-scenario" });
    expect(s.openTasksView).toHaveBeenCalled();
    expect(s.setJiraDialogOpen).toHaveBeenCalledWith(true);
    expect(s.find("edit.diagram-settings")).toBeUndefined();
  });

  it("disables the Edit-category commands, but not View, in read-only Gantt", () => {
    const s = setup({ ...ws("gantt"), commandReadOnly: true });
    expect(s.get("edit.add-task").enabled).toBe(false);
    expect(s.get("view.reports").enabled).toBeUndefined();
  });

  it("offers mindmap and WBS commands", () => {
    const mm = setup(ws("mindmap"));
    mm.get("edit.add-mindmap-node").run();
    mm.get("edit.mindmap-settings").run();
    expect(mm.openDialog).toHaveBeenCalledWith({ kind: "add-mindmap-node" });
    expect(mm.openMindmapSettings).toHaveBeenCalled();
    const wbs = setup(ws("wbs"));
    wbs.get("edit.add-wbs-node").run();
    wbs.get("edit.wbs-settings").run();
    expect(wbs.openDialog).toHaveBeenCalledWith({ kind: "add-wbs-node" });
    expect(wbs.openWbsSettings).toHaveBeenCalled();
  });

  it("offers sequence commands, including the structure commands", () => {
    const s = setup(ws("sequence"));
    s.get("edit.add-participant").run();
    s.get("edit.add-message").run();
    expect(s.openDialog).toHaveBeenLastCalledWith({ kind: "add-sequence-message" });
    for (const [id, structureKind] of [
      ["edit.add-fragment", "fragment"],
      ["edit.add-activation", "activation"],
      ["edit.add-note", "note"],
      ["edit.add-sequence-separator", "separator"],
      ["edit.add-sequence-reference", "reference"],
      ["edit.add-sequence-box", "box"],
    ] as const) {
      s.get(id).run();
      expect(s.openDialog).toHaveBeenLastCalledWith({ kind: "add-sequence-structure", structureKind });
    }
    s.get("edit.diagram-settings").run();
    expect(s.openSequenceSettings).toHaveBeenCalled();
  });

  it("offers use case creation commands", () => {
    const s = setup(ws("usecase"));
    s.get("edit.add-usecase-actor").run();
    expect(s.openDialog).toHaveBeenLastCalledWith({ kind: "add-usecase-element", elementKind: "actor" });
    s.get("edit.add-usecase").run();
    expect(s.openDialog).toHaveBeenLastCalledWith({ kind: "add-usecase-element", elementKind: "usecase" });
    for (const kind of ["relationship", "package", "note"]) {
      s.get(`edit.add-usecase-${kind}`).run();
      expect(s.openDialog).toHaveBeenLastCalledWith({ kind: `add-usecase-${kind}` });
    }
    s.get("edit.diagram-settings").run();
    expect(s.openUseCaseSettingsFromToolbar).toHaveBeenCalled();
  });

  it.each(["class", "component"])("offers %s creation commands and class settings", (kind) => {
    const s = setup(ws(kind));
    for (const what of ["entity", "relationship", "package", "note"]) {
      s.get(`edit.add-class-${what}`).run();
      expect(s.openDialog).toHaveBeenLastCalledWith({ kind: `add-class-${what}` });
    }
    s.get("edit.diagram-settings").run();
    expect(s.openClassSettingsFromToolbar).toHaveBeenCalled();
  });

  it("offers activity creation commands", () => {
    const s = setup(ws("activity"));
    for (const what of ["action", "partition", "note", "structure", "terminal", "arrow"]) {
      s.get(`edit.add-activity-${what}`).run();
      expect(s.openDialog).toHaveBeenLastCalledWith({ kind: `add-activity-${what}` });
    }
    s.get("edit.diagram-settings").run();
    expect(s.openActivitySettingsFromToolbar).toHaveBeenCalled();
  });

  it("offers C4 creation commands", () => {
    const s = setup(ws("c4"));
    for (const what of ["person", "system", "container", "component"]) {
      s.get(`edit.add-c4-${what}`).run();
      expect(s.openDialog).toHaveBeenLastCalledWith({ kind: "add-c4-element", elementKind: what });
    }
    s.get("edit.add-c4-boundary").run();
    expect(s.openDialog).toHaveBeenLastCalledWith({ kind: "add-c4-boundary" });
    s.get("edit.add-c4-relationship").run();
    expect(s.openDialog).toHaveBeenLastCalledWith({ kind: "add-c4-relationship" });
    s.get("edit.diagram-settings").run();
    expect(s.openC4SettingsFromToolbar).toHaveBeenCalled();
  });

  it("offers state creation commands with their dialog arguments", () => {
    const s = setup(ws("state"));
    const expected: Record<string, unknown> = {
      state: { kind: "add-state-node", nodeKind: "state" },
      composite: { kind: "add-state-node", nodeKind: "composite" },
      initial: { kind: "add-state-transition", from: "[*]" },
      final: { kind: "add-state-transition", to: "[*]" },
      choice: { kind: "add-state-node", nodeKind: "choice" },
      forkjoin: { kind: "add-state-node", nodeKind: "fork" },
      transition: { kind: "add-state-transition" },
      note: { kind: "add-state-note" },
      history: { kind: "add-state-history" },
      deephistory: { kind: "add-state-history", deep: true },
      entrypoint: { kind: "add-state-node", nodeKind: "entryPoint" },
      exitpoint: { kind: "add-state-node", nodeKind: "exitPoint" },
    };
    for (const [id, dialog] of Object.entries(expected)) {
      s.get(`edit.add-state-${id}`).run();
      expect(s.openDialog).toHaveBeenLastCalledWith(dialog);
    }
    s.get("edit.diagram-settings").run();
    expect(s.openStateSettingsFromToolbar).toHaveBeenCalled();
  });

  it("disables creation commands in read-only mode", () => {
    for (const kind of ["usecase", "class", "activity", "c4", "state"]) {
      const s = setup({ workspace: { diagramKind: kind, zoom: 1 }, commandReadOnly: true });
      const creation = s.commands.filter((c) => c.id.startsWith("edit.add-"));
      expect(creation.length).toBeGreaterThan(0);
      expect(creation.every((c) => c.enabled === false)).toBe(true);
    }
  });

  it("offers no diagram-specific commands for plain PlantUML", () => {
    const s = setup(ws("plantuml"));
    expect(s.ids.filter((id) => id.startsWith("edit.add-"))).toEqual([]);
    expect(s.find("edit.diagram-settings")).toBeUndefined();
    expect(s.find("view.tasks")).toBeUndefined();
  });
});

describe("useAppCommands stability", () => {
  it("keeps the same command objects across renders with unchanged inputs", () => {
    const s = setup();
    const first = s.hook.result.current.commands;
    s.hook.rerender();
    expect(s.hook.result.current.commands).toBe(first);
  });
});
