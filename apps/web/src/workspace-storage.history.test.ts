// @vitest-environment jsdom
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AUTOMATIC_VERSION_LIMIT,
  clearActiveProject,
  createDocumentVersion,
  DEFAULT_SESSION,
  deleteDocumentVersion,
  disableMemoryOnlyHistory,
  discardMemoryOnlyHistory,
  enableMemoryOnlyHistory,
  importDocumentVersions,
  loadActiveProject,
  loadDocumentVersions,
  loadWorkspace,
  pruneDocumentVersions,
  removePersistedDocument,
  saveActiveProject,
  saveWorkspace,
  saveWorkspaceRecovery,
  startMemoryOnlyHistory,
  updateDocumentVersion,
  type DocumentVersion,
  type WorkspaceSession,
} from "./workspace-storage";
import { resetStorageHealth } from "./storage-health";

const dump = () =>
  JSON.stringify(Object.fromEntries(Object.keys(localStorage).map((key) => [key, localStorage.getItem(key)])));
let counter = 0;
const history = () => `hist-${(counter += 1)}`;

const input = (historyId: string, source = "@startuml\nA\n@enduml", extra: Partial<DocumentVersion> = {}) => ({
  historyId,
  source,
  fileName: "a.puml",
  diagramKind: "sequence" as const,
  reason: "saved" as const,
  ...extra,
});

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetStorageHealth();
  Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: new IDBFactory() });
});

describe("version storage", () => {
  it("stores versions per history, newest first, with a source hash", async () => {
    const h = history();
    const first = await createDocumentVersion(input(h, "one", { createdAt: "2026-01-01T00:00:00.000Z" }));
    const second = await createDocumentVersion(input(h, "two", { createdAt: "2026-01-02T00:00:00.000Z" }));
    await createDocumentVersion(input(history(), "other history"));
    const versions = await loadDocumentVersions(h);
    expect(versions.map((v) => v.id)).toEqual([second.id, first.id]);
    expect(first.sourceHash).toMatch(/^[0-9a-f]{64}$/);
    expect(first.sourceHash).not.toBe(second.sourceHash);
    expect(first.pinned).toBe(false);
    expect((await createDocumentVersion(input(h, "m", { reason: "manual" }))).pinned).toBe(true);
  });

  it("neutralises hostile author colours stored with a version", async () => {
    const h = history();
    await createDocumentVersion(
      input(h, "x", { author: { id: "p", name: "Peer", color: "red;background:url(javascript:alert(1))" } }),
    );
    const [stored] = await loadDocumentVersions(h);
    expect(stored!.author?.color).not.toContain("javascript");
  });

  it("updates labels and pin state, and removes a label when set blank", async () => {
    const h = history();
    const version = await createDocumentVersion(input(h));
    const labelled = await updateDocumentVersion(version.id, { label: "  Release  ", pinned: true });
    expect(labelled).toMatchObject({ label: "Release", pinned: true });
    const cleared = await updateDocumentVersion(version.id, { label: "   " });
    expect(cleared.label).toBeUndefined();
    expect(cleared.pinned).toBe(true);
    expect((await loadDocumentVersions(h))[0]).toMatchObject({ pinned: true });
    await expect(updateDocumentVersion("version-missing", { pinned: true })).rejects.toThrow("not found");
  });

  it("deletes a single version", async () => {
    const h = history();
    const a = await createDocumentVersion(input(h, "a", { createdAt: "2026-01-01T00:00:00.000Z" }));
    const b = await createDocumentVersion(input(h, "b", { createdAt: "2026-01-02T00:00:00.000Z" }));
    await deleteDocumentVersion(a.id);
    expect((await loadDocumentVersions(h)).map((v) => v.id)).toEqual([b.id]);
  });

  it("keeps the newest automatic versions and every pinned one when pruning", async () => {
    const h = history();
    const pinned = await createDocumentVersion(
      input(h, "pinned", { reason: "manual", createdAt: "2025-01-01T00:00:00.000Z" }),
    );
    const versions: DocumentVersion[] = [];
    for (let i = 0; i < AUTOMATIC_VERSION_LIMIT + 5; i += 1)
      versions.push(
        await createDocumentVersion(input(h, `v${i}`, { createdAt: new Date(2026, 0, 1, 0, i).toISOString() })),
      );
    const remaining = await loadDocumentVersions(h);
    expect(remaining.filter((v) => !v.pinned)).toHaveLength(AUTOMATIC_VERSION_LIMIT);
    expect(remaining.some((v) => v.id === pinned.id)).toBe(true);
    expect(remaining.some((v) => v.id === versions[0]!.id)).toBe(false);
    expect(await pruneDocumentVersions(h)).toBe(0);
    expect(await pruneDocumentVersions(h, 3)).toBe(AUTOMATIC_VERSION_LIMIT - 3);
  });

  it("only protects the newest ten pinned restore points", async () => {
    const h = history();
    for (let i = 0; i < 13; i += 1)
      await createDocumentVersion(
        input(h, `r${i}`, {
          reason: "before-restore",
          pinned: true,
          createdAt: new Date(2026, 0, 1, 0, i).toISOString(),
        }),
      );
    expect(await pruneDocumentVersions(h, 0)).toBe(3);
    const remaining = await loadDocumentVersions(h);
    expect(remaining).toHaveLength(10);
    expect(remaining[0]!.source).toBe("r12");
  });

  it("imports versions in bulk, and ignores an empty import", async () => {
    const h = history();
    await importDocumentVersions([]);
    const [one] = [await createDocumentVersion(input(h, "src"))];
    const copy = { ...one!, id: "imported-1", source: "imported" };
    await importDocumentVersions([copy]);
    expect((await loadDocumentVersions(h)).map((v) => v.id)).toContain("imported-1");
  });

  it("propagates storage failures instead of pretending to save", async () => {
    Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: undefined });
    await expect(createDocumentVersion(input(history()))).rejects.toThrow();
    await expect(loadDocumentVersions(history())).rejects.toThrow();
    await expect(deleteDocumentVersion("x")).rejects.toThrow();
    await expect(importDocumentVersions([{ ...({} as DocumentVersion), historyId: history() }])).rejects.toThrow();
  });
});

describe("memory-only (password protected) history", () => {
  it("moves existing plaintext history out of IndexedDB and keeps new versions in memory", async () => {
    const h = history();
    const old = await createDocumentVersion(input(h, "plaintext secret"));
    await enableMemoryOnlyHistory(h);
    const fresh = await createDocumentVersion(input(h, "new secret"));
    expect((await loadDocumentVersions(h)).map((v) => v.source).sort()).toEqual(["new secret", "plaintext secret"]);
    // Nothing may remain on disk: a new database connection must see no versions.
    expect(old.id).not.toBe(fresh.id);
    const disk = await new Promise<unknown[]>((resolve, reject) => {
      const open = indexedDB.open("plantuml-studio", 2);
      open.onsuccess = () => {
        const db = open.result;
        const req = db.transaction("document-versions", "readonly").objectStore("document-versions").getAll();
        req.onsuccess = () => resolve((req.result as DocumentVersion[]).filter((v) => v.historyId === h));
        req.onerror = () => reject(req.error);
      };
      open.onerror = () => reject(open.error);
    });
    expect(disk).toEqual([]);
  });

  it("supports update, delete, prune and import against memory", async () => {
    const h = history();
    await enableMemoryOnlyHistory(h);
    const a = await createDocumentVersion(input(h, "a", { createdAt: "2026-01-01T00:00:00.000Z" }));
    const b = await createDocumentVersion(input(h, "b", { createdAt: "2026-01-02T00:00:00.000Z" }));
    expect(await updateDocumentVersion(a.id, { label: "kept", pinned: true })).toMatchObject({
      label: "kept",
      pinned: true,
    });
    expect((await updateDocumentVersion(a.id, { label: " " })).label).toBeUndefined();
    await importDocumentVersions([{ ...b, id: "imp", createdAt: "2026-01-03T00:00:00.000Z" }]);
    expect(await pruneDocumentVersions(h, 0)).toBe(2);
    await deleteDocumentVersion(a.id);
    expect((await loadDocumentVersions(h)).map((v) => v.id)).toEqual([]);
  });

  it("returns an existing memory history untouched on a repeat enable, and starts empty ones", async () => {
    const h = history();
    startMemoryOnlyHistory(h);
    startMemoryOnlyHistory(h);
    await createDocumentVersion(input(h, "m"));
    await enableMemoryOnlyHistory(h);
    expect(await loadDocumentVersions(h)).toHaveLength(1);
  });

  it("writes the history back to disk when protection is removed, and forgets it in memory otherwise", async () => {
    const h = history();
    await disableMemoryOnlyHistory(h);
    await enableMemoryOnlyHistory(h);
    await createDocumentVersion(input(h, "back to disk"));
    await disableMemoryOnlyHistory(h);
    expect((await loadDocumentVersions(h)).map((v) => v.source)).toEqual(["back to disk"]);
    const other = history();
    startMemoryOnlyHistory(other);
    await createDocumentVersion(input(other, "gone"));
    discardMemoryOnlyHistory(other);
    expect(await loadDocumentVersions(other)).toEqual([]);
  });

  it("leaves no half-registered memory history when enabling fails", async () => {
    Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: undefined });
    const h = history();
    await expect(enableMemoryOnlyHistory(h)).rejects.toThrow();
    Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: new IDBFactory() });
    await createDocumentVersion(input(h, "persisted normally"));
    expect(await loadDocumentVersions(h)).toHaveLength(1);
  });
});

describe("active project recovery", () => {
  const project = { id: "p1", files: ["a", "b"] };

  it("round-trips through the synchronous copy and falls back to IndexedDB", async () => {
    await saveActiveProject(project);
    expect(await loadActiveProject()).toEqual(project);
    localStorage.clear();
    expect(await loadActiveProject()).toEqual(project);
  });

  it("falls back to the legacy unscoped copy, and reports nothing when there is no record", async () => {
    expect(await loadActiveProject()).toBeUndefined();
    await saveActiveProject(project);
    const keys = Object.keys(localStorage);
    const scoped = keys.find((key) => key.includes(":") && key.includes("active-project"));
    if (scoped) localStorage.removeItem(scoped);
    Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: undefined });
    expect(await loadActiveProject()).toEqual(project);
  });

  it("clearing removes every copy, so a stale project is not restored", async () => {
    await saveActiveProject(project);
    await clearActiveProject();
    expect(await loadActiveProject()).toBeUndefined();
    expect(Object.keys(localStorage).some((key) => localStorage.getItem(key)?.includes('"p1"'))).toBe(false);
  });

  it("survives IndexedDB being unavailable as long as the synchronous copy was written", async () => {
    Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: undefined });
    await expect(saveActiveProject(project)).resolves.toBeUndefined();
    expect(await loadActiveProject()).toEqual(project);
    await expect(clearActiveProject()).resolves.toBeUndefined();
  });

  it("fails loudly when neither store can hold the project", async () => {
    Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: undefined });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("quota", "QuotaExceededError");
    });
    await expect(saveActiveProject(project)).rejects.toThrow();
    vi.restoreAllMocks();
  });

  it("ignores a corrupt synchronous copy", async () => {
    await saveActiveProject(project);
    for (const key of Object.keys(localStorage)) localStorage.setItem(key, "{not json");
    expect(await loadActiveProject()).toEqual(project);
  });
});

describe("corrupt stored workspaces", () => {
  it("opens the default workspace when everything stored is unreadable", async () => {
    for (const key of [
      "plantuml-studio.workspace.recovery.v6",
      "plantuml-studio.workspace.v1",
      "plantuml-studio.workspace.navigation.v1",
    ])
      localStorage.setItem(key, "{broken");
    const session = await loadWorkspace();
    expect(session.documents.length).toBeGreaterThan(0);
    expect(session.documents.every((d) => typeof d.source === "string")).toBe(true);
  });

  it("drops stored documents that are not objects with text sources", async () => {
    localStorage.setItem(
      "plantuml-studio.workspace.recovery.v6",
      JSON.stringify({
        ...DEFAULT_SESSION,
        documents: [null, 5, { id: "x", source: 42 }, { ...DEFAULT_SESSION.documents[0], id: "ok" }],
        activeDocumentId: "ok",
      }),
    );
    const session = await loadWorkspace();
    expect(session.documents.map((d) => d.id)).toEqual(["ok"]);
    expect(session.activeDocumentId).toBe("ok");
  });

  it("ignores a navigation sidecar that is malformed or older than the content", async () => {
    const saved: WorkspaceSession = { ...DEFAULT_SESSION, recoverySavedAt: 1000 };
    localStorage.setItem("plantuml-studio.workspace.recovery.v6", JSON.stringify(saved));
    localStorage.setItem(
      "plantuml-studio.workspace.navigation.v1",
      JSON.stringify({ savedAt: "yesterday", documents: [] }),
    );
    expect((await loadWorkspace()).documents).toHaveLength(DEFAULT_SESSION.documents.length);
    localStorage.setItem("plantuml-studio.workspace.navigation.v1", JSON.stringify({ savedAt: 1, documents: "x" }));
    expect((await loadWorkspace()).documents).toHaveLength(DEFAULT_SESSION.documents.length);
  });

  it("restores through IndexedDB when localStorage has nothing, and keeps working when IndexedDB fails", async () => {
    const edited = {
      ...DEFAULT_SESSION,
      documents: [{ ...DEFAULT_SESSION.documents[0]!, source: "@startuml\nfrom idb\n@enduml" }],
    };
    await saveWorkspace(edited, false, { shared: true });
    localStorage.clear();
    expect((await loadWorkspace()).documents[0]!.source).toContain("from idb");
    Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: undefined });
    expect((await loadWorkspace()).documents.length).toBeGreaterThan(0);
  });

  it("falls back to the journal when IndexedDB is unavailable on save, and throws if nothing could store it", async () => {
    Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: undefined });
    await expect(saveWorkspace(DEFAULT_SESSION)).resolves.toBeUndefined();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("quota", "QuotaExceededError");
    });
    await expect(
      saveWorkspace(
        {
          ...DEFAULT_SESSION,
          documents: [{ ...DEFAULT_SESSION.documents[0]!, source: "@startuml\nchanged\n@enduml" }],
        },
        false,
      ),
    ).rejects.toThrow();
    vi.restoreAllMocks();
  });
});

describe("removing plaintext of a protected document", () => {
  const withTwoDocs = (): WorkspaceSession => ({
    ...DEFAULT_SESSION,
    documents: [
      { ...DEFAULT_SESSION.documents[0]!, id: "keep", source: "@startuml\npublic\n@enduml" },
      { ...DEFAULT_SESSION.documents[0]!, id: "secret", source: "@startuml\nTOP SECRET\n@enduml" },
    ],
    activeDocumentId: "secret",
  });

  it("scrubs the document from every recovery copy, in IndexedDB and localStorage", async () => {
    const session = withTwoDocs();
    saveWorkspaceRecovery(session);
    await saveWorkspace(session, true, { shared: true });
    expect(dump()).toContain("TOP SECRET");
    await removePersistedDocument("secret");
    expect(dump()).not.toContain("TOP SECRET");
    const restored = await loadWorkspace();
    expect(restored.documents.map((d) => d.id)).toEqual(["keep"]);
    expect(restored.activeDocumentId).toBe("keep");
    // The secret must not come back from IndexedDB either.
    localStorage.clear();
    expect(JSON.stringify(await loadWorkspace())).not.toContain("TOP SECRET");
  });

  it("refuses to claim success when recovery copies cannot be rewritten", async () => {
    const session = withTwoDocs();
    saveWorkspaceRecovery(session);
    await saveWorkspace(session, true);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    await expect(removePersistedDocument("secret")).rejects.toThrow("password protection was not completed");
    vi.restoreAllMocks();
  });

  it("does not persist a protected document again after it was removed", async () => {
    const session = withTwoDocs();
    await removePersistedDocument("secret");
    await saveWorkspace(session, true);
    expect(dump()).not.toContain("TOP SECRET");
    localStorage.clear();
    expect(JSON.stringify(await loadWorkspace())).not.toContain("TOP SECRET");
  });
});
