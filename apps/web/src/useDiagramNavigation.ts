import { useCallback, useEffect, useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";

import { fitDiagramZoom, initialDiagramZoom } from "./initial-diagram-zoom";
import { MAX_DIAGRAM_ZOOM, MIN_DIAGRAM_ZOOM } from "./diagram-zoom";
import { useDiagramFocusContinuity } from "./use-diagram-focus-continuity";

/** Stage fills the canvas but does not blow a compact diagram up past three times its natural size. */
const STAGE_MAX_FIT_ZOOM = 3;
function stageFitZoom(width: number, height: number, viewport: HTMLElement): number {
  const fill = Math.min((viewport.clientWidth - 32) / width, (viewport.clientHeight - 32) / height);
  return Math.max(MIN_DIAGRAM_ZOOM, Math.min(STAGE_MAX_FIT_ZOOM, fill));
}

/** A pane smaller than this on either axis is still collapsing or hidden; the initial fit waits for it to open. */
const MIN_FIT_PANE = 64;
/** About a second of frames: zoom transitions are far shorter, so a mismatch that outlasts this is not one. */
const MAX_TRANSITION_FRAMES = 60;

export interface InitialDiagramFit {
  documentId: string;
  fit?: boolean;
  scroll?: { left: number; top: number } | undefined;
  onScrollChange?(scroll: { left: number; top: number }, flushRecovery?: boolean): void;
}

export function useDiagramNavigation(
  zoom: number,
  onZoomChange: (zoom: number, source?: "auto") => void,
  options?: { svg?: string | undefined; initialFit?: InitialDiagramFit | undefined },
) {
  const viewportRef = useRef<HTMLDivElement>(null);
  useDiagramFocusContinuity(viewportRef, options?.initialFit?.documentId);
  // One tab stop and arrow keys in the diagram. Loaded on demand; without it every element stays a tab stop.
  useLayoutEffect(() => {
    let stop: (() => void) | undefined;
    let unmounted = false;
    void import("./render/diagram-arrow-keys").then(
      ({ manageDiagramTabStop }) => {
        if (!unmounted && viewportRef.current) stop = manageDiagramTabStop(viewportRef.current);
      },
      () => undefined,
    );
    return () => {
      unmounted = true;
      stop?.();
    };
  }, []);
  const panRef = useRef<{ pointerId: number; x: number; y: number; left: number; top: number } | undefined>(undefined);
  const zoomRef = useRef(zoom);
  const gestureRef = useRef<{ at: number; pan: boolean } | undefined>(undefined);
  const zoomChangeRef = useRef(onZoomChange);
  // While set, the diagram follows the pane size; any manual zoom or pan clears it.
  const autoFitRef = useRef<{ documentId: string; zoom: number; stage?: boolean } | undefined>(undefined);
  const wheelRef = useRef<
    | {
        frame: number;
        startZoom: number;
        current: number;
        target: number;
        contentX: number;
        contentY: number;
        cursorX: number;
        cursorY: number;
      }
    | undefined
  >(undefined);

  zoomChangeRef.current = onZoomChange;
  useEffect(() => {
    const auto = autoFitRef.current;
    if (auto && Math.abs(auto.zoom - zoom) > 0.0001) autoFitRef.current = undefined;
    // Tests wait on this to know the first automatic fit has been rendered; before it the diagram still moves.
    else if (auto) viewportRef.current?.setAttribute("data-initial-fit", "done");
  }, [zoom, viewportRef]);
  useLayoutEffect(() => {
    const wheel = wheelRef.current;
    const viewport = viewportRef.current;
    if (!wheel || !viewport || zoom !== wheel.startZoom) {
      if (wheel) cancelAnimationFrame(wheel.frame);
      wheelRef.current = undefined;
      viewport?.classList.remove("diagram-wheel-zooming");
      zoomRef.current = zoom;
      return;
    }
    const diagram = viewport.querySelector<HTMLElement>(".diagram");
    if (diagram) diagram.style.transform = `scale(${wheel.current})`;
  }, [zoom]);

  useEffect(
    () => () => {
      if (wheelRef.current) cancelAnimationFrame(wheelRef.current.frame);
    },
    [],
  );

  useEffect(() => {
    const move = (event: PointerEvent) => {
      const viewport = viewportRef.current;
      const pan = panRef.current;
      if (!viewport || !pan || event.pointerId !== pan.pointerId) return;
      event.preventDefault();
      viewport.scrollLeft = pan.left - (event.clientX - pan.x);
      viewport.scrollTop = pan.top - (event.clientY - pan.y);
    };
    const end = (event: PointerEvent) => {
      if (event.pointerId !== panRef.current?.pointerId) return;
      panRef.current = undefined;
      viewportRef.current?.classList.remove("diagram-pan-active");
    };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  }, []);

  // The zoom is a CSS transform, and WebKit can leave a transformed diagram's horizontal scroll range stale
  // (for example after a tab switch). An in-flow spacer sized to the scaled diagram gives every browser the
  // scroll range through ordinary layout.
  const scrollExtentRef = useRef<HTMLDivElement | undefined>(undefined);
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || typeof ResizeObserver === "undefined") return;
    const update = () => {
      const diagram = viewport.querySelector<HTMLElement>(".diagram");
      let extent = scrollExtentRef.current;
      if (!diagram) {
        extent?.remove();
        return;
      }
      if (!extent) {
        extent = scrollExtentRef.current = document.createElement("div");
        extent.className = "diagram-scroll-extent";
        extent.setAttribute("aria-hidden", "true");
      }
      if (diagram.nextElementSibling !== extent) diagram.after(extent);
      const scale = wheelRef.current?.current ?? zoomRef.current;
      // Wheel zoom anchors content against a stable layout origin. Recentring with
      // zoom-dependent margins shifts that origin after every animation commits.
      extent.style.width = `${diagram.offsetWidth * scale}px`;
      extent.style.height = `${Math.max(0, diagram.offsetHeight * (scale - 1))}px`;
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(viewport);
    const diagram = viewport.querySelector(".diagram");
    if (diagram) observer.observe(diagram);
    return () => observer.disconnect();
  }, [zoom, options?.svg]);
  useEffect(() => () => scrollExtentRef.current?.remove(), []);

  const restoredDocument = useRef<string | undefined>(undefined);
  const restoredSvg = useRef<Element | null>(null);
  const currentScroll = useRef<{ documentId: string; left: number; top: number } | undefined>(undefined);
  const initialDocumentId = options?.initialFit?.documentId;
  const savedScroll = options?.initialFit?.scroll;
  useLayoutEffect(() => {
    // Invalidate the old viewport before passive scroll listeners are cleaned up.
    // A tab switch can clamp its DOM scroll position while those listeners still
    // belong to the previous document.
    restoredDocument.current = undefined;
    return () => {
      restoredDocument.current = undefined;
    };
  }, [initialDocumentId, options?.svg]);
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!initialDocumentId || !options?.svg || !viewport) return;
    // WBS inserts its SVG in a later layout effect. Observe the viewport even before that insertion.
    let frame: number | undefined;
    let renderedSvg = viewport.querySelector(".diagram svg");
    if (restoredSvg.current !== renderedSvg) restoredDocument.current = undefined;
    restoredSvg.current = renderedSvg;
    const position =
      currentScroll.current?.documentId === initialDocumentId
        ? currentScroll.current
        : (savedScroll ?? { left: 0, top: 0 });
    let target = position;
    let previousBounds: string | undefined;
    const bounds = () =>
      `${viewport.scrollWidth}:${viewport.scrollHeight}:${viewport.clientWidth}:${viewport.clientHeight}`;
    const restore = () => {
      // WebKit may expose the SVG before its containing workspace has a layout box.
      // Keep the recovery pending rather than abandoning it on that first frame.
      const style = getComputedStyle(viewport);
      const paddingX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
      const paddingY = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
      if (viewport.clientWidth <= paddingX || viewport.clientHeight <= paddingY) {
        frame = requestAnimationFrame(restore);
        return;
      }
      const diagram = viewport.querySelector<HTMLElement>(".diagram");
      // A reused preview can still be transitioning from the previous tab's zoom.
      // Assigning scroll offsets before it settles would clamp them to the old bounds.
      if (
        diagram?.offsetWidth &&
        Math.abs(diagram.getBoundingClientRect().width - diagram.offsetWidth * zoom) > Math.max(1, zoom)
      ) {
        previousBounds = undefined;
        frame = requestAnimationFrame(restore);
        return;
      }
      // WebKit can update SVG overflow a frame after its transform has settled.
      // Keep recovery writes suspended until the scrollable bounds also settle.
      const currentBounds = bounds();
      // WebKit can report stable, stale overflow for several frames after inserting
      // a scaled SVG. Do not accept a clamped offset while its geometry still
      // requires a larger scroll range than the viewport currently exposes.
      const svgBounds = renderedSvg?.getBoundingClientRect();
      const viewportBounds = viewport.getBoundingClientRect();
      if (
        svgBounds &&
        ((svgBounds.width > 0 &&
          target.left > viewport.scrollWidth - viewport.clientWidth &&
          svgBounds.right - viewportBounds.left + viewport.scrollLeft > viewport.scrollWidth + 1) ||
          (svgBounds.height > 0 &&
            target.top > viewport.scrollHeight - viewport.clientHeight &&
            svgBounds.bottom - viewportBounds.top + viewport.scrollTop > viewport.scrollHeight + 1))
      ) {
        previousBounds = undefined;
        frame = requestAnimationFrame(restore);
        return;
      }
      if (previousBounds !== currentBounds) {
        previousBounds = currentBounds;
        frame = requestAnimationFrame(restore);
        return;
      }
      viewport.scrollLeft = target.left;
      viewport.scrollTop = target.top;
      frame = requestAnimationFrame(() => {
        const expectedLeft = Math.max(0, Math.min(target.left, viewport.scrollWidth - viewport.clientWidth));
        const expectedTop = Math.max(0, Math.min(target.top, viewport.scrollHeight - viewport.clientHeight));
        if (
          bounds() !== currentBounds ||
          Math.abs(viewport.scrollLeft - expectedLeft) > 1 ||
          Math.abs(viewport.scrollTop - expectedTop) > 1
        ) {
          previousBounds = undefined;
          frame = requestAnimationFrame(restore);
          return;
        }
        restoredDocument.current = initialDocumentId;
        currentScroll.current = { documentId: initialDocumentId, left: viewport.scrollLeft, top: viewport.scrollTop };
      });
    };
    const observer = new MutationObserver(() => {
      const nextSvg = viewport.querySelector(".diagram svg");
      if (nextSvg === renderedSvg) return;
      renderedSvg = nextSvg;
      restoredSvg.current = nextSvg;
      // Annotation refreshes can replace the SVG without changing its source or bounds.
      // Suspend recovery writes before the resulting browser scroll-clamp event arrives.
      target = currentScroll.current?.documentId === initialDocumentId ? currentScroll.current : position;
      restoredDocument.current = undefined;
      previousBounds = undefined;
      if (frame !== undefined) cancelAnimationFrame(frame);
      if (!nextSvg) return;
      frame = requestAnimationFrame(restore);
    });
    observer.observe(viewport, { childList: true, subtree: true });
    if (renderedSvg && restoredDocument.current !== initialDocumentId) frame = requestAnimationFrame(restore);
    return () => {
      observer.disconnect();
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [initialDocumentId, options?.svg, savedScroll, zoom]);

  useEffect(() => {
    const viewport = viewportRef.current;
    const save = options?.initialFit?.onScrollChange;
    if (!initialDocumentId || !viewport || !save) return;
    let timer: number | undefined;
    let pending: { left: number; top: number } | undefined;
    const flush = (event?: Event) => {
      if (timer !== undefined) window.clearTimeout(timer);
      if (pending) {
        if (event?.type === "pagehide") save(pending, true);
        else save(pending);
      }
      pending = undefined;
    };
    const scroll = () => {
      if (restoredDocument.current !== initialDocumentId) return;
      pending = { left: viewport.scrollLeft, top: viewport.scrollTop };
      currentScroll.current = { documentId: initialDocumentId, ...pending };
      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(flush, 120);
    };
    viewport.addEventListener("scroll", scroll);
    scroll();
    window.addEventListener("pagehide", flush);
    return () => {
      viewport.removeEventListener("scroll", scroll);
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [initialDocumentId, options?.svg, options?.initialFit?.onScrollChange]);

  const fittedDocument = useRef<string | undefined>(undefined);
  useEffect(() => {
    const viewport = viewportRef.current;
    if (viewport && fittedDocument.current !== initialDocumentId) delete viewport.dataset.initialFit;
    if (
      options?.initialFit?.fit === false ||
      !viewport ||
      !initialDocumentId ||
      fittedDocument.current === initialDocumentId ||
      !options?.svg
    )
      return;
    // The pane can be 0x0 (hidden behind the mobile work list, a collapsed split, a background tab) or still
    // settling when the SVG arrives. Fit only once it has had the same non-trivial size on two consecutive frames,
    // and keep waiting (the observer wakes us) while it is hidden.
    let frame: number | undefined;
    let last: string | undefined;
    let stableFrames = 0;
    let transitionFrames = 0;
    const settle = () => {
      frame = undefined;
      if (fittedDocument.current === initialDocumentId) return;
      const svg = viewport.querySelector<SVGSVGElement>(".diagram svg");
      const diagram = viewport.querySelector<HTMLElement>(".diagram");
      const rect = viewport.getBoundingClientRect();
      const bounds = svg?.getBoundingClientRect();
      const hidden =
        !svg ||
        !diagram ||
        !bounds?.width ||
        !bounds.height ||
        viewport.clientWidth < MIN_FIT_PANE ||
        viewport.clientHeight < MIN_FIT_PANE;
      // A diagram still transitioning from another zoom (a restored one, say) has no settled natural size to
      // measure. Unlike a hidden pane, nothing will resize to wake us when it ends, so keep checking each frame,
      // for at most MAX_TRANSITION_FRAMES.
      const transitioning =
        !hidden &&
        transitionFrames < MAX_TRANSITION_FRAMES &&
        diagram.offsetWidth > 0 &&
        Math.abs(diagram.getBoundingClientRect().width - diagram.offsetWidth * zoomRef.current) >
          Math.max(1, zoomRef.current);
      if (transitioning) {
        transitionFrames += 1;
        last = undefined;
        stableFrames = 0;
        frame = requestAnimationFrame(settle);
        return;
      }
      const key = hidden
        ? undefined
        : `${Math.round(rect.width)}x${Math.round(rect.height)}:${Math.round(bounds.width)}`;
      if (key === undefined || key !== last) {
        last = key;
        stableFrames = 0;
        if (key !== undefined) frame = requestAnimationFrame(settle);
        return;
      }
      if (++stableFrames < 2) {
        frame = requestAnimationFrame(settle);
        return;
      }
      if (wheelRef.current || !svg || !bounds) return;
      fittedDocument.current = initialDocumentId;
      observer?.disconnect();
      const next = initialDiagramZoom(
        bounds.width / zoomRef.current,
        bounds.height / zoomRef.current,
        viewport.clientWidth,
        viewport.clientHeight,
        svg.viewBox.baseVal.width || svg.width.baseVal.value || bounds.width / zoomRef.current,
        true,
      );
      autoFitRef.current = { documentId: initialDocumentId, zoom: next };
      zoomChangeRef.current(next, "auto");
      // An unchanged zoom commits nothing, so mark it here; a changed one is marked when it renders (below).
      if (Math.abs(next - zoomRef.current) < 0.0001) viewport.dataset.initialFit = "done";
      viewport.scrollLeft = 0;
      viewport.scrollTop = 0;
    };
    const wake = () => {
      if (frame === undefined) frame = requestAnimationFrame(settle);
    };
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(wake);
    observer?.observe(viewport);
    wake();
    return () => {
      observer?.disconnect();
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [initialDocumentId, options?.svg, options?.initialFit?.fit]);

  // Keep an automatically fitted diagram fitted when the pane is resized, until the user zooms, pans or clicks in the diagram.
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || typeof ResizeObserver === "undefined") return;
    let size: string | undefined;
    let frame: number | undefined;
    let refitTransitionFrames = 0;
    const refit = () => {
      frame = undefined;
      const auto = autoFitRef.current;
      const svg = viewport.querySelector<SVGSVGElement>(".diagram svg");
      if (!auto || auto.documentId !== initialDocumentId || !svg || wheelRef.current) return;
      if (!viewport.clientWidth || !viewport.clientHeight) return;
      const bounds = svg.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      // Mid-transition (a resize right after another refit), the rendered size is not zoom × natural size yet:
      // measure once it has landed, as the initial fit does.
      const diagram = viewport.querySelector<HTMLElement>(".diagram");
      if (
        refitTransitionFrames < MAX_TRANSITION_FRAMES &&
        diagram &&
        diagram.offsetWidth > 0 &&
        Math.abs(diagram.getBoundingClientRect().width - diagram.offsetWidth * zoomRef.current) >
          Math.max(1, zoomRef.current)
      ) {
        refitTransitionFrames += 1;
        frame = requestAnimationFrame(refit);
        return;
      }
      refitTransitionFrames = 0;
      const next = auto.stage
        ? stageFitZoom(bounds.width / zoomRef.current, bounds.height / zoomRef.current, viewport)
        : initialDiagramZoom(
            bounds.width / zoomRef.current,
            bounds.height / zoomRef.current,
            viewport.clientWidth,
            viewport.clientHeight,
            svg.viewBox.baseVal.width || svg.width.baseVal.value || bounds.width / zoomRef.current,
            true,
          );
      if (Math.abs(next - zoomRef.current) < 0.005) return;
      autoFitRef.current = { documentId: auto.documentId, zoom: next, ...(auto.stage ? { stage: true } : {}) };
      zoomChangeRef.current(next, "auto");
    };
    // Compare the border box so scrollbars appearing after a zoom change cannot retrigger a fit.
    const observer = new ResizeObserver(() => {
      const rect = viewport.getBoundingClientRect();
      const next = `${Math.round(rect.width)}x${Math.round(rect.height)}`;
      if (size === next) return;
      const first = size === undefined;
      size = next;
      if (first || frame !== undefined) return;
      frame = requestAnimationFrame(refit);
    });
    observer.observe(viewport);
    // Working in the diagram (selecting, dragging) also settles the view, so opening an inspector never rescales it.
    const settle = () => {
      autoFitRef.current = undefined;
    };
    viewport.addEventListener("pointerdown", settle, true);
    return () => {
      observer.disconnect();
      viewport.removeEventListener("pointerdown", settle, true);
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [initialDocumentId, options?.svg]);

  const onWheel = useCallback((event: WheelEvent) => {
    const viewport = viewportRef.current;
    if (!viewport || (event.deltaY === 0 && event.deltaX === 0)) return;
    event.preventDefault();
    autoFitRef.current = undefined;
    const now = performance.now();
    const previousGesture = gestureRef.current;
    // Wheel events have no device identity: mice can emit small or fractional
    // pixel deltas too. Only explicit horizontal/Shift gestures start panning;
    // retain that choice through pixel-mode momentum bursts.
    const pan =
      !event.ctrlKey &&
      (event.shiftKey ||
        event.deltaX !== 0 ||
        (event.deltaMode === 0 && (previousGesture && now - previousGesture.at < 200 ? previousGesture.pan : false)));
    // Pinch is a separate gesture, not a mouse-wheel burst.
    gestureRef.current = event.ctrlKey ? undefined : { at: now, pan };
    if (pan) {
      const wheel = wheelRef.current;
      if (wheel) {
        cancelAnimationFrame(wheel.frame);
        wheelRef.current = undefined;
        viewport.classList.remove("diagram-wheel-zooming");
        zoomRef.current = wheel.current;
        zoomChangeRef.current(wheel.current);
      }
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
      const horizontalUnit = event.deltaMode === 2 ? viewport.clientWidth : unit;
      viewport.scrollLeft += (event.shiftKey && event.deltaX === 0 ? event.deltaY : event.deltaX) * horizontalUnit;
      viewport.scrollTop += (event.shiftKey && event.deltaX === 0 ? 0 : event.deltaY) * unit;
      return;
    }
    if (event.deltaY === 0) return;
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1);
    const current = wheelRef.current;
    const base = current?.target ?? zoomRef.current;
    const target = Math.min(
      MAX_DIAGRAM_ZOOM,
      Math.max(MIN_DIAGRAM_ZOOM, base * Math.exp(-delta * (event.ctrlKey ? 0.008 : 0.0008))),
    );
    if (target === base) return;
    const bounds = viewport.getBoundingClientRect();
    const cursorX = event.clientX - bounds.left;
    const cursorY = event.clientY - bounds.top;
    const displayedZoom = current?.current ?? zoomRef.current;
    const contentX = (viewport.scrollLeft + cursorX) / displayedZoom;
    const contentY = (viewport.scrollTop + cursorY) / displayedZoom;
    if (current) {
      current.target = target;
      current.contentX = contentX;
      current.contentY = contentY;
      current.cursorX = cursorX;
      current.cursorY = cursorY;
      return;
    }
    viewport.classList.add("diagram-wheel-zooming");
    const wheel = {
      frame: 0,
      startZoom: zoomRef.current,
      current: zoomRef.current,
      target,
      contentX,
      contentY,
      cursorX,
      cursorY,
    };
    wheelRef.current = wheel;
    let lastFrameAt = performance.now();
    const animate = () => {
      // The easing is per elapsed time (0.32 per 16 ms), not per frame, so a slow or throttled frame rate
      // finishes the gesture in the same time instead of stretching it over many late frames.
      const frameAt = performance.now();
      const step = 1 - Math.pow(0.68, Math.max(1, (frameAt - lastFrameAt) / 16));
      lastFrameAt = frameAt;
      const difference = wheel.target - wheel.current;
      const next = Math.abs(difference) < 0.002 ? wheel.target : wheel.current + difference * step;
      wheel.current = next;
      const diagram = viewport.querySelector<HTMLElement>(".diagram");
      if (diagram) diagram.style.transform = `scale(${next})`;
      viewport.scrollLeft = wheel.contentX * next - wheel.cursorX;
      viewport.scrollTop = wheel.contentY * next - wheel.cursorY;
      if (next === wheel.target) {
        wheel.frame = requestAnimationFrame(() => {
          if (Math.abs(wheel.target - wheel.current) >= 0.002) {
            animate();
          } else {
            zoomRef.current = wheel.current;
            wheelRef.current = undefined;
            viewport.classList.remove("diagram-wheel-zooming");
            zoomChangeRef.current(wheel.current);
          }
        });
      } else {
        wheel.frame = requestAnimationFrame(animate);
      }
    };
    wheel.frame = requestAnimationFrame(animate);
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    viewport.addEventListener("wheel", onWheel, { passive: false });
    return () => viewport.removeEventListener("wheel", onWheel);
  }, [onWheel, options?.svg]);

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 1) return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    event.preventDefault();
    event.stopPropagation();
    autoFitRef.current = undefined;
    panRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      left: viewport.scrollLeft,
      top: viewport.scrollTop,
    };
    viewport.classList.add("diagram-pan-active");
  }, []);

  const onAuxClick = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button === 1) event.preventDefault();
  }, []);

  const fit = useCallback(
    (keepFollowingPane = false) => {
      const viewport = viewportRef.current;
      const svg = viewport?.querySelector<SVGSVGElement>(".diagram svg");
      if (!viewport || !svg) return;
      const bounds = svg.getBoundingClientRect();
      const displayedZoom = wheelRef.current?.current ?? zoomRef.current;
      if (!bounds.width || !bounds.height) return;
      if (wheelRef.current) cancelAnimationFrame(wheelRef.current.frame);
      wheelRef.current = undefined;
      viewport.classList.remove("diagram-wheel-zooming");
      // Fit fills the pane (enlarging compact diagrams too); 100 % stays the natural size.
      const next = keepFollowingPane
        ? stageFitZoom(bounds.width / displayedZoom, bounds.height / displayedZoom, viewport)
        : fitDiagramZoom(
            bounds.width / displayedZoom,
            bounds.height / displayedZoom,
            viewport.clientWidth,
            viewport.clientHeight,
          );
      // Stage mode keeps the diagram fitted to the pane (until the user zooms or pans) after a fit.
      autoFitRef.current =
        keepFollowingPane && initialDocumentId ? { documentId: initialDocumentId, zoom: next, stage: true } : undefined;
      zoomChangeRef.current(next);
      requestAnimationFrame(() => {
        viewport.scrollLeft = 0;
        viewport.scrollTop = 0;
      });
    },
    [initialDocumentId],
  );

  useEffect(() => {
    const handleFit = (event: Event) => {
      if (viewportRef.current?.closest(".workspace") && !viewportRef.current.closest('[role="dialog"]'))
        fit(Boolean((event as CustomEvent<{ follow?: boolean } | undefined>).detail?.follow));
    };
    window.addEventListener("fit-active-diagram", handleFit);
    return () => window.removeEventListener("fit-active-diagram", handleFit);
  }, [fit, initialDocumentId]);

  const plainFit = useCallback(() => fit(), [fit]);

  return { viewportRef, onPointerDown, onAuxClick, fit: plainFit };
}
