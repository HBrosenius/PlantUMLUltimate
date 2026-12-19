import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from "react";
import type { StateDocument } from "@plantuml-studio/diagram-state";
import { PreviewRenderNotice, previewRootProps } from "./render/PreviewRenderNotice";
import { diagramSummaryName, useDiagramSvgName } from "./render/diagram-svg-name";
import { preserveDiagramLinkHitAreas } from "./render/link-hit-areas";
import type { RenderStatus } from "./model";
import { useDiagramNavigation, type InitialDiagramFit } from "./useDiagramNavigation";
import {
  buildStateCanvas,
  stateConnectEnd,
  stateConnectRefusal,
  stateEndRefusal,
  type StateCanvas,
  type StateCanvasShape,
  type StateConnectEnd,
} from "./features/state/state-canvas";
import { stateKey, type StateSelection } from "./features/state/state-forms";
import { PreviewToolbar } from "./PreviewToolbar";
import { measureHits, smallestHitAt } from "./pointer-drag";
import { useDragLayoutSnapshot, useFrameCoalescer } from "./use-drag-frames";

const SVG_NS = "http://www.w3.org/2000/svg";

interface Props {
  svg?: string | undefined;
  initialFit?: InitialDiagramFit | undefined;
  zoom: number;
  onZoomChange(zoom: number, source?: "auto"): void;
  renderStatus: RenderStatus;
  renderError?: string | undefined;
  onRenderRetry(): void;
  document: StateDocument;
  source: string;
  /** The shape to draw as selected: its `data-state-object-id`. */
  selectedKey?: string | undefined;
  /** False while the picture shows an older source than the editor: nothing can be selected or dragged then. */
  editingEnabled: boolean;
  /** Opens the label editor over a state (by id); false when the state can't be renamed. */
  onInlineRename?: ((id: string, anchor: Element) => boolean) | undefined;
  onSelect(selection: StateSelection): void;
  onBackgroundSelect?(): void;
  onDelete?(selection: StateSelection): void;
  /** A state was dragged onto another: ids, or `[*]` for the initial or final marker. */
  onConnect(from: string, to: string): void;
  onReconnect(transitionId: string, endpoint: "from" | "to", target: string): void;
  /** Moves a state into a composite, or out to the top level when `parentId` is missing. */
  onMove(id: string, parentId: string | undefined): void;
  /** Says why a gesture was refused. */
  onNotice(message: string): void;
}

type Drag = {
  kind: "connect" | "move" | "reconnect";
  key: string;
  endpoint?: "from" | "to";
  x: number;
  y: number;
  preview?: SVGLineElement;
};

const DECORATIONS =
  ".state-semantic-hit, .state-transition-hit, .state-move-handle, .state-transition-endpoint, .state-connection-preview, .state-composite-frame";

/**
 * The rendered state diagram with zoom and fit, and the same editing gestures as the other types: select by
 * click or keyboard, drag between states to connect, drag an end of a selected transition to reconnect it, drag
 * the square handle of a state into or out of a composite, rename with F2 and delete with the key. The shapes
 * are found by the names and source lines the engine writes into its SVG, not by their text (see
 * `features/state/state-canvas.ts`). Shapes the forms can't write back refuse the gestures with their reason.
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
  onInlineRename,
  onSelect,
  onBackgroundSelect,
  onDelete,
  onConnect,
  onReconnect,
  onMove,
  onNotice,
}: Props) {
  const navigation = useDiagramNavigation(zoom, onZoomChange, { svg, initialFit });
  const svgMarkup = useMemo(() => ({ __html: svg ?? "" }), [svg]);
  const root = useRef<HTMLDivElement>(null);
  useDiagramSvgName(
    root,
    diagramSummaryName("State diagram", document.states.length + document.notes.length, document.transitions.length),
  );
  // The lookup from drawn shapes to source items depends on the picture and the source only, so it is built
  // once per render and reused while the selection changes.
  const canvas = useRef<{ svg: string | undefined; document: StateDocument; model: StateCanvas } | undefined>(
    undefined,
  );
  const drag = useRef<Drag | undefined>(undefined);
  const suppressClick = useRef(false);
  const cancelledDragClick = useRef(false);
  const [keyboardConnectFrom, setKeyboardConnectFrom] = useState<string>();

  const shapeOf = (key: string | null | undefined): StateCanvasShape | undefined =>
    key ? canvas.current?.model.byKey.get(key) : undefined;

  useLayoutEffect(() => {
    const host = root.current;
    const rendered = host?.querySelector<SVGSVGElement>("svg");
    if (!host || !rendered) return;
    // The hit areas are drawn again on every change; keep the keyboard where it was.
    const focused = window.document.activeElement;
    const focusedKey = focused && host.contains(focused) ? focused.getAttribute("data-state-object-id") : null;
    rendered.querySelectorAll(DECORATIONS).forEach((item) => item.remove());
    if (!editingEnabled) return;
    if (!canvas.current || canvas.current.svg !== svg || canvas.current.document !== document)
      canvas.current = { svg, document, model: buildStateCanvas(rendered, document, source) };
    const model = canvas.current.model;
    const connectFrom = keyboardConnectFrom ? shapeOf(keyboardConnectFrom) : undefined;
    // Composites first, so that the states inside them are drawn (and hit) on top.
    const ordered = [...model.shapes].sort((a, b) => Number(b.kind === "composite") - Number(a.kind === "composite"));
    for (const shape of ordered) {
      const selected = shape.key === selectedKey;
      if (shape.kind === "transition") {
        decorateLink(rendered, shape, selected, model, document);
        continue;
      }
      const box = shape.kind === "composite" ? titleBox(shape.element) : safeBox(shape.element);
      if (!box) continue;
      const pad = shape.kind === "composite" ? 6 : 3;
      const node = shape.selection.kind === "state" ? shape.selection.id : undefined;
      if (shape.kind === "composite" && shape.editable && node) {
        const frame = shape.element.querySelector(":scope > rect");
        const frameBox = frame ? safeBox(frame) : undefined;
        if (frameBox) {
          const outline = window.document.createElementNS(SVG_NS, "rect");
          outline.setAttribute("class", `state-composite-frame${selected ? " state-selected-object" : ""}`);
          outline.setAttribute("aria-hidden", "true");
          outline.setAttribute("data-state-drop-id", node);
          outline.setAttribute("x", String(frameBox.x));
          outline.setAttribute("y", String(frameBox.y));
          outline.setAttribute("width", String(frameBox.width));
          outline.setAttribute("height", String(frameBox.height));
          rendered.append(outline);
        }
      }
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
      if (connectFrom && shape.key !== keyboardConnectFrom && stateConnectEnd(document, shape, "to"))
        hit.classList.add("state-valid-drop");
      rendered.append(hit);
      if (!shape.editable || !node || shape.selection.kind !== "state") continue;
      const state = document.states.find((item) => item.id === node);
      if (!state || state.synthetic) continue;
      const moveHandle = window.document.createElementNS(SVG_NS, "rect");
      moveHandle.setAttribute("class", "state-move-handle");
      moveHandle.setAttribute("data-state-move-id", node);
      moveHandle.setAttribute("x", String(box.x - pad - 14));
      moveHandle.setAttribute("y", String(box.y + box.height / 2 - 5));
      moveHandle.setAttribute("width", "10");
      moveHandle.setAttribute("height", "10");
      moveHandle.setAttribute("rx", "2");
      moveHandle.setAttribute("role", "button");
      moveHandle.setAttribute("aria-label", `Drag to move ${shape.title} into or out of a composite state`);
      rendered.append(moveHandle);
    }
    preserveDiagramLinkHitAreas(host, ".state-semantic-hit");
    if (focusedKey)
      rendered
        .querySelector<SVGElement>(`.state-semantic-hit[data-state-object-id="${CSS.escape(focusedKey)}"]`)
        ?.focus({ preventScroll: true });
  }, [document, editingEnabled, keyboardConnectFrom, selectedKey, source, svg]);

  useEffect(() => {
    const cancel = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || (!drag.current && !keyboardConnectFrom)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (drag.current) cancelActiveDrag();
      setKeyboardConnectFrom(undefined);
    };
    window.addEventListener("keydown", cancel, true);
    return () => window.removeEventListener("keydown", cancel, true);
  });

  const keyOf = (target: EventTarget | null) =>
    target instanceof Element
      ? target.closest<SVGElement>("[data-state-object-id]")?.getAttribute("data-state-object-id")
      : undefined;

  const select = (event: MouseEvent<HTMLDivElement>) => {
    if (suppressClick.current || cancelledDragClick.current) {
      suppressClick.current = false;
      cancelledDragClick.current = false;
      event.stopPropagation();
      return;
    }
    const shape = shapeOf(keyOf(event.target));
    if (shape) onSelect(shape.selection);
    else onBackgroundSelect?.();
  };

  /** What the shape says when a gesture can't change it. */
  const refuse = (shape: StateCanvasShape) =>
    onNotice(
      shape.reason ??
        (shape.selection.kind === "unmanaged" ? shape.selection.reason : "This can't be changed on the canvas."),
    );

  const finishKeyboardConnect = (target: StateCanvasShape) => {
    const from = stateConnectEnd(document, shapeOf(keyboardConnectFrom), "from");
    setKeyboardConnectFrom(undefined);
    const to = stateConnectEnd(document, target, "to");
    if (!from) return;
    if (!to) return onNotice(stateEndRefusal(document, target, "to"));
    connect(from, to);
  };

  const connect = (from: StateConnectEnd, to: StateConnectEnd) => {
    if (from.node === to.node) return;
    const refusal = stateConnectRefusal(from, to);
    if (refusal) onNotice(refusal);
    else onConnect(from.id, to.id);
  };

  const keyboardSelect = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const key = keyOf(event.target);
    const shape = shapeOf(key);
    if (!key || !shape) return;
    const plain = !event.ctrlKey && !event.metaKey && !event.altKey;
    if (event.key === "F2" && (shape.kind === "state" || shape.kind === "composite" || shape.kind === "pseudo")) {
      event.preventDefault();
      event.stopPropagation();
      if (!shape.editable || shape.selection.kind !== "state") refuse(shape);
      else onInlineRename?.(shape.selection.id, event.target as Element);
      return;
    }
    if (event.key.toLowerCase() === "c" && plain && stateConnectEnd(document, shape, "from")) {
      event.preventDefault();
      setKeyboardConnectFrom(key);
      onSelect(shape.selection);
      return;
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      event.stopPropagation();
      if (shape.editable) onDelete?.(shape.selection);
      else refuse(shape);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (keyboardConnectFrom && keyboardConnectFrom !== key) {
        finishKeyboardConnect(shape);
        return;
      }
      onSelect(shape.selection);
    }
  };

  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !editingEnabled) return;
    const target = event.target instanceof Element ? event.target : undefined;
    const endpointHandle = target?.closest<SVGElement>("[data-state-transition-id]");
    const move = target?.closest<SVGElement>("[data-state-move-id]")?.getAttribute("data-state-move-id");
    const hit = target?.closest<SVGElement>(".state-semantic-hit");
    const hitShape = shapeOf(hit?.getAttribute("data-state-object-id"));
    const reconnect = endpointHandle?.getAttribute("data-state-transition-id");
    const connectable = hitShape && stateConnectEnd(document, hitShape, "from") ? hitShape.key : undefined;
    const key = reconnect ?? (move ? stateKey(move) : undefined) ?? connectable;
    if (!key) return;
    event.stopPropagation();
    const kind = reconnect ? "reconnect" : move ? "move" : "connect";
    const start = kind === "connect" ? (hit ?? target) : target;
    const preview = kind !== "move" && start ? createConnectionPreview(start as SVGGraphicsElement) : undefined;
    // A new drag measures the page afresh.
    dragHits.release();
    drag.current = {
      kind,
      key,
      ...(endpointHandle ? { endpoint: endpointHandle.getAttribute("data-state-endpoint") as "from" | "to" } : {}),
      x: event.clientX,
      y: event.clientY,
      ...(preview ? { preview } : {}),
    };
    root.current?.classList.toggle("state-dragging-move", kind === "move");
    root.current?.classList.toggle("state-dragging-connection", kind !== "move");
    if (kind !== "move") {
      const role = kind === "reconnect" ? (drag.current.endpoint ?? "to") : "to";
      for (const item of endHits(root.current, role)) item.classList.add("state-valid-drop");
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  };

  // The valid end shapes are measured once per drag (again after a scroll or zoom), and the preview line
  // follows the latest pointer position once per frame. A frame after pointerup finds the drag gone.
  const dragHits = useDragLayoutSnapshot(() => {
    const active = drag.current;
    return measureHits(endHits(root.current, active?.kind === "reconnect" ? (active.endpoint ?? "to") : "to"));
  });
  const dragFrames = useFrameCoalescer((clientX: number, clientY: number, active: NonNullable<typeof drag.current>) => {
    if (drag.current !== active || !active.preview) return;
    const target = smallestHitAt(dragHits.get(), clientX, clientY);
    const point = target
      ? elementCenterInSvg(target, active.preview.ownerSVGElement)
      : clientPointInSvg(active.preview.ownerSVGElement, clientX, clientY);
    if (!point) return;
    active.preview.setAttribute("x2", String(point.x));
    active.preview.setAttribute("y2", String(point.y));
  });
  const updateDrag = (event: PointerEvent<HTMLDivElement>) => {
    const active = drag.current;
    if (active?.preview) dragFrames.schedule(event.clientX, event.clientY, active);
  };

  const finishDrag = (event: PointerEvent<HTMLDivElement>) => {
    const active = drag.current;
    if (!active) return;
    drag.current = undefined;
    dragFrames.cancel();
    dragHits.release();
    active.preview?.remove();
    clearDragPresentation();
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
    suppressNextClick();
    const moved = Math.hypot(event.clientX - active.x, event.clientY - active.y) > 5;
    const dragged = shapeOf(active.key);
    if (!moved) {
      if (dragged) onSelect(dragged.selection);
      return;
    }
    if (active.kind === "move") {
      const id = dragged?.selection.kind === "state" ? dragged.selection.id : undefined;
      if (!id) return;
      const frames = [
        ...(root.current?.querySelectorAll<SVGElement>(".state-composite-frame[data-state-drop-id]") ?? []),
      ].filter((item) => item.getAttribute("data-state-drop-id") !== id);
      const frame = hitAt(event.clientX, event.clientY, frames);
      const parent = frame?.getAttribute("data-state-drop-id") ?? undefined;
      const current = document.states.find((item) => item.id === id)?.parentId;
      // Dropping on empty canvas takes a state out of its composite; nothing happens for one that is not in any.
      if (parent === current) return;
      onMove(id, parent);
      return;
    }
    // Any shape can be dropped on, so that one that can't be an end says why instead of doing nothing.
    const target = hitAt(event.clientX, event.clientY, [
      ...(root.current?.querySelectorAll<SVGElement>(".state-semantic-hit") ?? []),
    ]);
    const targetShape = shapeOf(target?.getAttribute("data-state-object-id"));
    if (!targetShape || targetShape.key === active.key) return;
    if (active.kind === "connect") {
      const from = stateConnectEnd(document, dragged, "from");
      const to = stateConnectEnd(document, targetShape, "to");
      if (!from) return;
      if (!to) onNotice(stateEndRefusal(document, targetShape, "to"));
      else connect(from, to);
      return;
    }
    const endpoint = active.endpoint;
    const transition = dragged?.selection.kind === "transition" ? dragged.selection : undefined;
    const current = transition ? document.transitions.find((item) => item.id === transition.id) : undefined;
    if (!endpoint || !current) return;
    const end = stateConnectEnd(document, targetShape, endpoint);
    if (!end) return onNotice(stateEndRefusal(document, targetShape, endpoint));
    if (end.node.id === current[endpoint]) return;
    const otherNode = document.states.find((item) => item.id === current[endpoint === "from" ? "to" : "from"]);
    if (otherNode) {
      const other: StateConnectEnd = { id: otherNode.synthetic ? "[*]" : otherNode.id, node: otherNode };
      const refusal =
        endpoint === "from"
          ? stateConnectRefusal(end, other, { parentId: current.scopeId })
          : stateConnectRefusal(other, end, { parentId: current.scopeId });
      if (refusal) return onNotice(refusal);
    }
    onReconnect(current.id, endpoint, end.id);
  };

  const cancelActiveDrag = () => {
    dragFrames.cancel();
    dragHits.release();
    drag.current?.preview?.remove();
    drag.current = undefined;
    clearDragPresentation();
    cancelledDragClick.current = true;
  };

  const cancelPointerDrag = () => {
    cancelActiveDrag();
    cancelledDragClick.current = false;
    suppressNextClick();
  };

  const clearDragPresentation = () => {
    root.current?.classList.remove("state-dragging-move", "state-dragging-connection");
    root.current?.querySelectorAll(".state-valid-drop").forEach((item) => item.classList.remove("state-valid-drop"));
  };

  const suppressNextClick = () => {
    suppressClick.current = true;
    window.setTimeout(() => {
      suppressClick.current = false;
    }, 0);
  };

  const selectedShape = shapeOf(selectedKey);
  const renameable =
    editingEnabled &&
    Boolean(selectedShape?.editable) &&
    (selectedShape?.kind === "state" || selectedShape?.kind === "composite");

  return (
    <section
      {...previewRootProps("state-preview")}
      aria-label="State diagram preview"
      data-render-status={renderStatus}
      data-keyboard-connecting={Boolean(keyboardConnectFrom)}
    >
      <PreviewToolbar
        zoom={zoom}
        onZoomChange={onZoomChange}
        onFit={navigation.fit}
        askAi
        leading={
          <>
            {onInlineRename && (
              <button
                type="button"
                disabled={!renameable || renderStatus !== "idle"}
                title="Rename the selected state (F2)"
                data-inspector-trigger
                onClick={() => {
                  const target = root.current?.querySelector(
                    `[data-state-object-id="${CSS.escape(selectedKey ?? "")}"]`,
                  );
                  if (selectedShape?.selection.kind === "state" && target)
                    onInlineRename(selectedShape.selection.id, target);
                }}
              >
                Rename
              </button>
            )}
          </>
        }
        status={
          <span className="state-keyboard-help" role="status" aria-live="polite">
            {keyboardConnectFrom
              ? "Choose a target, Enter · Esc cancels"
              : document.settings.hideEmptyDescription
                ? "Drag to connect · empty states matched by their text"
                : "Drag to connect · F2 renames"}
          </span>
        }
      />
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
            onPointerDown={startDrag}
            onPointerMove={updateDrag}
            onPointerUp={finishDrag}
            onPointerCancel={cancelPointerDrag}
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

  /** The hit areas that a transition end may be dropped on. */
  function endHits(host: HTMLDivElement | null, role: "from" | "to"): SVGElement[] {
    return [...(host?.querySelectorAll<SVGElement>(".state-semantic-hit") ?? [])].filter((item) =>
      stateConnectEnd(document, shapeOf(item.getAttribute("data-state-object-id")), role),
    );
  }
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

/** Link hit areas: a wide transparent copy of each drawn path of the transition, and the end handles of the selected one. */
function decorateLink(
  rendered: SVGSVGElement,
  shape: StateCanvasShape,
  selected: boolean,
  model: StateCanvas,
  document: StateDocument,
) {
  const paths = [...shape.element.querySelectorAll<SVGPathElement>("path")];
  for (const [index, path] of paths.entries()) {
    const hit = path.cloneNode(false) as SVGPathElement;
    hit.removeAttribute("fill");
    hit.removeAttribute("id");
    hit.setAttribute("class", `state-transition-hit${selected ? " state-selected-object" : ""}`);
    hit.setAttribute("data-state-object-id", shape.key);
    hit.setAttribute("data-state-object-type", "transition");
    hit.setAttribute("data-state-editable", String(shape.editable));
    // A link drawn with several paths (line and arrowhead) is still one tab stop.
    if (index > 0) hit.setAttribute("aria-hidden", "true");
    else {
      hit.setAttribute("tabindex", "0");
      hit.setAttribute("role", "button");
      hit.setAttribute("aria-label", `Select ${shape.title}`);
    }
    shape.element.append(hit);
  }
  const path = paths[0];
  const selection = shape.selection;
  const transition =
    selection.kind === "transition" ? document.transitions.find((item) => item.id === selection.id) : undefined;
  if (!selected || !shape.editable || !path || !transition || typeof path.getTotalLength !== "function") return;
  const from = model.byKey.get(stateKey(transition.from))?.element;
  const to = model.byKey.get(stateKey(transition.to))?.element;
  const start = path.getPointAtLength(0);
  const end = path.getPointAtLength(path.getTotalLength());
  // The engine may draw a line against its arrow, so each end of the line belongs to the nearer of the two shapes.
  // A shape without a handle of its own (a fork bar) counts as no distance either way.
  const straight = distanceToBox(start, from) + distanceToBox(end, to);
  const reversed = distanceToBox(start, to) + distanceToBox(end, from);
  const startEndpoint = reversed < straight ? "to" : "from";
  addTransitionEndpoint(rendered, start, shape.key, startEndpoint);
  addTransitionEndpoint(rendered, end, shape.key, startEndpoint === "from" ? "to" : "from");
}

function distanceToBox(point: DOMPoint, element: Element | undefined) {
  const box = element ? safeBox(element) : undefined;
  if (!box) return 0;
  const dx = Math.max(box.x - point.x, 0, point.x - (box.x + box.width));
  const dy = Math.max(box.y - point.y, 0, point.y - (box.y + box.height));
  return Math.hypot(dx, dy);
}

function addTransitionEndpoint(svg: SVGSVGElement, point: DOMPoint, key: string, endpoint: "from" | "to") {
  const handle = window.document.createElementNS(SVG_NS, "circle");
  handle.setAttribute("class", "state-transition-endpoint");
  handle.setAttribute("data-state-transition-id", key);
  handle.setAttribute("data-state-endpoint", endpoint);
  handle.setAttribute("cx", String(point.x));
  handle.setAttribute("cy", String(point.y));
  handle.setAttribute("r", "9");
  handle.setAttribute("role", "button");
  handle.setAttribute("aria-label", `Drag ${endpoint} end to reconnect transition`);
  svg.append(handle);
}

/** The smallest of the candidates that the pointer is over. */
function hitAt(x: number, y: number, candidates: SVGElement[]): SVGElement | undefined {
  return smallestHitAt(measureHits(candidates), x, y);
}

function createConnectionPreview(handle: Element) {
  const svg = (handle as SVGGraphicsElement).ownerSVGElement;
  const fixed = elementCenterInSvg(handle, svg);
  if (!svg || !fixed) return undefined;
  const line = window.document.createElementNS(SVG_NS, "line");
  line.setAttribute("class", "state-connection-preview");
  line.setAttribute("x1", String(fixed.x));
  line.setAttribute("y1", String(fixed.y));
  line.setAttribute("x2", String(fixed.x));
  line.setAttribute("y2", String(fixed.y));
  svg.append(line);
  return line;
}

function elementCenterInSvg(element: Element, svg: SVGSVGElement | null) {
  const box = element.getBoundingClientRect();
  return clientPointInSvg(svg, box.left + box.width / 2, box.top + box.height / 2);
}

function clientPointInSvg(svg: SVGSVGElement | null, clientX: number, clientY: number) {
  const matrix = svg?.getScreenCTM();
  if (!svg || !matrix) return undefined;
  const point = svg.createSVGPoint();
  point.x = clientX;
  point.y = clientY;
  return point.matrixTransform(matrix.inverse());
}
