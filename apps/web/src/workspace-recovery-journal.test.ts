import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDBFactory, IDBKeyRange, IDBObjectStore } from "fake-indexeddb";
import { loadDocumentFileLinks, saveDocumentFileLinks, type DocumentFileLink } from "./document-file-links";
import type { WritableFileHandle } from "./file-service";
import {
  DEFAULT_SESSION,
  loadWorkspace,
  pruneRecoveryJournals,
  resetRecoveryJournalState,
  removePersistedDocument,
  saveSharedWorkspaceRecovery,
  saveWorkspace,
  saveWorkspaceRecovery,
  workspaceRecoveryScope,
  type WorkspaceSession,
} from "./workspace-storage";

const SHELL = "plantuml-studio.workspace.recovery.v7";
const DOCUMENT = "plantuml-studio.workspace.recovery-doc.v1";
const OLD = "plantuml-studio.workspace.recovery.v6";

let values: Map<string, string>;
let writes: Array<{ key: string; value: string }>;

function install(map: Map<string, string>) {
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: new Proxy(
      {
        getItem: (key: string) => map.get(key) ?? null,
        setItem: (key: string, value: string) => {
          writes.push({ key, value });
          map.set(key, value);
        },
        removeItem: (key: string) => map.delete(key),
      },
      {
        ownKeys: (target) => [...Reflect.ownKeys(target), ...map.keys()],
        getOwnPropertyDescriptor: (target, key) =>
          typeof key === "string" && map.has(key)
            ? { configurable: true, enumerable: true, value: map.get(key) }
            : Reflect.getOwnPropertyDescriptor(target, key),
      },
    ),
  });
}

beforeEach(() => {
  resetRecoveryJournalState();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  values = new Map();
  writes = [];
  Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: new IDBFactory() });
  Object.defineProperty(globalThis, "IDBKeyRange", { configurable: true, value: IDBKeyRange });
  install(values);
});
afterEach(() => {
  resetRecoveryJournalState();
  vi.useRealTimers();
});

const documentWith = (id: string, source: string) => ({ ...DEFAULT_SESSION.documents[0]!, id, source });
function sessionOf(...documents: ReturnType<typeof documentWith>[]): WorkspaceSession {
  return { ...DEFAULT_SESSION, documents, activeDocumentId: documents[0]!.id };
}
const scope = () => workspaceRecoveryScope();

describe("per-document recovery journal", () => {
  it("serializes only the edited document and writes the session shell only when it changes", () => {
    const a = documentWith("a", "A".repeat(2000));
    const b = documentWith("b", "B".repeat(2000));
    const session = sessionOf(a, b);
    expect(saveWorkspaceRecovery(session)).toBe(true);
    expect(values.has(`${SHELL}:${scope()}`)).toBe(true);
    writes.length = 0;
    const stringify = vi.spyOn(JSON, "stringify");
    saveWorkspaceRecovery({ ...session, documents: [{ ...a, source: a.source + "!" }, b] });
    const serialized = stringify.mock.results.map((result) => String(result.value));
    stringify.mockRestore();
    expect(writes.map((write) => write.key)).toEqual([`${DOCUMENT}:${scope()}:a`]);
    expect(serialized.join("")).not.toContain("BBBB");
    expect(serialized.reduce((sum, value) => sum + value.length, 0)).toBeLessThan(2500);
  });

  it("rewrites the shell when tabs are reordered, added or closed, and drops closed documents", () => {
    const a = documentWith("a", "one");
    const b = documentWith("b", "two");
    saveWorkspaceRecovery(sessionOf(a, b));
    writes.length = 0;
    saveWorkspaceRecovery(sessionOf(b, a));
    expect(writes.map((write) => write.key)).toEqual([`${SHELL}:${scope()}`]);
    saveWorkspaceRecovery(sessionOf(b));
    expect(values.has(`${DOCUMENT}:${scope()}:a`)).toBe(false);
    expect(values.has(`${DOCUMENT}:${scope()}:b`)).toBe(true);
  });

  it("restores the newest edit of every document from the journal alone", async () => {
    Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: undefined });
    const a = documentWith("a", "first");
    const b = documentWith("b", "second");
    const session = sessionOf(a, b);
    saveWorkspaceRecovery(session);
    saveWorkspaceRecovery({ ...session, documents: [a, { ...b, source: "second, edited" }] });
    const restored = await loadWorkspace();
    expect(restored.documents.map((document) => document.source)).toEqual(["first", "second, edited"]);
    expect(restored.activeDocumentId).toBe("a");
  });

  it("falls back to IndexedDB when a document record is missing, and removes a stale journal on quota failure", async () => {
    await saveWorkspace(sessionOf(documentWith("a", "in IndexedDB")), false);
    saveWorkspaceRecovery(sessionOf(documentWith("a", "newer"), documentWith("b", "other")));
    values.delete(`${DOCUMENT}:${scope()}:b`);
    expect((await loadWorkspace()).documents[0]!.source).toBe("in IndexedDB");
    const setItem = globalThis.localStorage.setItem.bind(globalThis.localStorage);
    globalThis.localStorage.setItem = (key, value) => {
      if (key.startsWith(DOCUMENT)) throw new Error("Quota");
      setItem(key, value);
    };
    expect(saveWorkspaceRecovery(sessionOf(documentWith("a", "over quota")))).toBe(false);
    expect(values.has(`${SHELL}:${scope()}`)).toBe(false);
  });

  it("rewrites everything when the journal was cleared underneath the page", () => {
    const session = sessionOf(documentWith("a", "kept"), documentWith("b", "also kept"));
    saveWorkspaceRecovery(session);
    for (const key of [...values.keys()]) values.delete(key);
    saveWorkspaceRecovery(session);
    expect(values.has(`${DOCUMENT}:${scope()}:a`)).toBe(true);
    expect(values.has(`${DOCUMENT}:${scope()}:b`)).toBe(true);
  });

  it("removes a document's plaintext from the journal when it is protected", async () => {
    saveWorkspaceRecovery(sessionOf(documentWith("a", "keep"), documentWith("secret", "private text")));
    await removePersistedDocument("secret");
    expect([...values.values()].join("")).not.toContain("private text");
    const restored = await loadWorkspace();
    expect(restored.documents.map((document) => document.id)).toEqual(["a"]);
  });
});

describe("existing users' stored data", () => {
  it("restores an old whole-session recovery copy for this tab, then migrates it on the next save", async () => {
    const old = {
      ...sessionOf(documentWith("a", "old tab one"), documentWith("b", "old tab two")),
      recoverySavedAt: 5,
    };
    values.set(`${OLD}:${scope()}`, JSON.stringify(old));
    const restored = await loadWorkspace();
    expect(restored.documents.map((document) => document.source)).toEqual(["old tab one", "old tab two"]);
    saveWorkspaceRecovery(restored);
    expect(values.has(`${OLD}:${scope()}`)).toBe(false);
    expect((await loadWorkspace()).documents.map((document) => document.source)).toEqual([
      "old tab one",
      "old tab two",
    ]);
  });

  it("prefers the newer of an old journal and an IndexedDB session, as before", async () => {
    await saveWorkspace(sessionOf(documentWith("a", "from IndexedDB")), false);
    values.set(
      `${OLD}:${scope()}`,
      JSON.stringify({ ...sessionOf(documentWith("a", "stale journal")), recoverySavedAt: 1 }),
    );
    expect((await loadWorkspace()).documents[0]!.source).toBe("from IndexedDB");
  });

  it("restores an old IndexedDB session, for this tab and for a new tab through the shared record", async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open("plantuml-studio", 2);
      open.onupgradeneeded = () => {
        open.result.createObjectStore("workspace");
        open.result.createObjectStore("document-versions", { keyPath: "id" });
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const store = database.transaction("workspace", "readwrite");
    store.objectStore("workspace").put({ ...sessionOf(documentWith("a", "old IDB")), recoverySavedAt: 9 }, "current");
    await new Promise((resolve) => (store.oncomplete = resolve));
    database.close();
    // The tab has no scoped copy of its own, so it starts from the shared record.
    expect((await loadWorkspace()).documents[0]!.source).toBe("old IDB");
  });

  it("restores another tab's unscoped legacy copy when this tab has nothing of its own", async () => {
    values.set(OLD, JSON.stringify({ ...sessionOf(documentWith("a", "shared copy")), recoverySavedAt: 3 }));
    expect((await loadWorkspace()).documents[0]!.source).toBe("shared copy");
  });

  it("keeps each tab's journal separate: a second scope's records never replace this tab's", async () => {
    saveWorkspaceRecovery(sessionOf(documentWith("a", "this tab")));
    values.set(
      `${SHELL}:other-tab`,
      JSON.stringify({
        ...DEFAULT_SESSION,
        documents: undefined,
        documentIds: ["a"],
        activeDocumentId: "a",
        recoverySavedAt: 1e15,
      }),
    );
    values.set(
      `${DOCUMENT}:other-tab:a`,
      JSON.stringify({ recoverySavedAt: 1e15, document: documentWith("a", "other tab") }),
    );
    expect((await loadWorkspace()).documents[0]!.source).toBe("this tab");
  });
});

describe("shared copies and one IndexedDB put", () => {
  it("writes the unscoped legacy copy only when asked, never from the per-edit journal", () => {
    const session = sessionOf(documentWith("a", "edit"));
    saveWorkspaceRecovery(session);
    expect(values.has(OLD)).toBe(false);
    saveSharedWorkspaceRecovery(session);
    expect(JSON.parse(values.get(OLD)!).documents[0].source).toBe("edit");
  });

  it("puts one record per save and refreshes the shared IndexedDB record only occasionally", async () => {
    const put = vi.spyOn(IDBObjectStore.prototype, "put");
    const session = sessionOf(documentWith("a", "x"));
    await saveWorkspace(session, false);
    expect(put).toHaveBeenCalledTimes(2); // first save also seeds the shared record
    put.mockClear();
    vi.setSystemTime(Date.now() + 1000);
    await saveWorkspace({ ...session, documents: [documentWith("a", "xy")] }, false);
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0]![1]).toBe(`current:${scope()}`);
    put.mockClear();
    await saveWorkspace(session, false, { shared: true });
    expect(put).toHaveBeenCalledTimes(2);
    put.mockRestore();
  });
});

describe("pruning", () => {
  function seedJournals(count: number) {
    for (let index = 0; index < count; index++) {
      values.set(
        `${SHELL}:old-${index}`,
        JSON.stringify({ documentIds: ["a"], activeDocumentId: "a", recoverySavedAt: index + 1 }),
      );
      values.set(
        `${DOCUMENT}:old-${index}:a`,
        JSON.stringify({ recoverySavedAt: index + 1, document: documentWith("a", `old ${index}`) }),
      );
    }
  }

  it("does not parse or scan journals on the write path; it prunes later on a timer, at most every few minutes", async () => {
    seedJournals(120);
    const parse = vi.spyOn(JSON, "parse");
    saveWorkspaceRecovery(sessionOf(documentWith("a", "typing")));
    await saveWorkspace(sessionOf(documentWith("a", "typing more")), false);
    expect(parse).not.toHaveBeenCalled();
    expect([...values.keys()].filter((key) => key.startsWith(`${SHELL}:old-`))).toHaveLength(120);
    await vi.advanceTimersByTimeAsync(6000);
    parse.mockRestore();
    const shells = [...values.keys()].filter((key) => key.startsWith(`${SHELL}:`));
    expect(shells).toHaveLength(100);
    expect(values.has(`${SHELL}:${scope()}`)).toBe(true);
    // The oldest journals went, and their document records with them.
    expect(values.has(`${SHELL}:old-0`)).toBe(false);
    expect(values.has(`${DOCUMENT}:old-0:a`)).toBe(false);
    expect(values.has(`${DOCUMENT}:old-119:a`)).toBe(true);
    // Saving again soon schedules nothing new until the interval has passed.
    seedJournals(130);
    await saveWorkspace(sessionOf(documentWith("a", "typing again")), false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(values.has(`${SHELL}:old-0`)).toBe(true);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(values.has(`${SHELL}:old-0`)).toBe(false);
  });

  it("removes document records whose session shell no longer exists, but not this tab's", async () => {
    saveWorkspaceRecovery(sessionOf(documentWith("a", "mine")));
    values.set(`${DOCUMENT}:gone:a`, JSON.stringify({ recoverySavedAt: 1, document: documentWith("a", "orphan") }));
    await pruneRecoveryJournals();
    expect(values.has(`${DOCUMENT}:gone:a`)).toBe(false);
    expect(values.has(`${DOCUMENT}:${scope()}:a`)).toBe(true);
  });

  it("removes the file links of a window with no stored session, but not its own or a live window's", async () => {
    saveWorkspaceRecovery(sessionOf(documentWith("a", "mine")));
    values.set(`${SHELL}:alive`, JSON.stringify({ recoverySavedAt: 1 }));
    // A plain object stands in for a handle: functions cannot be cloned into the fake database.
    const link = (name: string): DocumentFileLink => ({
      handle: { name } as unknown as WritableFileHandle,
      snapshot: undefined,
      following: false,
    });
    await saveDocumentFileLinks(scope(), new Map([["a", link("own.puml")]]));
    await saveDocumentFileLinks("alive", new Map([["a", link("alive.puml")]]));
    await saveDocumentFileLinks("closed", new Map([["a", link("closed.puml")]]));
    await pruneRecoveryJournals();
    expect((await loadDocumentFileLinks(scope())).size).toBe(1);
    expect((await loadDocumentFileLinks("alive")).size).toBe(1);
    expect((await loadDocumentFileLinks("closed")).size).toBe(0);
  });
});
