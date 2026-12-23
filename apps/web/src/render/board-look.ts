/**
 * A board for tools that don't know `@startkanban`: the `@startwbs` lines the renderer gives the engine, and the way
 * back from such a text to a board. This is loaded at startup; what only copies a board out is in `board-copy.ts`.
 */
import { firstWbsNode } from "@plantuml-studio/review-core";
import { KANBAN_STYLE_LINES } from "./kanban-style";

const LOOK = KANBAN_STYLE_LINES.join("\n");
/** What may stand before a title: the marker, an alias, a colour and the `_` of a node with no box. */
const MARKER_ONLY = /^\s*(?:\*+|\++|-+)_?\s*(?:\([A-Za-z_][\w-]*\)\s*)?(?:\[#[\w-]+\]\s*)?_?\s*$/;

/** Writes a start or end line of one of WBS and Kanban as that of the other. Other lines stay. */
export const retag = (line: string, from: "wbs" | "kanban", to: "wbs" | "kanban") =>
  line.replace(new RegExp(`^([ \\t]*@(?:start|end))${from}\\b`, "i"), `$1${to}`);

/** The last line of the first node: a `:...;` title may take several. */
export const lastRootLine = (lines: readonly string[]) => {
  const root = firstWbsNode(lines);
  return root && root.index + root.content.split("\n").length - 1;
};

/** Puts the mark at the end of a line, before its `\r`. */
export const marked = (line: string) => line.replace(/[ \t]*(\r?)$/, " <<kanban>>$1");

/**
 * The engine's lines for an `@startkanban` source, one for one. A title line with no title gets the mark as its
 * text, because the engine needs something after the marker.
 */
export function engineBoardLines(lines: readonly string[]): string[] {
  const result = lines.map((line) => retag(line, "kanban", "wbs"));
  const at = lastRootLine(result);
  if (at !== undefined && MARKER_ONLY.test(result[at]!)) result[at] = marked(result[at]!);
  return result;
}

/**
 * Turns a marked `@startwbs` text into a board: the start and end lines are rewritten, and the mark and an exact copy
 * of the board look are removed.
 */
export function boardFromMarkedWbs(source: string): string {
  let lines = source.split("\n");
  const plain = lines.map((line) => line.replace(/\r$/, "")).join("\n");
  const look = `\n${plain}\n`.indexOf(`\n${LOOK}\n`);
  if (look >= 0) lines.splice(plain.slice(0, look).split("\n").length - 1, KANBAN_STYLE_LINES.length);
  const at = lastRootLine(lines);
  if (at !== undefined) lines[at] = lines[at]!.replace(/[ \t]*<<\s*kanban\s*>>[ \t]*(?=\r?$)/i, "");
  const start = lines.findIndex((line) => /^[ \t]*@startwbs\b/i.test(line));
  const end = lines.findIndex((line, index) => index > start && /^[ \t]*@endwbs\b/i.test(line));
  lines = lines.map((line, index) => (index === start || index === end ? retag(line, "wbs", "kanban") : line));
  return lines.join("\n");
}

/**
 * The line index to add the look at: after `@startwbs`, or after the last `!theme` (or `!include`, which may bring
 * one) above the first node, because a theme that follows the look overrides it. Undefined without an `@startwbs`
 * line, and when these lines already have the look (a copied board pasted back). `themed` marks the lines of an
 * expanded theme, which are not the person's own statements.
 */
export function boardLookAt(lines: readonly string[], themed: (index: number) => boolean = () => false) {
  let at = lines.findIndex((text) => /^[ \t]*@startwbs\b/i.test(text)) + 1;
  if (at === 0 || lines.join("\n").replace(/\r\n/g, "\n").includes(LOOK)) return undefined;
  const own = lines.map((text, index) => (themed(index) ? "" : text));
  const root = firstWbsNode(own, (index) => {
    if (/^[ \t]*!(?:theme|include)\b/i.test(own[index]!)) at = index + 1;
  });
  // An expanded theme ends where the person's own lines resume.
  for (let index = at; index < (root?.index ?? lines.length); index += 1) if (themed(index)) at = index + 1;
  return at;
}
