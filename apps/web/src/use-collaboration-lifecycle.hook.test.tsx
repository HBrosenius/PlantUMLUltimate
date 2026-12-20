// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sessions: FakeSession[] = [];

class FakeSession {
  stop = vi.fn();
  applySource = vi.fn();
  applyDocument = vi.fn();
  updateDiagram = vi.fn();
  updateSelection = vi.fn();
  revokeRoom = vi.fn(async () => undefined);
  constructor(
    readonly endpoint: string,
    readonly roomId: string,
    readonly initialSource: string,
    readonly participant: { id: string; name: string; color: string; cursor?: unknown },
    readonly onSource: (source: string) => void,
    readonly onConnection: (state: string) => void,
    readonly onParticipants: (participants: unknown[]) => void,
    readonly onEdit: (participant: unknown, source: string, range: { from: number; to: number }) => void,
    readonly role: string,
    readonly credentials: Record<string, string | undefined>,
    readonly shared: {
      initial?: { id: string };
      onDocument(document: unknown): void;
      onDiagramEdit(participant: unknown, diagram: unknown, range: { from: number; to: number }): void;
    },
  ) {
    sessions.push(this);
  }
}
vi.mock("./collaboration-session", () => ({ CollaborationSession: FakeSession }));

import { useCollaborationLifecycle } from "./use-collaboration-lifecycle";

const ROOM = "r".repeat(43);
const TOKEN = "t".repeat(43);
const ENDPOINT = "https://collab.example.test";
const peer = { id: "peer", name: "Peer", color: "#ff0000" };

const doc = (id = "doc1") => ({
  id,
  historyId: `h-${id}`,
  fileName: `${id}.puml`,
  diagramKind: "sequence",
  cursor: {},
});

type Bridge = {
  getDocument: ReturnType<typeof vi.fn>;
  receiveDocument: ReturnType<typeof vi.fn>;
  activeDiagram: ReturnType<typeof vi.fn>;
  containsTab: ReturnType<typeof vi.fn>;
};

function setup(
  overrides: {
    hydrated?: boolean;
    onboarded?: boolean;
    documents?: unknown[];
    source?: string;
    bridge?: Bridge;
  } = {},
) {
  const props = {
    hydrated: overrides.hydrated ?? true,
    onboarded: overrides.onboarded ?? true,
    defaultEndpoint: ENDPOINT,
    source: overrides.source ?? "@startuml\n@enduml",
    documents: overrides.documents ?? [doc()],
  };
  const spies = {
    recordDocumentVersion: vi.fn(async (..._args: unknown[]) => ({}) as never),
    reportError: vi.fn(),
    setInteractionMessage: vi.fn(),
    updateDocumentSource: vi.fn(),
  };
  const bridgeRef = { current: overrides.bridge };
  const view = renderHook(
    (p: typeof props) =>
      useCollaborationLifecycle({
        hydrated: p.hydrated,
        onboarded: p.onboarded,
        defaultEndpoint: p.defaultEndpoint,
        workspace: { source: p.source } as never,
        tabs: { activeId: "doc1", documents: p.documents as never, updateDocumentSource: spies.updateDocumentSource },
        recordDocumentVersion: spies.recordDocumentVersion,
        reportError: spies.reportError,
        setInteractionMessage: spies.setInteractionMessage,
        documentBridge: bridgeRef as never,
      }),
    { initialProps: props },
  );
  return { ...view, ...spies, props, bridgeRef };
}

async function startedRoom(
  h: ReturnType<typeof setup>,
  ...args: Parameters<typeof h.result.current.startCollaboration>
) {
  act(() => h.result.current.startCollaboration(...args));
  await waitFor(() => expect(h.result.current.collaboration).toBeDefined());
  return sessions.at(-1)!;
}

beforeEach(() => {
  sessions.length = 0;
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("refusing to start", () => {
  it("rejects endpoints that are not HTTPS", () => {
    const h = setup();
    act(() => h.result.current.startCollaboration("Ann", "ftp://nope.test"));
    expect(h.setInteractionMessage).toHaveBeenCalledWith("Collaboration service needs a valid HTTPS URL");
    expect(sessions).toHaveLength(0);
  });

  it("rejects hosts the build's content security policy does not allow", () => {
    vi.stubGlobal("__CONNECT_SRC__", ["https://allowed.example.test"]);
    const h = setup();
    act(() => h.result.current.startCollaboration("Ann", "https://evil.example.test"));
    expect(h.setInteractionMessage.mock.calls[0]?.[0]).toContain("evil.example.test");
    expect(sessions).toHaveLength(0);
  });

  it("rejects an invalid room id, a missing access credential and an invalid access credential", () => {
    const h = setup();
    act(() => h.result.current.startCollaboration("Ann", ENDPOINT, "short", TOKEN));
    expect(h.setInteractionMessage).toHaveBeenLastCalledWith(
      "The collaboration link contains an invalid room credential",
    );
    act(() => h.result.current.startCollaboration("Ann", ENDPOINT, ROOM));
    expect(h.setInteractionMessage).toHaveBeenLastCalledWith(
      "The collaboration link is missing its access credential. Ask for a new link.",
    );
    act(() => h.result.current.startCollaboration("Ann", ENDPOINT, ROOM, "bad token!"));
    expect(h.setInteractionMessage).toHaveBeenLastCalledWith(
      "The collaboration link contains an invalid access credential",
    );
    expect(sessions).toHaveLength(0);
  });

  it("refuses to create a room when owner credentials cannot be saved for recovery", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const h = setup();
    act(() => h.result.current.startCollaboration("Ann", ENDPOINT));
    expect(h.setInteractionMessage).toHaveBeenCalledWith(
      "Allow session storage before creating a room so ownership survives refresh.",
    );
    expect(sessions).toHaveLength(0);
  });
});

describe("creating and joining rooms", () => {
  it("creates an owner room: remembers credentials, records the start, shares an editor link", async () => {
    const h = setup();
    const session = await startedRoom(h, "Ann", `${ENDPOINT}/`);
    const state = h.result.current.collaboration!;
    expect(state).toMatchObject({
      documentId: "doc1",
      endpoint: ENDPOINT,
      owner: true,
      role: "editor",
      connection: "connecting",
      participantName: "Ann",
      participants: [],
    });
    expect(session.credentials.ownerToken).toBeTruthy();
    expect(session.credentials.accessToken).toBe(session.credentials.editorToken);
    expect(session.initialSource).toBe("@startuml\n@enduml");
    expect(new URL(state.shareUrl).hash).toContain(`collaboration=${state.roomId}`);
    expect(new URL(state.viewerShareUrl!).hash).toContain("mode=viewer");
    expect(sessionStorage.length).toBe(1);
    expect(sessionStorage.key(0)).toContain(state.roomId);
    expect(h.recordDocumentVersion).toHaveBeenCalledWith(
      "opened",
      "Collaboration started",
      expect.objectContaining({ historyId: "h-doc1", fileName: "doc1.puml" }),
    );
    expect(h.setInteractionMessage).toHaveBeenLastCalledWith("Created private collaboration room");
    expect(h.result.current.collaborationDialogOpen).toBe(true);
    expect(window.location.hash).toContain(state.roomId);
    expect(h.result.current.collaborationAppliesToActiveDiagram).toBe(true);
  });

  it("joins with the link's access token as a viewer and never receives owner rights or seeds", async () => {
    const h = setup();
    const session = await startedRoom(h, "Bo", ENDPOINT, ROOM, TOKEN, "viewer");
    expect(h.result.current.collaboration).toMatchObject({ owner: false, role: "viewer", viewerShareUrl: undefined });
    expect(session.credentials).toEqual({ accessToken: TOKEN });
    expect(session.role).toBe("viewer");
    expect(h.setInteractionMessage).toHaveBeenLastCalledWith("Joining collaboration room…");
    expect(sessionStorage.length).toBe(0);
  });

  it("recovers owner rights for this tab when rejoining its own room without a link credential", async () => {
    const owner = { ownerToken: "o".repeat(43), editorToken: "e".repeat(43), viewerToken: "v".repeat(43) };
    sessionStorage.setItem(`plantuml-studio.owner:${ENDPOINT}:${ROOM}`, JSON.stringify(owner));
    const h = setup();
    const session = await startedRoom(h, "Ann", ENDPOINT, ROOM, undefined, "viewer");
    expect(h.result.current.collaboration).toMatchObject({ owner: true, role: "editor" });
    expect(session.credentials).toMatchObject(owner);
  });

  it("ignores stored owner records with malformed tokens", async () => {
    sessionStorage.setItem(
      `plantuml-studio.owner:${ENDPOINT}:${ROOM}`,
      JSON.stringify({ ownerToken: "x", editorToken: "y", viewerToken: "z" }),
    );
    const h = setup();
    act(() => h.result.current.startCollaboration("Ann", ENDPOINT, ROOM));
    expect(h.setInteractionMessage).toHaveBeenLastCalledWith(
      "The collaboration link is missing its access credential. Ask for a new link.",
    );
  });

  it("starts from the shared project when a bridge offers one, and joins never do", async () => {
    const shared = { id: "proj", name: "P", diagrams: [], elements: [], links: [] };
    const bridge: Bridge = {
      getDocument: vi.fn(() => shared),
      receiveDocument: vi.fn(),
      activeDiagram: vi.fn(() => undefined),
      containsTab: vi.fn(() => true),
    };
    const h = setup({ bridge });
    const session = await startedRoom(h, "Ann", ENDPOINT);
    expect(session.initialSource).toBe("");
    expect(session.shared.initial).toBe(shared);
    expect(h.result.current.collaboration?.sharedDocumentId).toBe("proj");

    const joiner = setup({ bridge });
    const joined = await startedRoom(joiner, "Bo", ENDPOINT, ROOM, TOKEN);
    expect(joined.shared.initial).toBeUndefined();
    expect(joined.initialSource).toBe("@startuml\n@enduml");
  });

  it("replaces an earlier session when a new room starts and reuses the participant id", async () => {
    const h = setup();
    const first = await startedRoom(h, "Ann", ENDPOINT);
    act(() => h.result.current.startCollaboration("Ann", ENDPOINT));
    await waitFor(() => expect(sessions).toHaveLength(2));
    expect(first.stop).toHaveBeenCalled();
    expect(sessions[1]!.participant.id).toBe(first.participant.id);
    expect(localStorage.getItem("plantuml-studio.collaboration-participant")).toBe(first.participant.id);
    expect(first.participant.color).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("a leave issued while the session module loads cancels the start", async () => {
    const h = setup();
    act(() => {
      h.result.current.startCollaboration("Ann", ENDPOINT);
      h.result.current.leaveCollaboration();
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sessions).toHaveLength(0);
    expect(h.result.current.collaboration).toBeUndefined();
  });
});

describe("session callbacks", () => {
  it("applies connection, participant and source updates to state", async () => {
    const h = setup();
    const session = await startedRoom(h, "Ann", ENDPOINT);
    act(() => session.onConnection("connected"));
    expect(h.result.current.collaboration?.connection).toBe("connected");
    const me = { id: session.participant.id, name: "Ann", color: "#000000" };
    act(() => session.onParticipants([me, peer, { ...peer, id: "p2" }]));
    expect(h.result.current.activeParticipants.map((p) => p.id)).toEqual(["peer", "p2"]);
    act(() => session.onSource("@startuml\nA->B\n@enduml"));
    expect(h.updateDocumentSource).toHaveBeenCalledWith("doc1", "@startuml\nA->B\n@enduml", "sequence");
  });

  it("flashes a remote edit for 2.5 s and records it as a version after the typing pause", async () => {
    const h = setup();
    const session = await startedRoom(h, "Ann", ENDPOINT);
    vi.useFakeTimers();
    act(() => session.onEdit(peer, "@startuml\nX\n@enduml", { from: 10, to: 11 }));
    expect(h.result.current.remoteEditFlash).toMatchObject({ participantId: "peer", name: "Peer", color: "#ff0000" });
    h.recordDocumentVersion.mockClear();
    act(() => void vi.advanceTimersByTime(1_300));
    expect(h.recordDocumentVersion).toHaveBeenCalledWith(
      "collaboration",
      undefined,
      expect.objectContaining({ author: peer, historyId: "h-doc1", source: "@startuml\nX\n@enduml" }),
    );
    act(() => void vi.advanceTimersByTime(1_500));
    expect(h.result.current.remoteEditFlash).toBeUndefined();
  });

  it("does not flash your own edits but still versions them", async () => {
    const h = setup();
    const session = await startedRoom(h, "Ann", ENDPOINT);
    vi.useFakeTimers();
    h.recordDocumentVersion.mockClear();
    act(() => session.onEdit({ id: session.participant.id, name: "Ann", color: "#000000" }, "x", { from: 0, to: 1 }));
    expect(h.result.current.remoteEditFlash).toBeUndefined();
    act(() => void vi.advanceTimersByTime(1_300));
    expect(h.recordDocumentVersion).toHaveBeenCalledTimes(1);
  });

  it("merges rapid edits by one author into one version and saves the earlier one when the author changes", async () => {
    const h = setup();
    const session = await startedRoom(h, "Ann", ENDPOINT);
    vi.useFakeTimers();
    h.recordDocumentVersion.mockClear();
    act(() => session.onEdit(peer, "one", { from: 0, to: 1 }));
    act(() => session.onEdit(peer, "one two", { from: 3, to: 7 }));
    expect(h.recordDocumentVersion).not.toHaveBeenCalled();
    act(() => session.onEdit({ ...peer, id: "other", name: "Other" }, "one two three", { from: 7, to: 13 }));
    expect(h.recordDocumentVersion).toHaveBeenCalledTimes(1);
    expect(h.recordDocumentVersion.mock.calls[0]?.[2]).toMatchObject({ author: { id: "peer" }, source: "one two" });
    act(() => void vi.advanceTimersByTime(1_300));
    expect(h.recordDocumentVersion).toHaveBeenCalledTimes(2);
    expect(h.recordDocumentVersion.mock.calls[1]?.[2]).toMatchObject({ author: { id: "other" } });
  });

  it("reports a failing version save instead of throwing", async () => {
    const h = setup();
    const session = await startedRoom(h, "Ann", ENDPOINT);
    vi.useFakeTimers();
    const failure = new Error("disk");
    h.recordDocumentVersion.mockRejectedValue(failure);
    act(() => session.onEdit(peer, "x", { from: 0, to: 1 }));
    await act(() => vi.advanceTimersByTimeAsync(1_300));
    expect(h.reportError).toHaveBeenCalledWith(failure);
  });

  it("points a remote Gantt edit at the task it touched", async () => {
    const gantt = "@startgantt\n[Alpha] lasts 2 days\n[Beta] lasts 3 days\n@endgantt";
    const h = setup({ documents: [{ ...doc(), diagramKind: "gantt" }], source: gantt });
    const session = await startedRoom(h, "Ann", ENDPOINT);
    act(() => session.onEdit(peer, gantt, { from: gantt.indexOf("Beta"), to: gantt.indexOf("Beta") + 2 }));
    expect(h.result.current.remoteEditFlash?.taskId).toBeTruthy();
  });
});

describe("leaving and rotating", () => {
  it("leaveCollaboration stops the session, clears the link and saves a pending version", async () => {
    const h = setup();
    const session = await startedRoom(h, "Ann", ENDPOINT);
    vi.useFakeTimers();
    act(() => session.onEdit(peer, "x", { from: 0, to: 1 }));
    h.recordDocumentVersion.mockClear();
    act(() => h.result.current.leaveCollaboration());
    expect(h.recordDocumentVersion).toHaveBeenCalledTimes(1);
    expect(session.stop).toHaveBeenCalled();
    expect(h.result.current.collaboration).toBeUndefined();
    expect(h.result.current.collaborationDialogOpen).toBe(false);
    expect(h.result.current.remoteEditFlash).toBeUndefined();
    expect(window.location.hash).not.toContain("collaboration");
    expect(h.setInteractionMessage).toHaveBeenLastCalledWith("Left collaboration room");
  });

  it("rotating the room revokes the old link, forgets ownership and opens a fresh room", async () => {
    const h = setup();
    const first = await startedRoom(h, "Ann", ENDPOINT);
    const oldRoom = h.result.current.collaboration!.roomId;
    await act(() => h.result.current.rotateCollaborationRoom());
    await waitFor(() => expect(sessions).toHaveLength(2));
    expect(first.revokeRoom).toHaveBeenCalled();
    expect(first.stop).toHaveBeenCalled();
    expect(sessionStorage.getItem(`plantuml-studio.owner:${ENDPOINT}:${oldRoom}`)).toBeNull();
    await waitFor(() => expect(h.result.current.collaboration?.roomId).not.toBe(oldRoom));
    expect(h.setInteractionMessage).toHaveBeenLastCalledWith(
      "Old collaboration link revoked; created a new private room",
    );
  });

  it("keeps the old room and says why when revoking fails", async () => {
    const h = setup();
    const session = await startedRoom(h, "Ann", ENDPOINT);
    session.revokeRoom.mockRejectedValueOnce(new Error("Could not revoke collaboration link (500)"));
    await act(() => h.result.current.rotateCollaborationRoom());
    expect(h.setInteractionMessage).toHaveBeenLastCalledWith("Could not revoke collaboration link (500)");
    expect(session.stop).not.toHaveBeenCalled();
    expect(sessions).toHaveLength(1);
    session.revokeRoom.mockRejectedValueOnce("string failure");
    await act(() => h.result.current.rotateCollaborationRoom());
    expect(h.setInteractionMessage).toHaveBeenLastCalledWith("Could not revoke collaboration link");
  });

  it("only owners can rotate", async () => {
    const h = setup();
    const session = await startedRoom(h, "Bo", ENDPOINT, ROOM, TOKEN);
    await act(() => h.result.current.rotateCollaborationRoom());
    expect(session.revokeRoom).not.toHaveBeenCalled();
  });

  it("stops the session when the hook unmounts", async () => {
    const h = setup();
    const session = await startedRoom(h, "Ann", ENDPOINT);
    h.unmount();
    expect(session.stop).toHaveBeenCalled();
  });

  it("leaves when the collaborating tab is closed", async () => {
    const h = setup();
    const session = await startedRoom(h, "Ann", ENDPOINT);
    h.rerender({ ...h.props, documents: [doc("other")] });
    await waitFor(() => expect(h.result.current.collaboration).toBeUndefined());
    expect(session.stop).toHaveBeenCalled();
  });
});

describe("invitation links and syncing", () => {
  it("offers to join a room named in the page link once the app is ready", () => {
    window.history.replaceState(
      null,
      "",
      `/#collaboration=${ROOM}&server=${encodeURIComponent(ENDPOINT)}&access=${TOKEN}&mode=viewer`,
    );
    const waiting = setup({ onboarded: false });
    expect(waiting.result.current.pendingCollaboration).toBeUndefined();
    waiting.unmount();
    const h = setup();
    expect(h.result.current.pendingCollaboration).toEqual({
      roomId: ROOM,
      endpoint: ENDPOINT,
      accessToken: TOKEN,
      role: "viewer",
    });
    expect(h.result.current.collaborationDialogOpen).toBe(true);
  });

  it("falls back to the default server and ignores links without a room", () => {
    window.history.replaceState(null, "", `/#collaboration=${ROOM}`);
    const h = setup();
    expect(h.result.current.pendingCollaboration?.endpoint).toBe(ENDPOINT);
    h.unmount();
    window.history.replaceState(null, "", "/");
    expect(setup().result.current.pendingCollaboration).toBeUndefined();
  });

  it("pushes local source changes into the session for the collaborating tab only", async () => {
    const h = setup();
    const session = await startedRoom(h, "Ann", ENDPOINT);
    session.applySource.mockClear();
    h.rerender({ ...h.props, source: "changed" });
    expect(session.applySource).toHaveBeenCalledWith("changed");
  });

  it("forwards selection changes", async () => {
    const h = setup();
    const session = await startedRoom(h, "Ann", ENDPOINT);
    act(() => h.result.current.updateSelection(1, 2, 3, 4));
    expect(session.updateSelection).toHaveBeenCalledWith(1, 2, 3, 4);
    const idle = setup();
    expect(() => idle.result.current.updateSelection(1, 1, 0, 0)).not.toThrow();
  });
});

describe("project (shared document) rooms", () => {
  const SHARED = { id: "proj", name: "P", diagrams: [], elements: [], links: [] };
  const diagram = { id: "d1", name: "First", kind: "sequence", source: "a" };
  function bridge(overrides: Partial<Record<keyof Bridge, unknown>> = {}): Bridge {
    return {
      getDocument: vi.fn(() => ({ ...SHARED, diagrams: [diagram] })),
      receiveDocument: vi.fn(),
      activeDiagram: vi.fn(() => ({ id: "d1", name: "First" })),
      containsTab: vi.fn(() => true),
      ...overrides,
    } as Bridge;
  }

  it("syncs the project and the active diagram with the session", async () => {
    const b = bridge();
    const h = setup({ bridge: b });
    const session = await startedRoom(h, "Ann", ENDPOINT);
    await waitFor(() => expect(session.applyDocument).toHaveBeenCalled());
    expect(session.updateDiagram).toHaveBeenCalledWith("d1", "First");
    expect(h.result.current.collaborationAppliesToActiveDiagram).toBe(true);
  });

  it("hands remote documents to the app and holds back until the app has applied them", async () => {
    const b = bridge();
    const h = setup({ bridge: b });
    const session = await startedRoom(h, "Ann", ENDPOINT);
    session.applyDocument.mockClear();
    const remote = { ...SHARED, diagrams: [{ ...diagram, source: "remote edit" }] };
    act(() => session.shared.onDocument(remote));
    expect(b.receiveDocument).toHaveBeenCalledWith(remote);
    // The app still shows the old source, so the remote snapshot must not be echoed back as a local edit.
    expect(session.applyDocument).not.toHaveBeenCalled();
    b.getDocument.mockReturnValue(remote);
    h.rerender({ ...h.props });
    expect(session.applyDocument).toHaveBeenCalledWith(remote);
  });

  it("reports a failing receiveDocument without losing the session", async () => {
    const b = bridge({
      receiveDocument: vi.fn(() => {
        throw new Error("apply failed");
      }),
    });
    const h = setup({ bridge: b });
    const session = await startedRoom(h, "Ann", ENDPOINT);
    act(() => session.shared.onDocument({ ...SHARED, diagrams: [diagram] }));
    expect(h.reportError).toHaveBeenCalledWith(expect.objectContaining({ message: "apply failed" }));
  });

  it("ignores documents from a session that was replaced", async () => {
    const b = bridge();
    const h = setup({ bridge: b });
    const first = await startedRoom(h, "Ann", ENDPOINT);
    act(() => h.result.current.startCollaboration("Ann", ENDPOINT));
    await waitFor(() => expect(sessions).toHaveLength(2));
    act(() => first.shared.onDocument(SHARED));
    expect(b.receiveDocument).not.toHaveBeenCalled();
  });

  it("flashes remote diagram edits on that diagram only and versions them under the member history", async () => {
    const b = bridge();
    const h = setup({ bridge: b });
    const session = await startedRoom(h, "Ann", ENDPOINT);
    vi.useFakeTimers();
    h.recordDocumentVersion.mockClear();
    act(() => session.shared.onDiagramEdit(peer, { ...diagram, source: "abc" }, { from: 0, to: 1 }));
    expect(h.result.current.remoteEditFlash).toMatchObject({ diagramId: "d1", participantId: "peer" });
    b.activeDiagram.mockReturnValue({ id: "d2", name: "Second" });
    h.rerender({ ...h.props });
    expect(h.result.current.remoteEditFlash).toBeUndefined();
    act(() => void vi.advanceTimersByTime(1_300));
    expect(h.recordDocumentVersion.mock.calls[0]?.[2]).toMatchObject({ fileName: "First", source: "abc" });
    expect(
      String((h.recordDocumentVersion.mock.calls[0]?.[2] as { historyId?: string } | undefined)?.historyId),
    ).toContain("d1");
  });

  it("does not flash your own diagram edits, and ignores edits when the project is gone", async () => {
    const b = bridge();
    const h = setup({ bridge: b });
    const session = await startedRoom(h, "Ann", ENDPOINT);
    act(() =>
      session.shared.onDiagramEdit({ id: session.participant.id, name: "Ann", color: "#000" }, diagram, {
        from: 0,
        to: 1,
      }),
    );
    expect(h.result.current.remoteEditFlash).toBeUndefined();
    b.getDocument.mockReturnValue(undefined);
    act(() => session.shared.onDiagramEdit(peer, diagram, { from: 0, to: 1 }));
    expect(h.result.current.remoteEditFlash).toBeUndefined();
  });

  it("only lists participants who are on the same diagram", async () => {
    const b = bridge();
    const h = setup({ bridge: b });
    const session = await startedRoom(h, "Ann", ENDPOINT);
    act(() =>
      session.onParticipants([
        { ...peer, diagramId: "d1" },
        { ...peer, id: "elsewhere", diagramId: "d2" },
      ]),
    );
    expect(h.result.current.activeParticipants.map((p) => p.id)).toEqual(["peer"]);
  });

  it("leaves when the app's project no longer matches the room", async () => {
    const b = bridge();
    const h = setup({ bridge: b });
    const session = await startedRoom(h, "Ann", ENDPOINT);
    b.getDocument.mockReturnValue({ ...SHARED, id: "different" });
    h.rerender({ ...h.props });
    await waitFor(() => expect(h.result.current.collaboration).toBeUndefined());
    expect(session.stop).toHaveBeenCalled();
  });

  it("does not apply the room to a tab outside the project", async () => {
    const b = bridge({ containsTab: vi.fn(() => false) });
    const h = setup({ bridge: b });
    await startedRoom(h, "Ann", ENDPOINT);
    expect(h.result.current.collaborationAppliesToActiveDiagram).toBe(false);
  });
});
