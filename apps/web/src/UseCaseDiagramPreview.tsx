import { PreviewRenderNotice, previewRootProps } from "./render/PreviewRenderNotice";
import { diagramSummaryName, useDiagramSvgName } from "./render/diagram-svg-name";
import { preserveDiagramLinkHitAreas } from "./render/link-hit-areas";
import {
  useMemo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from "react";
import type { UseCaseDocument } from "@plantuml-studio/diagram-usecase";
import type { RenderStatus } from "./model";
import { useDiagramNavigation, type InitialDiagramFit } from "./useDiagramNavigation";
import { PreviewToolbar } from "./PreviewToolbar";
import { measureHits, smallestHitAt } from "./pointer-drag";
import { useDragLayoutSnapshot, useFrameCoalescer } from "./use-drag-frames";

export function UseCaseDiagramPreview({
  onInlineRename,
  initialFit,
  svg,
  zoom,
  onZoomChange,
  renderStatus,
  renderError,
  onRenderRetry,
  document,
  selectedId,
  onSelect,
  onRelationshipCreate,
  onRelationshipReconnect,
  onMoveToPackage,
  onReorder,
}: {
  onInlineRename?: ((id: string, anchor: Element) => boolean) | undefined;
  svg?: string | undefined;
  initialFit?: InitialDiagramFit | undefined;
  zoom: number;
  onZoomChange(zoom: number, source?: "auto"): void;
  renderStatus: RenderStatus;
  renderError?: string | undefined;
  onRenderRetry(): void;
  document: UseCaseDocument;
  selectedId?: string | undefined;
  onSelect(id: string): void;
  onRelationshipCreate(fromId: string, toId: string): void;
  onRelationshipReconnect(relationshipId: string, endpoint: "from" | "to", targetId: string): void;
  onMoveToPackage(elementId: string, packageId: string): void;
  onReorder(elementId: string, targetId: string, placement: "before" | "after"): void;
}) {
  const navigation = useDiagramNavigation(zoom, onZoomChange, { svg, initialFit });
  const svgMarkup = useMemo(() => ({ __html: svg ?? "" }), [svg]);
  const root = useRef<HTMLDivElement>(null);
  useDiagramSvgName(
    root,
    diagramSummaryName(
      "Use case diagram",
      document.elements.length + document.packages.length + document.notes.length,
      document.relationships.length,
    ),
  );
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const drag = useRef<
    | {
        kind: "connect" | "move" | "reconnect";
        id: string;
        endpoint?: "from" | "to";
        x: number;
        y: number;
        preview?: SVGLineElement;
      }
    | undefined
  >(undefined);
  const suppressClick = useRef(false);
  const cancelledDragClick = useRef(false);
  const [keyboardConnectFrom, setKeyboardConnectFrom] = useState<string>();

  useLayoutEffect(() => {
    const host = root.current;
    const rendered = host?.querySelector<SVGSVGElement>("svg");
    if (!host || !rendered) return;
    rendered
      .querySelectorAll(
        ".usecase-semantic-hit, .usecase-selected-object, .usecase-connection-handle, .usecase-move-handle, .usecase-relationship-hit, .usecase-relationship-endpoint, .usecase-connection-preview, .usecase-package-drop-hit",
      )
      .forEach((item) => item.remove());
    const objects = [...document.elements, ...document.packages, ...document.notes, ...document.relationships];
    const renderedEntityIds = new Map<string, string>();
    for (const text of rendered.querySelectorAll<SVGTextElement>("text")) {
      const content = text.textContent?.trim() ?? "";
      const renderedGroup = text.closest<SVGGElement>("g.entity[data-qualified-name], g.cluster[data-qualified-name]");
      const qualifiedName = normalizeRenderedId(renderedGroup?.getAttribute("data-qualified-name") ?? "");
      const object =
        objects.find((item) => item.id === qualifiedName) ??
        objects.find((item) => {
          if ("text" in item)
            return content === item.text || item.text.split("\n").some((line) => content === line.trim());
          return "label" in item && (content === item.label || ("alias" in item && content === item.alias));
        });
      if (!object) continue;
      // Keep the visible label associated with its editor when a URL owns the click.
      if (text.closest("a[href]")) text.setAttribute("data-usecase-object-id", object.id);
      else text.removeAttribute("data-usecase-object-id");
      const renderedEntityId = text.closest<SVGGElement>("g.entity")?.id;
      if (renderedEntityId && "kind" in object && (object.kind === "actor" || object.kind === "usecase"))
        renderedEntityIds.set(renderedEntityId, object.id);
      const box = text.getBBox();
      const hit = window.document.createElementNS("http://www.w3.org/2000/svg", "rect");
      hit.setAttribute("class", `usecase-semantic-hit${object.id === selectedId ? " usecase-selected-object" : ""}`);
      hit.setAttribute("data-usecase-object-id", object.id);
      hit.setAttribute("data-usecase-object-type", "text" in object ? "note" : object.kind);
      hit.setAttribute("x", String(box.x - 8));
      hit.setAttribute("y", String(box.y - 6));
      hit.setAttribute("width", String(Math.max(24, box.width + 16)));
      hit.setAttribute("height", String(Math.max(22, box.height + 12)));
      hit.setAttribute("rx", "8");
      hit.setAttribute("tabindex", "0");
      hit.setAttribute("role", "button");
      const objectKind = "kind" in object ? object.kind : "note";
      const objectLabel = "label" in object ? object.label : "text" in object ? object.text : "relationship";
      hit.setAttribute("aria-label", `Select ${objectKind} ${objectLabel}`);
      if (
        keyboardConnectFrom &&
        object.id !== keyboardConnectFrom &&
        "kind" in object &&
        (object.kind === "actor" || object.kind === "usecase")
      )
        hit.classList.add("usecase-valid-drop");
      rendered.append(hit);
      if ("kind" in object && (object.kind === "actor" || object.kind === "usecase")) {
        const handle = window.document.createElementNS("http://www.w3.org/2000/svg", "circle");
        handle.setAttribute("class", "usecase-connection-handle");
        handle.setAttribute("data-usecase-connect-from", object.id);
        handle.setAttribute("cx", String(box.x + box.width + 13));
        handle.setAttribute("cy", String(box.y + box.height / 2));
        handle.setAttribute("r", "8");
        handle.setAttribute("role", "button");
        handle.setAttribute("aria-label", `Drag to connect ${object.label}`);
        rendered.append(handle);
        const moveHandle = window.document.createElementNS("http://www.w3.org/2000/svg", "rect");
        moveHandle.setAttribute("class", "usecase-move-handle");
        moveHandle.setAttribute("data-usecase-move-id", object.id);
        moveHandle.setAttribute("x", String(box.x - 16));
        moveHandle.setAttribute("y", String(box.y + box.height / 2 - 5));
        moveHandle.setAttribute("width", "10");
        moveHandle.setAttribute("height", "10");
        moveHandle.setAttribute("rx", "2");
        moveHandle.setAttribute("role", "button");
        moveHandle.setAttribute("aria-label", `Drag to move ${object.label}`);
        rendered.append(moveHandle);
      }
    }
    for (const item of document.packages) {
      const group = [
        ...rendered.querySelectorAll<SVGGElement>("g.cluster[data-qualified-name], g.entity[data-qualified-name]"),
      ].find((candidate) => {
        const name = normalizeRenderedId(candidate.getAttribute("data-qualified-name") ?? "");
        return (
          name === item.id || name === normalizeRenderedId(item.label) || name === normalizeRenderedId(item.alias ?? "")
        );
      });
      const boundary = group?.querySelector<SVGRectElement>(":scope > rect");
      if (!group || !boundary) continue;
      const drop = boundary.cloneNode(false) as SVGRectElement;
      drop.setAttribute("class", "usecase-package-drop-hit");
      drop.setAttribute("data-usecase-object-id", item.id);
      drop.setAttribute("data-usecase-object-type", item.kind);
      drop.setAttribute("aria-hidden", "true");
      group.append(drop);
    }
    for (const group of rendered.querySelectorAll<SVGGElement>("g[data-entity-1][data-entity-2]")) {
      const firstId = group.getAttribute("data-entity-1") ?? "";
      const secondId = group.getAttribute("data-entity-2") ?? "";
      const first = renderedEntityIds.get(firstId) ?? normalizeRenderedId(firstId);
      const second = renderedEntityIds.get(secondId) ?? normalizeRenderedId(secondId);
      const relationship = document.relationships.find(
        (item) => (item.from === first && item.to === second) || (item.from === second && item.to === first),
      );
      if (!relationship) continue;
      const relationshipPaths = [...group.querySelectorAll<SVGPathElement>("path")];
      const nameOf = (id: string) =>
        [...document.elements, ...document.packages].find((item) => item.id === id)?.label ?? id;
      const relationshipName = `Select ${relationship.kind} relationship from ${nameOf(relationship.from)} to ${nameOf(relationship.to)}`;
      for (const [index, path] of relationshipPaths.entries()) {
        const hit = path.cloneNode(false) as SVGPathElement;
        hit.removeAttribute("fill");
        hit.setAttribute(
          "class",
          `usecase-relationship-hit${relationship.id === selectedId ? " usecase-selected-object" : ""}`,
        );
        hit.setAttribute("data-usecase-object-id", relationship.id);
        hit.setAttribute("data-usecase-object-type", "relationship");
        // A relationship drawn with several paths (line and arrowhead) is still one tab stop.
        if (index > 0) hit.setAttribute("aria-hidden", "true");
        else {
          hit.setAttribute("tabindex", "0");
          hit.setAttribute("role", "button");
          hit.setAttribute("aria-label", relationshipName);
        }
        hit.addEventListener("click", (event) => {
          event.stopPropagation();
          onSelectRef.current(relationship.id);
        });
        group.append(hit);
      }
      const path = relationshipPaths[0];
      if (path && relationship.id === selectedId) {
        const firstIsFrom = first === relationship.from;
        const length = path.getTotalLength();
        const start = path.getPointAtLength(0);
        const end = path.getPointAtLength(length);
        addRelationshipEndpoint(rendered, start, relationship.id, firstIsFrom ? "from" : "to");
        addRelationshipEndpoint(rendered, end, relationship.id, firstIsFrom ? "to" : "from");
      }
    }
    preserveDiagramLinkHitAreas(host, ".usecase-semantic-hit");
  }, [document, keyboardConnectFrom, selectedId, svg]);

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

  const select = (event: MouseEvent<HTMLDivElement>) => {
    if (suppressClick.current || cancelledDragClick.current) {
      suppressClick.current = false;
      cancelledDragClick.current = false;
      event.stopPropagation();
      return;
    }
    const target =
      event.target instanceof Element ? event.target.closest<SVGElement>("[data-usecase-object-id]") : null;
    const id = target?.getAttribute("data-usecase-object-id");
    if (id) onSelect(id);
  };

  const keyboardSelect = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const target =
      event.target instanceof Element ? event.target.closest<SVGElement>("[data-usecase-object-id]") : null;
    const id = target?.getAttribute("data-usecase-object-id");
    if (!id) return;
    if (event.key === "F2" && onInlineRename?.(id, event.target as Element)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const type = target?.getAttribute("data-usecase-object-type");
    const connectable = type === "actor" || type === "usecase";
    if (event.key.toLowerCase() === "c" && connectable) {
      event.preventDefault();
      setKeyboardConnectFrom(id);
      onSelect(id);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (keyboardConnectFrom && connectable && keyboardConnectFrom !== id) {
        onRelationshipCreate(keyboardConnectFrom, id);
        setKeyboardConnectFrom(undefined);
        return;
      }
      onSelect(id);
      return;
    }
    if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    const elementIndex = document.elements.findIndex((item) => item.id === id);
    if (elementIndex < 0) return;
    const current = document.elements[elementIndex]!;
    const peers = document.elements.filter((item) => item.packageId === current.packageId);
    const peerIndex = peers.findIndex((item) => item.id === id);
    const targetPeer = peers[peerIndex + (event.key === "ArrowUp" ? -1 : 1)];
    if (!targetPeer) return;
    event.preventDefault();
    onReorder(id, targetPeer.id, event.key === "ArrowUp" ? "before" : "after");
  };

  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target instanceof Element ? event.target : undefined;
    const connection = target
      ?.closest<SVGElement>("[data-usecase-connect-from]")
      ?.getAttribute("data-usecase-connect-from");
    const moveHandle = target?.closest<SVGElement>("[data-usecase-move-id]")?.getAttribute("data-usecase-move-id");
    const reconnectHandle = target?.closest<SVGElement>("[data-usecase-relationship-endpoint]");
    const reconnectId = reconnectHandle?.getAttribute("data-usecase-relationship-id");
    const endpoint = reconnectHandle?.getAttribute("data-usecase-relationship-endpoint") as "from" | "to" | null;
    const hit = target?.closest<SVGElement>("[data-usecase-object-id]");
    const id = reconnectId ?? connection ?? moveHandle ?? hit?.getAttribute("data-usecase-object-id");
    const type = hit?.getAttribute("data-usecase-object-type");
    if (!id || (!reconnectId && !connection && !moveHandle && type !== "actor" && type !== "usecase")) return;
    event.stopPropagation();
    const kind = reconnectId ? "reconnect" : moveHandle ? "move" : "connect";
    const preview =
      kind === "connect" || kind === "reconnect" ? createConnectionPreview(target as SVGGraphicsElement) : undefined;
    // A new drag measures the page afresh.
    dragHits.release();
    drag.current = {
      kind,
      id,
      ...(endpoint ? { endpoint } : {}),
      x: event.clientX,
      y: event.clientY,
      ...(preview ? { preview } : {}),
    };
    root.current?.classList.toggle("usecase-dragging-move", kind === "move");
    root.current?.classList.toggle("usecase-dragging-connection", kind !== "move");
    if (kind !== "move")
      root.current
        ?.querySelectorAll<SVGElement>(
          '.usecase-semantic-hit[data-usecase-object-type="actor"], .usecase-semantic-hit[data-usecase-object-type="usecase"]',
        )
        .forEach((item) => item.classList.add("usecase-valid-drop"));
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  };

  // The actor and use case boxes are measured once per drag (again after a scroll or zoom), and the preview
  // line follows the latest pointer position once per frame. A frame after pointerup finds the drag gone.
  const dragHits = useDragLayoutSnapshot(() => measureSemanticTargets(root.current, ["actor", "usecase"]));
  const dragFrames = useFrameCoalescer((clientX: number, clientY: number, active: NonNullable<typeof drag.current>) => {
    if (drag.current !== active || !active.preview) return;
    const target = smallestHitAt(dragHits.get(), clientX, clientY);
    const targetId = target?.getAttribute("data-usecase-object-id");
    const anchor = targetId
      ? root.current?.querySelector<SVGGraphicsElement>(`[data-usecase-connect-from="${CSS.escape(targetId)}"]`)
      : undefined;
    const point = anchor
      ? elementCenterInSvg(anchor, active.preview.ownerSVGElement)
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
    const moved = Math.hypot(event.clientX - active.x, event.clientY - active.y) > 5;
    if (!moved) {
      suppressNextClick();
      onSelect(active.id);
      return;
    }
    suppressNextClick();
    const preferredTypes =
      active.kind === "connect" || active.kind === "reconnect" ? ["actor", "usecase"] : ["package", "rectangle"];
    const preferredTarget = semanticTargetAt(root.current, event.clientX, event.clientY, preferredTypes);
    const peerTarget =
      active.kind === "move"
        ? semanticTargetAt(root.current, event.clientX, event.clientY, ["actor", "usecase"])
        : undefined;
    const target =
      preferredTarget ??
      peerTarget ??
      window.document.elementFromPoint(event.clientX, event.clientY)?.closest<SVGElement>("[data-usecase-object-id]");
    const targetId = target?.getAttribute("data-usecase-object-id");
    const targetType = target?.getAttribute("data-usecase-object-type");
    if (!target || !targetId || targetId === active.id) return;
    if (active.kind === "connect" && (targetType === "actor" || targetType === "usecase"))
      onRelationshipCreate(active.id, targetId);
    if (active.kind === "reconnect" && active.endpoint && (targetType === "actor" || targetType === "usecase"))
      onRelationshipReconnect(active.id, active.endpoint, targetId);
    if (active.kind === "move" && (targetType === "package" || targetType === "rectangle"))
      onMoveToPackage(active.id, targetId);
    if (active.kind === "move" && (targetType === "actor" || targetType === "usecase")) {
      const box = target.getBoundingClientRect();
      onReorder(active.id, targetId, event.clientY < box.top + box.height / 2 ? "before" : "after");
    }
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
    root.current?.classList.remove("usecase-dragging-move", "usecase-dragging-connection");
    root.current
      ?.querySelectorAll(".usecase-valid-drop")
      .forEach((item) => item.classList.remove("usecase-valid-drop"));
  };

  const suppressNextClick = () => {
    suppressClick.current = true;
    window.setTimeout(() => {
      suppressClick.current = false;
    }, 0);
  };

  return (
    <section
      {...previewRootProps("usecase-preview")}
      aria-label="Use Case diagram preview"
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
                disabled={
                  !selectedId ||
                  !(
                    document.elements.some((item) => item.id === selectedId) ||
                    document.packages.some((item) => item.id === selectedId)
                  ) ||
                  renderStatus !== "idle"
                }
                title="Rename selected label (F2)"
                data-inspector-trigger
                onClick={() => {
                  const target = root.current
                    ?.closest(".preview")
                    ?.querySelector(`[data-usecase-object-id="${CSS.escape(selectedId ?? "")}"]`);
                  if (selectedId && target) onInlineRename(selectedId, target);
                }}
              >
                Rename label
              </button>
            )}
          </>
        }
        status={
          <span className="usecase-keyboard-help" role="status" aria-live="polite">
            {keyboardConnectFrom
              ? "Choose a target and press Enter · Esc cancels"
              : "Drag between objects to connect · C for keyboard"}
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
            className="diagram usecase-diagram"
            data-inspector-trigger
            style={{ transform: `scale(${zoom})` }}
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
            {renderStatus === "rendering"
              ? "Rendering Use Case diagram…"
              : "Enter Use Case source to render a preview."}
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

const normalizeRenderedId = (value: string) =>
  value
    .trim()
    .replace(/^[:(]|[:)]$/g, "")
    .replace(/^"|"$/g, "")
    .toLowerCase();

function measureSemanticTargets(root: HTMLDivElement | null, types: string[]) {
  return measureHits(
    [
      ...(root?.querySelectorAll<SVGElement>(
        ".usecase-semantic-hit[data-usecase-object-id], .usecase-package-drop-hit[data-usecase-object-id]",
      ) ?? []),
    ].filter((item) => types.includes(item.getAttribute("data-usecase-object-type") ?? "")),
  );
}

function semanticTargetAt(root: HTMLDivElement | null, x: number, y: number, types: string[]) {
  return smallestHitAt(measureSemanticTargets(root, types), x, y);
}

function addRelationshipEndpoint(svg: SVGSVGElement, point: DOMPoint, relationshipId: string, endpoint: "from" | "to") {
  const handle = window.document.createElementNS("http://www.w3.org/2000/svg", "circle");
  handle.setAttribute("class", "usecase-relationship-endpoint");
  handle.setAttribute("data-usecase-relationship-id", relationshipId);
  handle.setAttribute("data-usecase-relationship-endpoint", endpoint);
  handle.setAttribute("cx", String(point.x));
  handle.setAttribute("cy", String(point.y));
  handle.setAttribute("r", "9");
  handle.setAttribute("fill", "#ffffff");
  handle.setAttribute("stroke", "#2563eb");
  handle.setAttribute("stroke-width", "3");
  handle.setAttribute("pointer-events", "all");
  handle.setAttribute("role", "button");
  handle.setAttribute("aria-label", `Drag ${endpoint} endpoint to reconnect relationship`);
  svg.append(handle);
}

function createConnectionPreview(handle: SVGGraphicsElement) {
  const svg = handle.ownerSVGElement;
  const fixed = elementCenterInSvg(handle, svg);
  if (!svg || !fixed) return undefined;
  const line = window.document.createElementNS("http://www.w3.org/2000/svg", "line");
  line.setAttribute("class", "usecase-connection-preview");
  line.setAttribute("x1", String(fixed.x));
  line.setAttribute("y1", String(fixed.y));
  line.setAttribute("x2", String(fixed.x));
  line.setAttribute("y2", String(fixed.y));
  svg.append(line);
  return line;
}

function elementCenterInSvg(element: SVGGraphicsElement, svg: SVGSVGElement | null) {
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
