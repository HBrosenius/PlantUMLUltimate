/**
 * The step between the engine's picture and everything that shows it: a Kanban board is laid out as a board. The app's
 * renderer and the headless one behind `plantuml-ultimate report` both use it, so preview, exports, thumbnails and
 * reports get the same picture. The layout code is only loaded for boards.
 */
import { breakdownStartKind } from "@plantuml-studio/review-core";
import { boardTitlesOnly } from "./board-detail";
import { sanitizeSvg } from "./sanitize-svg";

export type PictureLayout = (svg: string) => string;

const unchanged: PictureLayout = (svg) => svg;

/** Loads what `source` needs, so the finished picture is changed at once and never shown in the old layout. */
export async function pictureLayout(source: string, titlesOnly: boolean = boardTitlesOnly()): Promise<PictureLayout> {
  if (breakdownStartKind(source) !== "kanban") return unchanged;
  try {
    const { layoutKanbanSvg } = await import("../features/kanban/board-layout");
    // What the layout wrote goes through the sanitiser like everything else.
    return (svg) => {
      const laid = layoutKanbanSvg(svg, source, titlesOnly);
      return laid === svg ? svg : sanitizeSvg(laid);
    };
  } catch {
    return unchanged;
  }
}
