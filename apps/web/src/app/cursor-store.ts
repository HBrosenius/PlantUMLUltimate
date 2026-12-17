import { useSyncExternalStore } from "react";
import type { WorkspaceSession } from "../workspace-storage";

export interface SourceCursor {
  line: number;
  column: number;
}

/**
 * The live editor cursor, per document id. Cursor moves are frequent and only the status bar, the collaboration
 * selection and symbol lookups follow them, so they must not go through the workspace session (a new session
 * re-renders the whole App). Each entry remembers the session cursor object it was read against (`base`): when
 * something else writes the document's session cursor (a file replaced, a document restored), that object changes,
 * the entry no longer applies and the session value wins. Entries are keyed by document id, so a cursor can never
 * be read for or written into another document.
 */
interface Entry {
  cursor: SourceCursor;
  base: SourceCursor;
}

const entries = new Map<string, Entry>();
const documentListeners = new Map<string, Set<() => void>>();
const anyListeners = new Set<() => void>();

const same = (left: SourceCursor, right: SourceCursor) => left.line === right.line && left.column === right.column;

const notify = (id: string) => {
  for (const listener of documentListeners.get(id) ?? []) listener();
  for (const listener of anyListeners) listener();
};

/** Records where the cursor is in `documentId`; `sessionCursor` is that document's cursor in the session. */
export function setLiveCursor(documentId: string, cursor: SourceCursor, sessionCursor: SourceCursor) {
  const current = entries.get(documentId);
  if (current && current.base === sessionCursor && same(current.cursor, cursor)) return;
  entries.set(documentId, { cursor, base: sessionCursor });
  notify(documentId);
}

/** The cursor of `documentId`: the live one while it still belongs to `sessionCursor`, else the session's. */
export function resolveCursor(documentId: string, sessionCursor: SourceCursor): SourceCursor {
  const entry = entries.get(documentId);
  return entry && entry.base === sessionCursor ? entry.cursor : sessionCursor;
}

export function forgetLiveCursor(documentId: string) {
  if (entries.delete(documentId)) notify(documentId);
}

/** Subscribes to every cursor change, for persistence. */
export function subscribeToCursors(listener: () => void) {
  anyListeners.add(listener);
  return () => void anyListeners.delete(listener);
}

function subscribeToDocument(documentId: string, listener: () => void) {
  let listeners = documentListeners.get(documentId);
  if (!listeners) documentListeners.set(documentId, (listeners = new Set()));
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) documentListeners.delete(documentId);
  };
}

/** Re-renders only the calling component when the cursor of `documentId` moves. */
export function useLiveCursor(documentId: string, sessionCursor: SourceCursor): SourceCursor {
  return useSyncExternalStore(
    (listener) => subscribeToDocument(documentId, listener),
    () => resolveCursor(documentId, sessionCursor),
    () => sessionCursor,
  );
}

/** The session with each document's live cursor written in, for persistence. Returns `session` when none differ. */
export function withLiveCursors(session: WorkspaceSession): WorkspaceSession {
  let changed = false;
  const documents = session.documents.map((document) => {
    const cursor = resolveCursor(document.id, document.cursor);
    if (cursor === document.cursor) return document;
    changed = true;
    return { ...document, cursor };
  });
  return changed ? { ...session, documents } : session;
}
