import { useLayoutEffect, useMemo, useRef, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent } from "react";
import type { StateDocument } from "@plantuml-studio/diagram-state";
import { PreviewRenderNotice } from "./render/PreviewRenderNotice";
import { preserveDiagramLinkHitAreas } from "./render/link-hit-areas";
import type { RenderStatus } from "./model";
import { useDiagramNavigation, type InitialDiagramFit } from "./useDiagramNavigation";
import { MAX_DIAGRAM_ZOOM, MIN_DIAGRAM_ZOOM } from "./diagram-zoom";
import { buildStateCanvas, type StateCanvas, type StateCanvasShape } from "./features/state/state-canvas";
import type { StateSelection } from "./features/state/state-forms";
import { AskAiButton } from "./features/ai-edits/AskAiButton";

const SVG_NS = "http://www.w3.org/2000/svg";

interface Props {
  svg?: string | undefined;
  initialFit?: InitialDiagramFit | undefined;
  zoom: number;
  onZoomChange(zoom: number): void;
  renderStatus: RenderStatus;
  renderError?: string | undefined;
  onRenderRetry(): void;
  document: StateDocument;
  source: string;
  /** The shape to draw as selected: its `data-state-object-id`. */
  selectedKey?: string | undefined;
  /** False while the picture shows an older source than the editor: nothing can be selected then. */
  editingEnabled: boolean;
  onSelect(selection: StateSelection): void;
  onBackgroundSelect?(): void;
}

/**
 * The rendered state diagram with zoom and fit, and selection by click or keyboard. The shapes are found by the
 * names and source lines the engine writes into its SVG, not by their text (see `features/state/state-canvas.ts`).
 * Gestures that change the diagram (connect, reconnect, move, rename) arrive with the next editing slice.
 */
export function StateDiagramPreview({
  initialFit,
  svg,
  zoom,
  onZoomChange,
  renderStatus,
  renderError,
  onRenderRetry,
  document,
  source,
  selectedKey,
  editingEnabled,
  onSelect,
  onBackgroundSelect,
}: Props) {
  const navigation = useDiagramNavigation(zoom, onZoomChange, { svg, initialFit });
  const svgMarkup = useMemo(() => ({ __html: svg ?? "" }), [svg]);
  const root = useRef<HTMLDivElement>(null);
  // The lookup from drawn shapes to source items depends on the picture and the source only, so it is built
  // once per render and reused while the selection changes.
  const canvas = useRef<{ svg: string | undefined; document: StateDocument; model: StateCanvas } | undefined>(
    undefined,
  );

  const shapeOf = (key: string | null | undefined): StateCanvasShape | undefined =>
    key ? canvas.current?.model.byKey.get(key) : undefined;

  useLayoutEffect(() => {
    const host = root.current;
    const rendered = host?.querySelector<SVGSVGElement>("svg");
    if (!host || !rendered) return;
    // The hit areas are drawn again on every change; keep the keyboard where it was.
    const focused = window.document.activeElement;
    const focusedKey = focused && host.contains(focused) ? focused.getAttribute("data-state-object-id") : null;
    rendered.querySelectorAll(".state-semantic-hit, .state-transition-hit").forEach((item) => item.remove());
    if (!editingEnabled) return;
    if (!canvas.current || canvas.current.svg !== svg || canvas.current.document !== document)
      canvas.current = { svg, document, model: buildStateCanvas(rendered, document, source) };
    const model = canvas.current.model;
    // Composites first, so that the states inside them are drawn (and hit) on top.
    const ordered = [...model.shapes].sort((a, b) => Number(b.kind === "composite") - Number(a.kind === "composite"));
    for (const shape of ordered) {
      const selected = shape.key === selectedKey;
      if (shape.kind === "transition") {
        decorateLink(shape, selected);
        continue;
      }
      const box = shape.kind === "composite" ? titleBox(shape.element) : safeBox(shape.element);
      if (!box) continue;
      const pad = shape.kind === "composite" ? 6 : 3;
      const hit = window.document.createElementNS(SVG_NS, "rect");
      hit.setAttribute("class", `state-semantic-hit${selected ? " state-selected-object" : ""}`);
      hit.setAttribute("data-state-object-id", shape.key);
      hit.setAttribute("data-state-object-type", shape.kind);
      hit.setAttribute("data-state-editable", String(shape.editable));
      hit.setAttribute("x", String(box.x - pad));
      hit.setAttribute("y", String(box.y - pad));
      hit.setAttribute("width", String(Math.max(16, box.width + pad * 2)));
      hit.setAttribute("height", String(Math.max(16, box.height + pad * 2)));
      hit.setAttribute("rx", "6");
      hit.setAttribute("tabindex", "0");
      hit.setAttribute("role", "button");
      hit.setAttribute("aria-label", `Select ${shape.title}`);
      rendered.append(hit);
    }
    preserveDiagramLinkHitAreas(host, ".state-semantic-hit");
    if (focusedKey)
      rendered
        .querySelector<SVGElement>(`.state-semantic-hit[data-state-object-id="${CSS.escape(focusedKey)}"]`)
        ?.focus({ preventScroll: true });
  }, [document, editingEnabled, selectedKey, source, svg]);

  const keyOf = (target: EventTarget | null) =>
    target instanceof Element
      ? target.closest<SVGElement>("[data-state-object-id]")?.getAttribute("data-state-object-id")
      : undefined;

  const select = (event: MouseEvent<HTMLDivElement>) => {
    const shape = shapeOf(keyOf(event.target));
    if (shape) onSelect(shape.selection);
    else onBackgroundSelect?.();
  };

  const keyboardSelect = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const shape = shapeOf(keyOf(event.target));
    if (!shape || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    onSelect(shape.selection);
  };

  return (
    <section className="preview state-preview" aria-label="State diagram preview" data-render-status={renderStatus}>
      <div className="preview-tools">
        <button
          type="button"
          data-view-control
          onClick={navigation.fit}
          aria-label="Fit diagram"
          title="Fit the diagram in the visible canvas"
        >
          Fit
        </button>
        <button
          onClick={() => onZoomChange(Math.max(MIN_DIAGRAM_ZOOM, zoom - 0.1))}
          data-view-control
          aria-label="Zoom out"
        >
          −
        </button>
        <button
          onClick={() => onZoomChange(1)}
          data-view-control
          aria-label={`Reset zoom, ${Math.round(zoom * 100)}%`}
          title="Reset canvas zoom to 100%"
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          onClick={() => onZoomChange(Math.min(MAX_DIAGRAM_ZOOM, zoom + 0.1))}
          data-view-control
          aria-label="Zoom in"
        >
          +
        </button>
        <span className="state-keyboard-help" role="status" aria-live="polite">
          {document.settings.hideEmptyDescription
            ? "Click a state or transition to edit it · empty states are matched by their text"
            : "Click a state, transition or note to edit it"}
        </span>
        <AskAiButton />
      </div>
      <div
        className={`preview-viewport${renderStatus !== "idle" && svg ? " stale-preview" : ""}`}
        ref={navigation.viewportRef}
        onPointerDown={navigation.onPointerDown}
        onAuxClick={navigation.onAuxClick}
      >
        {svg ? (
          <div
            ref={root}
            className="diagram state-diagram"
            data-inspector-trigger
            style={{ transform: `scale(${zoom})`, transformOrigin: "top left" }}
            onClick={select}
            onKeyDown={keyboardSelect}
            dangerouslySetInnerHTML={svgMarkup}
          />
        ) : renderError ? null : (
          <div className="render-placeholder">
            {renderStatus === "rendering" ? "Rendering state diagram…" : "Enter state source to render a preview."}
          </div>
        )}
      </div>
      <PreviewRenderNotice
        status={renderStatus}
        error={renderError}
        hasPreview={Boolean(svg)}
        onRetry={onRenderRetry}
      />
    </section>
  );
}

// -- Geometry -------------------------------------------------------------------------------------

function safeBox(element: SVGGraphicsElement | Element) {
  try {
    return (element as SVGGraphicsElement).getBBox();
  } catch {
    return undefined;
  }
}

/** The area of a composite's own header text, which is what selects it (its children are other shapes). */
function titleBox(group: Element) {
  const texts = [...group.children].filter((child): child is SVGTextElement => child.localName === "text");
  const boxes = texts.map((text) => safeBox(text)).filter((box): box is DOMRect => Boolean(box));
  if (!boxes.length) return safeBox(group);
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Link hit areas: a wide transparent copy of each drawn path of the transition. */
function decorateLink(shape: StateCanvasShape, selected: boolean) {
  for (const path of shape.element.querySelectorAll<SVGPathElement>("path")) {
    const hit = path.cloneNode(false) as SVGPathElement;
    hit.removeAttribute("fill");
    hit.setAttribute("class", `state-transition-hit${selected ? " state-selected-object" : ""}`);
    hit.setAttribute("data-state-object-id", shape.key);
    hit.setAttribute("data-state-object-type", "transition");
    hit.setAttribute("data-state-editable", String(shape.editable));
    hit.setAttribute("tabindex", "0");
    hit.setAttribute("role", "button");
    hit.setAttribute("aria-label", `Select ${shape.title}`);
    shape.element.append(hit);
  }
}
