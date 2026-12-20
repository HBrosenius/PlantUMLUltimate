// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  downloadText: vi.fn(),
  downloadSvgAsPng: vi.fn(),
  downloadDiagramPdf: vi.fn(),
  copyDiagramImage: vi.fn(),
  copyText: vi.fn(),
  canExportPreview: vi.fn(),
  loadDocumentVersions: vi.fn(),
  useWorkspaceDocuments: vi.fn(),
  buildSnapshotHtml: vi.fn(),
  buildSnapshotDocumentHtml: vi.fn(),
  snapshotRelations: vi.fn(),
  ganttTaskDetails: vi.fn(),
  markSnapshotTasks: vi.fn(),
}));
vi.mock("../file-service", () => ({
  downloadText: m.downloadText,
  downloadSvgAsPng: m.downloadSvgAsPng,
  plantUmlFileName: (n: string) => `${n}.puml`,
  svgFileName: (n: string) => `${n}.svg`,
}));
vi.mock("../use-workspace-documents", () => ({ useWorkspaceDocuments: m.useWorkspaceDocuments }));
vi.mock("../export-preview", () => ({ canExportPreview: m.canExportPreview }));
vi.mock("../diagram-export", () => ({
  downloadDiagramPdf: m.downloadDiagramPdf,
  copyDiagramImage: m.copyDiagramImage,
  copyText: m.copyText,
  plantUmlMarkdown: (s: string) => `MD(${s})`,
  confluencePlantUmlMarkup: (s: string) => `CF(${s})`,
}));
vi.mock("../workspace-storage", () => ({ loadDocumentVersions: m.loadDocumentVersions }));
vi.mock("../features/snapshot/snapshot-html", () => ({
  buildSnapshotHtml: m.buildSnapshotHtml,
  buildSnapshotDocumentHtml: m.buildSnapshotDocumentHtml,
  snapshotFileName: (n: string) => `${n}.snapshot.html`,
}));
vi.mock("../features/snapshot/render-queue", () => ({ snapshotRelations: m.snapshotRelations }));
vi.mock("../features/snapshot/gantt-task-details", () => ({
  ganttTaskDetails: m.ganttTaskDetails,
  markSnapshotTasks: m.markSnapshotTasks,
}));

import { useExportActions, type useExportActionsInputs } from "./use-export-actions";

function setup(overrides: Record<string, unknown> = {}) {
  const fns = {
    decorateExportSvg: vi.fn((svg: string) => `deco(${svg})`),
    closeNewDocumentDialog: vi.fn(),
    notifySuccess: vi.fn(),
    openNewDocumentDialog: vi.fn(),
    openProjectInspector: vi.fn(),
    refreshHistoryControls: vi.fn(),
    removeHistory: vi.fn(),
    reportFileError: vi.fn(),
    retainHistories: vi.fn(),
    openSnapshotDialog: vi.fn(),
    setInteractionMessage: vi.fn(),
    setSelectedDependencyIndex: vi.fn(),
    setSelectedTaskId: vi.fn(),
  };
  const inputs = {
    ...fns,
    activeDocument: { historyId: "h", displayName: "Doc", portableDocumentId: "pd" },
    externalCheckSnoozedUntil: { current: new Map() },
    fileHandles: { current: new Map() },
    fileSnapshots: { current: new Map() },
    replaceActiveDocumentOnCreate: false,
    result: { svg: "<svg/>" },
    sharedDocument: undefined,
    status: "ready",
    tabs: { activeId: "tab1" },
    workspace: { source: "A->B", fileName: "name.puml", diagramKind: "sequence", defaultDiagramTheme: "plain" },
    ...overrides,
  };
  const hook = renderHook(() => useExportActions(inputs as unknown as useExportActionsInputs));
  return {
    ...fns,
    hook,
    get api() {
      return hook.result.current;
    },
    inputs,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  m.canExportPreview.mockReturnValue(true);
  m.useWorkspaceDocuments.mockReturnValue({
    backupWorkspace: vi.fn(),
    restoreWorkspace: vi.fn(),
    createDocument: vi.fn(),
    newDocument: vi.fn(),
  });
  m.loadDocumentVersions.mockResolvedValue([]);
  m.buildSnapshotHtml.mockResolvedValue("<html/>");
  m.buildSnapshotDocumentHtml.mockResolvedValue("<doc/>");
  m.snapshotRelations.mockReturnValue(["rel"]);
  m.ganttTaskDetails.mockReturnValue([]);
});

describe("useExportActions source export", () => {
  it("downloads the source and announces it", () => {
    const s = setup();
    s.api.exportSource();
    expect(m.downloadText).toHaveBeenCalledWith("A->B", "name.puml.puml", "text/plain;charset=utf-8");
    expect(s.notifySuccess).toHaveBeenCalledWith("Exported PlantUML source (plaintext)");
  });

  it("asks before exporting an encrypted or forecasting document, and respects a refusal", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const s = setup({ activeDocument: { encrypted: true, progressForecast: true, historyId: "h" } });
    s.api.exportSource();
    expect(confirm.mock.calls[0]![0]).toContain("not password protected");
    expect(confirm.mock.calls[0]![0]).toContain("progress forecast");
    expect(m.downloadText).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    s.api.exportSource();
    expect(m.downloadText).toHaveBeenCalled();
    confirm.mockRestore();
  });
});

describe("useExportActions workspace plumbing", () => {
  it("passes the workspace collaborators to useWorkspaceDocuments and exposes what it returns", () => {
    const s = setup();
    const args = m.useWorkspaceDocuments.mock.calls[0]![0];
    expect(args.defaultDiagramTheme).toBe("plain");
    expect(args.reportError).toBe(s.reportFileError);
    expect(s.api.newDocument).toBe(m.useWorkspaceDocuments.mock.results[0]!.value.newDocument);
    args.resetSelection();
    expect(s.setSelectedTaskId).toHaveBeenCalledWith(undefined);
    expect(s.setSelectedDependencyIndex).toHaveBeenCalledWith(undefined);
  });

  it("opens the format draft for the active document and tracks the export dialog", () => {
    const s = setup();
    act(() => s.api.openFormatSource());
    expect(s.api.formatDraft).toEqual({ source: "A->B", kind: "sequence", documentId: "tab1" });
    act(() => s.api.setFormatDraft(undefined));
    expect(s.api.formatDraft).toBeUndefined();
    act(() => s.api.setExportDialog("share"));
    expect(s.api.exportDialog).toBe("share");
  });

  it("reports whether the preview can be exported", () => {
    expect(setup().api.exportReady).toBe(true);
    m.canExportPreview.mockReturnValue(false);
    expect(setup().api.exportReady).toBe(false);
  });
});

describe("useExportActions image and PDF exports", () => {
  it.each([
    ["exportSvg", "SVG"],
    ["exportPng", "PNG"],
    ["exportPdf", "PDF"],
    ["copyImage", "copying it"],
    ["exportSnapshot", "a snapshot"],
  ] as const)("%s refuses with a message when no valid render exists", async (name, noun) => {
    const s = setup({ result: undefined });
    await s.api[name]();
    expect(s.setInteractionMessage).toHaveBeenCalledWith(expect.stringContaining(noun));
    const t = setup();
    m.canExportPreview.mockReturnValue(false);
    const u = setup();
    await u.api[name]();
    expect(u.setInteractionMessage).toHaveBeenCalled();
    expect(t.setInteractionMessage).not.toHaveBeenCalled();
  });

  it("downloads the decorated SVG", () => {
    setup().api.exportSvg();
    expect(m.downloadText).toHaveBeenCalledWith("deco(<svg/>)", "name.puml.svg", "image/svg+xml;charset=utf-8");
  });

  it("exports PNG and reports failures", async () => {
    const s = setup();
    await s.api.exportPng();
    expect(m.downloadSvgAsPng).toHaveBeenCalledWith("deco(<svg/>)", "name.puml");
    m.downloadSvgAsPng.mockRejectedValue(new Error("canvas"));
    await s.api.exportPng();
    expect(s.reportFileError).toHaveBeenCalledWith(expect.objectContaining({ message: "canvas" }));
  });

  it("exports PDF with a success notice, or reports the failure", async () => {
    const s = setup();
    await s.api.exportPdf();
    expect(s.notifySuccess).toHaveBeenCalledWith("Exported PDF");
    m.downloadDiagramPdf.mockRejectedValue(new Error("pdf"));
    await s.api.exportPdf();
    expect(s.reportFileError).toHaveBeenCalledTimes(1);
  });

  it("copies the image, falling back to a generic message for non-errors", async () => {
    const s = setup();
    await s.api.copyImage();
    expect(m.copyDiagramImage).toHaveBeenCalledWith("deco(<svg/>)");
    expect(s.notifySuccess).toHaveBeenCalledWith("Copied diagram image");
    m.copyDiagramImage.mockRejectedValueOnce(new Error("denied"));
    await s.api.copyImage();
    expect(s.setInteractionMessage).toHaveBeenLastCalledWith("denied");
    m.copyDiagramImage.mockRejectedValueOnce("x");
    await s.api.copyImage();
    expect(s.setInteractionMessage).toHaveBeenLastCalledWith("Could not copy the diagram image");
  });

  it("opens the snapshot dialog once a valid render exists", async () => {
    const s = setup();
    await s.api.exportSnapshot();
    expect(s.openSnapshotDialog).toHaveBeenCalled();
  });
});

describe("useExportActions copying source", () => {
  it("copies as Markdown and Confluence markup", async () => {
    const s = setup();
    await s.api.copyMarkdown();
    expect(m.copyText).toHaveBeenLastCalledWith("MD(A->B)");
    expect(s.notifySuccess).toHaveBeenLastCalledWith("Copied source as Markdown");
    await s.api.copyConfluence();
    expect(m.copyText).toHaveBeenLastCalledWith("CF(A->B)");
  });

  it("reports copy failures", async () => {
    const s = setup();
    m.copyText.mockRejectedValueOnce(new Error("blocked"));
    await s.api.copyMarkdown();
    expect(s.setInteractionMessage).toHaveBeenLastCalledWith("blocked");
    m.copyText.mockRejectedValueOnce(0);
    await s.api.copyConfluence();
    expect(s.setInteractionMessage).toHaveBeenLastCalledWith("Could not copy Confluence PlantUML markup");
  });
});

describe("useExportActions snapshot of this diagram", () => {
  it("builds and downloads an HTML snapshot", async () => {
    const s = setup();
    await s.api.exportSnapshotThisDiagram(true);
    const arg = m.buildSnapshotHtml.mock.calls[0]![0];
    expect(arg).toMatchObject({
      svg: "deco(<svg/>)",
      source: "A->B",
      documentName: "Doc",
      diagramKind: "sequence",
      includeSource: true,
    });
    expect(arg.snapshotDate).toBeInstanceOf(Date);
    expect(arg.taskDetails).toBeUndefined();
    expect(m.downloadText).toHaveBeenCalledWith("<html/>", "name.puml.snapshot.html", "text/html;charset=utf-8");
    expect(s.notifySuccess).toHaveBeenCalledWith("Exported snapshot (HTML)");
  });

  it("names the snapshot after the file when the document has no display name", async () => {
    const s = setup({
      activeDocument: { historyId: "h" },
      workspace: { source: "x", fileName: "plan.pumlu", diagramKind: "sequence" },
    });
    await s.api.exportSnapshotThisDiagram();
    expect(m.buildSnapshotHtml.mock.calls[0]![0].documentName).toBe("plan");
  });

  it("stamps the snapshot with the label of a matching saved version, or a pinned date", async () => {
    const s = setup();
    m.loadDocumentVersions.mockResolvedValue([
      { source: "other", label: "nope" },
      { source: "A->B", label: "v1" },
    ]);
    await s.api.exportSnapshotThisDiagram();
    expect(m.buildSnapshotHtml.mock.calls[0]![0].versionLabel).toBe("v1");
    m.loadDocumentVersions.mockResolvedValue([{ source: "A->B", pinned: true, createdAt: "2026-03-04T10:00:00Z" }]);
    await s.api.exportSnapshotThisDiagram();
    expect(m.buildSnapshotHtml.mock.calls[1]![0].versionLabel).toBe("Pinned 2026-03-04");
  });

  it("carries on without a version stamp when the history cannot be read", async () => {
    const s = setup();
    m.loadDocumentVersions.mockRejectedValue(new Error("idb"));
    await s.api.exportSnapshotThisDiagram();
    expect(m.buildSnapshotHtml.mock.calls[0]![0].versionLabel).toBeUndefined();
    expect(s.reportFileError).not.toHaveBeenCalled();
  });

  it("adds task details for a Gantt that has them, and skips them when analysis throws or finds none", async () => {
    const gantt = { workspace: { source: "G", fileName: "g.puml", diagramKind: "gantt" } };
    m.ganttTaskDetails.mockReturnValue([{ id: "t" }]);
    m.markSnapshotTasks.mockReturnValue("marked");
    await setup(gantt).api.exportSnapshotThisDiagram();
    expect(m.buildSnapshotHtml.mock.calls[0]![0]).toMatchObject({ svg: "marked", taskDetails: [{ id: "t" }] });
    m.ganttTaskDetails.mockReturnValue([]);
    await setup(gantt).api.exportSnapshotThisDiagram();
    expect(m.buildSnapshotHtml.mock.calls[1]![0].svg).toBe("deco(<svg/>)");
    m.ganttTaskDetails.mockImplementation(() => {
      throw new Error("bad schedule");
    });
    const s = setup(gantt);
    await s.api.exportSnapshotThisDiagram();
    expect(m.buildSnapshotHtml.mock.calls[2]![0].taskDetails).toBeUndefined();
    expect(s.reportFileError).not.toHaveBeenCalled();
  });

  it("reports a build failure", async () => {
    const s = setup();
    m.buildSnapshotHtml.mockRejectedValue(new Error("template"));
    await s.api.exportSnapshotThisDiagram();
    expect(s.reportFileError).toHaveBeenCalled();
    expect(m.downloadText).not.toHaveBeenCalled();
  });
});

describe("useExportActions snapshot of the whole document", () => {
  const shared = {
    name: "Project",
    diagrams: [
      { id: "d1", documentId: "pd" },
      { id: "d2", documentId: "other" },
    ],
  };
  const rendered = [
    { id: "d1", title: "One", kind: "sequence", source: "s1", svg: "<a/>" },
    { id: "d2", title: "Two", kind: "sequence", source: "s2", svg: "<b/>" },
    { id: "d3", title: "Three", kind: "sequence", source: "s3", error: "boom" },
  ];

  it("does nothing without a shared document", async () => {
    const s = setup();
    await s.api.exportSnapshotDocument(rendered as never);
    expect(m.buildSnapshotDocumentHtml).not.toHaveBeenCalled();
  });

  it("decorates only the active diagram and reports how many could not be rendered", async () => {
    const s = setup({ sharedDocument: shared });
    await s.api.exportSnapshotDocument(rendered as never, true);
    const arg = m.buildSnapshotDocumentHtml.mock.calls[0]![0];
    expect(arg.documentName).toBe("Project");
    expect(arg.relations).toEqual(["rel"]);
    expect(arg.includeSource).toBe(true);
    expect(arg.diagrams.map((d: { svg?: string; error?: string }) => d.svg ?? d.error)).toEqual([
      "deco(<a/>)",
      "<b/>",
      "boom",
    ]);
    expect(s.notifySuccess).toHaveBeenCalledWith("Exported snapshot (HTML); 1 diagram could not be rendered");
  });

  it("pluralises the failure count and falls back for the document name", async () => {
    const s = setup({ sharedDocument: { ...shared, name: "" } });
    await s.api.exportSnapshotDocument([
      { id: "x", title: "X", kind: "k", source: "", error: "e" },
      { id: "y", title: "Y", kind: "k", source: "", error: "e" },
    ] as never);
    expect(m.buildSnapshotDocumentHtml.mock.calls[0]![0].documentName).toBe("Doc");
    expect(s.notifySuccess).toHaveBeenCalledWith("Exported snapshot (HTML); 2 diagrams could not be rendered");
  });

  it("announces a clean export", async () => {
    const s = setup({ sharedDocument: shared });
    await s.api.exportSnapshotDocument([rendered[0]!] as never);
    expect(s.notifySuccess).toHaveBeenCalledWith("Exported snapshot (HTML)");
  });
});
