import { previewInteractionGuard } from "./preview-interaction-guard";
import { preserveDiagramLinkHitAreas } from "./render/link-hit-areas";
import { PreviewRenderNotice, previewRootProps } from "./render/PreviewRenderNotice";
import { diagramSummaryName, useDiagramSvgName } from "./render/diagram-svg-name";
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
import { classKindLabel, type ClassDocument } from "@plantuml-studio/diagram-class";
import type { RenderStatus } from "./model";
import { useDiagramNavigation, type InitialDiagramFit } from "./useDiagramNavigation";
import { PreviewToolbar } from "./PreviewToolbar";
import { measureHits, smallestHitAt, type MeasuredHit } from "./pointer-drag";
import { useDragLayoutSnapshot, useFrameCoalescer } from "./use-drag-frames";

const classInteractionSelector =
  ".class-semantic-hit,.class-connect-handle,.class-move-glyph,.class-move-handle,.class-relationship-hit,.class-relationship-endpoint,.class-connection-preview,.class-package-drop-hit";

/**
 * A member line as far as it can be matched with the drawing: PlantUML draws it as written, without modifiers, the
 * mandatory `*` or (with icons) the visibility sign, and with `<<PK>>` in guillemets.
 */
function drawnMember(text: string) {
  return text
    .replace(/\{(?:static|abstract|field|method)\}/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\*(?!\*) ?/, "")
    .replace(/^[+\-#~] ?/, "")
    .replace(/<< ?((?:[^<]|<(?!<))*?) ?>>/g, "«$1»")
    .replace(/ ?: ?/g, ":");
}
export function ClassDiagramPreview({
  diagramKind = "class",
  onInlineRename,
  initialFit,
  svg,
  zoom,
  onZoomChange,
  renderStatus,
  renderError,
  onRenderRetry,
  document,
  geometryDocument,
  editingEnabled = true,
  selectedId,
  highlightedMemberId,
  onSelect,
  onMemberSelect,
  onBackgroundSelect,
  onRelationshipCreate,
  onRelationshipReconnect,
  onMoveToPackage,
  onReorder,
}: {
  diagramKind?: "class" | "component";
  onInlineRename?: ((id: string, anchor: Element) => boolean) | undefined;
  svg?: string | undefined;
  initialFit?: InitialDiagramFit | undefined;
  zoom: number;
  onZoomChange(zoom: number, source?: "auto"): void;
  renderStatus: RenderStatus;
  renderError?: string | undefined;
  onRenderRetry(): void;
  document: ClassDocument;
  editingEnabled?: boolean | undefined;
  geometryDocument?: ClassDocument | undefined;
  selectedId?: string | undefined;
  highlightedMemberId?: string | undefined;
  onSelect(id: string): void;
  onMemberSelect(entityId: string, memberId: string): void;
  onBackgroundSelect(): void;
  onRelationshipCreate(from: string, to: string): void;
  onRelationshipReconnect(id: string, endpoint: "from" | "to", targetId: string): void;
  onMoveToPackage(id: string, packageId?: string): void;
  onReorder(id: string, targetId: string, placement: "before" | "after"): void;
}) {
  const geometry = geometryDocument ?? document;
  const navigation = useDiagramNavigation(zoom, onZoomChange, { svg, initialFit });
  const svgMarkup = useMemo(() => ({ __html: svg ?? "" }), [svg]);
  const root = useRef<HTMLDivElement>(null);
  useDiagramSvgName(
    root,
    diagramSummaryName(
      diagramKind === "component" ? "Component diagram" : "Class diagram",
      document.entities.length + document.packages.length + document.notes.length,
      document.relationships.length,
    ),
  );
  const relationshipEndpoints = useRef(new Map<string, { start: DOMPoint; end: DOMPoint; firstIsFrom: boolean }>());
  const renderObserver = useRef<MutationObserver | undefined>(undefined);
  const [renderRevision, setRenderRevision] = useState(0);
  const [keyboardConnectFrom, setKeyboardConnectFrom] = useState<string>();
  const drag = useRef<
    | {
        id: string;
        kind: "connect" | "move" | "reconnect";
        endpoint?: "from" | "to";
        x: number;
        y: number;
        line?: SVGLineElement;
        selectOnClick?: boolean;
      }
    | undefined
  >(undefined);
  useEffect(() => {
    const host = root.current;
    if (!host) return;
    const observer = new MutationObserver((records) => {
      const rendererChanged = records.some((record) =>
        [...record.addedNodes, ...record.removedNodes].some(
          (node) => !(node instanceof Element && node.matches(classInteractionSelector)),
        ),
      );
      if (rendererChanged) setRenderRevision((value) => value + 1);
    });
    renderObserver.current = observer;
    observer.observe(host, { childList: true, subtree: true });
    // Rebuild once after passive effects in case the renderer replaced the SVG
    // between the initial layout effect and observer registration.
    setRenderRevision((value) => value + 1);
    return () => {
      observer.disconnect();
      renderObserver.current = undefined;
    };
  }, []);
  useEffect(() => {
    const cancel = (event: KeyboardEvent) => {
      if (event.key === "Escape") setKeyboardConnectFrom(undefined);
    };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, []);
  useEffect(() => {
    const cancelPointerGesture = () => {
      drag.current?.line?.remove();
      drag.current = undefined;
      root.current?.classList.remove("class-dragging-move", "class-dragging-connection");
      window.document
        .querySelectorAll(".class-active-drop")
        .forEach((item) => item.classList.remove("class-active-drop"));
    };
    const cancelWhenHidden = () => {
      if (window.document.visibilityState === "hidden") cancelPointerGesture();
    };
    window.addEventListener("blur", cancelPointerGesture);
    window.document.addEventListener("visibilitychange", cancelWhenHidden);
    return () => {
      window.removeEventListener("blur", cancelPointerGesture);
      window.document.removeEventListener("visibilitychange", cancelWhenHidden);
    };
  }, []);
  useEffect(() => {
    const retry = window.setTimeout(() => {
      const host = root.current;
      if (!host?.querySelector("svg")) return;
      const missingMemberHighlight =
        highlightedMemberId !== undefined &&
        !host.querySelector(`[data-class-member-id="${CSS.escape(highlightedMemberId)}"].class-selected-object`);
      const selectedRelationship = geometry.relationships.some((item) => item.id === selectedId);
      if (
        !host.querySelector(".class-semantic-hit") ||
        missingMemberHighlight ||
        (selectedRelationship && host.querySelectorAll(".class-relationship-endpoint").length !== 2)
      )
        setRenderRevision((value) => value + 1);
    }, 150);
    return () => window.clearTimeout(retry);
  }, [geometry, highlightedMemberId, selectedId, svg]);
  useLayoutEffect(() => {
    const host = root.current;
    if (!host) return;
    // Previous semantic overlays must not contribute to the next annotation's bounding boxes.
    host.innerHTML = svg ?? "";
    const rendered = host.querySelector("svg");
    if (!host || !rendered) return;
    rendered.querySelectorAll(classInteractionSelector).forEach((x) => x.remove());
    relationshipEndpoints.current.clear();
    const entityMap = new Map<string, string>();
    const entitiesByText = indexByText(geometry.entities, (item) => [item.label, item.alias]);
    const packagesByText = indexByText(geometry.packages, (item) => [item.label, item.alias]);
    const notesByText = indexByText(geometry.notes, (item) => [item.text, ...item.text.split("\n")]);
    const relationshipsByPair = relationshipsByEndpoints(geometry);
    const endpointName = (id: string) => geometry.entities.find((item) => item.id === id)?.label ?? id;
    for (const text of rendered.querySelectorAll<SVGTextElement>("text")) {
      const value = text.textContent?.trim() ?? "";
      const key = norm(value);
      const entity = entitiesByText.get(key);
      const note = notesByText.get(key);
      const pkg = packagesByText.get(key);
      const renderedOwner = text.closest<SVGGElement>("g.entity[data-qualified-name]");
      const ownerName = norm(renderedOwner?.getAttribute("data-qualified-name") ?? "");
      const memberOwner = geometry.entities.find(
        (item) =>
          (item.id === ownerName || norm(item.label) === ownerName || norm(item.alias ?? "") === ownerName) &&
          item.members.some((member) => drawnMember(member.text) === drawnMember(value)),
      );
      const member = memberOwner?.members.find((item) => drawnMember(item.text) === drawnMember(value));
      const object = entity ?? note ?? pkg;
      if (!object && !member) continue;
      const group = text.closest<SVGGElement>("g.entity[data-qualified-name]");
      if (group?.id && entity) {
        entityMap.set(group.id, entity.id);
        attrs(group, {
          "data-class-hit-id": entity.id,
          "data-class-hit-type": "entity",
        });
      }
      const b = text.getBBox(),
        hit = documentNode("rect");
      const objectId = memberOwner?.id ?? object!.id;
      hit.setAttribute("class", "class-semantic-hit");
      attrs(hit, {
        "data-class-object-id": objectId,
        "data-class-object-type": member ? "member" : entity ? "entity" : note ? "note" : "package",
        ...(member ? { "data-class-member-id": member.id } : {}),
        x: b.x - 8,
        y: b.y - 6,
        width: Math.max(30, b.width + 16),
        height: Math.max(24, b.height + 12),
        rx: 5,
        tabindex: 0,
        role: "button",
        "aria-label": member
          ? `Edit member ${member.text}`
          : `Select ${entity ? classKindLabel(entity.kind) : note ? "note" : "package"} ${entity?.label ?? note?.text ?? pkg?.label}`,
      });
      rendered.append(hit);
      if (member) continue;
      if (!entity) continue;
      const h = documentNode("circle");
      const entityBox = group?.getBBox();
      h.setAttribute("class", "class-connect-handle");
      attrs(h, {
        "data-class-connect-from": entity.id,
        // On the box's top-right corner: clear of the centred name and of a neighbouring class's move handle.
        cx: entityBox ? entityBox.x + entityBox.width : b.x + b.width + 6,
        cy: entityBox ? entityBox.y : b.y + b.height / 2,
        r: diagramKind === "component" ? 10 : 8,
        // Pointer-only: Enter on it does nothing. Keyboard users connect by pressing C on the element.
        "aria-hidden": "true",
      });
      rendered.append(h);
      const moveHandle = documentNode("rect");
      moveHandle.setAttribute("class", "class-move-handle");
      // A 24 px transparent hit rectangle around the drawn 10 px grip (audit A10), centred where the grip always was.
      attrs(moveHandle, {
        "data-class-move-id": entity.id,
        x: b.x - 24,
        y: b.y + b.height / 2 - 12,
        width: 24,
        height: 24,
        role: "button",
        "aria-label": `Drag to move ${entity.label}`,
      });
      const moveGlyph = documentNode("rect");
      moveGlyph.setAttribute("class", "class-move-glyph");
      attrs(moveGlyph, {
        x: b.x - 17,
        y: b.y + b.height / 2 - 5,
        width: 10,
        height: 10,
        rx: 2,
        "aria-hidden": "true",
      });
      rendered.append(moveGlyph);
      rendered.append(moveHandle);
    }
    for (const pkg of geometry.packages) {
      const group = [...rendered.querySelectorAll<SVGGElement>("g.cluster[data-qualified-name]")].find((candidate) => {
        const name = norm(candidate.getAttribute("data-qualified-name") ?? "");
        return name === pkg.id || name === norm(pkg.label) || name === norm(pkg.alias ?? "");
      });
      const boundary = group?.querySelector<SVGGraphicsElement>(":scope > rect, :scope > path");
      if (!group || !boundary) continue;
      attrs(group, {
        "data-class-hit-id": pkg.id,
        "data-class-hit-type": "package",
      });
      const drop = boundary.cloneNode(false) as SVGGraphicsElement;
      drop.setAttribute("class", "class-package-drop-hit");
      attrs(drop, { "data-class-object-id": pkg.id, "data-class-object-type": "package", "aria-hidden": "true" });
      group.append(drop);
    }
    for (const group of rendered.querySelectorAll<SVGGElement>("g[data-entity-1][data-entity-2]")) {
      const a =
          entityMap.get(group.getAttribute("data-entity-1") ?? "") ?? norm(group.getAttribute("data-entity-1") ?? ""),
        b = entityMap.get(group.getAttribute("data-entity-2") ?? "") ?? norm(group.getAttribute("data-entity-2") ?? "");
      const relation = relationshipsByPair.get(endpointKey(a, b));
      if (!relation) continue;
      const relationshipName = `Select ${relation.kind} relationship from ${endpointName(relation.from)} to ${endpointName(relation.to)}`;
      // A relationship drawn with several paths (line and arrowhead) is still one tab stop.
      group.querySelectorAll("path").forEach((path, index) => {
        const hit = path.cloneNode(false) as SVGPathElement;
        hit.removeAttribute("fill");
        hit.setAttribute("class", "class-relationship-hit");
        attrs(hit, {
          "data-class-object-id": relation.id,
          ...(index === 0
            ? { tabindex: 0, role: "button", "aria-label": relationshipName }
            : { "aria-hidden": "true" }),
        });
        group.append(hit);
      });
      const path = group.querySelector<SVGPathElement>("path");
      if (path) {
        const length = path.getTotalLength(),
          start = path.getPointAtLength(0),
          end = path.getPointAtLength(length);
        const firstIsFrom = a === relation.from;
        relationshipEndpoints.current.set(relation.id, { start, end, firstIsFrom });
      }
    }
    // Relationship hit paths are appended after entity controls and may cross a class edge. Keep the
    // draggable controls on top so an existing relationship cannot intercept a new connection gesture.
    rendered
      .querySelectorAll(".class-connect-handle,.class-move-glyph,.class-move-handle,.class-relationship-endpoint")
      .forEach((control) => rendered.append(control));
    // Rebuilding overlays is our own mutation, not a fresh renderer result.
    preserveDiagramLinkHitAreas(host, ".class-semantic-hit");
    renderObserver.current?.takeRecords();
  }, [diagramKind, geometry, renderRevision, svg]);
  useLayoutEffect(() => {
    const host = root.current;
    const rendered = host?.querySelector("svg");
    if (!host || !rendered) return;
    host.querySelectorAll<SVGElement>(".class-semantic-hit,.class-relationship-hit").forEach((element) => {
      const member = element.getAttribute("data-class-member-id");
      const id = element.getAttribute("data-class-object-id");
      const selected = member ? member === highlightedMemberId : id === selectedId;
      element.classList.toggle("class-selected-object", selected);
      element.setAttribute("aria-pressed", String(selected));
      element.classList.toggle(
        "class-valid-drop",
        Boolean(
          keyboardConnectFrom &&
          id !== keyboardConnectFrom &&
          element.getAttribute("data-class-object-type") === "entity",
        ),
      );
    });
    host.querySelectorAll(".class-relationship-endpoint").forEach((element) => element.remove());
    const points = selectedId ? relationshipEndpoints.current.get(selectedId) : undefined;
    if (points && selectedId) {
      addEndpoint(rendered, points.start, selectedId, points.firstIsFrom ? "from" : "to");
      addEndpoint(rendered, points.end, selectedId, points.firstIsFrom ? "to" : "from");
    }
    renderObserver.current?.takeRecords();
  }, [geometry, svg, renderRevision, selectedId, highlightedMemberId, keyboardConnectFrom]);
  const select = (e: MouseEvent<HTMLDivElement>) => {
    const target = (e.target as Element).closest("[data-class-object-id],[data-class-hit-id]");
    const id = classObjectId(target);
    const memberId = target?.getAttribute("data-class-member-id");
    if (id && memberId) onMemberSelect(id, memberId);
    else if (id) onSelect(id);
    else onBackgroundSelect();
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as Element;
    const reconnect = target.closest<SVGGraphicsElement>("[data-class-relationship-endpoint]");
    const h = target.closest<SVGGraphicsElement>("[data-class-connect-from]");
    const moveHandle = target.closest<SVGGraphicsElement>("[data-class-move-id]");
    const componentBody =
      diagramKind === "component"
        ? target.closest<SVGGraphicsElement>(
            '[data-class-object-type="entity"][data-class-object-id],[data-class-hit-type="entity"][data-class-hit-id]',
          )
        : null;
    const id =
        reconnect?.getAttribute("data-class-relationship-id") ??
        h?.getAttribute("data-class-connect-from") ??
        moveHandle?.getAttribute("data-class-move-id") ??
        classObjectId(componentBody),
      kind = reconnect ? "reconnect" : h ? "connect" : "move";
    const dragTarget = reconnect ?? h ?? moveHandle ?? componentBody;
    const svgRoot = dragTarget?.ownerSVGElement;
    if (!id || !svgRoot) return;
    e.stopPropagation();
    const p = center(dragTarget!, svgRoot),
      line = documentNode("line");
    if (kind !== "move") {
      line.setAttribute("class", "class-connection-preview");
      attrs(line, { x1: p.x, y1: p.y, x2: p.x, y2: p.y });
      svgRoot.append(line);
    }
    // A new drag measures the page afresh.
    dragHits.release();
    drag.current = {
      id,
      kind,
      ...(reconnect ? { endpoint: reconnect.getAttribute("data-class-relationship-endpoint") as "from" | "to" } : {}),
      x: e.clientX,
      y: e.clientY,
      ...(componentBody && !moveHandle && !h && !reconnect ? { selectOnClick: true } : {}),
      ...(kind !== "move" ? { line } : {}),
    };
    root.current?.classList.toggle("class-dragging-move", kind === "move");
    root.current?.classList.toggle("class-dragging-connection", kind !== "move");
    // Capturing immediately retargets the eventual click to the container in Firefox and WebKit,
    // hiding which Component body was clicked. Bare bodies acquire capture after movement instead.
    if (!componentBody || moveHandle || h || reconnect) e.currentTarget.setPointerCapture(e.pointerId);
    // Firefox and WebKit suppress the subsequent click when a bare Component body prevents the
    // pointer-down default. Preserve that click so selection is consistent across browsers; the
    // captured pointer still drives body drag gestures.
    if (!componentBody || moveHandle || h || reconnect) e.preventDefault();
  };
  const keyboardSelect = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const target = (event.target as Element).closest<SVGElement>("[data-class-object-id],[data-class-hit-id]");
    const id = classObjectId(target);
    const type = classObjectType(target);
    const memberId = target?.getAttribute("data-class-member-id");
    if (!id) return;
    if (event.key === "F2" && onInlineRename?.(id, event.target as Element)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.key.toLowerCase() === "c" && type === "entity") {
      event.preventDefault();
      setKeyboardConnectFrom(id);
      onSelect(id);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (keyboardConnectFrom && type === "entity" && keyboardConnectFrom !== id) {
        onRelationshipCreate(keyboardConnectFrom, id);
        setKeyboardConnectFrom(undefined);
      } else if (memberId) onMemberSelect(id, memberId);
      else onSelect(id);
      return;
    }
    if (!event.altKey || type !== "entity" || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    const current = document.entities.find((item) => item.id === id);
    if (!current) return;
    const peers = document.entities.filter((item) => item.packageId === current.packageId);
    const index = peers.findIndex((item) => item.id === id);
    const peer = peers[index + (event.key === "ArrowUp" ? -1 : 1)];
    if (!peer) return;
    event.preventDefault();
    onReorder(id, peer.id, event.key === "ArrowUp" ? "before" : "after");
  };
  // Drop-target boxes are measured once per drag (again after a scroll or zoom); the highlight and the
  // connection line follow the latest pointer position once per frame. A frame after pointerup finds the drag gone.
  const dragHits = useDragLayoutSnapshot(() => measureHits(classHitElements()));
  const dragFrames = useFrameCoalescer((clientX: number, clientY: number) => {
    window.document
      .querySelectorAll(".class-active-drop")
      .forEach((item) => item.classList.remove("class-active-drop"));
    const d = drag.current;
    if (!d) return;
    const type = d.kind === "move" ? undefined : "entity";
    const hits = dragHits.get();
    const target = targetAt(root.current, clientX, clientY, type, hits);
    if (d.kind === "move") target?.classList.add("class-active-drop");
    if (!d.line) return;
    const s = d.line.ownerSVGElement;
    const id = classObjectId(target),
      anchor = id
        ? root.current?.querySelector<SVGGraphicsElement>(`[data-class-connect-from="${CSS.escape(id)}"]`)
        : undefined,
      p = anchor ? center(anchor, s) : client(s, clientX, clientY);
    attrs(d.line, { x2: p.x, y2: p.y });
  });
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (
      d?.selectOnClick &&
      Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5 &&
      !e.currentTarget.hasPointerCapture(e.pointerId)
    )
      e.currentTarget.setPointerCapture(e.pointerId);
    dragFrames.schedule(e.clientX, e.clientY);
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    drag.current = undefined;
    dragFrames.cancel();
    dragHits.release();
    d.line?.remove();
    clearDragPresentation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    const target = targetAt(root.current, e.clientX, e.clientY),
      id = classObjectId(target);
    const distance = Math.hypot(e.clientX - d.x, e.clientY - d.y);
    if (distance <= 5) {
      if (d.selectOnClick) onSelect(d.id);
      return;
    }
    if (!id || id === d.id) return;
    const type = classObjectType(target);
    if (d.kind === "connect" && type === "entity") onRelationshipCreate(d.id, id);
    else if (d.kind === "reconnect" && d.endpoint && type === "entity") onRelationshipReconnect(d.id, d.endpoint, id);
    else if (d.kind === "move" && type === "package") onMoveToPackage(d.id, id);
    else if (d.kind === "move" && type === "entity" && diagramKind === "component") onRelationshipCreate(d.id, id);
    else if (d.kind === "move" && type === "entity") {
      const box = target!.getBoundingClientRect();
      onReorder(d.id, id, e.clientY < box.top + box.height / 2 ? "before" : "after");
    }
  };
  const clearDragPresentation = () => {
    root.current?.classList.remove("class-dragging-move", "class-dragging-connection");
    window.document
      .querySelectorAll(".class-active-drop")
      .forEach((item) => item.classList.remove("class-active-drop"));
  };
  return (
    <section
      {...previewRootProps("class-preview")}
      data-render-status={renderStatus}
      aria-label={`${diagramKind === "component" ? "Component" : "Class"} diagram preview`}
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
                    document.entities.some((item) => item.id === selectedId) ||
                    document.packages.some((item) => item.id === selectedId)
                  ) ||
                  renderStatus !== "idle"
                }
                title="Rename selected label (F2)"
                data-inspector-trigger
                onClick={() => {
                  const target = root.current
                    ?.closest(".preview")
                    ?.querySelector(
                      `[data-class-object-id="${CSS.escape(selectedId ?? "")}"]:not([data-class-member-id])`,
                    );
                  if (selectedId && target) onInlineRename(selectedId, target);
                }}
              >
                Rename label
              </button>
            )}
          </>
        }
        status={
          <span className="usecase-keyboard-help">
            {keyboardConnectFrom
              ? `Choose another ${diagramKind === "component" ? "component" : "class"} and press Enter · Esc cancels`
              : diagramKind === "component"
                ? "Drop a component on a package to move it · drop it on another component to connect"
                : "Drag the square handle to move · drag a blue anchor or press C to connect"}
          </span>
        }
      >
        {document.packages.length > 0 && (
          <div
            className="class-package-tray"
            role="group"
            aria-label={`${diagramKind === "component" ? "Component" : "Class"} containers`}
          >
            <span>Containers</span>
            {document.packages.map((item) => (
              <button
                key={item.id}
                type="button"
                data-class-object-id={item.id}
                data-class-object-type="package"
                data-inspector-trigger
                onPointerDown={(event) => {
                  event.stopPropagation();
                  onSelect(item.id);
                }}
                onClick={(event) => event.stopPropagation()}
              >
                {packagePath(document, item.id)}
              </button>
            ))}
          </div>
        )}
      </PreviewToolbar>
      <div
        className="preview-viewport"
        ref={navigation.viewportRef}
        onPointerDown={navigation.onPointerDown}
        onAuxClick={navigation.onAuxClick}
      >
        {svg ? (
          <div
            {...previewInteractionGuard(editingEnabled)}
            ref={root}
            className="diagram class-diagram"
            style={{ transform: `scale(${zoom})` }}
            onClick={select}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={() => {
              drag.current?.line?.remove();
              drag.current = undefined;
              clearDragPresentation();
            }}
            onLostPointerCapture={() => {
              if (!drag.current) return;
              drag.current.line?.remove();
              drag.current = undefined;
              clearDragPresentation();
            }}
            onKeyDown={keyboardSelect}
            dangerouslySetInnerHTML={svgMarkup}
          />
        ) : renderError ? null : (
          <div className="render-placeholder">
            {renderStatus === "rendering"
              ? `Rendering ${diagramKind === "component" ? "Component" : "Class"} diagram…`
              : `Enter ${diagramKind === "component" ? "Component" : "Class"} source to render a preview.`}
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
const documentNode = <K extends keyof SVGElementTagNameMap>(n: K) =>
  window.document.createElementNS("http://www.w3.org/2000/svg", n);
const attrs = (e: Element, a: Record<string, string | number>) =>
  Object.entries(a).forEach(([k, v]) => e.setAttribute(k, String(v)));
const classObjectId = (element: Element | null | undefined) =>
  element?.getAttribute("data-class-object-id") ?? element?.getAttribute("data-class-hit-id") ?? undefined;
const classObjectType = (element: Element | null | undefined) =>
  element?.getAttribute("data-class-object-type") ?? element?.getAttribute("data-class-hit-type") ?? undefined;
const norm = (v: string) => v.trim().replace(/^"|"$/g, "").toLowerCase();
const indexByText = <T,>(items: T[], values: (item: T) => Array<string | undefined>) => {
  const result = new Map<string, T>();
  for (const item of items)
    for (const value of values(item)) {
      const key = norm(value ?? "");
      if (key && !result.has(key)) result.set(key, item);
    }
  return result;
};
const endpointKey = (a: string, b: string) => [a, b].sort().join("\u0000");
const relationshipsByEndpoints = (document: ClassDocument) => {
  const result = new Map<string, ClassDocument["relationships"][number]>();
  for (const relationship of document.relationships) {
    const key = endpointKey(relationship.from, relationship.to);
    if (!result.has(key)) result.set(key, relationship);
  }
  return result;
};
const packagePath = (document: ClassDocument, id: string): string => {
  const item = document.packages.find((candidate) => candidate.id === id);
  if (!item) return id;
  return item.parentId ? `${packagePath(document, item.parentId)} / ${item.label}` : item.label;
};
const client = (s: SVGSVGElement | null, x: number, y: number) => {
  const p = s!.createSVGPoint();
  p.x = x;
  p.y = y;
  return p.matrixTransform(s!.getScreenCTM()!.inverse());
};
const center = (e: SVGGraphicsElement, s: SVGSVGElement | null) => {
  const b = e.getBoundingClientRect();
  return client(s, b.left + b.width / 2, b.top + b.height / 2);
};
const classHitElements = () =>
  [
    ...window.document.querySelectorAll<Element>(
      ".class-diagram .class-semantic-hit,.class-diagram .class-package-drop-hit,.class-diagram [data-class-hit-id],.class-package-tray [data-class-object-id]",
    ),
  ].reverse();
const targetAt = (
  _r: HTMLDivElement | null,
  x: number,
  y: number,
  type?: "entity",
  hits: MeasuredHit[] = measureHits(classHitElements()),
) => smallestHitAt(type ? hits.filter(({ element }) => classObjectType(element) === type) : hits, x, y);
const addEndpoint = (svg: SVGSVGElement, point: DOMPoint, id: string, endpoint: "from" | "to") => {
  const handle = documentNode("circle");
  handle.setAttribute("class", "class-relationship-endpoint");
  attrs(handle, {
    "data-class-relationship-id": id,
    "data-class-relationship-endpoint": endpoint,
    cx: point.x,
    cy: point.y,
    r: 8,
    role: "button",
    "aria-label": `Reconnect ${endpoint} endpoint`,
  });
  svg.append(handle);
};
