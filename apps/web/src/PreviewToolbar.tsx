import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { requestAiEditDialog } from "./features/ai-edits/ai-edit-bridge";
import { useAiAssistantEnabled } from "./features/ai-edits/use-ai-edit-launcher";
import { MAX_DIAGRAM_ZOOM, MIN_DIAGRAM_ZOOM } from "./diagram-zoom";

export interface PreviewMenuItem {
  label: string;
  run(): void;
  disabled?: boolean;
  /** Renders a menuitemcheckbox for a command that opens or closes something (an options panel, a tray). */
  checked?: boolean;
  /** The element a checkable item opens, for `aria-controls`. */
  controls?: string;
  title?: string;
}

/**
 * The one toolbar row every diagram preview shares: the zoom cluster (Fit, −, readout, +), a few kind-specific
 * inline controls, and a "More" menu that holds everything else, so the row never wraps or clips however narrow
 * the pane is. The menu takes a fixed set per kind rather than whatever does not fit: measuring the pane would
 * move commands around under the pointer and make the toolbar differ between a 400 px and a 640 px pane.
 */
export function PreviewToolbar({
  zoom,
  onZoomChange,
  onFit,
  leading,
  trailing,
  status,
  hint,
  items = [],
  askAi = false,
  note,
  noteIndicator = false,
  zoomHidden = false,
  children,
}: {
  zoom: number;
  onZoomChange(zoom: number): void;
  onFit(): void;
  /** Inline controls before the zoom cluster (for example Rename). */
  leading?: ReactNode;
  /** Inline controls between the zoom cluster and the More button. */
  trailing?: ReactNode;
  /** A live status line (keyboard-connect help). Truncates instead of wrapping. */
  status?: ReactNode;
  /** A short interaction hint shown in the status slot when there is no live status. */
  hint?: string;
  /** Commands for the More menu, in order. */
  items?: readonly PreviewMenuItem[];
  /** Adds "Ask AI…" to the menu, only while the assistant is turned on in Settings. */
  askAi?: boolean;
  /** A tip shown at the top of the menu until the caller stops passing it. */
  note?: { text: string; dismissLabel: string; onDismiss(): void } | undefined;
  /** Marks the More button while the tip is unread. */
  noteIndicator?: boolean;
  /** Hides and inerts the zoom cluster (the Gantt forecast view has its own canvas). */
  zoomHidden?: boolean;
  /** Content that may take its own rows below the toolbar row (container trays). */
  children?: ReactNode;
}) {
  const aiEnabled = useAiAssistantEnabled();
  const all: PreviewMenuItem[] = [...items];
  if (askAi && aiEnabled)
    all.push({
      label: "Ask AI…",
      run: () => requestAiEditDialog(),
      title: "Describe a change to the selection and review the AI's proposal before applying it",
    });
  const hasMenu = all.length > 0 || Boolean(note);
  return (
    <div className="preview-tools" data-preview-toolbar>
      <div className="preview-tools-row">
        {leading}
        <div
          className="preview-zoom-group"
          role="group"
          aria-label="Canvas zoom"
          data-forecast-hidden={zoomHidden || undefined}
          aria-hidden={zoomHidden || undefined}
          inert={zoomHidden}
        >
          <button
            type="button"
            data-view-control
            onClick={onFit}
            aria-label="Fit diagram"
            title="Fit the diagram in the visible canvas"
          >
            Fit
          </button>
          <button
            type="button"
            onClick={() => onZoomChange(Math.max(MIN_DIAGRAM_ZOOM, zoom - 0.1))}
            data-view-control
            aria-label="Zoom out"
          >
            −
          </button>
          <button
            type="button"
            onClick={() => onZoomChange(1)}
            data-view-control
            aria-label={`Reset zoom, ${Math.round(zoom * 100)}%`}
            title="Reset canvas zoom to 100%"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => onZoomChange(Math.min(MAX_DIAGRAM_ZOOM, zoom + 0.1))}
            data-view-control
            aria-label="Zoom in"
          >
            +
          </button>
        </div>
        {trailing}
        {(status || hint) && (
          <span className="preview-tools-status">
            {status || <span className="usecase-keyboard-help">{hint}</span>}
          </span>
        )}
        {hasMenu && <PreviewMoreMenu items={all} note={note} indicator={noteIndicator} />}
      </div>
      {children}
    </div>
  );
}

// Using the menu must not count as a click outside the diagram (App clears the selection on those), because
// the commands in it (Show selected, Ask AI…, message actions) act on that selection: hence data-inspector-trigger.
const ITEM = '[role^="menuitem"]:not(:disabled)';

function PreviewMoreMenu({
  items,
  note,
  indicator,
}: {
  items: readonly PreviewMenuItem[];
  note: { text: string; dismissLabel: string; onDismiss(): void } | undefined;
  indicator: boolean;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const close = (focusTrigger: boolean) => {
    setOpen(false);
    if (focusTrigger) trigger.current?.focus();
  };
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", dismiss);
    // Focus moves into the menu once it has rendered, for keyboard and pointer alike.
    const frame = requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(ITEM)?.focus());
    return () => {
      window.removeEventListener("pointerdown", dismiss);
      cancelAnimationFrame(frame);
    };
  }, [open]);
  return (
    <div ref={root} className="application-menu action-menu preview-more" data-inspector-trigger>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label="More view options"
        title="More view options"
        data-more-indicator={indicator || undefined}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !open) {
            event.preventDefault();
            setOpen(true);
          } else if (event.key === "Escape" && open) {
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
          } else if (event.key === "Tab" && open) {
            // Focus moves into the menu a frame after it opens; a Tab before then still leaves it closed.
            setOpen(false);
          }
        }}
      >
        <span aria-hidden="true">⋯</span>
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label="More view options"
          className="application-menu-panel preview-more-panel"
          onKeyDown={(event) => {
            // Keys in the open menu belong to the menu, not to shortcuts on the workspace behind it.
            if (event.key === "Escape" || event.key === "Tab") {
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
              }
              close(event.key === "Escape");
              return;
            }
            if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            event.stopPropagation();
            const entries = [...(root.current?.querySelectorAll<HTMLElement>(ITEM) ?? [])];
            const current = entries.indexOf(document.activeElement as HTMLElement);
            const next =
              event.key === "Home"
                ? 0
                : event.key === "End"
                  ? entries.length - 1
                  : (current + (event.key === "ArrowUp" ? -1 : 1) + entries.length) % entries.length;
            entries[next]?.focus();
          }}
        >
          {note && (
            <div className="preview-more-note">
              <p role="note">{note.text}</p>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  note.onDismiss();
                  close(true);
                }}
              >
                {note.dismissLabel}
              </button>
            </div>
          )}
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role={item.checked === undefined ? "menuitem" : "menuitemcheckbox"}
              aria-checked={item.checked}
              aria-controls={item.controls}
              disabled={item.disabled}
              title={item.title}
              onClick={() => {
                close(true);
                item.run();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
