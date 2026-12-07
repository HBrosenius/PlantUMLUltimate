import { buildClassReview, describeClassHunk, type ClassHunkDescription, type ClassReviewModel } from "./class-review";
import type { VersionDiffLine } from "./version-diff";

/**
 * Semantic review of two Component sources. The Component editor reads `component`, `node`, `database`, `queue`,
 * `interface`, `package` and the other declaration keywords with the class parser, so the review runs on the class
 * review. PlantUML also draws components with the shorthands `[Name]` and `() Name`, which that parser skips: they
 * are rewritten to the keyword forms first, one line to one line, so line numbers (and therefore the groups that
 * Apply selected writes back) still refer to the real source. Block text (notes, legends, titles) is left alone.
 */

export type ComponentHunkDescription = ClassHunkDescription;
export type ComponentReviewModel = ClassReviewModel;

interface Endpoint {
  /** The name without brackets or quotes. */
  name: string;
  end: number;
  shorthand: "component" | "interface" | undefined;
}

/** First words of lines that are never a connection, whatever follows. */
const NOT_ENDPOINTS = ["title", "caption", "header", "footer", "note", "skinparam", "hide", "show", "legend"];
const ARROW_START = "-.<*#+}^|";
const isSpace = (character: string | undefined) => character === " " || character === "\t";
const quoted = (name: string) => `"${name}"`;

function skipSpaces(text: string, from: number): number {
  let at = from;
  while (isSpace(text[at])) at += 1;
  return at;
}

function wordEnd(text: string, from: number): number {
  let at = from;
  while (at < text.length && !isSpace(text[at]) && text[at] !== "\r") at += 1;
  return at;
}

/** `[Name]`, `() Name` or `() "Name"`: a shorthand endpoint. */
function readShorthand(text: string, from: number): Endpoint | undefined {
  if (text[from] === "[") {
    const close = text.indexOf("]", from + 1);
    if (close < 0) return undefined;
    const name = text.slice(from + 1, close).trim();
    if (!name || name.includes('"') || name.includes("[")) return undefined;
    return { name, end: close + 1, shorthand: "component" };
  }
  if (text.startsWith("()", from) && isSpace(text[from + 2])) {
    const at = skipSpaces(text, from + 2);
    if (text[at] === '"') {
      const close = text.indexOf('"', at + 1);
      if (close <= at + 1) return undefined;
      return { name: text.slice(at + 1, close), end: close + 1, shorthand: "interface" };
    }
    const end = wordEnd(text, at);
    if (end === at) return undefined;
    return { name: text.slice(at, end), end, shorthand: "interface" };
  }
  return undefined;
}

/** The end marker of a multi-line block that starts at this line, if any. */
function blockEnd(lower: string): string[] | undefined {
  if (lower.startsWith("note ") && !lower.includes(":")) return ["end note", "endnote"];
  if (lower === "legend" || lower.startsWith("legend ")) return ["endlegend", "end legend"];
  for (const word of ["title", "header", "footer", "caption"]) if (lower === word) return [`end ${word}`];
  return undefined;
}

function normalizeLine(raw: string): string {
  const text = raw.trimStart();
  const indent = raw.slice(0, raw.length - text.length);
  const first = readShorthand(text, 0);
  if (first) {
    const rest = text.slice(first.end);
    const next = rest.trimStart();
    const declaring = next === "" || next.startsWith("as ") || next.startsWith("<<") || next.startsWith("#");
    if (declaring)
      return `${indent}${first.shorthand === "interface" ? "interface" : "component"} ${quoted(first.name)}${rest}`;
  }
  // A connection: the first end is a shorthand or a plain name, the second end may be a shorthand.
  let leftEnd: number;
  let leftText: string;
  if (first) {
    leftEnd = first.end;
    leftText = quoted(first.name);
  } else {
    leftEnd = text[0] === '"' ? text.indexOf('"', 1) + 1 : wordEnd(text, 0);
    if (leftEnd <= 0) return raw;
    leftText = text.slice(0, leftEnd);
    if (NOT_ENDPOINTS.includes(leftText.toLowerCase())) return raw;
  }
  const arrowStart = skipSpaces(text, leftEnd);
  const arrowEnd = wordEnd(text, arrowStart);
  const arrow = text.slice(arrowStart, arrowEnd);
  if (
    arrowStart === leftEnd ||
    !arrow ||
    !ARROW_START.includes(arrow[0]!) ||
    !(arrow.includes("-") || arrow.includes("."))
  )
    return raw;
  const secondStart = skipSpaces(text, arrowEnd);
  const second = readShorthand(text, secondStart);
  if (!first && !second) return raw;
  const tail = second ? `${quoted(second.name)}${text.slice(second.end)}` : text.slice(secondStart);
  return `${indent}${leftText}${text.slice(leftEnd, secondStart)}${tail}`;
}

/** The Component source with `[Name]` and `() Name` written as `component "Name"` and `interface "Name"`. */
export function normalizeComponentSource(source: string): string {
  let ends: string[] | undefined;
  return source
    .split("\n")
    .map((raw) => {
      const lower = raw.trim().toLowerCase();
      if (ends) {
        if (ends.includes(lower)) ends = undefined;
        return raw;
      }
      ends = blockEnd(lower);
      return ends ? raw : normalizeLine(raw);
    })
    .join("\n");
}

export function buildComponentReview(
  leftSource: string,
  rightSource: string,
  diff: readonly VersionDiffLine[],
): ComponentReviewModel | undefined {
  return buildClassReview(
    normalizeComponentSource(leftSource),
    normalizeComponentSource(rightSource),
    diff,
    "component",
  );
}

export const describeComponentHunk: typeof describeClassHunk = describeClassHunk;
