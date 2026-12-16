import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { CollaborationRoom } from "../src/index";

let testIp = 0;
const room = "a".repeat(43);

async function connect(
  roomId: string,
  credentials?: { owner?: string; editor?: string; viewer?: string; access?: string },
): Promise<WebSocket> {
  const url = new URL(`https://collaboration.example/rooms/${roomId}`);
  const protocols = [
    "plantuml-collaboration",
    ...Object.entries(credentials ?? {}).flatMap(([name, value]) => (value ? [`${name}.${value}`] : [])),
  ];
  const response = await exports.default.fetch(
    new Request(url, {
      headers: {
        "CF-Connecting-IP": `192.0.2.${++testIp}`,
        Origin: "http://localhost:5173",
        Upgrade: "websocket",
        "Sec-WebSocket-Protocol": protocols.join(", "),
      },
    }),
  );
  expect(response.status).toBe(101);
  const socket = response.webSocket;
  expect(socket).toBeDefined();
  socket!.accept();
  return socket!;
}

async function roomResponse(roomId: string, access?: string): Promise<Response> {
  const url = new URL(`https://collaboration.example/rooms/${roomId}`);
  return exports.default.fetch(
    new Request(url, {
      headers: {
        "CF-Connecting-IP": `192.0.2.${++testIp}`,
        Origin: "http://localhost:5173",
        Upgrade: "websocket",
        "Sec-WebSocket-Protocol": ["plantuml-collaboration", ...(access ? [`access.${access}`] : [])].join(", "),
      },
    }),
  );
}

function nextBinary(socket: WebSocket): Promise<Uint8Array> {
  return new Promise((resolve) => {
    const listener = (event: MessageEvent) => {
      if (typeof event.data === "string") return;
      socket.removeEventListener("message", listener);
      if (event.data instanceof ArrayBuffer) resolve(new Uint8Array(event.data));
      else if (ArrayBuffer.isView(event.data))
        resolve(new Uint8Array(event.data.buffer, event.data.byteOffset, event.data.byteLength));
      else void (event.data as Blob).arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)));
    };
    socket.addEventListener("message", listener);
  });
}

function nextJsonMessage<T>(socket: WebSocket, type: string): Promise<T> {
  return new Promise((resolve) => {
    const listener = (event: MessageEvent) => {
      if (typeof event.data !== "string") return;
      const message = JSON.parse(event.data) as { type?: string };
      if (message.type !== type) return;
      socket.removeEventListener("message", listener);
      resolve(message as T);
    };
    socket.addEventListener("message", listener);
  });
}

/** Reads what a refused-but-accepted handshake delivers: every message that arrives, then the close event. */
async function refusal(response: Response): Promise<{ messages: unknown[]; code: number; reason: string }> {
  expect(response.status).toBe(101);
  expect(response.headers.get("Sec-WebSocket-Protocol")).toBe("plantuml-collaboration");
  const socket = response.webSocket!;
  const messages: unknown[] = [];
  const closed = new Promise<CloseEvent>((resolve) => socket.addEventListener("close", resolve, { once: true }));
  socket.addEventListener("message", (event) => messages.push(event.data));
  socket.accept();
  const event = await closed;
  return { messages, code: event.code, reason: event.reason };
}

describe("collaboration Worker", () => {
  it("rejects valid binary updates with invalid document values without persisting them", async () => {
    const roomId = "z".repeat(43);
    const editorToken = "e".repeat(43);
    const owner = await connect(roomId, { owner: "o".repeat(43), editor: editorToken, viewer: "v".repeat(43) });
    await nextBinary(owner);
    const closed = new Promise<CloseEvent>((resolve) => owner.addEventListener("close", resolve));
    const malformed = new Y.Doc();
    malformed.getMap("document-diagrams").set("bad", "not-a-map");
    owner.send(Y.encodeStateAsUpdate(malformed));
    expect((await closed).code).toBe(1007);
    const later = await connect(roomId, { access: editorToken });
    const persisted = new Y.Doc();
    Y.applyUpdate(persisted, await nextBinary(later));
    expect(persisted.getMap("document-diagrams").size).toBe(0);
    later.close(1000);
  });
  it("reports health without creating a room", async () => {
    const response = await exports.default.fetch(new Request("https://collaboration.example/health"));
    await expect(response.json()).resolves.toEqual({ status: "ok" });
  });

  it("rejects invalid rooms and untrusted origins", async () => {
    expect((await exports.default.fetch(new Request("https://collaboration.example/rooms/short"))).status).toBe(404);
    expect((await exports.default.fetch(new Request(`https://collaboration.example/rooms/${room}`))).status).toBe(403);
  });

  it("creates isolated room objects", async () => {
    const first = env.COLLABORATION_ROOM.getByName(room);
    const second = env.COLLABORATION_ROOM.getByName("b".repeat(43));
    expect(first.id.equals(second.id)).toBe(false);
  });

  it("synchronizes and persists Yjs document updates", async () => {
    const roomId = "c".repeat(43);
    const ownerToken = "o".repeat(43);
    const editorToken = "e".repeat(43);
    const viewerToken = "v".repeat(43);
    const sender = await connect(roomId, { owner: ownerToken, editor: editorToken, viewer: viewerToken });
    await nextBinary(sender);

    const receiver = await connect(roomId, { access: editorToken });
    await nextBinary(receiver);
    const updateReceived = nextBinary(receiver);
    const authorReceived = nextJsonMessage<{ participant: { name: string } }>(receiver, "update-author");
    sender.send(
      JSON.stringify({
        type: "presence",
        participant: { id: "sender", name: "Alice", color: "#2563eb", selection: { anchor: 2, head: 8 } },
      }),
    );
    const document = new Y.Doc();
    document.getText("source").insert(0, "@startuml\nAlice -> Bob\n@enduml");
    sender.send(Y.encodeStateAsUpdate(document));
    await expect(authorReceived).resolves.toMatchObject({ participant: { name: "Alice" } });
    const update = await updateReceived;
    const synchronized = new Y.Doc();
    Y.applyUpdate(synchronized, update);
    expect(synchronized.getText("source").toString()).toContain("Alice -> Bob");

    sender.close(1000, "test complete");
    receiver.close(1000, "test complete");
    const reconnected = await connect(roomId, { access: editorToken });
    const persisted = new Y.Doc();
    Y.applyUpdate(persisted, await nextBinary(reconnected));
    expect(persisted.getText("source").toString()).toContain("Alice -> Bob");
    reconnected.close(1000, "test complete");
  });

  it("only lets the room owner revoke a collaboration link", async () => {
    const roomId = "d".repeat(43);
    const ownerToken = "o".repeat(43);
    const editorToken = "e".repeat(43);
    const viewerToken = "v".repeat(43);
    const owner = await connect(roomId, { owner: ownerToken, editor: editorToken, viewer: viewerToken });
    await nextBinary(owner);
    const participant = await connect(roomId, { access: editorToken });
    await nextBinary(participant);

    const invalidRevocation = await exports.default.fetch(
      new Request(`https://collaboration.example/rooms/${roomId}`, {
        method: "POST",
        headers: { Origin: "http://localhost:5173", "Content-Type": "text/plain" },
        body: "x".repeat(43),
      }),
    );
    expect(invalidRevocation.status).toBe(403);
    expect((await roomResponse(roomId, editorToken)).status).toBe(101);

    const oversizedRevocation = await exports.default.fetch(
      new Request(`https://collaboration.example/rooms/${roomId}`, {
        method: "POST",
        headers: { Origin: "http://localhost:5173", "Content-Type": "text/plain" },
        body: ownerToken + " ".repeat(8_192),
      }),
    );
    expect(oversizedRevocation.status).toBe(413);
    const encoder = new TextEncoder();
    const streamedRevocation = await exports.default.fetch(
      new Request(`https://collaboration.example/rooms/${roomId}`, {
        method: "POST",
        headers: { Origin: "http://localhost:5173", "Content-Type": "text/plain" },
        body: new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode(ownerToken));
            for (let index = 0; index < 4; index += 1) controller.enqueue(encoder.encode(" ".repeat(2_048)));
            controller.close();
          },
        }),
      }),
    );
    expect(streamedRevocation.status).toBe(413);
    expect((await roomResponse(roomId, editorToken)).status).toBe(101);

    const closed = new Promise<CloseEvent>((resolve) => participant.addEventListener("close", resolve, { once: true }));
    const revocation = await exports.default.fetch(
      new Request(`https://collaboration.example/rooms/${roomId}`, {
        method: "POST",
        headers: { Origin: "http://localhost:5173", "Content-Type": "text/plain" },
        body: ownerToken,
      }),
    );
    expect(revocation.status).toBe(204);
    await expect(closed).resolves.toMatchObject({ code: 4001 });
    const refused = await refusal(await roomResponse(roomId));
    expect(refused).toMatchObject({ code: 4001, messages: [] });
  });

  it("requires credentials for first connection and never accepts credentials in the URL", async () => {
    const roomId = "f".repeat(43);
    expect(await refusal(await roomResponse(roomId))).toMatchObject({ code: 4003, messages: [] });
    const url = new URL(`https://collaboration.example/rooms/${roomId}`);
    url.searchParams.set("owner", "o".repeat(43));
    url.searchParams.set("editor", "e".repeat(43));
    url.searchParams.set("viewer", "v".repeat(43));
    const response = await exports.default.fetch(
      new Request(url, {
        headers: {
          "CF-Connecting-IP": `192.0.2.${++testIp}`,
          Origin: "http://localhost:5173",
          Upgrade: "websocket",
          "Sec-WebSocket-Protocol": "plantuml-collaboration",
        },
      }),
    );
    expect(await refusal(response)).toMatchObject({ code: 4003, messages: [] });
  });

  it("closes a wrong credential with 4003 and nothing else, without joining the room", async () => {
    const roomId = "g".repeat(43);
    const owner = await connect(roomId, { owner: "o".repeat(43), editor: "e".repeat(43), viewer: "v".repeat(43) });
    await nextBinary(owner);
    const refused = await refusal(await roomResponse(roomId, "x".repeat(43)));
    expect(refused).toEqual({ messages: [], code: 4003, reason: "Invalid room credential" });
    const stub = env.COLLABORATION_ROOM.getByName(roomId);
    await runInDurableObject(stub, (_instance, state) => {
      expect(state.getWebSockets()).toHaveLength(1);
    });
  });

  it("closes with 4029 and nothing else when the room already has 32 connections", async () => {
    const roomId = "h".repeat(43);
    const credentials = { owner: "o".repeat(43), editor: "e".repeat(43), viewer: "v".repeat(43) };
    const first = await connect(roomId, credentials);
    await nextBinary(first);
    for (let index = 1; index < 32; index += 1) await connect(roomId, { access: credentials.editor });
    const refused = await refusal(await roomResponse(roomId, credentials.editor));
    expect(refused).toMatchObject({ messages: [], code: 4029 });
    const stub = env.COLLABORATION_ROOM.getByName(roomId);
    await runInDurableObject(stub, (_instance, state) => {
      expect(state.getWebSockets()).toHaveLength(32);
    });
  });

  it("keeps HTTP refusals for requests that are not well-formed upgrades", async () => {
    const roomId = "i".repeat(43);
    const base = { "CF-Connecting-IP": "203.0.113.77", Origin: "http://localhost:5173" };
    const notUpgrade = await exports.default.fetch(
      new Request(`https://collaboration.example/rooms/${roomId}`, { headers: base }),
    );
    expect(notUpgrade.status).toBe(426);
    const noProtocol = await exports.default.fetch(
      new Request(`https://collaboration.example/rooms/${roomId}`, { headers: { ...base, Upgrade: "websocket" } }),
    );
    expect(noProtocol.status).toBe(400);
    const badOrigin = await exports.default.fetch(
      new Request(`https://collaboration.example/rooms/${roomId}`, {
        headers: { ...base, Origin: "https://evil.example", Upgrade: "websocket" },
      }),
    );
    expect(badOrigin.status).toBe(403);
    const badRoom = await exports.default.fetch(
      new Request("https://collaboration.example/rooms/short", { headers: { ...base, Upgrade: "websocket" } }),
    );
    expect(badRoom.status).toBe(404);
  });

  it("leaves the room unchanged when an update is malformed", async () => {
    const roomId = "f".repeat(43);
    const ownerToken = "o".repeat(43);
    const editorToken = "d".repeat(43);
    const viewerToken = "v".repeat(43);
    const owner = await connect(roomId, { owner: ownerToken, editor: editorToken, viewer: viewerToken });
    await nextBinary(owner);

    const closed = new Promise<CloseEvent>((resolve) => owner.addEventListener("close", resolve, { once: true }));
    const document = new Y.Doc();
    document.getText("source").insert(0, "partially applied text");
    const update = Y.encodeStateAsUpdate(document);
    owner.send(update.slice(0, -1));
    await expect(closed).resolves.toMatchObject({ code: 1007, reason: "Invalid document update" });

    const editor = await connect(roomId, { access: editorToken });
    const persisted = new Y.Doc();
    Y.applyUpdate(persisted, await nextBinary(editor));
    expect(persisted.getText("source").toString()).toBe("");
    editor.close(1000, "test complete");
  });

  it("rejects document updates from viewer credentials", async () => {
    const roomId = "e".repeat(43);
    const ownerToken = "o".repeat(43);
    const editorToken = "a".repeat(43);
    const viewerToken = "v".repeat(43);
    const owner = await connect(roomId, { owner: ownerToken, editor: editorToken, viewer: viewerToken });
    await nextBinary(owner);
    const viewer = await connect(roomId, { access: viewerToken });
    await nextBinary(viewer);
    expect(await refusal(await roomResponse(roomId, "x".repeat(43)))).toMatchObject({ code: 4003, messages: [] });

    const closed = new Promise<CloseEvent>((resolve) => viewer.addEventListener("close", resolve, { once: true }));
    const malicious = new Y.Doc();
    malicious.getText("source").insert(0, "viewer must not write");
    viewer.send(Y.encodeStateAsUpdate(malicious));
    await expect(closed).resolves.toMatchObject({ code: 1008, reason: "Read-only collaboration" });

    const editor = await connect(roomId, { access: editorToken });
    const persisted = new Y.Doc();
    Y.applyUpdate(persisted, await nextBinary(editor));
    expect(persisted.getText("source").toString()).not.toContain("viewer must not write");
    owner.close(1000, "test complete");
    editor.close(1000, "test complete");
  });
});

it("accepts a large valid snapshot and merges an offline delta on reconnect", async () => {
  const roomId = "L".repeat(43);
  const credentials = { owner: "o".repeat(43), editor: "e".repeat(43), viewer: "v".repeat(43) };
  const owner = await connect(roomId, credentials);
  await nextBinary(owner);
  const observer = await connect(roomId, { access: credentials.viewer });
  await nextBinary(observer);
  const doc = new Y.Doc();
  doc.getText("source").insert(0, "界".repeat(400_000));
  const snapshot = Y.encodeStateAsUpdate(doc);
  expect(snapshot.byteLength).toBeGreaterThan(1_000_000);
  const delivered = nextBinary(observer);
  owner.send(snapshot);
  Y.applyUpdate(new Y.Doc(), await delivered);
  owner.close(1000);
  doc.getText("source").insert(0, "offline ");
  const reconnected = await connect(roomId, { access: credentials.editor });
  const remote = await nextBinary(reconnected);
  const delta = Y.encodeStateAsUpdate(doc, Y.encodeStateVectorFromUpdate(remote));
  expect(delta.byteLength).toBeLessThan(100);
  const merged = nextBinary(observer);
  reconnected.send(delta);
  await merged;
  const later = await connect(roomId, { access: credentials.viewer });
  const persisted = new Y.Doc();
  Y.applyUpdate(persisted, await nextBinary(later));
  expect(persisted.getText("source").toString()).toBe("offline " + "界".repeat(400_000));
  reconnected.close(1000);
  observer.close(1000);
  later.close(1000);
  doc.destroy();
  persisted.destroy();
});

it("closes a socket that exceeds its message budget", async () => {
  const roomId = "B".repeat(43);
  const socket = await connect(roomId, {
    owner: "o".repeat(43),
    editor: "e".repeat(43),
    viewer: "v".repeat(43),
  });
  await nextBinary(socket);
  const closed = new Promise<CloseEvent>((resolve) => socket.addEventListener("close", resolve));
  await runInDurableObject(env.COLLABORATION_ROOM.getByName(roomId), async (instance, state) => {
    const server = state.getWebSockets()[0]!;
    // Deliver the burst inside one fixed budget window. Queued client messages
    // can otherwise straddle a real 10-second boundary and never exceed it.
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.now());
    try {
      for (let i = 0; i < 600; i++) instance.webSocketMessage(server, "{}");
      expect(server.readyState).toBe(WebSocket.OPEN);
      expect(server.deserializeAttachment().budget.messages).toBe(600);
      instance.webSocketMessage(server, "{}");
    } finally {
      now.mockRestore();
    }
  });
  expect((await closed).code).toBe(4008);
});

it("resets a socket's message budget in the next window", async () => {
  const roomId = "C".repeat(43);
  const socket = await connect(roomId, {
    owner: "o".repeat(43),
    editor: "e".repeat(43),
    viewer: "v".repeat(43),
  });
  await nextBinary(socket);
  try {
    await runInDurableObject(env.COLLABORATION_ROOM.getByName(roomId), async (instance, state) => {
      const server = state.getWebSockets()[0]!;
      const boundary = Math.floor(Date.now() / 10_000) * 10_000;
      const now = vi.spyOn(Date, "now").mockReturnValue(boundary + 9_999);
      try {
        for (let i = 0; i < 600; i++) instance.webSocketMessage(server, "{}");
        expect(server.readyState).toBe(WebSocket.OPEN);
        now.mockReturnValue(boundary + 10_000);
        instance.webSocketMessage(server, "{}");
        expect(server.readyState).toBe(WebSocket.OPEN);
        expect(server.deserializeAttachment().budget).toEqual({
          window: (boundary + 10_000) / 10_000,
          messages: 1,
          bytes: 4,
        });
      } finally {
        now.mockRestore();
      }
    });
  } finally {
    socket.close(1000);
  }
});

it("throttles creation attempts before allocating more rooms", async () => {
  const statuses = [];
  for (let i = 0; i < 11; i++) {
    const response = await exports.default.fetch(
      new Request(`https://collaboration.example/rooms/${String(i).padStart(43, "R")}`, {
        headers: {
          Origin: "http://localhost:5173",
          Upgrade: "websocket",
          "CF-Connecting-IP": "198.51.100.250",
          "Sec-WebSocket-Protocol": "plantuml-collaboration, owner." + "o".repeat(43),
        },
      }),
    );
    statuses.push(response.status);
  }
  expect(statuses.at(-1)).toBe(429);
});

it("expires room contents and rejects old credentials", async () => {
  const roomId = "X".repeat(43);
  const socket = await connect(roomId, { owner: "o".repeat(43), editor: "e".repeat(43), viewer: "v".repeat(43) });
  await nextBinary(socket);
  const closed = new Promise<CloseEvent>((resolve) => socket.addEventListener("close", resolve));
  const stub = env.COLLABORATION_ROOM.getByName(roomId);
  await runInDurableObject(stub, async (instance, state) => {
    const expiry = await state.storage.getAlarm();
    expect(expiry).toBeGreaterThan(Date.now());
    const now = vi.spyOn(Date, "now").mockReturnValue(expiry! + 1);
    try {
      await instance.alarm();
    } finally {
      now.mockRestore();
    }
    expect(state.storage.sql.exec("SELECT * FROM room_state").toArray()).toHaveLength(0);
  });
  expect((await closed).code).toBe(4001);
  expect(await refusal(await roomResponse(roomId, "e".repeat(43)))).toMatchObject({ code: 4001, messages: [] });
});

function buffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

const creds = { owner: "o".repeat(43), editor: "e".repeat(43), viewer: "v".repeat(43) };

/** Builds a project-valid shared document (one diagram) so the schema validator exercises real fields. */
function validProject(source: string): Y.Doc {
  const doc = new Y.Doc();
  doc.getMap("document-metadata").set("id", "00000000-0000-4000-8000-000000000003");
  doc.getMap("document-metadata").set("name", "Project");
  const fields = new Y.Map<unknown>();
  fields.set("source", new Y.Text(source));
  fields.set("name", "Diagram");
  fields.set("documentId", "00000000-0000-4000-8000-000000000002");
  fields.set("kind", "sequence");
  fields.set("position", 0);
  fields.set("settings", { resourceCapacities: {} });
  fields.set("historyPolicy", { maxVersions: 100, maxLogicalBytes: 16 * 1024 * 1024 });
  doc.getMap("document-diagrams").set("00000000-0000-4000-8000-000000000004", fields);
  return doc;
}

function rowCounts(state: DurableObjectState): { snapshots: number; updates: number } {
  return {
    snapshots: state.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM room_state").one().n,
    updates: state.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM room_updates").one().n,
  };
}

/** A new Durable Object instance over the same storage, as after eviction or a restart. */
async function reloaded(state: DurableObjectState): Promise<Y.Doc> {
  const fresh = new CollaborationRoom(state, env);
  await state.blockConcurrencyWhile(async () => undefined);
  return (fresh as unknown as { document: Y.Doc }).document;
}

describe("collaboration room incremental persistence", () => {
  it("appends many small updates, survives a reload, and compaction keeps the same state", async () => {
    const roomId = "i".repeat(43);
    const socket = await connect(roomId, creds);
    await nextBinary(socket);
    const client = validProject("@startuml\n@enduml");
    await runInDurableObject(env.COLLABORATION_ROOM.getByName(roomId), async (instance, state) => {
      const server = state.getWebSockets()[0]!;
      const send = (mutate: () => void) => {
        const before = Y.encodeStateVector(client);
        mutate();
        instance.webSocketMessage(server, buffer(Y.encodeStateAsUpdate(client, before)));
      };
      instance.webSocketMessage(server, buffer(Y.encodeStateAsUpdate(client)));
      const text = (
        client.getMap("document-diagrams").get("00000000-0000-4000-8000-000000000004") as Y.Map<unknown>
      ).get("source") as Y.Text;
      for (let index = 0; index < 30; index++) send(() => text.insert(text.length, `x${index};`));
      expect(server.readyState).toBe(WebSocket.OPEN);
      expect(rowCounts(state)).toEqual({ snapshots: 1, updates: 31 });
      const expected = text.toString();
      const live = (instance as unknown as { document: Y.Doc }).document;
      const liveSource = (
        live.getMap("document-diagrams").get("00000000-0000-4000-8000-000000000004") as Y.Map<unknown>
      ).get("source") as Y.Text;
      expect(liveSource.toString()).toBe(expected);

      // Restart: snapshot plus appended rows reproduce every accepted edit.
      const restored = await reloaded(state);
      const restoredSource = (
        restored.getMap("document-diagrams").get("00000000-0000-4000-8000-000000000004") as Y.Map<unknown>
      ).get("source") as Y.Text;
      expect(restoredSource.toString()).toBe(expected);

      // Compaction folds the rows into one snapshot with identical content.
      (instance as unknown as { compact(): void }).compact();
      expect(rowCounts(state)).toEqual({ snapshots: 1, updates: 0 });
      const compacted = await reloaded(state);
      const compactedSource = (
        compacted.getMap("document-diagrams").get("00000000-0000-4000-8000-000000000004") as Y.Map<unknown>
      ).get("source") as Y.Text;
      expect(compactedSource.toString()).toBe(expected);
    });
    socket.close(1000);
  });

  it("compacts automatically once enough updates have been appended", async () => {
    const roomId = "j".repeat(43);
    const socket = await connect(roomId, creds);
    await nextBinary(socket);
    const client = new Y.Doc();
    await runInDurableObject(env.COLLABORATION_ROOM.getByName(roomId), async (instance, state) => {
      const server = state.getWebSockets()[0]!;
      const now = vi.spyOn(Date, "now").mockReturnValue(Date.now());
      try {
        for (let index = 0; index < 250; index++) {
          const before = Y.encodeStateVector(client);
          client.getText("source").insert(0, "a");
          instance.webSocketMessage(server, buffer(Y.encodeStateAsUpdate(client, before)));
          // Stay inside one budget window per 500 messages, then move on so the socket is not throttled.
          if (index % 100 === 99) now.mockReturnValue(Date.now() + (index + 1) * 100);
        }
      } finally {
        now.mockRestore();
      }
      expect(server.readyState).toBe(WebSocket.OPEN);
      expect(rowCounts(state).updates).toBeLessThan(100);
      const restored = await reloaded(state);
      expect(restored.getText("source").toString()).toBe("a".repeat(250));
    });
    socket.close(1000);
  });

  it("leaves the document and storage at the pre-update state after malformed or schema-invalid updates", async () => {
    for (const kind of ["malformed", "schema-invalid"] as const) {
      const roomId = (kind === "malformed" ? "k" : "m").repeat(43);
      const socket = await connect(roomId, creds);
      await nextBinary(socket);
      const client = validProject("@startuml\n@enduml");
      const closed = new Promise<CloseEvent>((resolve) => socket.addEventListener("close", resolve, { once: true }));
      await runInDurableObject(env.COLLABORATION_ROOM.getByName(roomId), async (instance, state) => {
        const server = state.getWebSockets()[0]!;
        const text = (
          client.getMap("document-diagrams").get("00000000-0000-4000-8000-000000000004") as Y.Map<unknown>
        ).get("source") as Y.Text;
        instance.webSocketMessage(server, buffer(Y.encodeStateAsUpdate(client)));
        for (let index = 0; index < 5; index++) {
          const before = Y.encodeStateVector(client);
          text.insert(text.length, `ok${index};`);
          instance.webSocketMessage(server, buffer(Y.encodeStateAsUpdate(client, before)));
        }
        const accepted = text.toString();
        const rowsBefore = rowCounts(state);
        const bad = new Y.Doc();
        const badBefore = Y.encodeStateVector(client);
        if (kind === "malformed") {
          const doc = new Y.Doc();
          doc.getText("partial").insert(0, "partially applied");
          instance.webSocketMessage(server, buffer(Y.encodeStateAsUpdate(doc).slice(0, -1)));
        } else {
          Y.applyUpdate(bad, Y.encodeStateAsUpdate(client));
          bad.getMap("document-diagrams").set("bad", "not-a-map");
          instance.webSocketMessage(server, buffer(Y.encodeStateAsUpdate(bad, badBefore)));
        }
        const live = (instance as unknown as { document: Y.Doc }).document;
        expect(live.getText("partial").toString()).toBe("");
        expect(live.getMap("document-diagrams").has("bad")).toBe(false);
        const liveSource = (
          live.getMap("document-diagrams").get("00000000-0000-4000-8000-000000000004") as Y.Map<unknown>
        ).get("source") as Y.Text;
        expect(liveSource.toString()).toBe(accepted);
        expect(rowCounts(state)).toEqual(rowsBefore);
        const restored = await reloaded(state);
        expect(restored.getMap("document-diagrams").has("bad")).toBe(false);
        expect(restored.getText("partial").toString()).toBe("");
        const restoredSource = (
          restored.getMap("document-diagrams").get("00000000-0000-4000-8000-000000000004") as Y.Map<unknown>
        ).get("source") as Y.Text;
        expect(restoredSource.toString()).toBe(accepted);
      });
      expect((await closed).code).toBe(1007);
    }
  });

  it("still loads a room stored in the old single-row format", async () => {
    const roomId = "n".repeat(43);
    const socket = await connect(roomId, creds);
    await nextBinary(socket);
    socket.close(1000);
    const legacy = validProject("legacy source");
    await runInDurableObject(env.COLLABORATION_ROOM.getByName(roomId), async (_instance, state) => {
      state.storage.sql.exec("DROP TABLE room_updates");
      state.storage.sql.exec(
        "UPDATE room_state SET state = ? WHERE singleton = 1",
        Y.encodeStateAsUpdate(legacy).buffer.slice(0),
      );
      const restored = await reloaded(state);
      const source = (
        restored.getMap("document-diagrams").get("00000000-0000-4000-8000-000000000004") as Y.Map<unknown>
      ).get("source") as Y.Text;
      expect(source.toString()).toBe("legacy source");
      expect(rowCounts(state)).toEqual({ snapshots: 1, updates: 0 });
    });
  });

  it("does not let per-update work scale with room size", async () => {
    const roomId = "p".repeat(43);
    const socket = await connect(roomId, creds);
    await nextBinary(socket);
    const client = validProject("界".repeat(400_000));
    const updates = 90;
    await runInDurableObject(env.COLLABORATION_ROOM.getByName(roomId), async (instance, state) => {
      const server = state.getWebSockets()[0]!;
      const full = Y.encodeStateAsUpdate(client);
      expect(full.byteLength).toBeGreaterThan(1_000_000);
      instance.webSocketMessage(server, buffer(full));
      const text = (
        client.getMap("document-diagrams").get("00000000-0000-4000-8000-000000000004") as Y.Map<unknown>
      ).get("source") as Y.Text;
      let writtenBytes = 0;
      const sql = state.storage.sql;
      const exec = sql.exec.bind(sql);
      const spy = vi.spyOn(sql, "exec").mockImplementation(((query: string, ...bindings: unknown[]) => {
        for (const binding of bindings) if (binding instanceof ArrayBuffer) writtenBytes += binding.byteLength;
        return exec(query, ...bindings);
      }) as typeof sql.exec);
      const started = performance.now();
      try {
        for (let index = 0; index < updates; index++) {
          const before = Y.encodeStateVector(client);
          text.insert(text.length - 8, `edit ${index}`);
          instance.webSocketMessage(server, buffer(Y.encodeStateAsUpdate(client, before)));
        }
      } finally {
        spy.mockRestore();
      }
      const elapsed = performance.now() - started;
      expect(server.readyState).toBe(WebSocket.OPEN);
      console.log(
        `[bench] ${updates} small updates on a ${(full.byteLength / 1e6).toFixed(2)} MB room: ` +
          `${(elapsed / updates).toFixed(2)} ms/update, ${(writtenBytes / 1e6).toFixed(2)} MB written to storage ` +
          `(old design: ${((updates * full.byteLength) / 1e6).toFixed(0)} MB)`,
      );
      // Old behaviour wrote the whole ~1.2 MB state on every update; now it is the update plus rare compactions.
      expect(writtenBytes).toBeLessThan(updates * full.byteLength * 0.1);
    });
    socket.close(1000);
  });
});
