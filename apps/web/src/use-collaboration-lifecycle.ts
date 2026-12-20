import { resolveCursor } from "./app/cursor-store";
import { recoverOwner, rememberOwner, forgetOwner } from "./collaboration-owner";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
  type RefObject,
} from "react";
import { findTaskAt, parseGantt } from "@plantuml-studio/diagram-gantt";
import { storageGet } from "./safe-storage";
import {
  collaborationLinkDetails,
  collaborationShareUrl,
  createCollaborationOwnerToken,
  createCollaborationRoomId,
  withoutCollaborationLink,
  type CollaborationConnection,
  type CollaborationParticipant,
  type CollaborationRole,
} from "./collaboration";
import { redetectDiagramKind } from "@plantuml-studio/review-core";
import type { DiagramKind } from "./model";
import type { DocumentVersionOverride, RecordDocumentVersion } from "./use-document-versions";
import type { DocumentSnapshot, WorkspaceSnapshot } from "./workspace-storage";
import type { SharedDocument } from "./shared-document";
import type { CollaborationSession } from "./collaboration-session";
import { embeddedMemberHistoryId } from "./projects/embedded-project";
import { savePreference } from "./browser-preferences";
import { connectBlockedMessage } from "./connect-sources";

export type ActiveCollaboration = {
  documentId: string;
  sharedDocumentId?: string | undefined;
  roomId: string;
  endpoint: string;
  shareUrl: string;
  viewerShareUrl?: string | undefined;
  participantId: string;
  participantName: string;
  owner: boolean;
  role: CollaborationRole;
  connection: CollaborationConnection;
  participants: CollaborationParticipant[];
};

export type RemoteEditFlash = {
  participantId: string;
  diagramId?: string | undefined;
  name: string;
  color: string;
  range: { from: number; to: number };
  taskId?: string | undefined;
};

type TabControls = {
  activeId: string;
  documents: DocumentSnapshot[];
  updateDocumentSource: (id: string, source: string, diagramKind: DiagramKind) => void;
};

export type CollaborationDocumentBridge = {
  getDocument(): SharedDocument | undefined;
  receiveDocument(document: SharedDocument): void;
  activeDiagram(): { id: string; name: string } | undefined;
  containsTab(id: string): boolean;
};

type Options = {
  documentBridge?: RefObject<CollaborationDocumentBridge | undefined> | undefined;
  hydrated: boolean;
  onboarded: boolean;
  defaultEndpoint: string;
  workspace: WorkspaceSnapshot;
  tabs: TabControls;
  recordDocumentVersion: RecordDocumentVersion;
  reportError: (error: unknown) => void;
  setInteractionMessage: Dispatch<SetStateAction<string | undefined>>;
};

export function normalizeCollaborationEndpoint(endpoint: string, allowHttp: boolean): string | undefined {
  try {
    const parsed = new URL(endpoint);
    if (parsed.protocol !== "https:" && !(allowHttp && parsed.protocol === "http:")) return undefined;
    parsed.pathname = parsed.pathname.replace(/\/$/, "");
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString().replace(/\/$/, "");
  } catch {
    return undefined;
  }
}

const NO_PARTICIPANTS: CollaborationParticipant[] = [];

export function useCollaborationLifecycle({
  hydrated,
  onboarded,
  defaultEndpoint,
  workspace,
  tabs,
  recordDocumentVersion,
  reportError,
  setInteractionMessage,
  documentBridge,
}: Options) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [pendingCollaboration, setPendingCollaboration] = useState<{
    roomId: string;
    endpoint: string;
    accessToken?: string | undefined;
    role: CollaborationRole;
  }>();
  const [collaboration, setCollaboration] = useState<ActiveCollaboration>();
  const [remoteEditFlash, setRemoteEditFlash] = useState<RemoteEditFlash>();
  const sessionRef = useRef<CollaborationSession | undefined>(undefined);
  // yjs loads with the first session; a newer start or a leave invalidates a start still waiting for it.
  const startAttempt = useRef(0);
  const pendingRemoteDocument = useRef<SharedDocument | undefined>(undefined);
  const remoteEditFlashTimer = useRef<number | undefined>(undefined);
  const pendingVersion = useRef<
    | {
        author: { id: string; name: string; color: string };
        source: string;
        historyId: string;
        fileName: string;
        diagramKind: DiagramKind;
        timer: number;
      }
    | undefined
  >(undefined);
  const flushVersionRef = useRef<() => void>(() => undefined);

  const savePendingVersion = useCallback(
    (pending: Omit<NonNullable<typeof pendingVersion.current>, "timer">) => {
      void recordDocumentVersion("collaboration", undefined, pending).catch(reportError);
    },
    [recordDocumentVersion, reportError],
  );
  const flushVersion = useCallback(() => {
    const pending = pendingVersion.current;
    if (!pending) return;
    window.clearTimeout(pending.timer);
    pendingVersion.current = undefined;
    savePendingVersion(pending);
  }, [savePendingVersion]);
  flushVersionRef.current = flushVersion;

  const scheduleVersion = useCallback(
    (
      participant: CollaborationParticipant,
      source: string,
      details: Omit<DocumentVersionOverride, "author" | "source">,
    ) => {
      const author = { id: participant.id, name: participant.name, color: participant.color };
      const existing = pendingVersion.current;
      if (existing) {
        window.clearTimeout(existing.timer);
        if (existing.author.id !== author.id || existing.historyId !== details.historyId) savePendingVersion(existing);
      }
      const pending = { author, source, ...details, timer: 0 } as NonNullable<typeof pendingVersion.current>;
      pending.timer = window.setTimeout(() => {
        if (pendingVersion.current !== pending) return;
        pendingVersion.current = undefined;
        savePendingVersion(pending);
      }, 1_200);
      pendingVersion.current = pending;
    },
    [savePendingVersion],
  );

  const leaveCollaboration = useCallback(() => {
    startAttempt.current++;
    flushVersion();
    sessionRef.current?.stop();
    sessionRef.current = undefined;
    setCollaboration(undefined);
    setDialogOpen(false);
    window.clearTimeout(remoteEditFlashTimer.current);
    setRemoteEditFlash(undefined);
    window.history.replaceState(window.history.state, "", withoutCollaborationLink(window.location.href));
    setInteractionMessage("Left collaboration room");
  }, [flushVersion, setInteractionMessage]);

  const startCollaboration = useCallback(
    (
      name: string,
      endpoint: string,
      requestedRoomId?: string,
      requestedAccessToken?: string,
      requestedRole: CollaborationRole = "editor",
      createdMessage = "Created private collaboration room",
    ) => {
      const normalizedEndpoint = normalizeCollaborationEndpoint(endpoint, import.meta.env.DEV);
      if (!normalizedEndpoint) {
        setInteractionMessage("Collaboration service needs a valid HTTPS URL");
        return;
      }
      const blocked = connectBlockedMessage(normalizedEndpoint);
      if (blocked) {
        setInteractionMessage(blocked);
        return;
      }
      const roomId = requestedRoomId ?? createCollaborationRoomId();
      const recovered = requestedRoomId ? recoverOwner(normalizedEndpoint, roomId) : undefined;
      const ownerToken = requestedRoomId ? recovered?.ownerToken : createCollaborationOwnerToken();
      const editorToken = requestedRoomId ? recovered?.editorToken : createCollaborationRoomId();
      const viewerToken = requestedRoomId ? recovered?.viewerToken : createCollaborationRoomId();
      const role = ownerToken ? "editor" : requestedRole;
      if (!/^[A-Za-z0-9_-]{43}$/.test(roomId)) {
        setInteractionMessage("The collaboration link contains an invalid room credential");
        return;
      }
      // Joining needs the link's access credential (or this tab's recovered owner credentials); without
      // it a link could make this tab seed an empty room on an untrusted server with the active document.
      if (requestedRoomId && !requestedAccessToken && !ownerToken) {
        setInteractionMessage("The collaboration link is missing its access credential. Ask for a new link.");
        return;
      }
      if (requestedAccessToken && !/^[A-Za-z0-9_-]{43}$/.test(requestedAccessToken)) {
        setInteractionMessage("The collaboration link contains an invalid access credential");
        return;
      }
      if (ownerToken) {
        try {
          rememberOwner(normalizedEndpoint, roomId, { ownerToken, editorToken, viewerToken });
        } catch {
          setInteractionMessage("Allow session storage before creating a room so ownership survives refresh.");
          return;
        }
      }
      const attempt = ++startAttempt.current;
      void import("./collaboration-session")
        .then(({ CollaborationSession }) => {
          if (attempt !== startAttempt.current) return;
          sessionRef.current?.stop();
          pendingRemoteDocument.current = undefined;
          const documentId = tabs.activeId;
          const collaborationDocument = tabs.documents.find((document) => document.id === documentId)!;
          const participantId = storageGet("plantuml-studio.collaboration-participant") ?? crypto.randomUUID();
          savePreference("plantuml-studio.collaboration-participant", participantId);
          const colors = ["#2563eb", "#7c3aed", "#db2777", "#ea580c", "#059669", "#0891b2"];
          const color =
            colors[[...participantId].reduce((sum, character) => sum + character.charCodeAt(0), 0) % colors.length]!;
          const shareUrl = collaborationShareUrl(
            window.location.href,
            normalizedEndpoint,
            roomId,
            editorToken ?? requestedAccessToken,
            role,
          );
          const viewerShareUrl = viewerToken
            ? collaborationShareUrl(window.location.href, normalizedEndpoint, roomId, viewerToken, "viewer")
            : undefined;
          void recordDocumentVersion("opened", "Collaboration started", {
            historyId: collaborationDocument.historyId,
            source: workspace.source,
            fileName: collaborationDocument.fileName,
            diagramKind: collaborationDocument.diagramKind,
          }).catch(reportError);
          const sharedDocument = requestedRoomId ? undefined : documentBridge?.current?.getDocument();
          const session = new CollaborationSession(
            normalizedEndpoint,
            roomId,
            sharedDocument ? "" : workspace.source,
            {
              id: participantId,
              name,
              color,
              cursor: resolveCursor(documentId, collaborationDocument.cursor),
              selection: { anchor: 0, head: 0 },
            },
            (source) =>
              tabs.updateDocumentSource(
                documentId,
                source,
                redetectDiagramKind(collaborationDocument.diagramKind, source),
              ),
            (connection) => setCollaboration((current) => (current ? { ...current, connection } : current)),
            (participants) => setCollaboration((current) => (current ? { ...current, participants } : current)),
            (participant, source, range) => {
              scheduleVersion(participant, source, {
                historyId: collaborationDocument.historyId,
                fileName: collaborationDocument.fileName,
                diagramKind: redetectDiagramKind(collaborationDocument.diagramKind, source),
              });
              if (participant.id === participantId) return;
              window.clearTimeout(remoteEditFlashTimer.current);
              const diagramKind = redetectDiagramKind(collaborationDocument.diagramKind, source);
              const editPosition = Math.min(range.from, Math.max(0, source.length - 1));
              const taskId =
                diagramKind === "gantt"
                  ? (
                      parseGantt(source).document.tasks.find(
                        (task) => editPosition >= task.sourceRange.from && editPosition <= task.sourceRange.to,
                      ) ?? findTaskAt(parseGantt(source).document, editPosition)
                    )?.id
                  : undefined;
              setRemoteEditFlash({
                participantId: participant.id,
                name: participant.name,
                color: participant.color,
                range,
                taskId,
              });
              remoteEditFlashTimer.current = window.setTimeout(() => setRemoteEditFlash(undefined), 2_500);
            },
            role,
            ownerToken && editorToken && viewerToken
              ? { ownerToken, editorToken, viewerToken, accessToken: editorToken }
              : { accessToken: requestedAccessToken },
            {
              initial: sharedDocument,
              onDiagramEdit: (participant, diagram, range) => {
                const shared = documentBridge?.current?.getDocument();
                if (!shared) return;
                scheduleVersion(participant, diagram.source, {
                  historyId: embeddedMemberHistoryId(shared.id, diagram.id),
                  fileName: diagram.name,
                  diagramKind: diagram.kind,
                });
                if (participant.id === participantId) return;
                window.clearTimeout(remoteEditFlashTimer.current);
                const taskId =
                  diagram.kind === "gantt"
                    ? findTaskAt(parseGantt(diagram.source).document, range.from)?.id
                    : undefined;
                setRemoteEditFlash({
                  participantId: participant.id,
                  diagramId: diagram.id,
                  name: participant.name,
                  color: participant.color,
                  range,
                  taskId,
                });
                remoteEditFlashTimer.current = window.setTimeout(() => setRemoteEditFlash(undefined), 2_500);
              },
              onDocument: (document) => {
                if (sessionRef.current !== session) return;
                pendingRemoteDocument.current = document;
                setCollaboration((current) => (current ? { ...current, sharedDocumentId: document.id } : current));
                try {
                  documentBridge?.current?.receiveDocument(document);
                } catch (error) {
                  reportError(error);
                }
              },
            },
          );
          sessionRef.current = session;
          setCollaboration({
            documentId,
            sharedDocumentId: sharedDocument?.id,
            roomId,
            endpoint: normalizedEndpoint,
            shareUrl,
            viewerShareUrl,
            participantId,
            participantName: name,
            owner: Boolean(ownerToken),
            role,
            connection: "connecting",
            participants: [],
          });
          setPendingCollaboration(undefined);
          setDialogOpen(true);
          window.history.replaceState(window.history.state, "", new URL(shareUrl));
          setInteractionMessage(requestedRoomId ? "Joining collaboration room…" : createdMessage);
        })
        .catch((error: unknown) => {
          reportError(error);
          if (attempt === startAttempt.current)
            setInteractionMessage("Could not load collaboration; check your connection");
        });
    },
    [
      documentBridge,
      recordDocumentVersion,
      reportError,
      scheduleVersion,
      setInteractionMessage,
      tabs,
      workspace.source,
    ],
  );

  const rotateCollaborationRoom = useCallback(async () => {
    if (!collaboration?.owner || !sessionRef.current) return;
    try {
      await sessionRef.current.revokeRoom();
    } catch (error) {
      setInteractionMessage(error instanceof Error ? error.message : "Could not revoke collaboration link");
      return;
    }
    forgetOwner(collaboration.endpoint, collaboration.roomId);
    sessionRef.current.stop();
    sessionRef.current = undefined;
    // The new room reports its own status asynchronously, so hand it the message rather than racing it.
    startCollaboration(
      collaboration.participantName,
      collaboration.endpoint,
      undefined,
      undefined,
      "editor",
      "Old collaboration link revoked; created a new private room",
    );
  }, [collaboration, setInteractionMessage, startCollaboration]);

  useEffect(() => {
    if (!hydrated || !onboarded || collaboration) return;
    const details = collaborationLinkDetails(window.location.href);
    const roomId = details.roomId;
    const endpoint = details.endpoint ?? defaultEndpoint;
    if (!roomId || !endpoint) return;
    setPendingCollaboration({ roomId, endpoint, accessToken: details.accessToken, role: details.role });
    setDialogOpen(true);
  }, [collaboration, defaultEndpoint, hydrated, onboarded]);

  useEffect(() => {
    if (!collaboration?.sharedDocumentId && collaboration?.documentId === tabs.activeId)
      sessionRef.current?.applySource(workspace.source);
  }, [collaboration?.documentId, collaboration?.sharedDocumentId, tabs.activeId, workspace.source]);

  useEffect(() => {
    if (
      collaboration &&
      !collaboration.sharedDocumentId &&
      !tabs.documents.some((document) => document.id === collaboration.documentId)
    )
      leaveCollaboration();
  }, [collaboration, leaveCollaboration, tabs.documents]);

  useEffect(() => {
    if (!collaboration?.sharedDocumentId) return;
    const bridge = documentBridge?.current;
    const document = bridge?.getDocument();
    if (document?.id !== collaboration.sharedDocumentId) {
      leaveCollaboration();
      return;
    }
    const pending = pendingRemoteDocument.current;
    if (pending) {
      // Tabs and the active editor can settle in separate renders. Do not echo a
      // partially applied remote snapshot back into Yjs as a new local edit.
      if (
        pending.id !== document.id ||
        pending.diagrams.length !== document.diagrams.length ||
        pending.diagrams.some(
          (remote) => document.diagrams.find((local) => local.id === remote.id)?.source !== remote.source,
        )
      )
        return;
      pendingRemoteDocument.current = undefined;
    }
    sessionRef.current?.applyDocument(document);
    const active = bridge?.activeDiagram();
    sessionRef.current?.updateDiagram(active?.id, active?.name);
  });

  useEffect(
    () => () => {
      startAttempt.current++;
      flushVersionRef.current();
      sessionRef.current?.stop();
      window.clearTimeout(remoteEditFlashTimer.current);
    },
    [],
  );

  const updateSelection = useCallback((line: number, column: number, anchor: number, head: number) => {
    sessionRef.current?.updateSelection(line, column, anchor, head);
  }, []);

  const activeSharedDiagram = documentBridge?.current?.activeDiagram();
  const collaborationAppliesToActiveDiagram = Boolean(
    collaboration &&
    (collaboration.sharedDocumentId
      ? documentBridge?.current?.getDocument()?.id === collaboration.sharedDocumentId &&
        documentBridge.current.containsTab(tabs.activeId)
      : collaboration.documentId === tabs.activeId),
  );
  const activeSharedDiagramId = activeSharedDiagram?.id;
  // Memoised: a fresh array on every render would give every consumer a new prop.
  const activeParticipants = useMemo(
    () =>
      collaboration?.participants.filter(
        (participant) =>
          participant.id !== collaboration.participantId &&
          (!collaboration.sharedDocumentId || participant.diagramId === activeSharedDiagramId),
      ) ?? NO_PARTICIPANTS,
    [collaboration, activeSharedDiagramId],
  );

  return {
    collaboration,
    collaborationAppliesToActiveDiagram,
    activeParticipants,
    pendingCollaboration,
    remoteEditFlash:
      !remoteEditFlash?.diagramId || remoteEditFlash.diagramId === activeSharedDiagram?.id
        ? remoteEditFlash
        : undefined,
    collaborationDialogOpen: dialogOpen,
    setCollaborationDialogOpen: setDialogOpen,
    startCollaboration,
    rotateCollaborationRoom,
    leaveCollaboration,
    updateSelection,
  };
}
