// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  folder: vi.fn(),
  single: vi.fn(),
  parseWbs: vi.fn(),
  parseGantt: vi.fn(),
  collectMissing: vi.fn(),
  collectIssues: vi.fn(),
  createAdd: vi.fn(),
}));
vi.mock("../projects/use-folder-project", () => ({ useFolderProject: m.folder }));
vi.mock("../projects/use-single-file-project", () => ({ useSingleFileProject: m.single }));
vi.mock("@plantuml-studio/diagram-wbs", () => ({ parseWbs: m.parseWbs }));
vi.mock("@plantuml-studio/diagram-gantt", () => ({ parseGantt: m.parseGantt }));
vi.mock("../projects/wbs-gantt-missing", () => ({ collectMissingWbsGanttItems: m.collectMissing }));
vi.mock("../wbs-gantt-health", () => ({ collectWbsGanttIssues: m.collectIssues }));
vi.mock("./add-missing-project-item", () => ({ createAddMissingProjectItem: m.createAdd }));

import { useProjectState, type useProjectStateInputs } from "./use-project-state";

const proj = (projectId: string, extra: Record<string, unknown> = {}) => ({
  manifest: { projectId, links: [], elements: [] },
  members: [],
  ...extra,
});
const hist = (project: string, member: string) => `project-history-${project}-${member}`;

function folderApi(overrides: Record<string, unknown> = {}) {
  return {
    project: undefined,
    fileSaveState: undefined,
    saveZipProject: vi.fn(async () => {}),
    saveFolderProject: vi.fn(async () => {}),
    openMember: vi.fn(),
    addProjectDiagram: vi.fn(),
    isProjectMemberTab: vi.fn(() => false),
    updateLinks: vi.fn(),
    updateElements: vi.fn(),
    applyRenameMappings: vi.fn(),
    ...overrides,
  };
}
function singleApi(overrides: Record<string, unknown> = {}) {
  return {
    portableProject: undefined,
    project: undefined,
    sharedDocument: undefined,
    receiveSharedDocument: vi.fn(),
    openOpenedProject: vi.fn(async (..._args: unknown[]) => true),
    openMember: vi.fn(),
    addProjectDiagram: vi.fn(),
    updateLinks: vi.fn(),
    updateElements: vi.fn(),
    applyRenameMappings: vi.fn(),
    saveProject: vi.fn(async () => true),
    saveProjectAs: vi.fn(async () => {}),
    fileSaveState: undefined,
    dirty: false,
    ...overrides,
  };
}

function setup(
  inputs: Record<string, unknown> = {},
  folder: ReturnType<typeof folderApi> = folderApi(),
  single: ReturnType<typeof singleApi> = singleApi(),
) {
  m.folder.mockReturnValue(folder);
  m.single.mockReturnValue(single);
  const fns = {
    reportFileError: vi.fn(),
    resetFileSelection: vi.fn(),
    saveDocument: vi.fn(async () => {}),
    saveDocumentAs: vi.fn(async () => {}),
    setInteractionMessage: vi.fn(),
    setLinkedWorkPreview: vi.fn(),
    setPendingProjectWbsSelection: vi.fn(),
    setSelectedTaskId: vi.fn(),
    showDocumentNavigator: vi.fn(),
    updateLinkedSource: vi.fn(),
  };
  const props = {
    activeDocument: { historyId: "h" },
    collaboration: undefined,
    documentCollaborationBridge: { current: undefined as unknown },
    parseResult: { document: { tasks: [] } },
    projectLaunchRef: { current: undefined as unknown },
    standaloneSaveState: undefined,
    tabs: { activeId: "tab1", documents: [] as unknown[] },
    tabsRef: { current: {} },
    workspace: { diagramKind: "gantt", fileName: "a.puml" },
    ...fns,
    ...inputs,
  };
  const hook = renderHook(() => useProjectState(props as unknown as useProjectStateInputs));
  return {
    ...fns,
    props,
    folder,
    single,
    hook,
    get api() {
      return hook.result.current;
    },
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  m.createAdd.mockReturnValue({ addMissingProjectItem: vi.fn() });
  m.parseWbs.mockReturnValue({ nodes: [] });
  m.parseGantt.mockReturnValue({ document: { symbols: { tasks: new Map() } } });
  m.collectMissing.mockReturnValue([]);
  m.collectIssues.mockReturnValue([]);
});

describe("useProjectState wiring", () => {
  it("feeds the folder and single-file hooks the shared callbacks", () => {
    const s = setup();
    expect(m.folder.mock.calls[0]![0]).toMatchObject({
      resetSelection: s.resetFileSelection,
      reportError: s.reportFileError,
    });
    expect(m.single.mock.calls[0]![0]).toMatchObject({ onOpened: s.showDocumentNavigator });
  });

  it("launches only native project files through the single-file project", async () => {
    const single = singleApi();
    const s = setup({}, folderApi(), single);
    const launch = s.props.projectLaunchRef.current as (o: unknown) => Promise<boolean>;
    await expect(launch({ kind: "legacy" })).resolves.toBe(false);
    expect(single.openOpenedProject).not.toHaveBeenCalled();
    await expect(launch({ kind: "project" })).resolves.toBe(true);
    expect(single.openOpenedProject).toHaveBeenCalledWith({ kind: "project" }, expect.any(Function));
  });

  it("opens launched projects one at a time and passes each failure on to the launch", async () => {
    const single = singleApi();
    let fail!: () => void;
    single.openOpenedProject.mockImplementationOnce(
      (..._args: unknown[]) =>
        new Promise<boolean>((_resolve, reject) => {
          const onError = _args[1] as (error: unknown) => void;
          fail = () => {
            try {
              onError(new Error("damaged"));
            } catch (error) {
              reject(error as Error);
            }
          };
        }),
    );
    const s = setup({}, folderApi(), single);
    const launch = s.props.projectLaunchRef.current as (o: unknown) => Promise<boolean>;
    const first = expect(launch({ kind: "project", fileName: "one" })).rejects.toThrow("damaged");
    const second = launch({ kind: "project", fileName: "two" });
    await vi.waitFor(() => expect(single.openOpenedProject).toHaveBeenCalledTimes(1));
    fail();
    await first;
    await expect(second).resolves.toBe(true);
    expect(single.openOpenedProject).toHaveBeenCalledTimes(2);
  });
});

describe("useProjectState collaboration bridge", () => {
  const shared = {
    id: "S",
    diagrams: [
      { id: "d1", name: "One" },
      { id: "d2", name: "Two" },
    ],
  };
  type Bridge = {
    getDocument: () => unknown;
    receiveDocument: unknown;
    activeDiagram: () => unknown;
    containsTab: (id: string) => boolean;
  };

  it("exposes the shared document and finds the active diagram by history id", () => {
    const single = singleApi({ sharedDocument: shared });
    const s = setup({ activeDocument: { historyId: hist("S", "d2") } }, folderApi(), single);
    const bridge = s.props.documentCollaborationBridge.current as Bridge;
    expect(bridge.getDocument()).toBe(shared);
    expect(bridge.receiveDocument).toBe(single.receiveSharedDocument);
    expect(bridge.activeDiagram()).toEqual({ id: "d2", name: "Two" });
  });

  it("has no active diagram without a shared document or a match", () => {
    const none = setup();
    expect((none.props.documentCollaborationBridge.current as Bridge).activeDiagram()).toBeUndefined();
    const other = setup(
      { activeDocument: { historyId: "elsewhere" } },
      folderApi(),
      singleApi({ sharedDocument: shared }),
    );
    expect((other.props.documentCollaborationBridge.current as Bridge).activeDiagram()).toBeUndefined();
  });

  it("knows which tabs belong to the shared document", () => {
    const tabs = {
      activeId: "t",
      documents: [
        { id: "in", historyId: hist("S", "d1") },
        { id: "out", historyId: "x" },
      ],
    };
    const s = setup({ tabs }, folderApi(), singleApi({ sharedDocument: shared }));
    const bridge = s.props.documentCollaborationBridge.current as Bridge;
    expect(bridge.containsTab("in")).toBe(true);
    expect(bridge.containsTab("out")).toBe(false);
    expect(bridge.containsTab("missing")).toBe(false);
    const noShared = setup({ tabs });
    expect((noShared.props.documentCollaborationBridge.current as Bridge).containsTab("in")).toBe(false);
  });
});

describe("useProjectState project mode selection", () => {
  const portable = { projectId: "P", diagrams: [] };

  it("uses the legacy project and its operations by default", () => {
    const folder = folderApi({ project: proj("L"), isProjectMemberTab: vi.fn((id: string) => id === "tab1") });
    const s = setup({}, folder);
    expect(s.api.usingSingleFileProject).toBe(false);
    expect(s.api.activeInLegacyProject).toBe(true);
    expect(s.api.project).toBe(folder.project);
    expect(s.api.openMember).toBe(folder.openMember);
    expect(s.api.addProjectDiagram).toBe(folder.addProjectDiagram);
    expect(s.api.updateLinks).toBe(folder.updateLinks);
    expect(s.api.updateElements).toBe(folder.updateElements);
    expect(s.api.applyActiveProjectRenameMappings).toBe(folder.applyRenameMappings);
    expect(s.api.isProjectMemberTab("tab1")).toBe(true);
  });

  it("prefers the single-file project when one is open", () => {
    const single = singleApi({ portableProject: portable, project: proj("P") });
    const s = setup({ activeDocument: { historyId: hist("P", "g1") } }, folderApi(), single);
    expect(s.api.usingSingleFileProject).toBe(true);
    expect(s.api.activeInSingleFileProject).toBe(true);
    expect(s.api.activeInLegacyProject).toBe(false);
    expect(s.api.project).toBe(single.project);
    expect(s.api.openMember).toBe(single.openMember);
    expect(s.api.updateLinks).toBe(single.updateLinks);
    expect(s.api.applyActiveProjectRenameMappings).toBe(single.applyRenameMappings);
    expect(s.api.portableWbsDiagramId).toBe("g1");
  });

  it("recognises member tabs of a single-file project by history prefix", () => {
    const tabs = {
      activeId: "a",
      documents: [
        { id: "m", historyId: hist("P", "x") },
        { id: "n", historyId: "other" },
      ],
    };
    const s = setup({ tabs }, folderApi(), singleApi({ portableProject: portable }));
    expect(s.api.isProjectMemberTab("m")).toBe(true);
    expect(s.api.isProjectMemberTab("n")).toBe(false);
  });

  it("finds the Gantt connected to the active WBS", () => {
    const wbsDiagram = { id: "w", name: "W", document: { current: { source: "" } } };
    const gantt = {
      id: "g",
      name: "G",
      document: { current: { source: "" } },
      wbsGantt: { wbsDiagramId: "w", links: [] },
    };
    const p = { projectId: "P", diagrams: [wbsDiagram, gantt] };
    const s = setup({ activeDocument: { historyId: hist("P", "w") } }, folderApi(), singleApi({ portableProject: p }));
    expect(s.api.existingProjectGantt).toBe(gantt);
    const none = setup({ activeDocument: { historyId: "else" } }, folderApi(), singleApi({ portableProject: p }));
    expect(none.api.portableWbsDiagramId).toBeUndefined();
  });
});

describe("useProjectState saving", () => {
  const portable = { projectId: "P", diagrams: [] };
  const inSingle = (single: ReturnType<typeof singleApi>, extra: Record<string, unknown> = {}) =>
    setup({ activeDocument: { historyId: hist("P", "d") }, ...extra }, folderApi(), single);

  it("saves a project with a save, falling back to save-as when it has no file yet", async () => {
    const single = singleApi({ portableProject: portable });
    const s = inSingle(single);
    await s.api.saveActiveProject();
    expect(single.saveProject).toHaveBeenCalled();
    expect(single.saveProjectAs).not.toHaveBeenCalled();
    single.saveProject.mockResolvedValue(false as never);
    await s.api.saveActiveProject();
    expect(single.saveProjectAs).toHaveBeenCalled();
  });

  it("does not save a project when none is open", async () => {
    const single = singleApi();
    const s = setup({}, folderApi(), single);
    await s.api.saveActiveProject();
    expect(single.saveProject).not.toHaveBeenCalled();
  });

  it("routes save to the project, the legacy archive, the legacy folder or the plain document", async () => {
    const single = singleApi({ portableProject: portable });
    await inSingle(single).api.saveCurrentDocument();
    expect(single.saveProject).toHaveBeenCalled();

    const zip = folderApi({ project: proj("Z", { archiveEntries: [] }), isProjectMemberTab: () => true });
    await setup({}, zip).api.saveCurrentDocument();
    expect(zip.saveZipProject).toHaveBeenCalled();
    expect(zip.saveFolderProject).not.toHaveBeenCalled();

    const dir = folderApi({ project: proj("D"), isProjectMemberTab: () => true });
    await setup({}, dir).api.saveCurrentDocument();
    expect(dir.saveFolderProject).toHaveBeenCalled();

    const plain = setup();
    await plain.api.saveCurrentDocument();
    expect(plain.saveDocument).toHaveBeenCalled();
  });

  it("does not start a second save while one is running", async () => {
    const s = setup({ standaloneSaveState: { documentId: "tab1", status: "saving" } });
    expect(s.api.fileSaving).toBe(true);
    await s.api.saveCurrentDocument();
    await s.api.saveCurrentDocumentAs();
    expect(s.saveDocument).not.toHaveBeenCalled();
    expect(s.saveDocumentAs).not.toHaveBeenCalled();
  });

  it("saves as through the project or the document", async () => {
    const single = singleApi({ portableProject: portable });
    await inSingle(single).api.saveCurrentDocumentAs();
    expect(single.saveProjectAs).toHaveBeenCalled();
    const plain = setup();
    await plain.api.saveCurrentDocumentAs();
    expect(plain.saveDocumentAs).toHaveBeenCalled();
  });

  it("picks the save state that belongs to what is open", () => {
    const own = { documentId: "P", status: "saved" };
    const a = inSingle(singleApi({ portableProject: portable, fileSaveState: own }));
    expect(a.api.currentFileSaveState).toBe(own);
    const b = inSingle(singleApi({ portableProject: portable, fileSaveState: { documentId: "other" } }));
    expect(b.api.currentFileSaveState).toBeUndefined();
    const legacyState = { documentId: "L", status: "saved" };
    const c = setup({}, folderApi({ project: proj("L"), isProjectMemberTab: () => true, fileSaveState: legacyState }));
    expect(c.api.currentFileSaveState).toBe(legacyState);
    const standalone = { documentId: "tab1", status: "saved" };
    expect(setup({ standaloneSaveState: standalone }).api.currentFileSaveState).toBe(standalone);
    expect(setup({ standaloneSaveState: { documentId: "zzz" } }).api.currentFileSaveState).toBeUndefined();
  });

  it("works out whether a save is needed", () => {
    expect(setup().api.saveNeeded).toBe(false);
    expect(setup({ activeDocument: { historyId: "h", dirty: true } }).api.saveNeeded).toBe(true);
    const copy = setup({ activeDocument: { historyId: "h", fileCopy: "new" } });
    expect(copy.api.fileCopy).toBe("new");
    expect(copy.api.saveNeeded).toBe(true);
    expect(setup({ standaloneSaveState: { documentId: "tab1", status: "error" } }).api.saveNeeded).toBe(true);
    const projectDirty = inSingle(singleApi({ portableProject: portable, dirty: true }), {
      activeDocument: { historyId: hist("P", "d"), dirty: false },
    });
    expect(projectDirty.api.fileDirty).toBe(true);
    expect(projectDirty.api.fileCopy).toBeUndefined();
  });
});

describe("useProjectState WBS and Gantt links", () => {
  const wbsDiagram = { id: "w", name: "WBS", document: { current: { source: "WBS-STORED" } } };
  const ganttDiagram = (links: unknown[] = [{ wbsAlias: "wa", ganttAlias: "TaskA" }]) => ({
    id: "g",
    name: "Gantt",
    document: { current: { source: "GANTT-STORED" } },
    wbsGantt: { wbsDiagramId: "w", links, dependencies: [] },
  });
  const portable = (g = ganttDiagram()) => ({ projectId: "P", diagrams: [wbsDiagram, g] });

  it("has no links or missing items without a project", () => {
    const s = setup();
    expect(s.api.projectWbsGanttLinks).toEqual([]);
    expect(s.api.projectWbsGanttMissing).toEqual([]);
  });

  it("resolves each link to its WBS node and Gantt task labels", () => {
    m.parseWbs.mockReturnValue({
      nodes: [
        { id: "n1", alias: "wa", label: "Design" },
        { id: "n2", label: "no alias" },
      ],
    });
    m.parseGantt.mockReturnValue({
      document: { symbols: { tasks: new Map([["taska", { id: "task-a", label: "Build" }]]) } },
    });
    const s = setup({}, folderApi(), singleApi({ portableProject: portable() }));
    expect(m.parseWbs).toHaveBeenCalledWith("WBS-STORED");
    expect(s.api.projectWbsGanttLinks).toEqual([
      {
        id: "g:wa:TaskA",
        missingWbsNode: false,
        missingGanttTask: false,
        wbsLabel: "Design",
        ganttLabel: "Build",
        wbsDiagramName: "WBS",
        ganttDiagramName: "Gantt",
        wbsDocumentId: "w",
        ganttDocumentId: "g",
        wbsNodeId: "n1",
        ganttTaskId: "task-a",
      },
    ]);
  });

  it("marks missing ends, and prefers the open tabs' sources and link metadata", () => {
    const tabs = {
      activeId: "a",
      documents: [
        { id: "tw", historyId: hist("P", "w"), source: "WBS-TAB" },
        {
          id: "tg",
          historyId: hist("P", "g"),
          source: "GANTT-TAB",
          wbsGanttLinks: [{ wbsAlias: "q", ganttAlias: "Qx" }],
        },
      ],
    };
    const s = setup({ tabs }, folderApi(), singleApi({ portableProject: portable() }));
    expect(m.parseWbs).toHaveBeenCalledWith("WBS-TAB");
    expect(m.parseGantt).toHaveBeenCalledWith("GANTT-TAB");
    expect(s.api.projectWbsGanttLinks[0]).toMatchObject({
      id: "g:q:Qx",
      missingWbsNode: true,
      missingGanttTask: true,
      wbsLabel: "q (missing)",
      ganttLabel: "Qx (missing)",
      wbsNodeId: "q",
      ganttTaskId: "qx",
    });
  });

  it("skips Gantts without a connection or with a connection to an unknown WBS", () => {
    const orphan = {
      id: "o",
      name: "O",
      document: { current: { source: "" } },
      wbsGantt: { wbsDiagramId: "ghost", links: [], dependencies: [] },
    };
    const plain = { id: "p", name: "P", document: { current: { source: "" } } };
    const s = setup({}, folderApi(), singleApi({ portableProject: { projectId: "P", diagrams: [orphan, plain] } }));
    expect(s.api.projectWbsGanttLinks).toEqual([]);
    expect(s.api.projectWbsGanttMissing).toEqual([]);
  });

  it("collects the items missing on either side, from current sources", () => {
    m.collectMissing.mockReturnValue([{ kind: "wbs", key: "n" }]);
    const s = setup({}, folderApi(), singleApi({ portableProject: portable() }));
    expect(s.api.projectWbsGanttMissing).toEqual([{ kind: "wbs", key: "n" }]);
    expect(m.collectMissing).toHaveBeenCalledWith(
      { id: "w", name: "WBS", source: "WBS-STORED" },
      { id: "g", name: "Gantt", source: "GANTT-STORED" },
      [{ wbsAlias: "wa", ganttAlias: "TaskA" }],
    );
  });

  it("hands the add-missing factory its context and exposes the result", () => {
    const add = vi.fn();
    m.createAdd.mockReturnValue({ addMissingProjectItem: add });
    const single = singleApi({ portableProject: portable() });
    const s = setup({}, folderApi(), single);
    const args = m.createAdd.mock.calls[0]![0];
    expect(args.singleFileProject).toBe(single);
    expect(args.linkedWorkContext.current.portable).toBe(single.portableProject);
    expect(s.api.addMissingProjectItem).toBe(add);
  });
});

describe("useProjectState link health issues", () => {
  const gantt = (extra: Record<string, unknown> = {}) => ({
    id: "g1",
    diagramKind: "gantt",
    fileName: "plan.puml",
    source: "GS",
    linkedWbsDocumentId: "w1",
    wbsGanttLinks: [{ a: 1 }],
    wbsGanttDependencies: [{ b: 2 }],
    ...extra,
  });
  const wbs = { id: "w1", diagramKind: "wbs", source: "WS" };
  const withProject = (documents: unknown[]) =>
    setup(
      { tabs: { activeId: "g1", documents } },
      folderApi({ project: { manifest: { projectId: "L" }, members: [] }, isProjectMemberTab: () => true }),
    );

  it("has no issues without a project", () => {
    expect(setup({ tabs: { activeId: "g1", documents: [gantt(), wbs] } }).api.projectWbsGanttIssues).toEqual([]);
  });

  it("reports a Gantt whose linked WBS tab is missing", () => {
    expect(withProject([gantt()]).api.projectWbsGanttIssues).toEqual([
      { message: "Linked WBS diagram for plan.puml is missing.", diagram: "gantt", kind: "document", documentId: "g1" },
    ]);
  });

  it("attaches the owning document to issues from the health check", () => {
    m.collectIssues.mockReturnValue([
      { diagram: "wbs", message: "a" },
      { diagram: "gantt", message: "b" },
    ]);
    const s = withProject([gantt(), wbs]);
    expect(m.collectIssues).toHaveBeenCalledWith("WS", "GS", [{ a: 1 }], [{ b: 2 }]);
    expect(s.api.projectWbsGanttIssues.map((i) => i.documentId)).toEqual(["w1", "g1"]);
  });

  it("skips non-Gantt tabs, unlinked Gantts and tabs outside the project", () => {
    const s = withProject([wbs, gantt({ linkedWbsDocumentId: undefined }), gantt({ diagramKind: "sequence" })]);
    expect(s.api.projectWbsGanttIssues).toEqual([]);
    const outside = setup(
      { tabs: { activeId: "g1", documents: [gantt()] } },
      folderApi({ project: { manifest: { projectId: "L" }, members: [] }, isProjectMemberTab: () => false }),
    );
    expect(outside.api.projectWbsGanttIssues).toEqual([]);
  });

  it("defaults missing link metadata to empty lists", () => {
    withProject([gantt({ wbsGanttLinks: undefined, wbsGanttDependencies: undefined }), wbs]);
    expect(m.collectIssues).toHaveBeenCalledWith("WS", "GS", [], []);
  });
});

describe("useProjectState linked task ids and diagram links", () => {
  const project = {
    manifest: {
      projectId: "L",
      links: [
        { from: "e1", to: "e2", kind: "implements" },
        { from: "e3", to: "e1", kind: "represents" },
        { from: "e1", to: "e4", kind: "represents" },
        { from: "e1", to: "e1b", kind: "implements" },
        { from: "e1", to: "e5", kind: "represents" },
      ],
      elements: [
        { id: "e1", documentId: "d1", kind: "gantt-task", locator: { symbolKey: "Build" } },
        { id: "e1b", documentId: "d1", kind: "gantt-task", locator: { symbolKey: "Test" } },
        { id: "e2", documentId: "d2", kind: "requirement", locator: { symbolKey: "REQ-1" } },
        { id: "e3", documentId: "d3", kind: "requirement", locator: { symbolKey: "REQ-2" } },
        { id: "e4", documentId: "dGone", kind: "requirement", locator: { symbolKey: "ghost" } },
      ],
    },
    members: [
      { documentId: "d1", path: "plan.puml" },
      { documentId: "d2", path: "req.puml" },
      { documentId: "d3", path: "other.puml" },
    ],
  };
  const tasks = [
    { id: "t1", label: "Build", alias: { value: "B" } },
    { id: "t2", label: "Untracked" },
  ];
  const withLegacy = (inputs: Record<string, unknown> = {}) =>
    setup(
      { parseResult: { document: { tasks } }, workspace: { diagramKind: "gantt", fileName: "plan.puml" }, ...inputs },
      folderApi({ project }),
    );

  it("finds the tasks that are endpoints of a project link", () => {
    expect([...withLegacy().api.linkedGanttTaskIds]).toEqual(["t1"]);
  });

  it("adds tasks linked to a WBS through the document's own links, lower-cased", () => {
    const s = withLegacy({ activeDocument: { historyId: "h", wbsGanttLinks: [{ ganttAlias: "TaskZ" }] } });
    expect(s.api.linkedGanttTaskIds.has("taskz")).toBe(true);
  });

  it("finds no linked tasks outside a Gantt or when the file is not a project member", () => {
    expect(
      withLegacy({ workspace: { diagramKind: "sequence", fileName: "plan.puml" } }).api.linkedGanttTaskIds.size,
    ).toBe(0);
    expect(
      withLegacy({ workspace: { diagramKind: "gantt", fileName: "unknown.puml" } }).api.linkedGanttTaskIds.size,
    ).toBe(0);
    expect(setup().api.linkedGanttTaskIds.size).toBe(0);
  });

  it("lists the documents each task is linked to, in both directions", () => {
    const links = withLegacy().api.projectDiagramLinks;
    expect(links.get("t1")).toEqual([
      { documentId: "d2", path: "req.puml", label: "REQ-1", relationship: "Implements" },
      { documentId: "d3", path: "other.puml", label: "REQ-2", relationship: "Represented by" },
    ]);
    expect(links.has("t2")).toBe(false);
  });

  it("names the relationship from both sides of an implements link", () => {
    const reversed = {
      ...project,
      manifest: {
        ...project.manifest,
        links: [
          { from: "e2", to: "e1", kind: "implements" },
          { from: "e1", to: "e3", kind: "represents" },
        ],
      },
    };
    const s = setup(
      { parseResult: { document: { tasks } }, workspace: { diagramKind: "gantt", fileName: "plan.puml" } },
      folderApi({ project: reversed }),
    );
    expect(s.api.projectDiagramLinks.get("t1")!.map((l) => l.relationship)).toEqual(["Implemented by", "Represents"]);
  });

  it("finds the member by the tab's history id, and matches tasks by alias", () => {
    const aliasTasks = [{ id: "t9", label: "Other", alias: { value: "Build" } }];
    const s = setup(
      {
        parseResult: { document: { tasks: aliasTasks } },
        activeDocument: { historyId: hist("L", "d1") },
        workspace: { diagramKind: "gantt", fileName: "renamed.puml" },
      },
      folderApi({ project }),
    );
    expect(s.api.projectDiagramLinks.get("t9")).toBeDefined();
  });

  it("returns no links outside a Gantt or for an unknown member", () => {
    expect(
      withLegacy({ workspace: { diagramKind: "class", fileName: "plan.puml" } }).api.projectDiagramLinks.size,
    ).toBe(0);
    expect(
      withLegacy({ workspace: { diagramKind: "gantt", fileName: "unknown.puml" } }).api.projectDiagramLinks.size,
    ).toBe(0);
    expect(setup().api.projectDiagramLinks.size).toBe(0);
  });
});
