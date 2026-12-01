import { beforeEach, expect, it, vi } from "vitest";
import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import {
  DEFAULT_SESSION,
  loadWorkspace,
  resetRecoveryJournalState,
  saveWorkspace,
  saveWorkspaceRecovery,
  type WorkspaceSession,
} from "./workspace-storage";

interface Cost {
  stringifiedBytes: number;
  localStorageWrites: number;
  localStorageBytes: number;
  idbPuts: number;
  idbCursors: number;
}

let values: Map<string, string>;
let writes: string[];

beforeEach(() => {
  resetRecoveryJournalState();
  values = new Map();
  writes = [];
  Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: new IDBFactory() });
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        writes.push(value);
        values.set(key, value);
      },
      removeItem: (key: string) => values.delete(key),
      key: (index: number) => [...values.keys()][index] ?? null,
      get length() {
        return values.size;
      },
    },
  });
});

function sessionWith(count: number): WorkspaceSession {
  const template = DEFAULT_SESSION.documents[0]!;
  const documents = Array.from({ length: count }, (_, index) => ({
    ...template,
    id: `doc-${index}`,
    historyId: `history-${index}`,
    fileName: `diagram-${index}.puml`,
    source: `@startuml\n${"Alice -> Bob: a reasonably long message line\n".repeat(120)}@enduml`,
  }));
  return { ...DEFAULT_SESSION, documents, activeDocumentId: documents[0]!.id };
}

/** One keystroke in the active document, followed by the 350 ms debounced save. */
async function keystroke(
  session: WorkspaceSession,
  character: string,
): Promise<{ next: WorkspaceSession; cost: Cost }> {
  const stringify = vi.spyOn(JSON, "stringify");
  const put = vi.spyOn(IDBObjectStore.prototype, "put");
  const cursor = vi.spyOn(IDBObjectStore.prototype, "openCursor");
  writes.length = 0;
  const [active, ...rest] = session.documents;
  const next = { ...session, documents: [{ ...active!, source: active!.source + character, dirty: true }, ...rest] };
  saveWorkspaceRecovery(next);
  await saveWorkspace(next, false);
  const cost = {
    stringifiedBytes: stringify.mock.results.reduce((sum, result) => sum + String(result.value ?? "").length, 0),
    localStorageWrites: writes.length,
    localStorageBytes: writes.reduce((sum, value) => sum + value.length, 0),
    idbPuts: put.mock.calls.length,
    idbCursors: cursor.mock.calls.length,
  };
  stringify.mockRestore();
  put.mockRestore();
  cursor.mockRestore();
  return { next, cost };
}

it.each([1, 5, 20])("measures the recovery cost of one keystroke with %i open documents", async (count) => {
  let session = sessionWith(count);
  await saveWorkspace(session);
  ({ next: session } = await keystroke(session, "x"));
  const { next, cost } = await keystroke(session, "y");
  if (process.env.RECOVERY_BENCH) console.log(`RECOVERY_BENCH docs=${count} ${JSON.stringify(cost)}`);
  // Before the per-document journal: 2 localStorage writes of the whole session, 2 IndexedDB puts and a
  // store scan per keystroke, so the bytes grew with the document count (about 12 KB, 58 KB, 230 KB here).
  const oneDocument = session.documents[0]!.source.length;
  expect(cost.localStorageWrites).toBe(1);
  expect(cost.idbPuts).toBe(1);
  expect(cost.idbCursors).toBe(0);
  expect(cost.stringifiedBytes).toBeLessThan(oneDocument * 1.5);
  expect(cost.localStorageBytes).toBeLessThan(oneDocument * 1.5);
  expect((await loadWorkspace()).documents[0]!.source).toBe(next.documents[0]!.source);
});
