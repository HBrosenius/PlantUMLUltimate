import { useEffect, type RefObject } from "react";

const EDGE_GAP = 8;

/**
 * Scrolls the document tab strip sideways just far enough that the active tab, including its close button, sits
 * inside it. Only the strip's own `scrollLeft` changes, so the page never scrolls vertically, and the jump is
 * instant, which also means it needs no prefers-reduced-motion exception.
 */
export function revealActiveTab(strip: HTMLElement | null) {
  const tab = strip?.querySelector<HTMLElement>("button.active")?.parentElement;
  if (!strip || !tab) return;
  const bounds = strip.getBoundingClientRect();
  const tabBounds = tab.getBoundingClientRect();
  if (bounds.width === 0) return;
  if (tabBounds.left < bounds.left + EDGE_GAP || tabBounds.width + 2 * EDGE_GAP > bounds.width) {
    strip.scrollLeft += tabBounds.left - bounds.left - EDGE_GAP;
  } else if (tabBounds.right > bounds.right - EDGE_GAP) {
    strip.scrollLeft += tabBounds.right - bounds.right + EDGE_GAP;
  }
}

/**
 * Keeps the active tab in view when it is activated (click, keyboard, new, opened or restored document), when the
 * tab list changes (a tab is closed or moved, which shifts the rest) and when the strip is resized.
 */
export function useKeepActiveTabVisible(
  strip: RefObject<HTMLElement | null>,
  activeId: string,
  tabOrder: string,
  ready: boolean,
) {
  useEffect(() => {
    if (!ready) return;
    // After layout: a freshly added tab is only measurable once it has been painted into the strip.
    const frame = requestAnimationFrame(() => revealActiveTab(strip.current));
    return () => cancelAnimationFrame(frame);
  }, [strip, ready, activeId, tabOrder]);
  useEffect(() => {
    const element = strip.current;
    if (!ready || !element || typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(() => revealActiveTab(element));
    observer.observe(element);
    return () => observer.disconnect();
  }, [strip, ready]);
}
