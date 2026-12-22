import { plantText } from "./types";

const NAMED: Record<string, string> = { quot: '"', amp: "&", lt: "<", gt: ">", apos: "'", nbsp: " " };
const HTML_TAG = /<\/?(?:b|i|u|em|strong|sub|sup|span|small|s|code|div|p|font|a|img)(?:\s[^<>]*)?\/?>/gi;
const ICON = /\bfa[bklrsd]?:fa-[\w-]+[ \t]*/g;

export interface Label {
  text: string;
  /** Formatting that PlantUML is not given: what to say about it, once. */
  lost: string[];
}

function character(code: number, original: string): string {
  return code > 31 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : original;
}

/** One Mermaid label as plain lines: `<br>`, tags, `#quot;`-style entities and markdown strings resolved. */
export function readLabel(raw: string): Label {
  const lost: string[] = [];
  let text = raw.trim();
  const markdown = text.length > 1 && text.startsWith("`") && text.endsWith("`");
  if (markdown) text = text.slice(1, -1);
  if (markdown && /\*|_/.test(text)) lost.push("markdown formatting was not converted");
  text = text.replace(/<br\s*\/?>/gi, "\n");
  const untagged = text.replace(HTML_TAG, "");
  if (untagged !== text) lost.push("HTML formatting was removed");
  text = untagged;
  const plain = text.replace(ICON, "");
  if (plain !== text) lost.push("icons were left out");
  text = plain
    // `&#65;` is HTML and `#65;` is Mermaid: the longer one first, or its `&` would be left behind.
    .replace(/&#(\d{1,7});/g, (all, code: string) => character(Number(code), all))
    .replace(/#(\d{1,7});/g, (all, code: string) => character(Number(code), all))
    .replace(/[#&](quot|amp|lt|gt|apos|nbsp);/g, (_, name: string) => NAMED[name]!);
  const lines = text.split("\n").map((line) => line.trim());
  return { text: lines.filter((line) => line !== "").join("\n"), lost };
}

const code = (mark: string) => `<U+${mark.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}>`;
/** The app reads crow's-foot marks anywhere in a line as an entity relationship diagram. */
const CROWS_FOOT = /(?:\|\||\|o|o\||\}o|\}\|)[ \t]*[-.]{2}|[-.]{2}[ \t]*(?:\|\||o\||\|o|o\{|\|\{)/;
const PAIRS = ["**", "//", "__", "--"];

function safeLine(line: string): string {
  // Creole marks up text between two of a pair.
  const paired = PAIRS.filter((pair) => line.indexOf(pair, line.indexOf(pair) + 2) > 1 && line.includes(pair));
  let out = line.replace(
    /\\|~|%|""|\*\*|\/\/|__|--|<(?=[A-Za-z&$/#<:])|\[(?=[[*])|!(?=include)|^[*#=|]|^\.\./g,
    (found) => {
      if (PAIRS.includes(found) && !paired.includes(found)) return found;
      return [...found].map(code).join("");
    },
  );
  out = plantText(out);
  if (CROWS_FOOT.test(line) || CROWS_FOOT.test(out)) out = out.replace(/[|{}]/g, code);
  return out;
}

/**
 * Label text safe in a PlantUML action, condition, quoted name or after a colon: nothing in it is read as markup, a
 * preprocessor call or a sign of another diagram family, and line breaks are written as `\n`.
 */
export function safeText(text: string): string {
  return text.split("\n").map(safeLine).join("\\n");
}

/** A comment is not drawn: only what the app would read as another diagram family is escaped. */
export function safeComment(text: string): string {
  const out = text.replace(/\[(?=\*\])|!(?=include)/g, code);
  return CROWS_FOOT.test(out) ? out.replace(/[|{}]/g, code) : out;
}

/** As `safeText`, for the text between the parentheses of a condition. */
export function safeCondition(text: string): string {
  return safeText(text).replace(/[()]/g, code);
}

/** A character no Mermaid label holds, which keeps `"` out of the way of the quote replacement in `safeText`. */
const QUOTE = "\uE000";

/**
 * As `safeText`, for a link label, between `->` and `;` of an Activity arrow. Nothing quotes it there, so `"` is kept
 * as it is written, as a code.
 */
export function safeArrowText(text: string): string {
  return safeText(text.replaceAll('"', QUOTE)).replaceAll(QUOTE, code('"'));
}

/** A link label between the parentheses of `then`, `else`, `case`, `is`, `not` or `endwhile`. */
export function safeLinkCondition(text: string): string {
  return safeArrowText(text).replace(/[()]/g, code);
}
