import { MAX_DIAGRAM_ZOOM, MIN_DIAGRAM_ZOOM } from "./diagram-zoom";

/** The zoom that makes the whole diagram fill the pane: what the Fit command applies. */
export function fitDiagramZoom(width: number, height: number, viewportWidth: number, viewportHeight: number): number {
  return Math.max(
    MIN_DIAGRAM_ZOOM,
    Math.min(MAX_DIAGRAM_ZOOM, (viewportWidth - 32) / width, (viewportHeight - 32) / height),
  );
}

/** How far a diagram is enlarged when it opens. Fit itself is not capped; this keeps a two-box starter from opening as a poster. */
export const INITIAL_FIT_MAX_ZOOM = 2;

/**
 * Fit compact diagrams at natural size; prefer scrolling to making tall timelines or wide diagrams illegible.
 *
 * With `enlarge`, a compact diagram opens exactly where Fit would put it. Compact means the whole diagram already fits
 * the pane at its natural size (the Fit zoom is at least natural): there is nothing to scroll or shrink, so the only
 * question is how much to enlarge, and Fit's answer (bounded by `MAX_DIAGRAM_ZOOM`) is the one the user would get by
 * pressing Fit anyway, capped at `INITIAL_FIT_MAX_ZOOM` (200 %) so tiny starters stay diagram-sized. A diagram that does not fit at natural size keeps the readable-minimum rules below, because
 * fitting those would shrink tall timelines and wide plans until they are illegible.
 */
export function initialDiagramZoom(
  width: number,
  height: number,
  viewportWidth: number,
  viewportHeight: number,
  intrinsicWidth = width,
  enlarge = false,
): number {
  const naturalZoom = Math.min(MAX_DIAGRAM_ZOOM, intrinsicWidth / width);
  if (enlarge) {
    const fit = fitDiagramZoom(width, height, viewportWidth, viewportHeight);
    if (fit >= naturalZoom) return Math.min(fit, Math.max(INITIAL_FIT_MAX_ZOOM, naturalZoom));
  }
  const widthFit = (viewportWidth - 32) / width;
  const heightFit = (viewportHeight - 32) / height;
  const tall = height > width * 2 && heightFit < widthFit * 0.7;
  return Math.max(MIN_DIAGRAM_ZOOM, naturalZoom * 0.75, Math.min(naturalZoom, widthFit, ...(tall ? [] : [heightFit])));
}
