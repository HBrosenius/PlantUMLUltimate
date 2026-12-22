import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { closeStartScreen } from "../../close-start-screen";
import { DIAGRAM_CAPABILITIES } from "@plantuml-studio/review-core";
import { sanitizeSvg } from "../../render/sanitize-svg";
import { rendererLayoutEngineForDiagramKind, useRenderer } from "../../render/use-renderer";
import { useDialogFocus } from "../../use-dialog-focus";
import { AppLinkError, decodeAppLink, type SharedDiagram } from "./app-link-format";
import { adoptAppLink, closeAppLink } from "./app-link-store";
import type { AppLinkHostProps } from "./AppLinkHost";

export const SHARED_NOTE = "Opened from a link. Nothing is added to your documents unless you choose Edit a copy.";
export const BLOCKED_BY_DIALOG =
  "Another dialog is open behind this one. Close this view, finish that dialog, then open the link again.";

/** No open diagram has this id, so includes of the reader's own files and repositories never resolve. */
const VIEWER_DOCUMENT_ID = "app-link-viewer";

type Decoded = { diagram: SharedDiagram } | { message: string };

/** Another dialog, whose input a switch of document could lose or misapply. The start screen is handled apart. */
function otherDialogOpen(own: Element | null): boolean {
  return [...document.querySelectorAll('[aria-modal="true"]')].some(
    (modal) =>
      !own?.contains(modal) && !modal.matches(".new-document-dialog") && !modal.querySelector(".new-document-dialog"),
  );
}

export function SharedDiagramDialog({ payload, ...props }: AppLinkHostProps & { payload: string }) {
  const dialog = useRef<HTMLElement>(null);
  useDialogFocus(dialog, closeAppLink);
  const [decoded, setDecoded] = useState<Decoded>();
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    let current = true;
    decodeAppLink(payload).then(
      (diagram) => current && setDecoded({ diagram }),
      (error) =>
        current &&
        setDecoded({ message: error instanceof AppLinkError ? error.message : "The link could not be opened." }),
    );
    return () => {
      current = false;
    };
  }, [payload]);
  const diagram = decoded && "diagram" in decoded ? decoded.diagram : undefined;
  const label = diagram ? DIAGRAM_CAPABILITIES[diagram.kind].label : "";

  const editCopy = () => {
    if (!diagram) return;
    if (otherDialogOpen(dialog.current)) return setBlocked(true);
    adoptAppLink();
    props.tabs.addDocument({
      diagramKind: diagram.kind,
      source: diagram.source,
      displayName: diagram.name || `${label} diagram`,
      fileName: "untitled.pumlu",
      dirty: true,
      cursor: { line: 1, column: 1 },
    });
    let closed = false;
    closeStartScreen(() => {
      closed = true;
      props.closeNewDocumentDialog();
    });
    // A start screen that holds typed text stays, but must no longer replace the tab it was opened over.
    if (!closed && props.newDocumentOpen) props.openDialog({ kind: "new-document", replaceActiveDocument: false });
  };

  // In the body, above everything, so a presentation or a phone sheet cannot leave it unusable. The wrapper only
  // carries the app's theme variables.
  return createPortal(
    <div className="app app-link-layer" data-theme={props.workspace.theme}>
      <div className="modal-backdrop">
        <section
          ref={dialog}
          className="document-settings-dialog shared-diagram-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="shared-diagram-title"
        >
          <h2 id="shared-diagram-title">Shared diagram</h2>
          {!decoded && <p role="status">Opening the link…</p>}
          {decoded && "message" in decoded && <p role="alert">{decoded.message}</p>}
          {diagram && (
            <>
              <p className="shared-diagram-name">
                <strong>
                  <bdi>{diagram.name || "Untitled"}</bdi>
                </strong>{" "}
                · {label}
              </p>
              <p>{SHARED_NOTE}</p>
              <Drawing diagram={diagram} />
              <SourceView source={diagram.source} />
            </>
          )}
          {blocked && <p role="alert">{BLOCKED_BY_DIALOG}</p>}
          <div className="app-link-actions shared-diagram-answers">
            {diagram && (
              <button type="button" className="secondary-action primary" onClick={editCopy}>
                Edit a copy
              </button>
            )}
            <button type="button" className="secondary-action" data-dialog-autofocus onClick={closeAppLink}>
              Close
            </button>
          </div>
        </section>
      </div>
    </div>,
    document.body,
  );
}

function SourceView({ source }: { source: string }) {
  const [message, setMessage] = useState("");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(source);
      setMessage("Source copied");
    } catch {
      setMessage("The browser did not allow copying. Select the source and copy it yourself.");
    }
  };
  return (
    <>
      <label>
        PlantUML source
        <textarea readOnly rows={8} spellCheck={false} value={source} />
      </label>
      <div className="app-link-actions">
        <button type="button" className="secondary-action" onClick={() => void copy()}>
          Copy source
        </button>
        <span role="status">{message}</span>
      </div>
    </>
  );
}

const clampZoom = (zoom: number) => Math.min(4, Math.max(0.05, zoom));

function Drawing({ diagram }: { diagram: SharedDiagram }) {
  const { status, result } = useRenderer(
    diagram.source,
    true,
    rendererLayoutEngineForDiagramKind(diagram.kind),
    VIEWER_DOCUMENT_ID,
  );
  const current = result?.source === diagram.source ? result : undefined;
  const svg = useMemo(() => (current?.svg ? sanitizeSvg(current.svg) : undefined), [current?.svg]);
  const size = useMemo(() => {
    const box = svg && /viewBox="\s*\S+\s+\S+\s+([\d.]+)\s+([\d.]+)/.exec(svg);
    return box ? { width: Number(box[1]), height: Number(box[2]) } : { width: 600, height: 400 };
  }, [svg]);
  const canvas = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const fit = () => {
    const box = canvas.current;
    if (!box?.clientWidth || !box.clientHeight) return setZoom(1);
    setZoom(clampZoom(Math.min(1, (box.clientWidth - 16) / size.width, (box.clientHeight - 16) / size.height)));
  };
  // Fitted when the drawing arrives; after that the reader decides.
  useLayoutEffect(fit, [size]);
  const error = current?.error ?? (status === "error" ? "The diagram could not be drawn." : undefined);
  return (
    <>
      {error && (
        <p role="alert" className="shared-diagram-error">
          {error}
        </p>
      )}
      {!svg && !error && <p role="status">Drawing the diagram…</p>}
      {svg && (
        <>
          <div className="app-link-actions">
            <button type="button" className="secondary-action" onClick={() => setZoom((z) => clampZoom(z / 1.25))}>
              Zoom out
            </button>
            <button type="button" className="secondary-action" onClick={() => setZoom((z) => clampZoom(z * 1.25))}>
              Zoom in
            </button>
            <button type="button" className="secondary-action" onClick={fit}>
              Fit
            </button>
            <span role="status">{Math.round(zoom * 100)}%</span>
          </div>
        </>
      )}
      <div ref={canvas} className="shared-diagram-canvas" role="group" aria-label="Diagram drawing" tabIndex={0}>
        {svg && <div style={{ width: size.width * zoom }} dangerouslySetInnerHTML={{ __html: svg }} />}
      </div>
    </>
  );
}
