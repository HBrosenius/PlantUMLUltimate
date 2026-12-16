import { DurableObject } from "cloudflare:workers";
import * as Y from "yjs";
import {
  CLOSE_ACCESS_DENIED,
  CLOSE_BAD_CREDENTIAL,
  CLOSE_RATE_LIMITED,
  CLOSE_ROOM_FULL,
  CLOSE_ROOM_REVOKED,
} from "../../../packages/shared/src/collaboration-close-codes";
import { validateCollaborationState } from "../../../packages/shared/src/collaboration-schema";

const ROOM_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const MAX_UPDATE_BYTES = 1_900_000; // Accept any valid complete room snapshot, including offline merges.
// Durable Object SQLite rows are limited to 2 MB. The compacted snapshot is a single row, so the whole
// document must stay below this. Appended update rows are each at most MAX_UPDATE_BYTES.
const MAX_DOCUMENT_BYTES = 1_900_000;
// Accepted updates are appended as small rows and folded into the snapshot once this many (or this many
// bytes) have accumulated, so a burst of tiny edits does not rewrite the whole room per message.
const COMPACT_AFTER_UPDATES = 100;
const COMPACT_AFTER_BYTES = 256_000;
const MAX_NAME_LENGTH = 60;
const COLLABORATION_PROTOCOL = "plantuml-collaboration";
// A revocation body is just the 43-character owner token; anything much larger is refused unread.
const MAX_REVOCATION_BODY_BYTES = 4_096;

/**
 * Refuses a well-formed WebSocket upgrade (allowed Origin, valid room id, offering our subprotocol) by accepting it
 * and closing straight away with an application code, so the browser can read why instead of seeing a bare 1006.
 * The socket is never registered with the Durable Object (no acceptWebSocket, no attachment, no state, no presence),
 * so it cannot hibernate, join the participant list or count toward budgets. Room ids are 256-bit random, so telling
 * "revoked" from "bad credential" does not meaningfully reveal whether a room exists. Only the subprotocol name is
 * echoed, never a credential. Anything else (not an upgrade, no subprotocol) keeps the plain HTTP refusal.
 */
function refuseUpgrade(request: Request, code: number, reason: string, httpStatus: number, error: string): Response {
  const offered = (request.headers.get("Sec-WebSocket-Protocol") ?? "").split(",").map((value) => value.trim());
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket" || !offered.includes(COLLABORATION_PROTOCOL))
    return Response.json({ error }, { status: httpStatus });
  const pair = new WebSocketPair();
  pair[1].accept();
  pair[1].close(code, reason);
  return new Response(null, {
    status: 101,
    webSocket: pair[0],
    headers: { "Sec-WebSocket-Protocol": COLLABORATION_PROTOCOL },
  });
}

class BodyTooLargeError extends Error {}

/** Compares room credentials without leaking through timing how many leading characters matched. */
function sameCredential(given: string | null | undefined, expected: string | undefined): boolean {
  if (!given || !expected || given.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1)
    difference |= given.charCodeAt(index) ^ expected.charCodeAt(index);
  return difference === 0;
}

/** Reads a request body as text, refusing it once it exceeds `limit` bytes without buffering the rest. */
async function limitedRequestText(request: Request, limit: number): Promise<string> {
  const statedLength = Number(request.headers.get("Content-Length") ?? 0);
  if (!Number.isFinite(statedLength) || statedLength > limit) throw new BodyTooLargeError();
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > limit) {
      await reader.cancel().catch(() => undefined);
      throw new BodyTooLargeError();
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

interface Participant {
  diagramId?: string;
  diagramName?: string;
  id: string;
  name: string;
  color: string;
  cursor?: { line: number; column: number } | undefined;
  selection?: { anchor: number; head: number } | undefined;
}

type CollaborationRole = "editor" | "viewer";

interface ConnectionAttachment {
  participant: Participant;
  role: CollaborationRole;
  owner: boolean;
  budget?: { window: number; messages: number; bytes: number };
}

function participantFrom(value: unknown, fallbackId: string): Participant | undefined {
  if (!value || typeof value !== "object") return undefined;
  const candidate = value as Partial<Participant>;
  const name = typeof candidate.name === "string" ? candidate.name.trim().slice(0, MAX_NAME_LENGTH) : "";
  const color =
    typeof candidate.color === "string" && /^#[0-9a-f]{6}$/i.test(candidate.color) ? candidate.color : "#64748b";
  const cursor = candidate.cursor;
  const selection = candidate.selection;
  return {
    id: typeof candidate.id === "string" && candidate.id.length <= 100 ? candidate.id : fallbackId,
    name: name || "Anonymous",
    color,
    ...(typeof candidate.diagramId === "string" && candidate.diagramId.length <= 100
      ? {
          diagramId: candidate.diagramId,
          diagramName: typeof candidate.diagramName === "string" ? candidate.diagramName.slice(0, 120) : "Diagram",
        }
      : {}),
    ...(cursor && Number.isFinite(cursor.line) && Number.isFinite(cursor.column)
      ? {
          cursor: {
            line: Math.max(1, Math.floor(cursor.line)),
            column: Math.max(1, Math.floor(cursor.column)),
          },
        }
      : {}),
    ...(selection && Number.isFinite(selection.anchor) && Number.isFinite(selection.head)
      ? {
          selection: {
            anchor: Math.max(0, Math.floor(selection.anchor)),
            head: Math.max(0, Math.floor(selection.head)),
          },
        }
      : {}),
  };
}

function messageBytes(message: string | ArrayBuffer): Uint8Array {
  return typeof message === "string" ? new TextEncoder().encode(message) : new Uint8Array(message);
}

function connectionFrom(value: unknown, fallbackId: string): ConnectionAttachment {
  if (value && typeof value === "object" && "participant" in value) {
    const candidate = value as Partial<ConnectionAttachment>;
    return {
      participant: participantFrom(candidate.participant, fallbackId)!,
      role: candidate.role === "viewer" ? "viewer" : "editor",
      owner: candidate.owner === true,
      ...(candidate.budget ? { budget: candidate.budget } : {}),
    };
  }
  return { participant: participantFrom(value, fallbackId)!, role: "editor", owner: false };
}

export class CollaborationRoom extends DurableObject<Env> {
  private document = new Y.Doc();
  private ownerToken: string | undefined;
  private editorToken: string | undefined;
  private viewerToken: string | undefined;
  private revoked = false;
  private expiresAt = 0;
  private presenceTimer: ReturnType<typeof setTimeout> | undefined;
  // Durable-state bookkeeping: the exact encoded size at the last snapshot plus the appended update rows.
  private snapshotBytes = 0;
  private appendedUpdates = 0;
  private appendedBytes = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS room_state (
          singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
          state BLOB NOT NULL,
          revision INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        )
      `);
      // Rooms stored before this table existed only have the room_state row and load unchanged.
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS room_updates (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          update_data BLOB NOT NULL
        )
      `);
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS room_access (
          singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
          owner_token TEXT NOT NULL,
          editor_token TEXT,
          viewer_token TEXT,
          revoked INTEGER NOT NULL DEFAULT 0
        )
      `);
      const accessColumns = this.ctx.storage.sql
        .exec<{ name: string }>("PRAGMA table_info(room_access)")
        .toArray()
        .map((column) => column.name);
      if (!accessColumns.includes("editor_token"))
        this.ctx.storage.sql.exec("ALTER TABLE room_access ADD COLUMN editor_token TEXT");
      if (!accessColumns.includes("viewer_token"))
        this.ctx.storage.sql.exec("ALTER TABLE room_access ADD COLUMN viewer_token TEXT");
      if (!accessColumns.includes("expires_at"))
        this.ctx.storage.sql.exec("ALTER TABLE room_access ADD COLUMN expires_at INTEGER NOT NULL DEFAULT 0");
      this.ctx.storage.sql.exec("UPDATE room_access SET expires_at = ? WHERE expires_at = 0", Date.now() + 86_400_000);
      const expiry = this.ctx.storage.sql
        .exec<{ expires_at: number }>("SELECT expires_at FROM room_access WHERE singleton = 1")
        .toArray()[0];
      this.expiresAt = expiry?.expires_at ?? 0;
      const access = this.ctx.storage.sql
        .exec<{ owner_token: string; editor_token: string | null; viewer_token: string | null; revoked: number }>(
          "SELECT owner_token, editor_token, viewer_token, revoked FROM room_access WHERE singleton = 1",
        )
        .toArray()[0];
      this.ownerToken = access?.owner_token;
      this.editorToken = access?.editor_token ?? undefined;
      this.viewerToken = access?.viewer_token ?? undefined;
      this.revoked = access?.revoked === 1;
      if (!this.revoked && this.expiresAt && (await this.ctx.storage.getAlarm()) === null)
        await this.ctx.storage.setAlarm(this.expiresAt);
      this.document = this.loadDurableDocument();
    });
  }

  /** Rebuilds a document from the last snapshot plus every appended update, i.e. exactly the accepted state. */
  private loadDurableDocument(): Y.Doc {
    const document = new Y.Doc();
    const sql = this.ctx.storage.sql;
    const stored = sql.exec<{ state: ArrayBuffer }>("SELECT state FROM room_state WHERE singleton = 1").toArray()[0];
    this.snapshotBytes = 0;
    this.appendedUpdates = 0;
    this.appendedBytes = 0;
    if (stored) {
      this.snapshotBytes = stored.state.byteLength;
      Y.applyUpdate(document, new Uint8Array(stored.state));
    }
    for (const row of sql.exec<{ update_data: ArrayBuffer }>("SELECT update_data FROM room_updates ORDER BY id")) {
      Y.applyUpdate(document, new Uint8Array(row.update_data));
      this.appendedUpdates++;
      this.appendedBytes += row.update_data.byteLength;
    }
    return document;
  }

  /** Writes the full state as the snapshot row and drops the appended update rows, atomically. */
  private persist(state = Y.encodeStateAsUpdate(this.document)): void {
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.sql.exec(
        `INSERT INTO room_state (singleton, state, revision, updated_at)
         VALUES (1, ?, 1, ?)
         ON CONFLICT(singleton) DO UPDATE SET
           state = excluded.state,
           revision = room_state.revision + 1,
           updated_at = excluded.updated_at`,
        state.buffer.slice(state.byteOffset, state.byteOffset + state.byteLength),
        Date.now(),
      );
      this.ctx.storage.sql.exec("DELETE FROM room_updates");
    });
    this.snapshotBytes = state.byteLength;
    this.appendedUpdates = 0;
    this.appendedBytes = 0;
  }

  private appendUpdate(update: Uint8Array): void {
    this.ctx.storage.sql.exec(
      "INSERT INTO room_updates (update_data) VALUES (?)",
      update.buffer.slice(update.byteOffset, update.byteOffset + update.byteLength),
    );
    this.appendedUpdates++;
    this.appendedBytes += update.byteLength;
  }

  /** Folds the appended updates into the snapshot; the live document is already the accepted state. */
  private compact(): void {
    if (this.revoked || !this.appendedUpdates) return;
    const state = Y.encodeStateAsUpdate(this.document);
    // The bound check at accept time makes this unreachable; keep the appended rows rather than exceed the row limit.
    if (state.byteLength <= MAX_DOCUMENT_BYTES) this.persist(state);
  }

  private participants(): Participant[] {
    return this.ctx.getWebSockets().map((socket) => {
      const connection = connectionFrom(socket.deserializeAttachment(), crypto.randomUUID());
      return { ...connection.participant, role: connection.role };
    });
  }

  private queuePresence(): void {
    if (this.presenceTimer) return;
    this.presenceTimer = setTimeout(() => {
      this.presenceTimer = undefined;
      this.broadcastPresence();
    }, 100);
  }

  async alarm(): Promise<void> {
    if (!this.expiresAt || Date.now() < this.expiresAt) {
      if (this.expiresAt) await this.ctx.storage.setAlarm(this.expiresAt);
      return;
    }
    this.ctx.storage.sql.exec("DELETE FROM room_state");
    this.ctx.storage.sql.exec("DELETE FROM room_updates");
    this.appendedUpdates = 0;
    this.appendedBytes = 0;
    this.snapshotBytes = 0;
    // Keep a small tombstone so old room IDs cannot be recreated with stale links.
    this.ctx.storage.sql.exec(
      "UPDATE room_access SET revoked = 1, owner_token = '', editor_token = NULL, viewer_token = NULL",
    );
    this.revoked = true;
    this.document.destroy();
    this.document = new Y.Doc();
    for (const socket of this.ctx.getWebSockets()) socket.close(4001, "Room expired");
  }

  private broadcastPresence(): void {
    if (this.revoked) return;
    const message = JSON.stringify({ type: "presence", participants: this.participants() });
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(message);
      } catch {
        // A hibernating socket may already be closing while presence is recomputed.
      }
    }
  }

  async fetch(request: Request): Promise<Response> {
    if (this.expiresAt && Date.now() >= this.expiresAt) await this.alarm();
    if (this.revoked) return refuseUpgrade(request, CLOSE_ROOM_REVOKED, "Room revoked", 410, "Room revoked");
    if (request.method === "POST") {
      let requestedOwnerToken: string;
      try {
        requestedOwnerToken = await limitedRequestText(request, MAX_REVOCATION_BODY_BYTES);
      } catch (error) {
        if (error instanceof BodyTooLargeError)
          return Response.json({ error: "Request body is too large" }, { status: 413 });
        throw error;
      }
      if (!sameCredential(requestedOwnerToken, this.ownerToken))
        return Response.json({ error: "Invalid owner credential" }, { status: 403 });
      this.revoked = true;
      this.ctx.storage.sql.exec("UPDATE room_access SET revoked = 1 WHERE singleton = 1");
      this.ctx.storage.sql.exec("DELETE FROM room_state WHERE singleton = 1");
      this.ctx.storage.sql.exec("DELETE FROM room_updates");
      for (const peer of this.ctx.getWebSockets()) {
        try {
          peer.send(JSON.stringify({ type: "room-revoked" }));
          peer.close(4001, "Room link revoked");
        } catch {
          // The revoked flag still prevents a peer that closed concurrently from reconnecting.
        }
      }
      return new Response(null, { status: 204 });
    }
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return Response.json({ error: "WebSocket upgrade required" }, { status: 426 });
    }
    if (this.ctx.getWebSockets().length >= 32)
      return refuseUpgrade(request, CLOSE_ROOM_FULL, "Room is full", 429, "Room connection limit reached");
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    const protocols = (request.headers.get("Sec-WebSocket-Protocol") ?? "").split(",").map((value) => value.trim());
    if (!protocols.includes(COLLABORATION_PROTOCOL))
      return Response.json({ error: "Collaboration protocol required" }, { status: 400 });
    const credential = (kind: string) =>
      protocols.find((value) => value.startsWith(`${kind}.`))?.slice(kind.length + 1) ?? null;
    const requestedOwnerToken = credential("owner");
    const requestedEditorToken = credential("editor");
    const requestedViewerToken = credential("viewer");
    const validToken = (value: string | null): value is string => Boolean(value && /^[A-Za-z0-9_-]{43}$/.test(value));
    if (
      !this.ownerToken &&
      validToken(requestedOwnerToken) &&
      validToken(requestedEditorToken) &&
      validToken(requestedViewerToken)
    ) {
      this.ownerToken = requestedOwnerToken;
      this.editorToken = requestedEditorToken;
      this.viewerToken = requestedViewerToken;
      this.ctx.storage.sql.exec(
        "INSERT INTO room_access (singleton, owner_token, editor_token, viewer_token, revoked) VALUES (1, ?, ?, ?, 0)",
        requestedOwnerToken,
        requestedEditorToken,
        requestedViewerToken,
      );
      this.expiresAt = Date.now() + 86_400_000;
      this.ctx.storage.sql.exec("UPDATE room_access SET expires_at = ? WHERE singleton = 1", this.expiresAt);
      await this.ctx.storage.setAlarm(this.expiresAt);
      this.persist();
    }
    const accessToken = credential("access");
    const owner = sameCredential(requestedOwnerToken, this.ownerToken);
    const role: CollaborationRole | undefined = owner
      ? "editor"
      : sameCredential(accessToken, this.editorToken)
        ? "editor"
        : sameCredential(accessToken, this.viewerToken)
          ? "viewer"
          : undefined;
    if (!role)
      return refuseUpgrade(request, CLOSE_BAD_CREDENTIAL, "Invalid room credential", 403, "Invalid room credential");
    const participant = participantFrom(
      {
        id: crypto.randomUUID(),
        name: "Anonymous",
        color: "#64748b",
      },
      crypto.randomUUID(),
    )!;
    server.serializeAttachment({ participant, role, owner } satisfies ConnectionAttachment);
    this.ctx.acceptWebSocket(server);
    server.send(Y.encodeStateAsUpdate(this.document));
    this.broadcastPresence();
    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: { "Sec-WebSocket-Protocol": COLLABORATION_PROTOCOL },
    });
  }

  webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): void {
    if (this.revoked || (this.expiresAt && Date.now() >= this.expiresAt))
      return socket.close(4001, "Room expired or revoked");
    const currentBudget = connectionFrom(socket.deserializeAttachment(), crypto.randomUUID());
    const window = Math.floor(Date.now() / 10_000);
    const budget = currentBudget.budget?.window === window ? currentBudget.budget : { window, messages: 0, bytes: 0 };
    budget.messages++;
    budget.bytes += typeof message === "string" ? message.length * 2 : message.byteLength;
    socket.serializeAttachment({ ...currentBudget, budget });
    const roomMessages = this.ctx.getWebSockets().reduce((sum, peer) => {
      const b = connectionFrom(peer.deserializeAttachment(), "").budget;
      return sum + (b?.window === window ? b.messages : 0);
    }, 0);
    if (budget.messages > 600 || budget.bytes > 10_000_000 || roomMessages > 3_000)
      return socket.close(CLOSE_RATE_LIMITED, "Collaboration traffic budget exceeded");
    if (typeof message === "string") {
      if (message.length > 4_096) return socket.close(1009, "Presence message too large");
      try {
        const parsed: unknown = JSON.parse(message);
        if (!parsed || typeof parsed !== "object") return;
        if ((parsed as { type?: unknown }).type !== "presence") return;
        const current = connectionFrom(socket.deserializeAttachment(), crypto.randomUUID());
        const participant = participantFrom((parsed as { participant?: unknown }).participant, current.participant.id);
        if (!participant) return;
        socket.serializeAttachment({
          ...current,
          participant: { ...participant, id: current.participant.id },
        } satisfies ConnectionAttachment);
        this.queuePresence();
      } catch {
        socket.close(1007, "Invalid JSON");
      }
      return;
    }
    const connection = connectionFrom(socket.deserializeAttachment(), crypto.randomUUID());
    if (connection.role === "viewer") return socket.close(CLOSE_ACCESS_DENIED, "Read-only collaboration");
    const update = messageBytes(message);
    if (update.byteLength > MAX_UPDATE_BYTES) return socket.close(1009, "Document update too large");
    // Apply straight to the live document so the cost is proportional to the update, not the room. Y.applyUpdate
    // can merge part of a malformed update before throwing, so any failure rebuilds the live document from the
    // durable (accepted) state before anything is broadcast or persisted.
    try {
      this.document.transact(() => Y.applyUpdate(this.document, update), "client-update");
      validateCollaborationState(this.document);
      // An exact full encode is only needed when the bound (last exact size + appended bytes + this update)
      // could reach the limit, or when it is time to compact anyway.
      const bound = this.snapshotBytes + this.appendedBytes + update.byteLength;
      const compactNow =
        bound > MAX_DOCUMENT_BYTES ||
        this.appendedUpdates + 1 >= COMPACT_AFTER_UPDATES ||
        this.appendedBytes + update.byteLength >= COMPACT_AFTER_BYTES;
      if (compactNow) {
        const state = Y.encodeStateAsUpdate(this.document);
        if (state.byteLength > MAX_DOCUMENT_BYTES) {
          this.rollbackLiveDocument();
          return socket.close(1009, "Document is too large");
        }
        this.persist(state);
      } else {
        this.appendUpdate(update);
      }
      const author = connection.participant;
      const authorMessage = JSON.stringify({ type: "update-author", participant: author });
      for (const peer of this.ctx.getWebSockets()) {
        if (peer === socket) continue;
        try {
          peer.send(authorMessage);
          peer.send(update);
        } catch {
          // Ignore peers that closed between enumeration and delivery.
        }
      }
    } catch {
      this.rollbackLiveDocument();
      socket.close(1007, "Invalid document update");
    }
  }

  private rollbackLiveDocument(): void {
    const previous = this.document;
    this.document = this.loadDurableDocument();
    previous.destroy();
  }

  webSocketClose(socket?: WebSocket): void {
    // Last editor leaving: fold the appended updates into one snapshot so the next load is a single row.
    if (!this.ctx.getWebSockets().some((peer) => peer !== socket)) this.compact();
    this.broadcastPresence();
  }

  webSocketError(): void {
    this.broadcastPresence();
  }
}

function allowedOrigin(request: Request, env: Env): boolean {
  const origin = request.headers.get("Origin");
  return Boolean(
    origin &&
    env.ALLOWED_ORIGINS.split(",")
      .map((value) => value.trim())
      .includes(origin),
  );
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health") return Response.json({ status: "ok" });
    const match = /^\/rooms\/([^/]+)$/.exec(url.pathname);
    if (!match || !ROOM_PATTERN.test(match[1]!)) return Response.json({ error: "Not found" }, { status: 404 });
    if (!allowedOrigin(request, env)) return Response.json({ error: "Origin not allowed" }, { status: 403 });
    if (request.method === "OPTIONS")
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": request.headers.get("Origin")!,
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
          Vary: "Origin",
        },
      });
    const key = request.headers.get("CF-Connecting-IP") ?? "local";
    const limiter = (request.headers.get("Sec-WebSocket-Protocol") ?? "").includes("owner.")
      ? env.ROOM_CREATION_LIMITER
      : env.ROOM_REQUEST_LIMITER;
    if (!(await limiter.limit({ key })).success)
      return Response.json({ error: "Too many room requests" }, { status: 429 });
    try {
      const response = await env.COLLABORATION_ROOM.getByName(match[1]!).fetch(request);
      if (request.method !== "POST") return response;
      const headers = new Headers(response.headers);
      headers.set("Access-Control-Allow-Origin", request.headers.get("Origin")!);
      headers.set("Vary", "Origin");
      return new Response(response.body, { status: response.status, headers });
    } catch (error) {
      console.error(
        JSON.stringify({
          message: "Collaboration room request failed",
          error: error instanceof Error ? error.message : String(error),
        }),
      );
      return Response.json({ error: "Collaboration service unavailable" }, { status: 503 });
    }
  },
} satisfies ExportedHandler<Env>;
