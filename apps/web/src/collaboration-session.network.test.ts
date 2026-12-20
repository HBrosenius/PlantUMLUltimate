// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { CollaborationSession } from "./collaboration-session";
import { SharedDocumentModel, type SharedDocument } from "./collaboration-document";
import type { CollaborationParticipant, CollaborationRole, CollaborationCredentials } from "./collaboration";

class Socket {
  static OPEN = 1;
  static CONNECTING = 0;
  static instances: Socket[] = [];
  readyState = 0;
  binaryType = "";
  onopen?: () => void;
  onclose?: (event: { code: number }) => void;
  onmessage?: (event: { data: string | ArrayBuffer }) => void;
  onerror?: () => void;
  send = vi.fn();
  constructor(
    readonly url: string,
    readonly protocols: string[],
  ) {
    Socket.instances.push(this);
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  close(code = 1000) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

const me: CollaborationParticipant = { id: "me", name: "Me", color: "#112233" };
const last = () => Socket.instances.at(-1)!;
const sentPresence = (socket: Socket) =>
  socket.send.mock.calls.flatMap(([m]) => (typeof m === "string" ? [JSON.parse(m)] : []));
const sentUpdates = (socket: Socket) => socket.send.mock.calls.flatMap(([m]) => (typeof m === "string" ? [] : [m]));
const buffer = (update: Uint8Array) =>
  update.buffer.slice(update.byteOffset, update.byteOffset + update.byteLength) as ArrayBuffer;

function diagram(id: string, source: string) {
  return {
    id: `00000000-0000-4000-8000-00000000000${id.slice(1)}`,
    name: `Diagram ${id}`,
    documentId: `00000000-0000-4000-8000-00000000000${id.slice(1)}`,
    kind: "sequence",
    source,
    settings: { resourceCapacities: {} },
    historyPolicy: { maxVersions: 10, maxLogicalBytes: 1024 * 1024 },
  } as never;
}
const D1 = "00000000-0000-4000-8000-000000000001";
const sharedDoc = (...sources: string[]): SharedDocument => ({
  id: "00000000-0000-4000-8000-0000000000aa",
  name: "Project",
  diagrams: sources.map((source, index) => diagram(`d${index + 1}`, source)),
  elements: [],
  links: [],
});

interface Harness {
  session: CollaborationSession;
  states: string[];
  sources: string[];
  participants: CollaborationParticipant[][];
  edits: Array<{ participant: CollaborationParticipant; source: string; range: { from: number; to: number } }>;
  documents: SharedDocument[];
  diagramEdits: Array<{ who: string; id: string; range: { from: number; to: number } }>;
}

function open(
  options: {
    role?: CollaborationRole;
    credentials?: CollaborationCredentials;
    initial?: string;
    shared?: SharedDocument;
    endpoint?: string;
  } = {},
): Harness {
  const h = { states: [], sources: [], participants: [], edits: [], documents: [], diagramEdits: [] } as Omit<
    Harness,
    "session"
  >;
  const session = new CollaborationSession(
    options.endpoint ?? "https://collab.example.test/base/",
    "room-1",
    options.initial ?? "",
    me,
    (source) => h.sources.push(source),
    (state) => h.states.push(state),
    (list) => h.participants.push(list),
    (participant, source, range) => h.edits.push({ participant, source, range }),
    options.role ?? "editor",
    options.credentials ?? { accessToken: "acc" },
    {
      initial: options.shared,
      onDocument: (document) => h.documents.push(document),
      onDiagramEdit: (participant, d, range) => h.diagramEdits.push({ who: participant.id, id: d.id, range }),
    },
  );
  return { session, ...h };
}

/** The room's state as the server would send it. */
function remoteWithSource(text: string) {
  const doc = new Y.Doc();
  doc.getText("source").insert(0, text);
  return doc;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", Socket);
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Socket.instances = [];
});

describe("connection setup", () => {
  it("connects over wss with the room path and offers every credential as a subprotocol", () => {
    const h = open({
      credentials: { accessToken: "a", ownerToken: "o", editorToken: "e", viewerToken: "v" },
    });
    expect(last().url).toBe("wss://collab.example.test/base/rooms/room-1");
    expect(last().protocols).toEqual(["plantuml-collaboration", "access.a", "owner.o", "editor.e", "viewer.v"]);
    expect(last().binaryType).toBe("arraybuffer");
    expect(h.states).toEqual(["connecting"]);
    h.session.stop();
  });

  it("keeps plain ws for http endpoints and sends no credentials it does not have", () => {
    const h = open({ endpoint: "http://localhost:8787", credentials: {} });
    expect(last().url).toBe("ws://localhost:8787/rooms/room-1");
    expect(last().protocols).toEqual(["plantuml-collaboration"]);
    h.session.stop();
  });

  it("announces itself once the socket opens", () => {
    const h = open();
    last().open();
    expect(sentPresence(last())).toEqual([{ type: "presence", participant: me }]);
    h.session.stop();
  });

  it("waits while the browser is offline and connects when it comes back", () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    const h = open();
    expect(Socket.instances).toHaveLength(0);
    expect(h.states).toEqual(["offline"]);
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    window.dispatchEvent(new Event("online"));
    expect(Socket.instances).toHaveLength(1);
    h.session.stop();
  });
});

describe("remote messages", () => {
  it("sanitises presence lists: drops invalid entries, truncates names, defaults role, validates numbers", () => {
    const h = open();
    last().open();
    last().onmessage?.({
      data: JSON.stringify({
        type: "presence",
        participants: [
          null,
          { id: 5 },
          { id: "x".repeat(101) },
          {
            id: "p1",
            name: "n".repeat(80),
            color: "red;background:url(javascript:alert(1))",
            diagramId: "d1",
            diagramName: "N".repeat(200),
            role: "viewer",
            cursor: { line: 1, column: 2 },
            selection: { anchor: 3, head: 4 },
          },
          { id: "p2", name: 12, cursor: { line: "a", column: 1 }, selection: { anchor: NaN, head: 1 }, diagramId: 7 },
        ],
      }),
    });
    const [p1, p2] = h.participants.at(-1)!;
    expect(h.participants.at(-1)).toHaveLength(2);
    expect(p1!.name).toHaveLength(60);
    expect(p1!.color).not.toContain("javascript");
    expect(p1).toMatchObject({
      diagramId: "d1",
      role: "viewer",
      cursor: { line: 1, column: 2 },
      selection: { anchor: 3, head: 4 },
    });
    expect(p1!.diagramName).toHaveLength(120);
    expect(p2).toMatchObject({ id: "p2", name: "Anonymous", role: "editor" });
    expect(p2).not.toHaveProperty("cursor");
    expect(p2).not.toHaveProperty("selection");
    expect(p2).not.toHaveProperty("diagramId");
    h.session.stop();
  });

  it("ignores malformed JSON and unknown message types", () => {
    const h = open();
    last().open();
    expect(() => last().onmessage?.({ data: "{not json" })).not.toThrow();
    last().onmessage?.({ data: JSON.stringify({ type: "mystery" }) });
    last().onmessage?.({ data: JSON.stringify({ type: "presence", participants: "nope" }) });
    last().onmessage?.({ data: "null" });
    expect(h.participants).toHaveLength(0);
    h.session.stop();
  });

  it("closes the socket with the revoked code when the room is revoked and does not reconnect", () => {
    const h = open();
    const socket = last();
    socket.open();
    socket.onmessage?.({ data: JSON.stringify({ type: "room-revoked" }) });
    expect(h.states.at(-1)).toBe("revoked");
    expect(h.participants.at(-1)).toEqual([]);
    vi.advanceTimersByTime(60_000);
    expect(Socket.instances).toHaveLength(1);
    h.session.stop();
  });

  it("fails with invalid-state on garbage binary data", () => {
    const h = open();
    last().open();
    last().onmessage?.({ data: new Uint8Array([255, 255, 255, 1, 2, 3]).buffer });
    expect(h.states.at(-1)).toBe("invalid-state");
    vi.advanceTimersByTime(60_000);
    expect(Socket.instances).toHaveLength(1);
    h.session.stop();
  });

  it("ignores messages from a replaced socket", () => {
    const h = open();
    const old = last();
    old.open();
    old.close(1006);
    vi.advanceTimersByTime(2_000);
    expect(Socket.instances).toHaveLength(2);
    old.onmessage?.({ data: JSON.stringify({ type: "presence", participants: [{ id: "ghost" }] }) });
    expect(h.participants).toHaveLength(0);
    h.session.stop();
  });
});

describe("synchronisation", () => {
  it("the owner seeds an empty room with the local source and uploads only the delta", () => {
    const h = open({ credentials: { ownerToken: "o" }, initial: "@startuml\n@enduml" });
    const socket = last();
    socket.open();
    socket.onmessage?.({ data: buffer(Y.encodeStateAsUpdate(new Y.Doc())) });
    expect(h.states.at(-1)).toBe("connected");
    const uploaded = new Y.Doc();
    for (const update of sentUpdates(socket)) Y.applyUpdate(uploaded, update);
    expect(uploaded.getText("source").toString()).toBe("@startuml\n@enduml");
    h.session.stop();
  });

  it("a joining editor never uploads its own document into the room", () => {
    const h = open({ credentials: { editorToken: "e" }, initial: "local only" });
    const socket = last();
    socket.open();
    socket.onmessage?.({ data: buffer(Y.encodeStateAsUpdate(new Y.Doc())) });
    const uploaded = new Y.Doc();
    for (const update of sentUpdates(socket)) Y.applyUpdate(uploaded, update);
    expect(uploaded.getText("source").toString()).toBe("");
    h.session.stop();
  });

  it("a viewer never sends anything but presence", () => {
    const h = open({ role: "viewer", credentials: { viewerToken: "v" } });
    const socket = last();
    socket.open();
    socket.onmessage?.({ data: buffer(Y.encodeStateAsUpdate(remoteWithSource("hello"))) });
    expect(h.states.at(-1)).toBe("connected");
    expect(sentUpdates(socket)).toHaveLength(0);
    h.session.applySource("tampered");
    expect(sentUpdates(socket)).toHaveLength(0);
    expect(h.sources.at(-1)).toBe("hello");
    h.session.stop();
  });

  it("reports remote source edits with the author and changed range", () => {
    const h = open({ credentials: { editorToken: "e" } });
    const socket = last();
    socket.open();
    const remote = remoteWithSource("abc");
    socket.onmessage?.({ data: buffer(Y.encodeStateAsUpdate(remote)) });
    expect(h.edits).toHaveLength(0);
    const before = Y.encodeStateVector(remote);
    remote.getText("source").insert(3, "def");
    socket.onmessage?.({
      data: JSON.stringify({ type: "update-author", participant: { id: "peer", name: "Peer", color: "#abcdef" } }),
    });
    socket.onmessage?.({ data: buffer(Y.encodeStateAsUpdate(remote, before)) });
    expect(h.sources.at(-1)).toBe("abcdef");
    expect(h.edits).toHaveLength(1);
    expect(h.edits[0]).toMatchObject({ participant: { id: "peer" }, source: "abcdef", range: { from: 3, to: 6 } });
    h.session.stop();
  });

  it("does not report an edit without an author announcement", () => {
    const h = open({ credentials: { editorToken: "e" } });
    const socket = last();
    socket.open();
    const remote = remoteWithSource("abc");
    socket.onmessage?.({ data: buffer(Y.encodeStateAsUpdate(remote)) });
    const before = Y.encodeStateVector(remote);
    remote.getText("source").insert(3, "x");
    socket.onmessage?.({ data: buffer(Y.encodeStateAsUpdate(remote, before)) });
    expect(h.edits).toHaveLength(0);
    h.session.stop();
  });

  it("applySource sends a minimal local edit once synchronised and reports it", () => {
    const h = open({ credentials: { editorToken: "e" } });
    const socket = last();
    socket.open();
    h.session.applySource("before sync");
    expect(sentUpdates(socket)).toHaveLength(0);
    socket.onmessage?.({ data: buffer(Y.encodeStateAsUpdate(remoteWithSource("hello world"))) });
    const sentBefore = sentUpdates(socket).length;
    h.session.applySource("hello world");
    expect(sentUpdates(socket)).toHaveLength(sentBefore);
    h.session.applySource("hello brave world");
    expect(sentUpdates(socket).length).toBe(sentBefore + 1);
    expect(h.edits.at(-1)).toMatchObject({ participant: { id: "me" }, source: "hello brave world" });
    h.session.applySource("hello");
    expect(h.sources.at(-1)).toBe("hello");
    h.session.stop();
  });

  it("applyDocument is ignored before sync, for viewers, and when the room is a plain-source room", () => {
    const h = open({ credentials: { ownerToken: "o" }, shared: sharedDoc("a") });
    h.session.applyDocument(sharedDoc("x"));
    const socket = last();
    socket.open();
    socket.onmessage?.({ data: buffer(Y.encodeStateAsUpdate(new Y.Doc())) });
    // The owner seeded the shared document, so it is now a project room.
    expect(h.states.at(-1)).toBe("connected");
    const before = sentUpdates(socket).length;
    h.session.applyDocument(sharedDoc("a edited"));
    expect(sentUpdates(socket).length).toBe(before + 1);
    expect(h.diagramEdits).toEqual([{ who: "me", id: D1, range: { from: 1, to: 8 } }]);
    h.session.stop();

    const plain = open({ credentials: { editorToken: "e" } });
    const s2 = last();
    s2.open();
    s2.onmessage?.({ data: buffer(Y.encodeStateAsUpdate(new Y.Doc())) });
    const n = sentUpdates(s2).length;
    plain.session.applyDocument(sharedDoc("x"));
    expect(sentUpdates(s2).length).toBe(n);
    plain.session.stop();
  });

  it("publishes remote project changes and attributes diagram edits to the announced author", () => {
    const h = open({ credentials: { editorToken: "e" } });
    const socket = last();
    socket.open();
    const remote = new Y.Doc();
    new SharedDocumentModel(remote).apply(sharedDoc("one"));
    socket.onmessage?.({ data: buffer(Y.encodeStateAsUpdate(remote)) });
    expect(h.documents.at(-1)?.diagrams[0]?.source).toBe("one");
    // Project rooms do not use the plain source callback.
    expect(h.sources).toHaveLength(0);

    const before = Y.encodeStateVector(remote);
    new SharedDocumentModel(remote).apply(sharedDoc("one two"), sharedDoc("one"));
    socket.onmessage?.({
      data: JSON.stringify({ type: "update-author", participant: { id: "peer", name: "P", color: "#fff" } }),
    });
    socket.onmessage?.({ data: buffer(Y.encodeStateAsUpdate(remote, before)) });
    expect(h.documents.at(-1)?.diagrams[0]?.source).toBe("one two");
    expect(h.diagramEdits).toEqual([{ who: "peer", id: D1, range: { from: 3, to: 7 } }]);
    h.session.stop();
  });
});

describe("reconnection", () => {
  it("backs off exponentially and gives up as unavailable after six failed attempts", () => {
    const h = open();
    for (let attempt = 0; attempt < 6; attempt += 1) {
      last().close(1006);
      expect(h.states.at(-1)).toBe("offline");
      vi.advanceTimersByTime(30_000);
    }
    expect(Socket.instances).toHaveLength(7);
    last().close(1006);
    expect(h.states.at(-1)).toBe("unavailable");
    vi.advanceTimersByTime(60_000);
    expect(Socket.instances).toHaveLength(7);
    h.session.stop();
  });

  it("resets the attempt counter after a successful sync", () => {
    const h = open();
    last().close(1006);
    vi.advanceTimersByTime(2_000);
    last().open();
    last().onmessage?.({ data: buffer(Y.encodeStateAsUpdate(new Y.Doc())) });
    expect(h.states.at(-1)).toBe("connected");
    last().close(1006);
    expect(h.states.at(-1)).toBe("offline");
    vi.advanceTimersByTime(1_100);
    expect(Socket.instances).toHaveLength(3);
    h.session.stop();
  });

  it("an error closes the socket so the normal retry path runs", () => {
    const h = open();
    last().onerror?.();
    expect(h.states.at(-1)).toBe("offline");
    h.session.stop();
  });

  it("goes offline on the offline event and reconnects immediately on online", () => {
    const h = open();
    last().open();
    window.dispatchEvent(new Event("offline"));
    expect(h.states).toContain("offline");
    window.dispatchEvent(new Event("online"));
    expect(Socket.instances.length).toBeGreaterThanOrEqual(2);
    // A live socket is left alone.
    const count = Socket.instances.length;
    last().readyState = 1;
    window.dispatchEvent(new Event("online"));
    expect(Socket.instances).toHaveLength(count);
    h.session.stop();
  });

  it("ignores online/offline after a permanent failure", () => {
    const h = open();
    last().close(4001);
    const states = h.states.length;
    window.dispatchEvent(new Event("offline"));
    window.dispatchEvent(new Event("online"));
    expect(h.states).toHaveLength(states);
    expect(Socket.instances).toHaveLength(1);
    h.session.stop();
  });

  it("treats a rate-limit after a long healthy connection as a fresh burst", () => {
    const h = open();
    const first = last();
    first.open();
    first.onmessage?.({ data: buffer(Y.encodeStateAsUpdate(new Y.Doc())) });
    first.close(4008);
    vi.advanceTimersByTime(8_000);
    const second = last();
    second.open();
    second.onmessage?.({ data: buffer(Y.encodeStateAsUpdate(new Y.Doc())) });
    vi.advanceTimersByTime(61_000);
    second.close(4008);
    vi.advanceTimersByTime(8_000);
    expect(Socket.instances).toHaveLength(3);
    h.session.stop();
  });
});

describe("presence updates", () => {
  it("updateSelection batches presence messages for 50 ms", () => {
    const h = open();
    last().open();
    const base = sentPresence(last()).length;
    h.session.updateSelection(1, 1, 0, 0);
    h.session.updateSelection(2, 5, 3, 9);
    expect(sentPresence(last())).toHaveLength(base);
    vi.advanceTimersByTime(60);
    const sent = sentPresence(last());
    expect(sent).toHaveLength(base + 1);
    expect(sent.at(-1).participant).toMatchObject({
      cursor: { line: 2, column: 5 },
      selection: { anchor: 3, head: 9 },
    });
    h.session.stop();
  });

  it("updateDiagram only announces actual changes", () => {
    const h = open();
    last().open();
    const base = sentPresence(last()).length;
    h.session.updateDiagram(undefined, undefined);
    expect(sentPresence(last())).toHaveLength(base);
    h.session.updateDiagram("d2", "Second");
    expect(sentPresence(last())).toHaveLength(base + 1);
    expect(sentPresence(last()).at(-1).participant).toMatchObject({ diagramId: "d2", diagramName: "Second" });
    h.session.updateDiagram("d2", "Second");
    expect(sentPresence(last())).toHaveLength(base + 1);
    h.session.stop();
  });

  it("does not send presence on a socket that is not open", () => {
    const h = open();
    h.session.updateDiagram("d", "D");
    expect(sentPresence(last())).toHaveLength(0);
    h.session.stop();
  });
});

describe("revokeRoom and stop", () => {
  it("refuses to revoke without the owner token and never calls the network", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const h = open({ credentials: { editorToken: "e" } });
    await expect(h.session.revokeRoom()).rejects.toThrow("Only the room owner");
    expect(fetchMock).not.toHaveBeenCalled();
    h.session.stop();
  });

  it("posts the owner token as plain text to the http room URL", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    const h = open({ credentials: { ownerToken: "secret-owner" } });
    await h.session.revokeRoom();
    expect(fetchMock).toHaveBeenCalledWith("https://collab.example.test/base/rooms/room-1", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "secret-owner",
    });
    h.session.stop();
  });

  it("surfaces server rejections with the status but never the token", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 403 }));
    const h = open({ credentials: { ownerToken: "secret-owner" } });
    const error = await h.session.revokeRoom().catch((e: Error) => e);
    expect((error as Error).message).toBe("Could not revoke collaboration link (403)");
    expect((error as Error).message).not.toContain("secret-owner");
    h.session.stop();
  });

  it("stop closes the socket, cancels timers and silences later events", () => {
    const h = open();
    const socket = last();
    socket.open();
    h.session.updateSelection(1, 1, 0, 0);
    h.session.stop();
    expect(socket.readyState).toBe(3);
    vi.advanceTimersByTime(120_000);
    expect(Socket.instances).toHaveLength(1);
    window.dispatchEvent(new Event("online"));
    expect(Socket.instances).toHaveLength(1);
    expect(h.states).not.toContain("unavailable");
  });
});
