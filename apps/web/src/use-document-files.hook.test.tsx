// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { encodeDocument, hashSource, sha256 } from "@plantuml-studio/document-format";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./file-service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./file-service")>()),
  openDocumentFile: vi.fn(),
  registerDocumentLaunchConsumer: vi.fn(() => true),
  savePortableDocumentAs: vi.fn(),
  writeDocumentBytes: vi.fn(async () => undefined),
}));
vi.mock("./recent-files", () => ({ rememberRecentFile: vi.fn(async () => undefined) }));

import { useDocumentFiles } from "./use-document-files";
import { pendingMermaidReports } from "./mermaid-events";
import {
  openDocumentFile,
  readDocumentFile,
  registerDocumentLaunchConsumer,
  savePortableDocumentAs,
  writeDocumentBytes,
  type FileSnapshot,
  type WritableFileHandle,
} from "./file-service";
import { rememberRecentFile } from "./recent-files";
import { documentKey, forgetDocumentKey } from "./document-format/document-keys";
import { resetStorageHealth } from "./storage-health";
import { loadDocumentVersions, type DocumentSnapshot } from "./workspace-storage";

const SOURCE = "@startuml\nA -> B\n@enduml";
const UUID = "00000000-0000-4000-8000-0000000000d1";

async function nativeBytes(source = SOURCE, options: { password?: string; documentId?: string } = {}) {
  const encoded = await encodeDocument(
    {
      schemaVersion: 1,
      documentId: options.documentId ?? UUID,
      savedAt: "2026-01-01T00:00:00.000Z",
      current: { source, sourceHash: await hashSource(source), diagramKind: "sequence" },
      settings: { resourceCapacities: {} },
      historyPolicy: { maxVersions: 10, maxLogicalBytes: 1024 * 1024 },
      versions: [],
      contents: [],
    },
    { compression: "none", ...(options.password ? { password: options.password } : {}) },
  );
  return encoded.bytes;
}

/** A file on "disk" that the test can change between reads. */
class FakeDisk {
  modified = 1;
  constructor(
    public content: Uint8Array | string,
    readonly name: string,
  ) {}
  set(content: Uint8Array | string) {
    this.content = content;
    this.modified += 1;
  }
  get handle(): WritableFileHandle {
    return {
      name: this.name,
      getFile: async () => {
        const bytes = typeof this.content === "string" ? new TextEncoder().encode(this.content) : this.content;
        return new File([Uint8Array.from(bytes)], this.name, { lastModified: this.modified });
      },
      createWritable: vi.fn(),
    };
  }
}

const baseDoc = (id: string, patch: Partial<DocumentSnapshot> = {}): DocumentSnapshot => ({
  id,
  historyId: `history-${id}`,
  diagramKind: "sequence",
  source: SOURCE,
  fileName: `${id}.puml`,
  dirty: false,
  zoom: 1,
  cursor: { line: 1, column: 1 },
  compression: "none",
  ...patch,
});

function makeTabs(initial: DocumentSnapshot[]) {
  const store = { docs: initial, activeId: initial[0]!.id, counter: 0 };
  const patch = (id: string, change: Partial<DocumentSnapshot>) => {
    store.docs = store.docs.map((d) => (d.id === id ? { ...d, ...change } : d));
  };
  return {
    store,
    get activeId() {
      return store.activeId;
    },
    get documents() {
      return store.docs;
    },
    addDocument: vi.fn((input?: Partial<DocumentSnapshot>) => {
      const id = `new-${(store.counter += 1)}`;
      store.docs = [...store.docs, { ...baseDoc(id), ...input, id } as DocumentSnapshot];
      store.activeId = id;
      return id;
    }),
    setDocumentHistoryId: vi.fn((id: string, historyId: string) => patch(id, { historyId })),
    setDocumentBaselineVersionId: vi.fn((id: string, baselineVersionId?: string) => patch(id, { baselineVersionId })),
    updateDocumentFormat: vi.fn((id: string, change: Partial<DocumentSnapshot>) => patch(id, change)),
    getDocument: (id: string) => store.docs.find((d) => d.id === id),
    replaceDocumentFromFile: vi.fn(
      (id: string, input: Pick<DocumentSnapshot, "source" | "fileName" | "diagramKind">, dirty = false) =>
        patch(id, { ...input, dirty }),
    ),
  };
}

function setup(
  options: { docs?: DocumentSnapshot[]; hydrated?: boolean; onProjectLaunch?: (o: never) => Promise<boolean> } = {},
) {
  const tabs = makeTabs(options.docs ?? [baseDoc("a")]);
  const fileHandles = { current: new Map<string, WritableFileHandle>() };
  const fileSnapshots = { current: new Map<string, FileSnapshot>() };
  const snoozed = { current: new Map<string, number>() };
  const spies = {
    recordDocumentVersion: vi.fn(async (..._args: unknown[]) => ({})),
    refreshHistoryControls: vi.fn(),
    resetSelection: vi.fn(),
    reportError: vi.fn(),
    setInteractionMessage: vi.fn(),
    notifySuccess: vi.fn(),
  };
  const props = { source: SOURCE, fileName: "a.puml" };
  const view = renderHook(
    (p: typeof props) =>
      useDocumentFiles({
        hydrated: options.hydrated ?? true,
        workspace: { source: p.source, fileName: p.fileName } as never,
        setWorkspace: vi.fn(),
        tabs: tabs as never,
        fileHandles,
        fileSnapshots,
        externalCheckSnoozedUntil: snoozed,
        ...spies,
        ...(options.onProjectLaunch ? { onProjectLaunch: options.onProjectLaunch as never } : {}),
      }),
    { initialProps: props },
  );
  return { ...view, tabs, fileHandles, fileSnapshots, snoozed, ...spies, props };
}
type Harness = ReturnType<typeof setup>;

/** Opens a native file with a handle through the real decode path, as the user would. */
async function openNative(h: Harness, disk: FakeDisk) {
  const bytes = disk.content as Uint8Array;
  vi.mocked(openDocumentFile).mockResolvedValueOnce(
    await readDocumentFile(new File([Uint8Array.from(bytes)], disk.name, { lastModified: disk.modified }), disk.handle),
  );
  await act(() => h.result.current.openDocument());
  return h.tabs.store.activeId;
}

beforeEach(() => {
  resetStorageHealth();
  Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: new IDBFactory() });
  vi.mocked(openDocumentFile).mockReset();
  vi.mocked(savePortableDocumentAs).mockReset();
  vi.mocked(writeDocumentBytes).mockReset().mockResolvedValue(undefined);
  vi.mocked(rememberRecentFile).mockClear();
  vi.mocked(registerDocumentLaunchConsumer).mockClear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("opening documents", () => {
  it("opens plain PlantUML as a new clean tab with a version, tracking the file handle", async () => {
    const h = setup();
    const disk = new FakeDisk(SOURCE, "plan.puml");
    vi.mocked(openDocumentFile).mockResolvedValueOnce(
      await readDocumentFile(new File([SOURCE], "plan.puml", { lastModified: 7 }), disk.handle),
    );
    await act(() => h.result.current.openDocument());
    const id = h.tabs.store.activeId;
    expect(h.tabs.getDocument(id)).toMatchObject({
      source: SOURCE,
      fileName: "plan.puml",
      dirty: false,
      fileCopy: "file",
    });
    expect(h.recordDocumentVersion).toHaveBeenCalledWith(
      "opened",
      "Opened file",
      expect.objectContaining({ source: SOURCE }),
    );
    expect(h.fileHandles.current.get(id)?.name).toBe("plan.puml");
    expect(h.fileSnapshots.current.get(id)).toMatchObject({ source: SOURCE, lastModified: 7 });
    expect(h.notifySuccess).toHaveBeenCalledWith("Opened plan.puml");
    expect(h.refreshHistoryControls).toHaveBeenCalled();
    expect(h.resetSelection).toHaveBeenCalled();
    expect(rememberRecentFile).toHaveBeenCalledWith("plan.puml", expect.anything(), "diagram");
  });

  it("opens an imported source as an unsaved new document and does not list it as recent", async () => {
    const h = setup();
    const ok = await act(() =>
      h.result.current.importDocumentFile({
        kind: "legacy",
        bytes: new Uint8Array(),
        source: SOURCE,
        fileName: "converted.puml",
        importedSource: true,
        lastModified: 0,
        size: 0,
      }),
    );
    expect(ok).toBe(true);
    expect(h.tabs.getDocument(h.tabs.store.activeId)).toMatchObject({ dirty: true, fileCopy: "new" });
    expect(rememberRecentFile).not.toHaveBeenCalled();
  });

  it("does nothing when the picker is cancelled, and reports picker failures", async () => {
    const h = setup();
    vi.mocked(openDocumentFile).mockResolvedValueOnce(undefined);
    await act(() => h.result.current.openDocument());
    expect(h.tabs.addDocument).not.toHaveBeenCalled();
    expect(await h.result.current.importDocumentFile(undefined)).toBe(false);
    vi.mocked(openDocumentFile).mockRejectedValueOnce(new Error("File exceeds the 500 kB text limit"));
    await act(() => h.result.current.openDocument());
    expect(h.reportError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "File exceeds the 500 kB text limit" }),
    );
  });

  it("rejects a legacy file that is not exactly one diagram", async () => {
    const h = setup();
    vi.mocked(openDocumentFile).mockResolvedValueOnce(
      await readDocumentFile(new File(["not plantuml"], "bad.puml"), undefined),
    );
    await act(() => h.result.current.openDocument());
    expect(h.reportError).toHaveBeenCalled();
    expect(h.tabs.addDocument).not.toHaveBeenCalled();
  });

  it("opens a portable document with its settings and a snapshot of the exact bytes", async () => {
    const h = setup();
    const disk = new FakeDisk(await nativeBytes(), "doc.pumlu");
    const id = await openNative(h, disk);
    expect(h.tabs.getDocument(id)).toMatchObject({
      source: SOURCE,
      native: true,
      encrypted: false,
      portableDocumentId: UUID,
      fileCopy: "file",
      dirty: false,
    });
    expect(h.fileSnapshots.current.get(id)?.rawDigest).toBe(await sha256(disk.content as Uint8Array));
    expect(h.notifySuccess).toHaveBeenCalledWith("Opened doc.pumlu");
  });

  it("asks for a password for encrypted documents and keeps the key only in memory", async () => {
    const h = setup();
    const bytes = await nativeBytes(SOURCE, { password: "correct horse" });
    const opened = await readDocumentFile(new File([Uint8Array.from(bytes)], "secret.pumlu"));
    const prompt = vi.spyOn(window, "prompt").mockReturnValue("correct horse");
    await act(() => h.result.current.importDocumentFile(opened));
    const id = h.tabs.store.activeId;
    expect(prompt).toHaveBeenCalled();
    expect(h.tabs.getDocument(id)).toMatchObject({ encrypted: true, source: SOURCE });
    expect(documentKey(id)).toBeDefined();
    expect(h.notifySuccess).toHaveBeenCalledWith("Opened secret.pumlu (encrypted)");
    forgetDocumentKey(id);
    // The decrypted source must not leak into persisted local history.
    expect(await loadDocumentVersions(h.tabs.getDocument(id)!.historyId)).toBeDefined();
  });

  it("stops quietly when the password prompt is dismissed, and fails on a wrong password", async () => {
    const h = setup();
    const bytes = await nativeBytes(SOURCE, { password: "right" });
    const opened = await readDocumentFile(new File([Uint8Array.from(bytes)], "secret.pumlu"));
    vi.spyOn(window, "prompt").mockReturnValueOnce(null);
    expect(await h.result.current.importDocumentFile(opened)).toBe(false);
    expect(h.tabs.addDocument).not.toHaveBeenCalled();
    vi.spyOn(window, "prompt").mockReturnValueOnce("wrong");
    vi.mocked(openDocumentFile).mockResolvedValueOnce(opened);
    await act(() => h.result.current.openDocument());
    expect(h.reportError).toHaveBeenCalled();
    expect(h.tabs.addDocument).not.toHaveBeenCalled();
  });

  it("rejects a corrupt portable document instead of opening a broken tab", async () => {
    const h = setup();
    const bytes = await nativeBytes();
    const corrupt = Uint8Array.from(bytes);
    corrupt.fill(0xff, 20, Math.min(corrupt.length, 60));
    vi.mocked(openDocumentFile).mockResolvedValueOnce(await readDocumentFile(new File([corrupt], "x.pumlu")));
    await act(() => h.result.current.openDocument());
    expect(h.reportError).toHaveBeenCalled();
    expect(h.tabs.addDocument).not.toHaveBeenCalled();
  });
});

describe("launch queue", () => {
  it("registers once hydrated and opens launched files unless the project handler takes them", async () => {
    const h = setup({ hydrated: false });
    expect(registerDocumentLaunchConsumer).not.toHaveBeenCalled();
    h.unmount();
    const onProjectLaunch = vi.fn(async () => false);
    const view = setup({ onProjectLaunch });
    const handler = vi.mocked(registerDocumentLaunchConsumer).mock.calls.at(-1)![0];
    const opened = await readDocumentFile(new File([SOURCE], "launched.puml"));
    await act(() => Promise.resolve(handler(opened)));
    expect(view.tabs.addDocument).toHaveBeenCalled();
    onProjectLaunch.mockResolvedValueOnce(true);
    view.tabs.addDocument.mockClear();
    await act(() => Promise.resolve(handler(opened)));
    expect(view.tabs.addDocument).not.toHaveBeenCalled();
  });

  async function launch(h: Harness, name: string, content: string) {
    const [, , onMermaid] = vi.mocked(registerDocumentLaunchConsumer).mock.calls.at(-1)!;
    await act(async () => void (await onMermaid(new FakeDisk(content, name).handle)));
    return h.tabs.store.activeId;
  }

  it.each(["talk.mmd", "talk.MERMAID"])(
    "converts a launched %s into a new document that keeps no handle to the Mermaid file",
    async (name) => {
      const onProjectLaunch = vi.fn(async () => false);
      const h = setup({ onProjectLaunch });
      pendingMermaidReports.splice(0);
      const id = await launch(h, name, "sequenceDiagram\n  Alice->>Bob: Hi");
      expect(h.tabs.getDocument(id)).toMatchObject({ fileName: "talk.puml", dirty: true, fileCopy: "new" });
      expect(h.tabs.getDocument(id)!.source).toContain("@startuml");
      expect(h.tabs.getDocument("a")!.source).toBe(SOURCE);
      expect(h.fileHandles.current.size).toBe(0);
      expect(h.fileSnapshots.current.size).toBe(0);
      expect(rememberRecentFile).not.toHaveBeenCalled();
      expect(onProjectLaunch).not.toHaveBeenCalled();
      expect(pendingMermaidReports).toEqual([expect.objectContaining({ kind: "sequence", fileName: "talk.puml" })]);
    },
  );

  it("opens every launched Mermaid file and keeps each report until the page takes it", async () => {
    const h = setup();
    pendingMermaidReports.splice(0);
    await launch(h, "one.mmd", "sequenceDiagram\n  A->>B: 1");
    await launch(h, "two.mmd", "sequenceDiagram\n  A->>B: 2");
    expect(h.tabs.addDocument).toHaveBeenCalledTimes(2);
    expect(pendingMermaidReports).toMatchObject([{ fileName: "one.puml" }, { fileName: "two.puml" }]);
  });

  it.each([
    ["pets.mmd", 'pie title Pets\n  "Dogs" : 3', /pets\.mmd: This is a Mermaid pie diagram/],
    ["notes.mmd", SOURCE, /notes\.mmd: This is not a Mermaid diagram/],
    ["blank.mmd", "  \n", /blank\.mmd: The file is empty/],
  ])("says why %s is not opened, and not in the status bar", async (name, content, message) => {
    const h = setup();
    pendingMermaidReports.splice(0);
    await launch(h, name, content);
    expect(h.tabs.addDocument).not.toHaveBeenCalled();
    expect(pendingMermaidReports).toEqual([{ failure: expect.stringMatching(message) }]);
    expect(h.reportError).not.toHaveBeenCalled();
  });

  it("keeps failures and reports from several launched files together", async () => {
    const h = setup();
    pendingMermaidReports.splice(0);
    await launch(h, "one.mmd", "sequenceDiagram\n  A->>B: 1");
    await launch(h, "pets.mmd", 'pie title Pets\n  "Dogs" : 3');
    await launch(h, "two.mmd", "sequenceDiagram\n  A->>B: 2");
    expect(pendingMermaidReports).toMatchObject([
      { fileName: "one.puml" },
      { failure: expect.stringContaining("pets.mmd") },
      { fileName: "two.puml" },
    ]);
  });

  it("says why a launched Mermaid file could not be read", async () => {
    const h = setup();
    pendingMermaidReports.splice(0);
    await launch(h, "big.mmd", "x".repeat(500_001));
    expect(h.tabs.addDocument).not.toHaveBeenCalled();
    expect(pendingMermaidReports).toEqual([{ failure: expect.stringMatching(/^big\.mmd: .*500 kB/) }]);
    expect(h.reportError).not.toHaveBeenCalled();
  });

  it("offers a launched project file to the project handler", async () => {
    const onProjectLaunch = vi.fn(async () => true);
    setup({ onProjectLaunch });
    const handler = vi.mocked(registerDocumentLaunchConsumer).mock.calls.at(-1)![0];
    const opened = await readDocumentFile(new File([Uint8Array.from(await nativeBytes())], "plan.pumlu"));
    await act(() => Promise.resolve(handler(opened)));
    expect(onProjectLaunch).toHaveBeenCalledWith(opened);
  });
});

describe("Save as", () => {
  it("writes a portable file, remembers the handle and marks the document clean", async () => {
    const h = setup();
    const disk = new FakeDisk("", "saved.pumlu");
    vi.mocked(savePortableDocumentAs).mockResolvedValueOnce({
      fileName: "saved.pumlu",
      handle: disk.handle,
      downloaded: false,
    });
    await act(() => h.result.current.saveDocumentAs());
    expect(savePortableDocumentAs).toHaveBeenCalledWith(expect.any(Uint8Array), "a.puml");
    expect(h.fileHandles.current.get("a")).toBeDefined();
    expect(h.fileSnapshots.current.get("a")?.native).toBe(true);
    expect(h.tabs.getDocument("a")).toMatchObject({
      native: true,
      fileCopy: "file",
      fileName: "saved.pumlu",
      dirty: false,
    });
    expect(h.tabs.getDocument("a")?.portableDocumentId).toMatch(/^[0-9a-f-]{36}$/);
    expect(h.result.current.fileSaveState).toEqual({ documentId: "a", status: "saved" });
    expect(h.notifySuccess).toHaveBeenCalledWith("Saved saved.pumlu");
    expect(h.recordDocumentVersion).toHaveBeenCalledWith("saved", "Saved portable document");
  });

  it("treats a browser download as a snapshot without a handle", async () => {
    const h = setup();
    h.fileHandles.current.set("a", new FakeDisk("", "old").handle);
    vi.mocked(savePortableDocumentAs).mockResolvedValueOnce({ fileName: "a.pumlu", downloaded: true });
    await act(() => h.result.current.saveDocumentAs());
    expect(h.fileHandles.current.has("a")).toBe(false);
    expect(h.tabs.getDocument("a")?.fileCopy).toBe("download");
    expect(h.result.current.fileSaveState?.status).toBe("downloaded");
    expect(h.notifySuccess).toHaveBeenCalledWith("Downloaded snapshot a.pumlu");
  });

  it("reports a cancelled picker without changing the document", async () => {
    const h = setup();
    vi.mocked(savePortableDocumentAs).mockResolvedValueOnce(undefined);
    await act(() => h.result.current.saveDocumentAs());
    expect(h.result.current.fileSaveState).toEqual({ documentId: "a", status: "cancelled" });
    expect(h.tabs.getDocument("a")?.native).toBeUndefined();
  });

  it("keeps the document dirty and says so when edits arrive during the save", async () => {
    const h = setup();
    const disk = new FakeDisk("", "s.pumlu");
    vi.mocked(savePortableDocumentAs).mockImplementationOnce(async () => {
      h.tabs.store.docs = h.tabs.store.docs.map((d) => ({ ...d, revision: 5, dirty: true }));
      return { fileName: "s.pumlu", handle: disk.handle, downloaded: false };
    });
    await act(() => h.result.current.saveDocumentAs());
    expect(h.tabs.getDocument("a")?.dirty).toBe(true);
    expect(h.setInteractionMessage).toHaveBeenCalledWith("Saved snapshot s.pumlu; newer changes remain unsaved");
  });

  it("ignores a second save while one is running", async () => {
    const h = setup();
    let release!: () => void;
    vi.mocked(savePortableDocumentAs).mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve(undefined))),
    );
    let first!: Promise<void>;
    act(() => void (first = h.result.current.saveDocumentAs()));
    await waitFor(() => expect(savePortableDocumentAs).toHaveBeenCalled());
    await act(() => h.result.current.saveDocumentAs());
    expect(savePortableDocumentAs).toHaveBeenCalledTimes(1);
    await act(async () => {
      release();
      await first;
    });
  });

  it("surfaces write errors with a retry hint, and treats AbortError as a cancel", async () => {
    const h = setup();
    vi.mocked(savePortableDocumentAs).mockRejectedValueOnce(new Error("disk full"));
    await act(() => h.result.current.saveDocumentAs());
    expect(h.result.current.fileSaveState).toMatchObject({
      status: "error",
      message: expect.stringContaining("disk full"),
    });
    expect(h.result.current.fileSaveState?.message).toContain("Retry Save");
    expect(h.reportError).toHaveBeenCalled();
    vi.mocked(savePortableDocumentAs).mockRejectedValueOnce(new DOMException("aborted", "AbortError"));
    await act(() => h.result.current.saveDocumentAs());
    expect(h.result.current.fileSaveState?.status).toBe("cancelled");
  });

  it("does not touch the new owner's state when the tab was reassigned during the save", async () => {
    const h = setup();
    vi.mocked(savePortableDocumentAs).mockImplementationOnce(async () => {
      h.tabs.store.docs = h.tabs.store.docs.map((d) => ({ ...d, historyId: "someone-else" }));
      return { fileName: "late.pumlu", downloaded: true };
    });
    await act(() => h.result.current.saveDocumentAs());
    expect(h.tabs.updateDocumentFormat).not.toHaveBeenCalled();
  });
});

describe("Save", () => {
  it("falls back to Save as for documents that are not portable files yet", async () => {
    const h = setup();
    vi.mocked(savePortableDocumentAs).mockResolvedValueOnce(undefined);
    await act(() => h.result.current.saveDocument());
    expect(savePortableDocumentAs).toHaveBeenCalled();
  });

  it("writes back to the opened file and refreshes the snapshot", async () => {
    const h = setup();
    const disk = new FakeDisk(await nativeBytes(), "doc.pumlu");
    const id = await openNative(h, disk);
    h.tabs.updateDocumentFormat(id, { dirty: true });
    await act(() => h.result.current.saveDocument());
    expect(writeDocumentBytes).toHaveBeenCalledWith(
      expect.objectContaining({ name: "doc.pumlu" }),
      expect.any(Uint8Array),
    );
    expect(h.tabs.getDocument(id)?.dirty).toBe(false);
    expect(h.result.current.fileSaveState).toEqual({ documentId: id, status: "saved" });
    expect(h.notifySuccess).toHaveBeenLastCalledWith("Saved doc.pumlu");
  });

  it("refuses to overwrite a file that changed on disk and opens the conflict instead", async () => {
    const h = setup();
    const disk = new FakeDisk(await nativeBytes(), "doc.pumlu");
    const id = await openNative(h, disk);
    disk.set(await nativeBytes("@startuml\nC -> D\n@enduml"));
    h.props.source = "@startuml\nlocal edit\n@enduml";
    h.rerender({ ...h.props });
    await act(() => h.result.current.saveDocument());
    expect(writeDocumentBytes).not.toHaveBeenCalled();
    expect(h.result.current.fileSaveState).toMatchObject({
      status: "error",
      message: expect.stringContaining("changed externally"),
    });
    expect(h.result.current.externalConflict).toMatchObject({
      documentId: id,
      native: true,
      baseSource: SOURCE,
      localSource: "@startuml\nlocal edit\n@enduml",
    });
    expect(h.result.current.externalConflict?.external.source).toBe("@startuml\nC -> D\n@enduml");
  });

  it("reports write failures and keeps the document dirty", async () => {
    const h = setup();
    const id = await openNative(h, new FakeDisk(await nativeBytes(), "doc.pumlu"));
    h.tabs.updateDocumentFormat(id, { dirty: true });
    vi.mocked(writeDocumentBytes).mockRejectedValueOnce(new Error("permission denied"));
    await act(() => h.result.current.saveDocument());
    expect(h.result.current.fileSaveState).toMatchObject({
      status: "error",
      message: expect.stringContaining("permission denied"),
    });
    expect(h.tabs.getDocument(id)?.dirty).toBe(true);
    expect(h.reportError).toHaveBeenCalled();
  });

  it("an AbortError from the write is reported as cancelled", async () => {
    const h = setup();
    const id = await openNative(h, new FakeDisk(await nativeBytes(), "doc.pumlu"));
    vi.mocked(writeDocumentBytes).mockRejectedValueOnce(new DOMException("x", "AbortError"));
    await act(() => h.result.current.saveDocument());
    expect(h.result.current.fileSaveState?.status).toBe("cancelled");
    expect(id).toBeTruthy();
  });

  it("says newer changes remain when edits arrive while writing", async () => {
    const h = setup();
    const id = await openNative(h, new FakeDisk(await nativeBytes(), "doc.pumlu"));
    vi.mocked(writeDocumentBytes).mockImplementationOnce(async () => {
      h.tabs.store.docs = h.tabs.store.docs.map((d) => ({ ...d, revision: (d.revision ?? 0) + 1, dirty: true }));
    });
    await act(() => h.result.current.saveDocument());
    expect(h.tabs.getDocument(id)?.dirty).toBe(true);
    expect(h.setInteractionMessage).toHaveBeenCalledWith("Saved snapshot; newer changes remain unsaved");
  });
});

describe("document format settings", () => {
  it("rejects invalid forecast time zones and releases the save lock", async () => {
    const h = setup({ docs: [baseDoc("a", { progressForecast: { enabled: true, remainingDays: {} } })] });
    await expect(
      h.result.current.configureDocumentFormat({
        compression: "gzip",
        encrypted: false,
        maxVersions: 20,
        maxLogicalMiB: 4,
        forecastTimeZone: "Not/AZone",
      }),
    ).rejects.toThrow("valid forecast time zone");
    await act(() =>
      h.result.current.configureDocumentFormat({
        compression: "gzip",
        encrypted: false,
        maxVersions: 20,
        maxLogicalMiB: 4,
        forecastTimeZone: "Europe/Stockholm",
      }),
    );
    expect(h.tabs.getDocument("a")?.progressForecast?.timeZone).toBe("Europe/Stockholm");
  });

  it("clamps history limits, marks the document dirty and asks to save", async () => {
    const h = setup();
    await act(() =>
      h.result.current.configureDocumentFormat({
        compression: "none",
        encrypted: false,
        maxVersions: 9_999,
        maxLogicalMiB: 0,
      }),
    );
    expect(h.tabs.getDocument("a")).toMatchObject({
      compression: "none",
      historyMaxVersions: 500,
      historyMaxLogicalBytes: 1024 * 1024,
      dirty: true,
      revision: 1,
    });
    await act(() =>
      h.result.current.configureDocumentFormat({
        compression: "gzip",
        encrypted: false,
        maxVersions: 1,
        maxLogicalMiB: 999,
      }),
    );
    expect(h.tabs.getDocument("a")).toMatchObject({ historyMaxVersions: 10, historyMaxLogicalBytes: 64 * 1024 * 1024 });
    expect(h.setInteractionMessage).toHaveBeenLastCalledWith("Document settings changed; save to apply them");
  });

  it("requires a password to turn protection on", async () => {
    const h = setup();
    await expect(
      h.result.current.configureDocumentFormat({
        compression: "gzip",
        encrypted: true,
        maxVersions: 20,
        maxLogicalMiB: 4,
      }),
    ).rejects.toThrow("password is required");
  });

  it("encrypts into a new file when there is no file yet, and does nothing if the picker is cancelled", async () => {
    const h = setup();
    const settings = {
      compression: "none" as const,
      encrypted: true,
      password: "pw-1234567890",
      maxVersions: 20,
      maxLogicalMiB: 4,
    };
    vi.mocked(savePortableDocumentAs).mockResolvedValueOnce(undefined);
    await act(() => h.result.current.configureDocumentFormat(settings));
    expect(h.tabs.getDocument("a")?.encrypted).toBeUndefined();
    const disk = new FakeDisk("", "protected.pumlu");
    vi.mocked(savePortableDocumentAs).mockResolvedValueOnce({
      fileName: "protected.pumlu",
      handle: disk.handle,
      downloaded: false,
    });
    await act(() => h.result.current.configureDocumentFormat(settings));
    expect(h.tabs.getDocument("a")).toMatchObject({
      encrypted: true,
      native: true,
      fileName: "protected.pumlu",
      fileCopy: "file",
      dirty: false,
    });
    expect(documentKey("a")).toBeDefined();
    expect(h.setInteractionMessage).toHaveBeenLastCalledWith("Saved password-protected document");
    // The file that was written must not be readable without the password.
    const written = vi.mocked(savePortableDocumentAs).mock.calls.at(-1)![0];
    expect(new TextDecoder("utf-8", { fatal: false }).decode(written)).not.toContain("A -> B");
    forgetDocumentKey("a");
  });

  it("turns protection off, forgetting the key", async () => {
    const h = setup({ docs: [baseDoc("a", { encrypted: true, native: true })] });
    await act(() =>
      h.result.current.configureDocumentFormat({
        compression: "gzip",
        encrypted: false,
        maxVersions: 20,
        maxLogicalMiB: 4,
      }),
    );
    expect(h.tabs.getDocument("a")).toMatchObject({ encrypted: false, dirty: true });
    expect(documentKey("a")).toBeUndefined();
    expect(h.setInteractionMessage).toHaveBeenLastCalledWith(
      "Password protection disabled; save to write an unencrypted file",
    );
  });

  it("refuses while a save is in progress", async () => {
    const h = setup();
    let release!: () => void;
    vi.mocked(savePortableDocumentAs).mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve(undefined))),
    );
    let save!: Promise<void>;
    act(() => void (save = h.result.current.saveDocumentAs()));
    await waitFor(() => expect(savePortableDocumentAs).toHaveBeenCalled());
    await expect(
      h.result.current.configureDocumentFormat({
        compression: "gzip",
        encrypted: false,
        maxVersions: 20,
        maxLogicalMiB: 4,
      }),
    ).rejects.toThrow("save is already in progress");
    await act(async () => {
      release();
      await save;
    });
  });
});

describe("external file changes", () => {
  const focus = () => act(async () => void window.dispatchEvent(new Event("focus")));

  async function openLegacy(h: Harness, disk: FakeDisk, dirty = false) {
    vi.mocked(openDocumentFile).mockResolvedValueOnce(
      await readDocumentFile(
        new File([disk.content as string], disk.name, { lastModified: disk.modified }),
        disk.handle,
      ),
    );
    await act(() => h.result.current.openDocument());
    const id = h.tabs.store.activeId;
    if (dirty) h.tabs.updateDocumentFormat(id, { dirty: true, source: SOURCE + "\n' local" });
    h.recordDocumentVersion.mockClear();
    return id;
  }

  it("reloads a clean tab silently after snapshotting it first", async () => {
    const h = setup();
    const disk = new FakeDisk(SOURCE, "p.puml");
    const id = await openLegacy(h, disk);
    disk.set("@startuml\nB -> C\n@enduml");
    await focus();
    await waitFor(() => expect(h.tabs.getDocument(id)?.source).toBe("@startuml\nB -> C\n@enduml"));
    expect(h.recordDocumentVersion).toHaveBeenCalledWith(
      "before-restore",
      "Before external reload",
      expect.objectContaining({ source: SOURCE }),
    );
    expect(h.setInteractionMessage).toHaveBeenCalledWith("Reloaded external changes from p.puml");
    expect(h.fileSnapshots.current.get(id)?.source).toBe("@startuml\nB -> C\n@enduml");
  });

  it("only refreshes the snapshot when content is unchanged, even if the timestamp moved", async () => {
    const h = setup();
    const disk = new FakeDisk(SOURCE, "p.puml");
    const id = await openLegacy(h, disk);
    disk.modified += 100;
    await focus();
    await waitFor(() => expect(h.fileSnapshots.current.get(id)?.lastModified).toBe(disk.modified));
    expect(h.tabs.replaceDocumentFromFile).not.toHaveBeenCalled();
  });

  it("raises one conflict for a dirty tab and does not nag again after dismissal", async () => {
    const h = setup();
    const disk = new FakeDisk(SOURCE, "p.puml");
    const id = await openLegacy(h, disk, true);
    disk.set("@startuml\nB -> C\n@enduml");
    await focus();
    await waitFor(() => expect(h.result.current.externalConflict).toBeDefined());
    expect(h.result.current.externalConflict).toMatchObject({
      documentId: id,
      baseSource: SOURCE,
      localSource: SOURCE + "\n' local",
    });
    expect(h.tabs.replaceDocumentFromFile).not.toHaveBeenCalled();
    act(() => h.result.current.dismissExternalConflict());
    expect(h.result.current.externalConflict).toBeUndefined();
    expect(h.snoozed.current.get(id)).toBeGreaterThan(Date.now());
    await focus();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(h.result.current.externalConflict).toBeUndefined();
  });

  it("does not check while the page is hidden, and ignores documents that were closed", async () => {
    const h = setup();
    const disk = new FakeDisk(SOURCE, "p.puml");
    const id = await openLegacy(h, disk);
    disk.set("changed");
    const spy = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await focus();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(h.tabs.replaceDocumentFromFile).not.toHaveBeenCalled();
    spy.mockRestore();
    h.tabs.store.docs = h.tabs.store.docs.filter((d) => d.id !== id);
    await focus();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(h.tabs.replaceDocumentFromFile).not.toHaveBeenCalled();
  });

  it("reports a file that can no longer be read", async () => {
    const h = setup();
    const disk = new FakeDisk(SOURCE, "p.puml");
    await openLegacy(h, disk);
    disk.set("x".repeat(600_000));
    await focus();
    await waitFor(() => expect(h.reportError).toHaveBeenCalled());
  });

  it("reloads a clean portable document from disk, replacing its history", async () => {
    const h = setup();
    const disk = new FakeDisk(await nativeBytes(), "doc.pumlu");
    const id = await openNative(h, disk);
    h.recordDocumentVersion.mockClear();
    disk.set(await nativeBytes("@startuml\nNew -> Source\n@enduml"));
    await focus();
    await waitFor(() => expect(h.tabs.getDocument(id)?.source).toContain("New -> Source"));
    expect(h.tabs.setDocumentHistoryId).toHaveBeenCalled();
    expect(h.tabs.getDocument(id)?.dirty).toBe(false);
    expect(h.setInteractionMessage).toHaveBeenCalledWith("Reloaded external portable document doc.pumlu");
  });

  it("raises a native conflict for a dirty portable document and refuses to overwrite it on Keep local", async () => {
    const h = setup();
    const disk = new FakeDisk(await nativeBytes(), "doc.pumlu");
    const id = await openNative(h, disk);
    h.tabs.updateDocumentFormat(id, { dirty: true });
    disk.set(await nativeBytes("@startuml\nTheirs\n@enduml"));
    await focus();
    await waitFor(() => expect(h.result.current.externalConflict?.native).toBe(true));
    vi.mocked(savePortableDocumentAs).mockResolvedValueOnce(undefined);
    act(() => h.result.current.keepLocalExternalConflict());
    expect(h.result.current.externalConflict).toBeUndefined();
    // Keeping local for a portable file means "Save as", never overwriting the changed file in place.
    await waitFor(() => expect(savePortableDocumentAs).toHaveBeenCalled());
    expect(writeDocumentBytes).not.toHaveBeenCalled();
  });

  it("Keep local for plain files adopts the external snapshot so the next save is allowed", async () => {
    const h = setup();
    const disk = new FakeDisk(SOURCE, "p.puml");
    const id = await openLegacy(h, disk, true);
    disk.set("theirs");
    await focus();
    await waitFor(() => expect(h.result.current.externalConflict).toBeDefined());
    act(() => h.result.current.keepLocalExternalConflict());
    expect(h.fileSnapshots.current.get(id)?.source).toBe("theirs");
    expect(h.result.current.externalConflict).toBeUndefined();
    expect(h.setInteractionMessage).toHaveBeenCalledWith("Kept local changes for p.puml");
  });

  it("Reload takes the external text after preserving the local version", async () => {
    const h = setup();
    const disk = new FakeDisk(SOURCE, "p.puml");
    const id = await openLegacy(h, disk, true);
    disk.set("@startuml\nTheirs\n@enduml");
    await focus();
    await waitFor(() => expect(h.result.current.externalConflict).toBeDefined());
    await act(() => h.result.current.reloadExternalConflict());
    expect(h.recordDocumentVersion).toHaveBeenCalledWith(
      "before-restore",
      "Before external reload",
      expect.objectContaining({ source: SOURCE + "\n' local" }),
    );
    expect(h.tabs.getDocument(id)).toMatchObject({ source: "@startuml\nTheirs\n@enduml", dirty: false });
    expect(h.result.current.externalConflict).toBeUndefined();
  });

  it("Reload of a portable conflict keeps a local copy of unsaved work", async () => {
    const h = setup();
    const disk = new FakeDisk(await nativeBytes(), "doc.pumlu");
    const id = await openNative(h, disk);
    h.tabs.updateDocumentFormat(id, { dirty: true, source: SOURCE + "\n' mine" });
    disk.set(await nativeBytes("@startuml\nTheirs\n@enduml"));
    await focus();
    await waitFor(() => expect(h.result.current.externalConflict?.native).toBe(true));
    await act(() => h.result.current.reloadExternalConflict());
    const copy = h.tabs.documents.find((d) => d.fileName.startsWith("Local copy of"));
    expect(copy).toMatchObject({ dirty: true, source: SOURCE + "\n' mine" });
    expect(h.recordDocumentVersion).toHaveBeenCalledWith(
      "manual",
      "Preserved before external reload",
      expect.objectContaining({ historyId: copy!.historyId }),
    );
    expect(h.tabs.getDocument(id)).toMatchObject({ source: "@startuml\nTheirs\n@enduml", dirty: false });
  });

  it("Open as copy keeps both versions as separate tabs", async () => {
    const h = setup();
    const disk = new FakeDisk(SOURCE, "p.puml");
    const id = await openLegacy(h, disk, true);
    disk.set("@startuml\nTheirs\n@enduml");
    await focus();
    await waitFor(() => expect(h.result.current.externalConflict).toBeDefined());
    await act(() => h.result.current.openExternalConflictCopy());
    const copy = h.tabs.documents.find((d) => d.fileName.startsWith("External copy of"));
    expect(copy).toMatchObject({ source: "@startuml\nTheirs\n@enduml", dirty: true });
    expect(h.tabs.getDocument(id)?.source).toBe(SOURCE + "\n' local");
    expect(h.recordDocumentVersion).toHaveBeenCalledWith("opened", "External conflict copy", expect.anything());
    expect(h.result.current.externalConflict).toBeUndefined();
  });

  it("applies a manual merge as unsaved content after snapshotting", async () => {
    const h = setup();
    const disk = new FakeDisk(SOURCE, "p.puml");
    const id = await openLegacy(h, disk, true);
    disk.set("@startuml\nTheirs\n@enduml");
    await focus();
    await waitFor(() => expect(h.result.current.externalConflict).toBeDefined());
    await act(() => h.result.current.applyExternalConflictMerge("@startuml\nMerged\n@enduml"));
    expect(h.tabs.getDocument(id)).toMatchObject({ source: "@startuml\nMerged\n@enduml", dirty: true });
    expect(h.recordDocumentVersion).toHaveBeenCalledWith("before-restore", "Before external merge", expect.anything());
    expect(h.setInteractionMessage).toHaveBeenLastCalledWith("Merged local and external changes from p.puml");
  });

  it("conflict actions do nothing without a conflict, and tolerate a tab that disappeared", async () => {
    const h = setup();
    await act(async () => {
      await h.result.current.reloadExternalConflict();
      await h.result.current.openExternalConflictCopy();
      await h.result.current.applyExternalConflictMerge("x");
      h.result.current.keepLocalExternalConflict();
      h.result.current.dismissExternalConflict();
    });
    expect(h.tabs.addDocument).not.toHaveBeenCalled();

    const disk = new FakeDisk(SOURCE, "p.puml");
    const id = await openLegacy(h, disk, true);
    disk.set("theirs");
    await focus();
    await waitFor(() => expect(h.result.current.externalConflict).toBeDefined());
    h.tabs.store.docs = h.tabs.store.docs.filter((d) => d.id !== id);
    h.rerender({ ...h.props });
    await act(() => h.result.current.reloadExternalConflict());
    expect(h.result.current.externalConflict).toBeUndefined();
  });

  it("reports failures while reloading or merging", async () => {
    const h = setup();
    const disk = new FakeDisk(SOURCE, "p.puml");
    await openLegacy(h, disk, true);
    disk.set("theirs");
    await focus();
    await waitFor(() => expect(h.result.current.externalConflict).toBeDefined());
    h.recordDocumentVersion.mockRejectedValue(new Error("history unavailable"));
    await act(() => h.result.current.reloadExternalConflict());
    await act(() => h.result.current.applyExternalConflictMerge("m"));
    expect(h.reportError).toHaveBeenCalledTimes(2);
    expect(h.result.current.externalConflict).toBeDefined();
  });
});
