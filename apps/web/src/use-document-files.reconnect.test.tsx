// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The stored links are kept in memory, by scope, so that handles with functions in them can be stored.
const storedLinks = vi.hoisted(() => new Map<string, Map<string, unknown>>());
vi.mock("./document-file-links", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./document-file-links")>()),
  loadDocumentFileLinks: vi.fn(async (scope: string) => new Map(storedLinks.get(scope) ?? [])),
  saveDocumentFileLinks: vi.fn(async (scope: string, links: Map<string, unknown>) => {
    storedLinks.set(scope, new Map(links));
  }),
}));
vi.mock("./file-service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./file-service")>()),
  registerDocumentLaunchConsumer: vi.fn(() => true),
}));
vi.mock("./recent-files", () => ({ rememberRecentFile: vi.fn(async () => undefined) }));

import { useDocumentFiles } from "./use-document-files";
import type { FileSnapshot, WritableFileHandle } from "./file-service";
import { workspaceRecoveryScope, type DocumentSnapshot } from "./workspace-storage";
import type { DocumentFileLink } from "./document-file-links";

const ORIGINAL = "@startuml\nA -> B\n@enduml";
const LOCAL = "@startuml\nA -> B\nB -> C\n@enduml";
const OUTSIDE = "@startuml\nA -> B\nB -> D\n@enduml";

/** A file the test can change, whose permission the "browser" can take away. */
function makeFile(name = "a.puml", text = ORIGINAL) {
  const state = { text, modified: 1, permission: "granted" as PermissionState, answer: "granted" as PermissionState };
  const createWritable = vi.fn(async () => ({
    write: vi.fn(async (data: BufferSource) => {
      state.text = new TextDecoder().decode(data);
      state.modified += 1;
    }),
    close: vi.fn(async () => undefined),
    abort: vi.fn(async () => undefined),
  }));
  const handle = {
    name,
    getFile: async () => {
      if (state.permission !== "granted") throw new DOMException("Permission lost", "NotAllowedError");
      return new File([state.text], name, { lastModified: state.modified });
    },
    createWritable,
    queryPermission: async () => state.permission,
    requestPermission: vi.fn(async () => {
      state.permission = state.answer;
      return state.answer;
    }),
  } as unknown as WritableFileHandle;
  const snapshot = (): FileSnapshot => ({
    source: state.text,
    lastModified: state.modified,
    size: new TextEncoder().encode(state.text).length,
  });
  return { state, handle, createWritable, snapshot };
}
type TestFile = ReturnType<typeof makeFile>;

const doc = (id: string, patch: Partial<DocumentSnapshot> = {}): DocumentSnapshot => ({
  id,
  historyId: `history-${id}`,
  diagramKind: "sequence",
  source: ORIGINAL,
  fileName: `${id}.puml`,
  dirty: false,
  zoom: 1,
  cursor: { line: 1, column: 1 },
  compression: "none",
  ...patch,
});

function makeTabs(initial: DocumentSnapshot[]) {
  const store = { docs: initial };
  const patch = (id: string, change: Partial<DocumentSnapshot>) => {
    store.docs = store.docs.map((d) => (d.id === id ? { ...d, ...change } : d));
  };
  return {
    activeId: initial[0]!.id,
    get documents() {
      return store.docs;
    },
    addDocument: vi.fn(() => "new"),
    setDocumentHistoryId: vi.fn(),
    setDocumentBaselineVersionId: vi.fn(),
    updateDocumentFormat: vi.fn((id: string, change: Partial<DocumentSnapshot>) => patch(id, change)),
    getDocument: (id: string) => store.docs.find((d) => d.id === id),
    replaceDocumentFromFile: vi.fn(),
  };
}

/** One window: its own handles in memory, as after a reload they start empty. */
function openWindow(docs: DocumentSnapshot[], hydrated = true) {
  const tabs = makeTabs(docs);
  const fileHandles = { current: new Map<string, WritableFileHandle>() };
  const fileSnapshots = { current: new Map<string, FileSnapshot>() };
  const reportError = vi.fn();
  const setInteractionMessage = vi.fn();
  const view = renderHook(() =>
    useDocumentFiles({
      hydrated,
      workspace: { source: tabs.documents[0]!.source, fileName: "a.puml" } as never,
      setWorkspace: vi.fn(),
      tabs: tabs as never,
      fileHandles,
      fileSnapshots,
      externalCheckSnoozedUntil: { current: new Map() },
      recordDocumentVersion: vi.fn(async () => ({})),
      refreshHistoryControls: vi.fn(),
      resetSelection: vi.fn(),
      reportError,
      setInteractionMessage,
    }),
  );
  return { ...view, tabs, fileHandles, fileSnapshots, reportError, setInteractionMessage };
}
type Window = ReturnType<typeof openWindow>;

const link = (file: TestFile) => ({ handle: file.handle, snapshot: file.snapshot() });

function setVisibility(state: "hidden" | "visible") {
  Object.defineProperty(document, "visibilityState", { configurable: true, value: state });
  document.dispatchEvent(new Event("visibilitychange"));
}

/** What the page does before the browser discards it: it goes hidden. */
async function leave(window: Window) {
  await act(async () => setVisibility("hidden"));
  window.unmount();
  setVisibility("visible");
}

const stored = (id: string) => storedLinks.get(workspaceRecoveryScope())?.get(id) as DocumentFileLink | undefined;

/** The window has read its stored links, and writes them again from now on. */
const restored = () => waitFor(() => expect(storedLinks.has(workspaceRecoveryScope())).toBe(true));

beforeEach(() => {
  storedLinks.clear();
});
afterEach(() => {
  cleanup();
  setVisibility("visible");
});

describe("a file link over reloads and lost permissions", () => {
  it("is kept when the page is discarded and loaded again", async () => {
    const file = makeFile();
    const before = openWindow([doc("a")]);
    await restored();
    before.fileHandles.current.set("a", file.handle);
    before.fileSnapshots.current.set("a", file.snapshot());
    await leave(before);
    expect(stored("a")?.handle).toBe(file.handle);

    const after = openWindow([doc("a")]);
    await waitFor(() => expect(after.fileHandles.current.get("a")).toBe(file.handle));
    expect(after.fileSnapshots.current.get("a")?.source).toBe(ORIGINAL);
    expect(after.result.current.fileSaveState?.reconnect).toBeUndefined();
  });

  it("offers Reconnect when the permission is gone after a reload, and keeps the file", async () => {
    const file = makeFile();
    storedLinks.set(workspaceRecoveryScope(), new Map([["a", { ...link(file), following: false }]]));
    file.state.permission = "prompt";
    const after = openWindow([doc("a")]);
    await waitFor(() => expect(after.result.current.fileSaveState?.reconnect).toBe(true));
    expect(after.fileHandles.current.get("a")).toBe(file.handle);
    expect(file.handle.requestPermission).not.toHaveBeenCalled();

    await act(() => after.result.current.follow.reconnect("a"));
    expect(file.handle.requestPermission).toHaveBeenCalledOnce();
    expect(after.result.current.fileSaveState?.reconnect).toBeUndefined();
    expect(after.result.current.follow.isFollowing("a")).toBe(false);
  });

  it("is reported once, not as an error, when the permission is lost in the background", async () => {
    const file = makeFile();
    const window = openWindow([doc("a")]);
    window.fileHandles.current.set("a", file.handle);
    window.fileSnapshots.current.set("a", file.snapshot());
    file.state.permission = "prompt";
    await act(async () => setVisibility("visible"));
    await waitFor(() => expect(window.result.current.fileSaveState?.reconnect).toBe(true));
    expect(window.reportError).not.toHaveBeenCalled();

    file.state.permission = "granted";
    await act(() => window.result.current.follow.reconnect("a"));
    expect(window.result.current.fileSaveState?.reconnect).toBeUndefined();
  });

  it("goes on following after a reconnect only if the file was followed", async () => {
    for (const followed of [true, false]) {
      storedLinks.clear();
      const file = makeFile();
      storedLinks.set(workspaceRecoveryScope(), new Map([["a", { ...link(file), following: followed }]]));
      file.state.permission = "prompt";
      const after = openWindow([doc("a")]);
      await waitFor(() => expect(after.result.current.fileSaveState?.reconnect).toBe(true));
      expect(after.result.current.follow.isFollowing("a")).toBe(false);
      await act(() => after.result.current.follow.reconnect("a"));
      expect(after.result.current.follow.isFollowing("a")).toBe(followed);
      after.unmount();
    }
  });

  it("follows again at once when the permission is still there after a reload", async () => {
    const file = makeFile();
    storedLinks.set(workspaceRecoveryScope(), new Map([["a", { ...link(file), following: true }]]));
    const after = openWindow([doc("a")]);
    await waitFor(() => expect(after.result.current.follow.isFollowing("a")).toBe(true));
  });

  it("remembers that a file was followed when the permission is lost while following", async () => {
    const file = makeFile();
    const window = openWindow([doc("a")]);
    window.fileHandles.current.set("a", file.handle);
    window.fileSnapshots.current.set("a", file.snapshot());
    await act(() => window.result.current.follow.toggle("a"));
    expect(window.result.current.follow.isFollowing("a")).toBe(true);
    file.state.permission = "prompt";
    await act(async () => setVisibility("visible"));
    await waitFor(() => expect(window.result.current.follow.isFollowing("a")).toBe(false));
    await waitFor(() => expect(window.result.current.fileSaveState?.reconnect).toBe(true));
    expect(window.reportError).not.toHaveBeenCalled();
    await leave(window);
    expect(stored("a")?.following).toBe(true);
  });

  it("never overwrites a file that something else changed, and asks first when there are unsaved edits", async () => {
    const file = makeFile();
    storedLinks.set(workspaceRecoveryScope(), new Map([["a", { ...link(file), following: true }]]));
    file.state.permission = "prompt";
    file.state.text = OUTSIDE;
    file.state.modified += 1;
    const after = openWindow([doc("a", { source: LOCAL, dirty: true })]);
    await waitFor(() => expect(after.result.current.fileSaveState?.reconnect).toBe(true));
    await act(() => after.result.current.follow.reconnect("a"));
    await waitFor(() => expect(after.result.current.externalConflict?.documentId).toBe("a"));
    expect(file.createWritable).not.toHaveBeenCalled();
    expect(file.state.text).toBe(OUTSIDE);
    expect(after.tabs.getDocument("a")?.source).toBe(LOCAL);
  });
});

describe("what is stored about documents", () => {
  it("holds nothing of an encrypted document", async () => {
    const secret = "@startuml\nSECRET -> TEXT\n@enduml";
    const open = makeFile("secret.pumlu", secret);
    const plain = makeFile("plain.puml");
    const before = openWindow([doc("secret", { encrypted: true, source: secret }), doc("plain")]);
    await restored();
    before.fileHandles.current.set("secret", open.handle);
    before.fileSnapshots.current.set("secret", open.snapshot());
    before.fileHandles.current.set("plain", plain.handle);
    before.fileSnapshots.current.set("plain", plain.snapshot());
    await leave(before);
    expect(stored("plain")).toBeDefined();
    expect(stored("secret")).toBeUndefined();
    expect(JSON.stringify([...(storedLinks.get(workspaceRecoveryScope()) ?? [])], (_k, v) => v)).not.toContain(
      "SECRET",
    );
  });

  it("does not bring back a link stored for a document that is now encrypted", async () => {
    const file = makeFile();
    storedLinks.set(workspaceRecoveryScope(), new Map([["a", { ...link(file), following: true }]]));
    const after = openWindow([doc("a", { encrypted: true })]);
    await waitFor(() => expect(storedLinks.get(workspaceRecoveryScope())?.has("a")).toBe(false));
    expect(after.fileHandles.current.has("a")).toBe(false);
  });
});
