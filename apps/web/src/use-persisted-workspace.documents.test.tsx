// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePersistedWorkspace } from "./use-persisted-workspace";
import {
  loadWorkspace,
  saveSharedWorkspaceRecovery,
  saveWorkspace,
  saveWorkspaceNavigation,
  saveWorkspaceRecovery,
  type DocumentSnapshot,
} from "./workspace-storage";

vi.mock("./workspace-storage", async (importOriginal) => {
  const original = await importOriginal<typeof import("./workspace-storage")>();
  return {
    ...original,
    loadWorkspace: vi.fn(async () => original.DEFAULT_SESSION),
    saveWorkspace: vi.fn(async () => {}),
    saveWorkspaceRecovery: vi.fn(() => true),
    saveSharedWorkspaceRecovery: vi.fn(() => true),
    saveWorkspaceNavigation: vi.fn(),
    startMemoryOnlyHistory: vi.fn(),
  };
});

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

async function ready() {
  const view = renderHook(() => usePersistedWorkspace());
  await waitFor(() => expect(view.result.current[2]).toBe(true));
  return view;
}

const controls = (view: Awaited<ReturnType<typeof ready>>) => view.result.current[3];
const ids = (view: Awaited<ReturnType<typeof ready>>) => controls(view).documents.map((d) => d.id);

describe("hydration", () => {
  it("still becomes ready, with the default session, when storage cannot be read", async () => {
    vi.mocked(loadWorkspace).mockRejectedValueOnce(new Error("corrupt"));
    const view = await ready();
    expect(controls(view).documents).toHaveLength(1);
  });

  it("restores the saved session", async () => {
    const original = await vi.importActual<typeof import("./workspace-storage")>("./workspace-storage");
    const saved = {
      ...original.DEFAULT_SESSION,
      documents: [{ ...original.DEFAULT_SESSION.documents[0]!, id: "saved-doc", fileName: "saved.puml" }],
      activeDocumentId: "saved-doc",
    };
    vi.mocked(loadWorkspace).mockResolvedValueOnce(saved);
    const view = await ready();
    expect(controls(view).activeId).toBe("saved-doc");
    expect(view.result.current[0].fileName).toBe("saved.puml");
  });

  it("does not update after unmounting before the load finishes", async () => {
    let resolve!: (value: never) => void;
    vi.mocked(loadWorkspace).mockReturnValueOnce(new Promise((r) => (resolve = r)));
    const view = renderHook(() => usePersistedWorkspace());
    view.unmount();
    await act(async () =>
      resolve(
        (await vi.importActual<typeof import("./workspace-storage")>("./workspace-storage")).DEFAULT_SESSION as never,
      ),
    );
    expect(view.result.current[2]).toBe(false);
  });
});

describe("tab operations", () => {
  it("adds documents with defaults, explicit fields and optional metadata", async () => {
    const view = await ready();
    let plain = "";
    let rich = "";
    act(() => void (plain = controls(view).addDocument()));
    expect(controls(view).activeId).toBe(plain);
    const added = controls(view).documents.find((d) => d.id === plain)!;
    expect(added).toMatchObject({
      fileName: "untitled.pumlu",
      dirty: false,
      fileCopy: "new",
      cursor: { line: 1, column: 1 },
    });
    expect(added.historyId).toMatch(/^history-/);
    act(
      () =>
        void (rich = controls(view).addDocument({
          fileName: "x.puml",
          displayName: "X",
          historyId: "h-x",
          source: "src",
          dirty: true,
          zoom: 2,
          baselineVersionId: "b1",
          portableDocumentId: "pd",
          encrypted: true,
          historyMaxVersions: 5,
          resourceCapacities: { Ann: 2 },
          linkedWbsDocumentId: "wbs",
        } as Partial<DocumentSnapshot>)),
    );
    expect(controls(view).documents.find((d) => d.id === rich)).toMatchObject({
      fileName: "x.puml",
      displayName: "X",
      historyId: "h-x",
      dirty: true,
      zoom: 2,
      zoomInitialized: true,
      baselineVersionId: "b1",
      portableDocumentId: "pd",
      encrypted: true,
      historyMaxVersions: 5,
      resourceCapacities: { Ann: 2 },
      linkedWbsDocumentId: "wbs",
    });
  });

  it("closes a tab, picks a neighbour when the active one closes, and never leaves zero tabs", async () => {
    const view = await ready();
    let a = "";
    let b = "";
    act(() => void (a = controls(view).addDocument()));
    act(() => void (b = controls(view).addDocument()));
    act(() => controls(view).closeDocument("missing"));
    expect(ids(view)).toHaveLength(3);
    act(() => controls(view).closeDocument(b));
    expect(controls(view).activeId).toBe(a);
    act(() => controls(view).closeDocument(controls(view).documents[0]!.id));
    act(() => controls(view).closeDocument(a));
    expect(ids(view)).toHaveLength(1);
    expect(controls(view).activeId).toBe(ids(view)[0]);
  });

  it("closing an inactive tab keeps the active one", async () => {
    const view = await ready();
    let a = "";
    act(() => void (a = controls(view).addDocument()));
    const first = ids(view)[0]!;
    act(() => controls(view).closeDocument(first));
    expect(controls(view).activeId).toBe(a);
  });

  it("activates only existing tabs", async () => {
    const view = await ready();
    const first = ids(view)[0]!;
    act(() => void controls(view).addDocument());
    act(() => controls(view).activateDocument(first));
    expect(controls(view).activeId).toBe(first);
    act(() => controls(view).activateDocument("missing"));
    expect(controls(view).activeId).toBe(first);
  });

  it("duplicates a tab as a new dirty, renamed file next to the original without a GitHub origin", async () => {
    const view = await ready();
    const first = ids(view)[0]!;
    act(() => controls(view).updateDocumentFormat(first, { githubOrigin: { owner: "o" } as never }));
    let copyId = "";
    act(() => void (copyId = controls(view).duplicateDocument(first)));
    const docs = controls(view).documents;
    expect(docs.map((d) => d.id)).toEqual([first, copyId]);
    const copy = docs[1]!;
    expect(copy).toMatchObject({ dirty: true, fileCopy: "new" });
    expect(copy.fileName.startsWith("Copy of ")).toBe(true);
    expect(copy.githubOrigin).toBeUndefined();
    expect(copy.historyId).not.toBe(docs[0]!.historyId);
    expect(controls(view).activeId).toBe(copyId);
    act(() => void controls(view).duplicateDocument("missing"));
    expect(ids(view)).toHaveLength(2);
  });

  it("starts memory-only history for a duplicated encrypted tab", async () => {
    const { startMemoryOnlyHistory } = await import("./workspace-storage");
    const view = await ready();
    const first = ids(view)[0]!;
    act(() => controls(view).updateDocumentFormat(first, { encrypted: true }));
    act(() => void controls(view).duplicateDocument(first));
    expect(startMemoryOnlyHistory).toHaveBeenCalledWith(controls(view).documents[1]!.historyId);
  });

  it("keeps only one tab, and reorders by drag", async () => {
    const view = await ready();
    let a = "";
    let b = "";
    act(() => void (a = controls(view).addDocument()));
    act(() => void (b = controls(view).addDocument()));
    const first = ids(view)[0]!;
    act(() => controls(view).reorderDocument(first, first));
    act(() => controls(view).reorderDocument("missing", a));
    expect(ids(view)).toEqual([first, a, b]);
    act(() => controls(view).reorderDocument(b, first));
    expect(ids(view)).toEqual([b, first, a]);
    act(() => controls(view).closeOtherDocuments("missing"));
    expect(ids(view)).toHaveLength(3);
    act(() => controls(view).closeOtherDocuments(a));
    expect(ids(view)).toEqual([a]);
    expect(controls(view).activeId).toBe(a);
  });
});

describe("document edits", () => {
  it("updateDocumentSource marks changed documents dirty and leaves identical ones untouched", async () => {
    const view = await ready();
    const id = ids(view)[0]!;
    const before = controls(view).documents[0]!;
    act(() => controls(view).updateDocumentSource(id, before.source, before.diagramKind));
    expect(controls(view).documents[0]).toBe(before);
    act(() => controls(view).updateDocumentSource(id, "@startuml\nX\n@enduml", "sequence"));
    expect(controls(view).documents[0]).toMatchObject({ source: "@startuml\nX\n@enduml", dirty: true });
  });

  it("replaceDocumentFromFile resets the cursor and sets the dirty flag", async () => {
    const view = await ready();
    const id = ids(view)[0]!;
    act(() => controls(view).replaceDocumentFromFile(id, { source: "s", fileName: "f.puml", diagramKind: "class" }));
    expect(controls(view).documents[0]).toMatchObject({
      source: "s",
      fileName: "f.puml",
      dirty: false,
      cursor: { line: 1, column: 1 },
    });
    act(() =>
      controls(view).replaceDocumentFromFile(id, { source: "t", fileName: "f.puml", diagramKind: "class" }, true),
    );
    expect(controls(view).documents[0]!.dirty).toBe(true);
  });

  it("sets history and baseline ids only on the named document", async () => {
    const view = await ready();
    let other = "";
    act(() => void (other = controls(view).addDocument()));
    const first = ids(view)[0]!;
    act(() => controls(view).setDocumentHistoryId(first, "new-history"));
    act(() => controls(view).setDocumentBaselineVersionId(first, "v1"));
    expect(controls(view).getDocument(first)).toMatchObject({ historyId: "new-history", baselineVersionId: "v1" });
    expect(controls(view).getDocument(other)?.historyId).not.toBe("new-history");
    expect(controls(view).getDocument("missing")).toBeUndefined();
  });

  it("marks onboarding as done", async () => {
    const view = await ready();
    act(() => controls(view).setOnboarded());
    expect(controls(view).session.onboarded).toBe(true);
  });

  it("restoreSession replaces the whole session and normalises it", async () => {
    const view = await ready();
    act(() => controls(view).restoreSession({ documents: [], activeDocumentId: "nope" } as never));
    expect(controls(view).documents.length).toBeGreaterThan(0);
    expect(controls(view).documents.some((d) => d.id === controls(view).activeId)).toBe(true);
  });

  it("updateDocumentFormat flushes recovery immediately when asked, and only navigation when content is unchanged", async () => {
    const view = await ready();
    const id = ids(view)[0]!;
    vi.mocked(saveWorkspaceRecovery).mockClear();
    vi.mocked(saveWorkspaceNavigation).mockClear();
    act(() => controls(view).updateDocumentFormat(id, { source: "changed content" }, true));
    expect(saveWorkspaceRecovery).toHaveBeenCalledTimes(1);
    expect(vi.mocked(saveWorkspaceRecovery).mock.calls[0]![0].documents[0]!.source).toBe("changed content");
    vi.mocked(saveWorkspaceRecovery).mockClear();
    act(() => controls(view).updateDocumentFormat(id, { zoom: 3 }, true));
    expect(saveWorkspaceRecovery).not.toHaveBeenCalled();
    expect(saveWorkspaceNavigation).toHaveBeenCalled();
  });
});

describe("setWorkspace", () => {
  it("returns the same session for a no-op update and bumps the revision only when the source changes", async () => {
    const view = await ready();
    const session = controls(view).session;
    act(() => view.result.current[1]((current) => ({ ...current })));
    expect(controls(view).session).toBe(session);
    const revision = controls(view).documents[0]!.revision ?? 0;
    act(() => view.result.current[1]((current) => ({ ...current, zoom: current.zoom + 0.5 })));
    expect(controls(view).documents[0]!.revision ?? 0).toBe(revision);
    act(() => view.result.current[1]((current) => ({ ...current, source: current.source + "!" })));
    expect(controls(view).documents[0]!.revision).toBe(revision + 1);
  });

  it("accepts a plain value, carries view settings to the session, and defaults the viewMode of inactive tabs", async () => {
    const view = await ready();
    act(() => void controls(view).addDocument());
    act(() => controls(view).activateDocument(ids(view)[0]!));
    const next = {
      ...view.result.current[0],
      viewMode: "editor" as const,
      theme: "dark" as const,
      startupMode: undefined,
    };
    act(() => view.result.current[1](next as never));
    expect(controls(view).session.viewMode).toBe("editor");
    expect(controls(view).session.startupMode).toBe("restore");
    expect(controls(view).documents.every((d) => d.viewMode !== undefined)).toBe(true);
  });
});

describe("persistence timing", () => {
  it("saves the workspace after edits settle, and does not save when nothing changed", async () => {
    const view = await ready();
    await waitFor(() => expect(saveWorkspace).toHaveBeenCalled());
    vi.mocked(saveWorkspace).mockClear();
    act(() => view.result.current[1]((current) => ({ ...current, source: current.source + "?" })));
    await waitFor(() => expect(saveWorkspace).toHaveBeenCalledTimes(1));
    expect(vi.mocked(saveWorkspace).mock.calls[0]![1]).toBe(false);
  });

  it("keeps working when saving fails", async () => {
    vi.mocked(saveWorkspace).mockRejectedValue(new Error("quota"));
    const view = await ready();
    act(() => view.result.current[1]((current) => ({ ...current, source: current.source + "?" })));
    await waitFor(() => expect(saveWorkspace).toHaveBeenCalled());
    expect(view.result.current[0].source.endsWith("?")).toBe(true);
    vi.mocked(saveWorkspace).mockResolvedValue(undefined);
  });

  it("flushes the shared recovery copy and navigation on pagehide", async () => {
    await ready();
    act(() => void window.dispatchEvent(new Event("pagehide")));
    expect(saveSharedWorkspaceRecovery).toHaveBeenCalled();
    expect(saveWorkspaceNavigation).toHaveBeenCalled();
  });

  it("saves a shared copy when the page is hidden but not when it becomes visible", async () => {
    await ready();
    vi.mocked(saveWorkspace).mockClear();
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(saveWorkspace).not.toHaveBeenCalled();
    const spy = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(saveWorkspace).toHaveBeenCalledWith(expect.anything(), false, { shared: true });
    spy.mockRestore();
  });

  it("swallows a failing shared save when hidden", async () => {
    await ready();
    vi.mocked(saveWorkspace).mockRejectedValueOnce(new Error("quota"));
    const spy = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    expect(() => act(() => void document.dispatchEvent(new Event("visibilitychange")))).not.toThrow();
    spy.mockRestore();
  });
});

describe("the Kanban mark", () => {
  const tree = "@startwbs\n* Plan\n** To do\n@endwbs";
  const board = "@startwbs\n* Plan <<kanban>>\n** To do\n@endwbs";
  const edit = (view: Awaited<ReturnType<typeof ready>>, source: string) =>
    act(() => view.result.current[1]((current) => ({ ...current, source })));

  it("turns an edited WBS into a board, and back when it is removed", async () => {
    const view = await ready();
    act(() => view.result.current[1]((current) => ({ ...current, diagramKind: "wbs", source: tree })));
    edit(view, board);
    expect(view.result.current[0].diagramKind).toBe("kanban");
    edit(view, tree);
    expect(view.result.current[0].diagramKind).toBe("wbs");
  });

  it("leaves a WBS that a Gantt chart is linked to", async () => {
    const view = await ready();
    act(() => view.result.current[1]((current) => ({ ...current, diagramKind: "wbs", source: tree })));
    const wbsId = controls(view).activeId;
    act(() => {
      controls(view).addDocument({ diagramKind: "gantt", linkedWbsDocumentId: wbsId });
    });
    act(() => controls(view).activateDocument(wbsId));
    edit(view, board);
    expect(view.result.current[0].diagramKind).toBe("wbs");
  });
});
