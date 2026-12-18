import type { RenderStatus } from "../model";

/**
 * True while the preview has nothing to draw yet and nothing has gone wrong: the engine is still
 * downloading or booting for this document. A failure, a fresh SVG or an empty source all hide it.
 */
export function shouldShowPreviewBootPlaceholder({
  svg,
  status,
  error,
  source,
}: {
  svg: string | undefined;
  status: RenderStatus;
  error: string | undefined;
  source: string;
}): boolean {
  return !svg && !error && status !== "error" && source.trim() !== "";
}
