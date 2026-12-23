/**
 * Where the board look goes, for the renderer and for "Copy with board look", so a copied board draws the same in
 * plain PlantUML.
 */
import { firstWbsNode } from "@plantuml-studio/review-core";
import { KANBAN_STYLE_LINES } from "./kanban-style";

const LOOK = KANBAN_STYLE_LINES.join("\n");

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

/** The source with the board look written into it, keeping its line endings. */
export function withBoardLook(source: string): string {
  const lines = source.split("\n");
  const at = boardLookAt(lines);
  if (at === undefined) return source;
  const end = lines[at - 1]!.endsWith("\r") ? "\r" : "";
  return [...lines.slice(0, at), ...KANBAN_STYLE_LINES.map((line) => `${line}${end}`), ...lines.slice(at)].join("\n");
}
