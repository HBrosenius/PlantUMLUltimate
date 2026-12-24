import type { FileSnapshot, WritableFileHandle } from "./file-service";

/**
 * Remembers which file each tab is linked to, so that the link survives a reload.
 * Browsers discard background tabs and reload them later; the handles then have to come from storage.
 */
export type DocumentFileLink = { handle: WritableFileHandle; snapshot: FileSnapshot | undefined };

const DATABASE = "plantuml-studio-document-file-links";
const STORE = "links";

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

async function transact<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T> | undefined,
): Promise<T | undefined> {
  const db = await open();
  if (!db) return undefined;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, mode);
      const request = action(tx.objectStore(STORE));
      tx.oncomplete = () => {
        db.close();
        resolve(request?.result);
      };
      tx.onerror = tx.onabort = () => {
        db.close();
        resolve(undefined);
      };
    } catch {
      db.close();
      resolve(undefined);
    }
  });
}

export async function loadDocumentFileLinks(): Promise<Map<string, DocumentFileLink>> {
  const result = new Map<string, DocumentFileLink>();
  const db = await open();
  if (!db) return result;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, "readonly");
      const store = tx.objectStore(STORE);
      const keys = store.getAllKeys();
      const values = store.getAll();
      tx.oncomplete = () => {
        db.close();
        (keys.result as IDBValidKey[]).forEach((key, index) => {
          const value = values.result[index] as DocumentFileLink | undefined;
          if (typeof key === "string" && value?.handle) result.set(key, value);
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

/** Makes the stored links equal `links`: it adds and updates those given and removes the rest. */
export async function saveDocumentFileLinks(links: ReadonlyMap<string, DocumentFileLink>): Promise<void> {
  await transact("readwrite", (store) => {
    store.clear();
    for (const [id, link] of links) store.put(link, id);
    return undefined;
  });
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
