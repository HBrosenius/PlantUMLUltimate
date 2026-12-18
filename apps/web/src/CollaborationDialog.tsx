import { useEffect, useRef, useState } from "react";
import type { CollaborationConnection, CollaborationParticipant, CollaborationRole } from "./collaboration";
import { useDialogFocus } from "./use-dialog-focus";
import { savePreference } from "./browser-preferences";
import { storageGet } from "./safe-storage";
import { colorOrFallback } from "./safe-css-color";

export function CollaborationDialog({
  documentName,
  diagramCount,
  pendingRoom,
  pendingAccessToken,
  pendingRole = "editor",
  pendingEndpoint,
  defaultEndpoint,
  active,
  onStart,
  onRotate,
  onLeave,
  onSaveLocal,
  onClose,
}: {
  documentName?: string | undefined;
  diagramCount?: number | undefined;
  pendingRoom?: string | undefined;
  pendingAccessToken?: string | undefined;
  pendingRole?: CollaborationRole | undefined;
  pendingEndpoint?: string | undefined;
  defaultEndpoint: string;
  active?:
    | {
        roomId: string;
        shareUrl: string;
        viewerShareUrl?: string | undefined;
        owner: boolean;
        role: CollaborationRole;
        connection: CollaborationConnection;
        participants: CollaborationParticipant[];
      }
    | undefined;
  onStart(name: string, endpoint: string, roomId?: string, accessToken?: string, role?: CollaborationRole): void;
  onRotate(): void;
  onLeave(): void;
  onSaveLocal?: (() => void) | undefined;
  onClose(): void;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const [name, setName] = useState(() => storageGet("plantuml-studio.collaboration-name") ?? "");
  const [endpoint, setEndpoint] = useState(pendingEndpoint ?? defaultEndpoint);
  const [copied, setCopied] = useState<CollaborationRole | undefined>();
  const [copyFailed, setCopyFailed] = useState<CollaborationRole | undefined>();
  const [confirmRotation, setConfirmRotation] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [trustedEndpoint, setTrustedEndpoint] = useState<string | undefined>();
  // Joining through a link that names a different service needs an explicit trust decision for that service.
  const trimmedEndpoint = endpoint.trim();
  const needsTrust = Boolean(pendingRoom) && trimmedEndpoint !== defaultEndpoint;
  const trusted = !needsTrust || trustedEndpoint === trimmedEndpoint;
  const closeDialog = confirmRotation ? () => setConfirmRotation(false) : onClose;
  useDialogFocus(dialog, closeDialog);
  useEffect(() => setEndpoint(pendingEndpoint ?? defaultEndpoint), [defaultEndpoint, pendingEndpoint]);

  return (
    <div className="modal-backdrop" onMouseDown={closeDialog}>
      <div
        ref={dialog}
        className="collaboration-dialog"
        role={confirmRotation ? "alertdialog" : "dialog"}
        aria-modal="true"
        aria-label={confirmRotation ? "Revoke collaboration link" : "Collaboration"}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <h2>
              {confirmRotation
                ? "Revoke collaboration link?"
                : active
                  ? "Collaboration room"
                  : pendingRoom
                    ? "Join collaboration"
                    : "Start collaboration"}
            </h2>
            <p>
              {confirmRotation
                ? "This action cannot be undone."
                : active
                  ? active.role === "viewer"
                    ? "You can follow live changes, but only editors can modify this document."
                    : "Anyone with the private editor link can edit this document."
                  : !pendingRoom && documentName
                    ? `Share all ${diagramCount ?? 0} diagrams in “${documentName}”, including their settings and links.`
                    : "Live edits stay synchronized while each participant keeps an offline local copy."}
            </p>
          </div>
          <button
            type="button"
            onClick={closeDialog}
            aria-label={confirmRotation ? "Cancel link revocation" : "Close collaboration"}
          >
            ×
          </button>
        </header>
        {confirmRotation && active ? (
          <div className="collaboration-confirmation">
            <p>
              The current link will stop working immediately and everyone in this room will be disconnected. Your
              current document will continue in a new room with a new private link.
            </p>
            <div className="dialog-actions">
              <button type="button" autoFocus onClick={() => setConfirmRotation(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="danger"
                onClick={() => {
                  setConfirmRotation(false);
                  onRotate();
                }}
              >
                Revoke and create new link
              </button>
            </div>
          </div>
        ) : active ? (
          <>
            <div className={`collaboration-state ${active.connection}`}>
              {active.connection === "connected"
                ? "Connected"
                : active.connection === "connecting"
                  ? "Connecting…"
                  : {
                      offline: "Offline · trying to reconnect; keep a local copy of your edits",
                      "rate-limited": "Sending too fast — reconnecting in a moment. Your edits are kept",
                      "room-full": "The room is full — retrying in a moment.",
                      "invalid-credential": "This link isn't valid for this room. · automatic reconnect stopped",
                      revoked: "Room revoked or expired · automatic reconnect stopped",
                      "access-denied": "Access denied · automatic reconnect stopped",
                      oversized: "Document too large · automatic reconnect stopped",
                      "invalid-state": "Invalid document state · automatic reconnect stopped",
                      unavailable: "Could not connect · the service may be offline or the link may be invalid",
                    }[active.connection]}
            </div>
            <p className="collaboration-privacy">
              Rooms expire after 24 hours. Leaving does not revoke shared links.
              {active.owner &&
                " Owner access survives refresh in this tab. Closing the tab clears owner recovery; revoke the link first if access should end."}
            </p>
            {!["connected", "connecting", "offline", "rate-limited", "room-full"].includes(active.connection) && (
              <p role="alert">
                Your local edits are preserved. Close this panel and use File → Save as to save a local copy, or leave
                this room and start or join a new room.
              </p>
            )}
            {active.role === "viewer" && <strong className="collaboration-viewer-badge">Viewing only</strong>}
            <CollaborationLink
              label={active.role === "viewer" ? "Viewer link" : "Editor link"}
              url={active.shareUrl}
              copied={copied === active.role}
              failed={copyFailed === active.role}
              onCopy={() => {
                void navigator.clipboard.writeText(active.shareUrl).then(
                  () => {
                    setCopied(active.role);
                    setCopyFailed(undefined);
                  },
                  () => setCopyFailed(active.role),
                );
              }}
            />
            {active.owner && active.viewerShareUrl && (
              <CollaborationLink
                label="Viewer link"
                url={active.viewerShareUrl}
                copied={copied === "viewer"}
                failed={copyFailed === "viewer"}
                onCopy={() => {
                  void navigator.clipboard.writeText(active.viewerShareUrl!).then(
                    () => {
                      setCopied("viewer");
                      setCopyFailed(undefined);
                    },
                    () => setCopyFailed("viewer"),
                  );
                }}
              />
            )}
            <section className="collaboration-participants" aria-label="Connected participants">
              <h3>{active.participants.length} online</h3>
              {active.participants.map((participant) => (
                <div key={participant.id}>
                  <span style={{ background: colorOrFallback(participant.color) }} aria-hidden="true" />
                  <strong>{participant.name}</strong>
                  {participant.diagramName && <span>{participant.diagramName}</span>}
                  <small>{participant.role === "viewer" ? "Viewer" : "Editor"}</small>
                  {participant.cursor && (
                    <small>
                      Ln {participant.cursor.line}, Col {participant.cursor.column}
                    </small>
                  )}
                </div>
              ))}
            </section>
            <div className="dialog-actions">
              {!["connected", "connecting", "offline", "rate-limited", "room-full"].includes(active.connection) && (
                <>
                  {onSaveLocal && (
                    <button type="button" onClick={onSaveLocal}>
                      Save a local copy
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onLeave();
                      onStart(name.trim() || "Anonymous", endpoint);
                    }}
                  >
                    Start a new room
                  </button>
                </>
              )}
              {active.owner && (
                <button type="button" onClick={() => setConfirmRotation(true)}>
                  Revoke link and create new
                </button>
              )}
              <button type="button" onClick={onClose}>
                Close
              </button>
              <button type="button" className="danger" onClick={onLeave}>
                Leave room
              </button>
            </div>
          </>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const trimmedName = name.trim();
              if (!trimmedName || !trimmedEndpoint || !trusted) return;
              savePreference("plantuml-studio.collaboration-name", trimmedName);
              if (!pendingRoom) savePreference("plantuml-studio.collaboration-server", trimmedEndpoint);
              onStart(trimmedName, trimmedEndpoint, pendingRoom, pendingAccessToken, pendingRole);
            }}
          >
            <label>
              Your name
              <input required maxLength={60} value={name} onChange={(event) => setName(event.target.value)} />
            </label>
            {advancedOpen ? (
              <label>
                Collaboration service
                <input
                  required
                  type="url"
                  placeholder="https://collaboration.example.workers.dev"
                  value={endpoint}
                  onChange={(event) => setEndpoint(event.target.value)}
                />
              </label>
            ) : (
              <button type="button" className="collaboration-advanced-toggle" onClick={() => setAdvancedOpen(true)}>
                Advanced: use a different collaboration service
              </button>
            )}
            <p className="collaboration-privacy">
              {pendingRole === "viewer"
                ? "This viewer link follows live changes without permission to edit."
                : "The editor link is an editing credential. Share it only with people who may change the document."}
            </p>
            {pendingRoom && pendingEndpoint && pendingEndpoint !== defaultEndpoint && (
              <p className="collaboration-privacy" role="alert">
                This link uses a different collaboration service: {pendingEndpoint}
              </p>
            )}
            {needsTrust && (
              <label className="collaboration-trust">
                <input
                  type="checkbox"
                  checked={trusted}
                  onChange={(event) => setTrustedEndpoint(event.target.checked ? trimmedEndpoint : undefined)}
                />{" "}
                I trust this collaboration service: {endpointHost(trimmedEndpoint)}
              </label>
            )}
            <div className="dialog-actions">
              <button type="button" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="primary" disabled={!trusted}>
                {pendingRoom ? (pendingRole === "viewer" ? "Join as viewer" : "Join as editor") : "Create private room"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

function endpointHost(endpoint: string): string {
  try {
    return new URL(endpoint).host || endpoint;
  } catch {
    return endpoint;
  }
}

function CollaborationLink({
  label,
  url,
  copied,
  failed,
  onCopy,
}: {
  label: string;
  url: string;
  copied: boolean;
  failed: boolean;
  onCopy(): void;
}) {
  return (
    <div className="collaboration-link-row">
      <label>
        {label}
        <input readOnly aria-label={label} value={url} />
      </label>
      <button type="button" onClick={onCopy}>
        {copied ? "Copied!" : failed ? "Copy failed" : `Copy ${label.toLowerCase()}`}
      </button>
    </div>
  );
}
