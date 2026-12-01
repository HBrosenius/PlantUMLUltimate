/** Zoom is relative to the diagram's natural size; very wide plans need a low floor to fit the pane. */
export const MIN_DIAGRAM_ZOOM = 0.05;
export const MAX_DIAGRAM_ZOOM = 10;

/** Where a zoom change came from: "auto" is the app fitting the pane; anything else is the user's own zoom. */
export type DiagramZoomSource = "auto" | undefined;

/**
 * The document metadata a zoom change stores. Only the user's own zoom (buttons, wheel, pinch, keyboard, Fit) marks the
 * document `zoomInitialized`, which is what makes the zoom persist across sessions; an automatic fit leaves the flag as
 * it was, so an untouched diagram is fitted again to whatever pane it opens in next.
 */
export function zoomMetadataPatch(zoom: number, source?: DiagramZoomSource): { zoom: number; zoomInitialized?: true } {
  return source === "auto" ? { zoom } : { zoom, zoomInitialized: true };
}
