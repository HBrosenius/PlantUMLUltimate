/**
 * A board as other tools get it: an external renderer link and "Copy with board look". Only features that load on
 * demand use this, so it stays out of the main chunk; keep it that way.
 */
import { breakdownStartKind } from "@plantuml-studio/review-core";
import { boardLookAt, lastRootLine, marked, retag } from "./board-look";
import { KANBAN_STYLE_LINES } from "./kanban-style";

const MARK = /<<\s*kanban\s*>>(?=\s*$)/i;

/**
 * The board as an `@startwbs` text that plain PlantUML tools draw, with `<<kanban>>` on the title line so it can be
 * turned back into a board. Other sources are returned as they are.
 */
export function boardAsWbs(source: string): string {
  if (breakdownStartKind(source) !== "kanban") return source;
  const lines = source.split("\n").map((line) => retag(line, "kanban", "wbs"));
  const at = lastRootLine(lines);
  if (at !== undefined && !MARK.test(lines[at]!)) lines[at] = marked(lines[at]!);
  return lines.join("\n");
}

/** "Copy with board look": the board as a WBS with the look written into it, keeping its line endings. */
export function withBoardLook(source: string): string {
  const lines = boardAsWbs(source).split("\n");
  const at = boardLookAt(lines);
  if (at === undefined) return lines.join("\n");
  const end = lines[at - 1]!.endsWith("\r") ? "\r" : "";
  return [...lines.slice(0, at), ...KANBAN_STYLE_LINES.map((line) => `${line}${end}`), ...lines.slice(at)].join("\n");
}
