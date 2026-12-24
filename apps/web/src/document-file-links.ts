import type { FileSnapshot, WritableFileHandle } from "./file-service";

/**
 * Remembers which file each tab is linked to, so that the link survives a reload.
 * Browsers discard background tabs and reload them later; the handles then have to come from storage.
 *
 * Links are kept for each workspace scope (one per window), so one window never drops another's links.
 * Callers must not pass documents that are kept out of browser storage, such as encrypted ones.
 */
export type DocumentFileLink = {
  handle: WritableFileHandle;
  snapshot: FileSnapshot | undefined;
  /** Follow was on, and goes on after the file is reconnected. */
  following: boolean;
};

const DATABASE = "plantuml-studio-document-file-links";
const STORE = "links";

const prefix = (scope: string) => `${scope}:`;
const range = (scope: string) => IDBKeyRange.bound(prefix(scope), `${prefix(scope)}￿`);

function open(): Promise<IDBDatabase | undefined> {
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DATABASE, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = request.onblocked = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

export async function loadDocumentFileLinks(scope: string): Promise<Map<string, DocumentFileLink>> {
  const result = new Map<string, DocumentFileLink>();
  const db = await open();
  if (!db) return result;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, "readonly");
      const store = tx.objectStore(STORE);
      const keys = store.getAllKeys(range(scope));
      const values = store.getAll(range(scope));
      tx.oncomplete = () => {
        db.close();
        (keys.result as IDBValidKey[]).forEach((key, index) => {
          const value = values.result[index] as DocumentFileLink | undefined;
          if (typeof key === "string" && value?.handle)
            result.set(key.slice(prefix(scope).length), { ...value, following: Boolean(value.following) });
        });
        resolve(result);
      };
      tx.onerror = tx.onabort = () => {
        db.close();
        resolve(result);
      };
    } catch {
      db.close();
      resolve(result);
    }
  });
}

/** Makes the links of this scope equal `links`, and leaves those of other scopes alone. */
export async function saveDocumentFileLinks(
  scope: string,
  links: ReadonlyMap<string, DocumentFileLink>,
): Promise<void> {
  const db = await open();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      store.delete(range(scope));
      for (const [id, link] of links) store.put(link, `${prefix(scope)}${id}`);
      tx.oncomplete =
        tx.onerror =
        tx.onabort =
          () => {
            db.close();
            resolve();
          };
    } catch {
      db.close();
      resolve();
    }
  });
}

/** Removes the links of every scope not in `keep`. */
export async function pruneDocumentFileLinks(keep: ReadonlySet<string>): Promise<void> {
  const db = await open();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const request = store.getAllKeys();
      request.onsuccess = () => {
        for (const key of request.result) {
          const scope = String(key).split(":")[0]!;
          if (!keep.has(scope)) store.delete(key);
        }
      };
      tx.oncomplete =
        tx.onerror =
        tx.onabort =
          () => {
            db.close();
            resolve();
          };
    } catch {
      db.close();
      resolve();
    }
  });
}

/**
 * Removes the links of every window that has no stored session left, in localStorage (under one of
 * `local`) or in the session store of IndexedDB (under `CURRENT`), and never those of `own`.
 */
export async function pruneLinksWithoutSession(
  stores: { openDatabase: () => Promise<IDBDatabase>; STORE: string; CURRENT: string; local: string[] },
  own: string,
): Promise<void> {
  const scopes = new Set([own]);
  for (const key of globalThis.localStorage ? Object.keys(globalThis.localStorage) : [])
    for (const prefix of stores.local) if (key.startsWith(`${prefix}:`)) scopes.add(key.slice(prefix.length + 1));
  const database = await stores.openDatabase();
  try {
    const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
      const request = database.transaction(stores.STORE, "readonly").objectStore(stores.STORE).getAllKeys();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("Keys could not be read"));
    });
    for (const key of keys)
      if (String(key).startsWith(`${stores.CURRENT}:`)) scopes.add(String(key).slice(stores.CURRENT.length + 1));
  } finally {
    database.close();
  }
  await pruneDocumentFileLinks(scopes);
}

/** Must run from a click or key press when the permission is not there yet. */
export async function writePermission(handle: WritableFileHandle): Promise<boolean> {
  const mode = { mode: "readwrite" } as const;
  if (((await handle.queryPermission?.(mode)) ?? "granted") === "granted") return true;
  return (await handle.requestPermission?.(mode)) === "granted";
}

export async function hasWritePermission(handle: WritableFileHandle): Promise<boolean> {
  try {
    return ((await handle.queryPermission?.({ mode: "readwrite" })) ?? "granted") === "granted";
  } catch {
    return false;
  }
}

export const isPermissionError = (error: unknown) =>
  error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "SecurityError");
