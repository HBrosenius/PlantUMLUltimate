import type { MermaidLine, MermaidSource } from "./detect";
import { readLabel } from "./flowchart-text";
import { Report, type MermaidConversion } from "./types";

/*
 * Mermaid mindmap to PlantUML mindmap.
 *
 * Hierarchy: a row's parent is the nearest earlier row with a smaller indentation, however uneven. Every whitespace
 * character counts as one, a tab included, which is how Mermaid counts.
 *
 * Shapes: every node is drawn in PlantUML's box. That is how PlantUML draws `*`, so a plain Mermaid mindmap, its
 * squares and its rounded squares need no note; circles, bangs, clouds and hexagons have no equivalent and are
 * reported once. The boxless form `*_` is not used.
 */

/** Deeper nodes stay, at this level: PlantUML markers grow with depth, and so would the source. */
export const MINDMAP_MAX_DEPTH = 100;
/** The app's Mindmap editor reads no more than 100,000 characters; this leaves room for the closing lines. */
const MAX_OUTPUT = 99_000;
const MAX_LINE = 2000;

const ICONS = "icons were left out";
const STYLES = "styles and colours were left out";
const SHAPES = "circle, bang, cloud and hexagon shapes are drawn as boxes";
const ROOTS = "starts another tree: Mermaid allows one root, PlantUML draws each of them";
const TEXT_ONLY = "Mermaid shows only the text in the brackets; the whole line was kept";
const DEEP = `is nested more than ${MINDMAP_MAX_DEPTH} levels deep and was kept at level ${MINDMAP_MAX_DEPTH}`;

/** Opener, closer, whether PlantUML's box stands in for it, and the bracket pair that must balance inside. */
const SHAPE_LIST: ReadonlyArray<readonly [string, string, boolean, string]> = [
  ["((", "))", true, "()"],
  ["))", "((", true, "()"],
  ["{{", "}}", true, "{}"],
  ["[", "]", false, "[]"],
  ["(", ")", false, "()"],
  [")", "(", true, "()"],
];

export interface Shaped {
  label: string;
  id: string;
  approximated: boolean;
  markdown: boolean;
  /** What follows the closing bracket: `:::classes`, `::icon(…)`, a comment or nothing. */
  tail: string;
}

export const isIcon = (text: string) => text.startsWith("::icon(") && text.endsWith(")");
const isTail = (text: string) => text === "" || text.startsWith(":::") || text.startsWith("%%") || isIcon(text);

function balanced(text: string, pair: string): boolean {
  let depth = 0;
  for (const mark of text) {
    if (mark === pair[0]) depth++;
    else if (mark === pair[1] && --depth < 0) return false;
  }
  return depth === 0;
}

/**
 * The `id` and opening bracket a shaped node starts with. Only an id without spaces or quotes is taken off the line;
 * see `hidesText` for what Mermaid does with the others.
 */
export function opening(text: string) {
  const at = text.search(/[()[\]{}]/);
  if (at < 0) return undefined;
  const id = text.slice(0, at);
  if (/[\s"`]/.test(id)) return undefined;
  const shape = SHAPE_LIST.find(([open]) => text.startsWith(open, at));
  return shape && { id, shape, body: text.slice(at + shape[0].length) };
}

/** A node written `id[text]` and the like, or undefined: the line is then plain text, brackets and all. */
export function readShape(text: string): Shaped | undefined {
  const found = opening(text);
  // `[[…]]` is a PlantUML link, not a shape that Mermaid's syntax reference shows.
  if (!found || text.startsWith("[[")) return undefined;
  const { id, body } = found;
  const [, close, approximated, pair] = found.shape;
  const markdown = body.startsWith('"`');
  if (body.startsWith('"')) {
    const quote = markdown ? '`"' : '"';
    const end = body.indexOf(quote, quote.length);
    if (end >= 0 && body.startsWith(close, end + quote.length)) {
      const tail = body.slice(end + quote.length + close.length).trim();
      if (isTail(tail)) return { id, label: body.slice(quote.length, end), approximated, markdown, tail };
    }
  }
  const end = body.lastIndexOf(close);
  if (end <= 0) return undefined;
  const tail = body.slice(end + close.length).trim();
  const label = body.slice(0, end);
  if (!isTail(tail) || !balanced(label, pair)) return undefined;
  return { id, label, approximated, markdown: false, tail };
}

/** `<<x>>` is text, so it is kept from the removal of HTML tags. */
export function readText(raw: string) {
  const read = readLabel(raw.replaceAll("<<", "\u0001"));
  return { text: read.text.replaceAll("\u0001", "<<"), lost: read.lost };
}

/**
 * Whether Mermaid would show less than this line, which is kept whole. Its id runs up to the first bracket and may
 * hold spaces, so `Uses (advanced)` shows only `advanced`. That needs a complete shape that ends the line, give or
 * take `:::classes`, `::icon(…)` or a comment, with no further brackets in an unquoted text.
 */
export function hidesText(text: string): boolean {
  const at = text.search(/[()[\]{}]/);
  if (at < 0 || !/\s/.test(text.slice(0, at))) return false;
  // A stand-in for the id, so that the rest is read as any shaped node is.
  const shape = readShape(`id${text.slice(at)}`);
  if (!shape) return false;
  const quoted = SHAPE_LIST.some(([open]) => text.startsWith(`${open}"`, at));
  return quoted || !/[()[\]{}]/.test(shape.label);
}

/** For each line, the first line at or after it that `matches`. */
export function nextWhere(lines: MermaidLine[], matches: (text: string) => boolean): number[] {
  const next = new Array<number>(lines.length + 1).fill(Infinity);
  for (let at = lines.length - 1; at >= 0; at--) next[at] = matches(lines[at]!.text) ? at : next[at + 1]!;
  return next;
}

/** Whether the line that ends a markdown string does so before another one starts. */
export function closesBefore(line: string, end: number, nextStart: number): boolean {
  if (line.length > MAX_LINE || nextStart < end) return false;
  const opener = line.indexOf('"`');
  return opener < 0 || line.indexOf('`"') < opener;
}

interface Run {
  text: string;
  bold: boolean;
  italic: boolean;
}

/**
 * Markdown bold and italics as runs of equally formatted text. A delimiter without a partner stays text. One pass:
 * each of the four delimiters is either open or not.
 */
function markdownRuns(text: string): Run[] {
  const tokens = text.split(/(\*\*|__|\*|_)/);
  const open = new Map<string, number>();
  const paired = new Map<number, number>();
  for (let at = 1; at < tokens.length; at += 2) {
    const mark = tokens[at]!;
    const before = tokens[at - 1]!.slice(-1) || (at > 1 ? tokens[at - 2]! : "");
    const after = tokens[at + 1]!.slice(0, 1) || (tokens[at + 2] ?? "");
    // An underscore inside a word is part of the word.
    const word = mark.startsWith("_") && /[\p{L}\p{N}]/u.test(before) && /[\p{L}\p{N}]/u.test(after);
    if (word) continue;
    const from = open.get(mark);
    if (from !== undefined && /\S$/.test(before)) {
      paired.set(from, mark.length);
      paired.set(at, -mark.length);
      open.delete(mark);
    } else if (/^\S/.test(after)) open.set(mark, at);
  }
  const runs: Run[] = [];
  let bold = 0;
  let italic = 0;
  tokens.forEach((token, at) => {
    const change = paired.get(at);
    if (change === 2) bold++;
    else if (change === -2) bold--;
    else if (change === 1) italic++;
    else if (change === -1) italic--;
    else if (token) {
      const last = runs.at(-1);
      if (last && last.bold === bold > 0 && last.italic === italic > 0) last.text += token;
      else runs.push({ text: token, bold: bold > 0, italic: italic > 0 });
    }
  });
  return runs;
}

const code = (mark: string) => `<U+${mark.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}>`;
const PAIRS = ["**", "//", "__", "--"];
// Creole, preprocessor and app syntax that is read anywhere in a label.
const MARKUP = /\\|~|""|\*\*|\/\/|__|--|\{\{|%(?=[A-Za-z_])|&(?=#)|<(?=[A-Za-z&$/#<:!])|\[(?=\[)|!(?=include)/g;

/**
 * A stretch of label text that PlantUML and the app read as written. `force` escapes every Creole pair, for a line
 * that also carries formatting of its own, which a stray pair would upset.
 */
function escapeText(text: string, force: boolean): string {
  const lone = force ? [] : PAIRS.filter((pair) => text.indexOf(pair) === text.lastIndexOf(pair));
  const out = text.replace(MARKUP, (found) => (lone.includes(found) ? found : [...found].map(code).join("")));
  return force ? out.replace(/^[*/_-]|[*/_-]$/g, code) : out;
}

/**
 * What only matters at the start or end of a line: bullets, headings, tables, separators and the app's `:`, colour and
 * `;` syntax, and, on the lines of a multi-line label, comments, preprocessor lines and `@end…`.
 */
function escapeEnds(line: string, multiline: boolean, formatted: boolean): string {
  let out = line;
  // A line that opens with formatting starts with its `**` or `//`, which are meant as written.
  if (!formatted) {
    out = out.replace(/^(?:[*#=|:]|\.(?=\.)|\[(?=#))/, code);
    if (multiline) out = out.replace(/^(?:['!@]|\/(?='))/, code);
  }
  // A `;` at the end closes a multi-line label, and the app drops it from a single line.
  return out.replace(/;(?=[ \t]*(?:#[\w-]+[ \t]*)?$)/, code);
}

export const clean = (line: string) => line.replace(/[\p{Cc}\u2028\u2029]/gu, " ").trim();

/**
 * The label as PlantUML lines: one of them, or several for a `:`…`;` label. `multiline` says that the caller joins
 * them with further lines, so a single one is escaped as a line of a `:`…`;` label too.
 */
export function writeLines(label: string, markdown: boolean, multiline = false): string[] {
  const runs = markdown ? markdownRuns(label) : [{ text: label, bold: false, italic: false }];
  // Formatting does not carry over a line break in PlantUML, so every line opens and closes its own.
  const lines: Run[][] = [[]];
  for (const run of runs)
    run.text.split("\n").forEach((text, index) => {
      if (index) lines.push([]);
      lines.at(-1)!.push({ ...run, text });
    });
  const written = lines
    .map((parts) => {
      const first = parts.find((part) => part.text.trim() !== "");
      const force = parts.some((part) => (part.bold || part.italic) && part.text.trim() !== "");
      const text = parts
        .map(({ text, bold, italic }) => {
          const [, before = "", inner = "", after = ""] = /^(\s*)(.*?)(\s*)$/s.exec(text.replace(/[\t\r]/g, " "))!;
          if (!inner) return before + after;
          const marks = `${bold ? "**" : ""}${italic ? "//" : ""}`;
          const closing = `${italic ? "//" : ""}${bold ? "**" : ""}`;
          return `${before}${marks}${escapeText(clean(inner), force)}${closing}${after}`;
        })
        .join("");
      return { text: clean(text), formatted: Boolean(first?.bold || first?.italic) };
    })
    .filter((line) => line.text !== "");
  return written.map((line) => escapeEnds(line.text, multiline || written.length > 1, line.formatted));
}

interface Entry {
  indent: number;
  depth: number;
  line: number;
  /** A node whose line was too long: written only if something hangs below it. */
  pending: boolean;
}

export function convertMindmap(source: MermaidSource): MermaidConversion {
  const report = new Report();
  if (source.frontMatterIgnored.length)
    report.note(`Front matter or directives left out: ${[...new Set(source.frontMatterIgnored)].join(", ")}.`);
  const out = ["@startmindmap"];
  const title = source.frontMatterTitle && writeLines(readText(source.frontMatterTitle).text, false).join("\\n");
  if (title) out.push(`title ${title}`);

  const { lines } = source;
  const markdownEnd = nextWhere(lines, (text) => text.includes('`"'));
  const markdownStart = nextWhere(lines, (text) => text.includes('"`'));
  const directiveEnd = nextWhere(lines, (text) => text.includes("}%%"));
  const braceEnd = nextWhere(lines, (text) => text === "}");
  const stack: Entry[] = [];
  let size = out.join("\n").length;
  let roots = 0;
  let leftOut: { line: number; count: number } | undefined;

  const write = (text: string) => {
    out.push(text);
    size += text.length + 1;
  };
  const comment = (text: string, line: number) => {
    const written = `' ${clean(text.slice(2))}`;
    if (size + written.length + 1 <= MAX_OUTPUT) write(written);
    else report.grouping("the result is too large for the app, so comments were left out", line);
  };
  /** Takes the node's place in the tree; anything waiting above it is written first by `place`. */
  const enter = (indent: number, line: number, pending: boolean): Entry => {
    while (stack.length && stack.at(-1)!.indent >= indent) stack.pop();
    const parent = stack.at(-1);
    const depth = parent ? parent.depth + 1 : 1;
    if (depth > MINDMAP_MAX_DEPTH) report.grouping(DEEP, line);
    const entry = { indent, depth: Math.min(depth, MINDMAP_MAX_DEPTH), line, pending };
    stack.push(entry);
    return entry;
  };
  const place = (entry: Entry, label: string[]) => {
    const marker = "*".repeat(entry.depth);
    const text = label.length > 1 ? `${marker}:${label.join("\n")};` : `${marker} ${label[0]}`;
    // The `\n` in front of the source's own lines.
    if (leftOut || size + text.length + 1 > MAX_OUTPUT) {
      if (leftOut) leftOut.count++;
      else leftOut = { line: entry.line, count: 1 };
      return;
    }
    if (entry.depth === 1 && ++roots > 1) report.grouping(ROOTS, entry.line);
    write(text);
  };
  const placeWaiting = () => {
    // Only the entries directly above can still be waiting.
    let from = stack.length - 1;
    while (from > 0 && stack[from - 1]!.pending) from--;
    for (const entry of stack.slice(from, -1)) {
      entry.pending = false;
      report.grouping("a node reading (line too long) stands in, to hold what hangs below", entry.line);
      place(entry, ["(line too long)"]);
    }
  };

  for (let at = 0; at < lines.length; at++) {
    const { number, text } = lines[at]!;
    const indent = source.indents[at]!;
    if (text === "") continue;
    if (text.startsWith("%%{")) {
      report.dropped(number, text, "is a Mermaid directive (configuration) and was left out");
      // A directive that never closes is one line, so that it cannot take the nodes with it.
      const end = directiveEnd[at]!;
      if (end !== Infinity) at = end;
      continue;
    }
    const tooLong = text.length > MAX_LINE;
    if (text.startsWith("%%") || text.startsWith(":::") || isIcon(text)) {
      if (tooLong) report.dropped(number, text, `is longer than ${MAX_LINE} characters and was left out`);
      else if (text.startsWith("%%")) comment(text, number);
      else report.grouping(text.startsWith(":::") ? STYLES : ICONS, number);
      continue;
    }
    if (/^(?:accTitle|accDescr)\s*(?:[:{]|$)/.test(text)) {
      report.dropped(number, text, "is an accessibility description, which PlantUML has no equivalent for");
      if (/^accDescr\s*\{[^}]*$/.test(text)) {
        // Without a closing brace the lines below are read as nodes.
        const end = braceEnd[at + 1]!;
        if (end !== Infinity) at = end;
      }
      continue;
    }

    // A markdown string may run over several lines; it ends before the next one starts.
    let statement = text;
    const start = text.indexOf('"`');
    if (start >= 0 && text.indexOf('`"', start + 2) < 0 && opening(text)?.body.startsWith('"`')) {
      const end = markdownEnd[at + 1]!;
      if (end !== Infinity && closesBefore(lines[end]!.text, end, markdownStart[at + 1]!)) {
        const rest = lines.slice(at + 1, end + 1).map((line) => {
          if (line.text.length <= MAX_LINE) return line.text;
          report.dropped(line.number, line.text, `is longer than ${MAX_LINE} characters and was left out`);
          return "";
        });
        const joined = [text, ...rest].join("\n");
        if (readShape(joined)) {
          statement = joined;
          at = end;
        }
      }
    }

    const entry = enter(indent, number, tooLong);
    if (tooLong) {
      report.dropped(number, text, `is longer than ${MAX_LINE} characters and was left out`);
      continue;
    }
    placeWaiting();
    const shape = readShape(statement);
    const read = readText(shape ? shape.label : statement);
    for (const lost of read.lost) report.grouping(lost, number);
    let label = writeLines(read.text, shape?.markdown ?? false);
    if (!label.length) {
      label = writeLines(shape?.id || "(no text)", false);
      report.dropped(number, text, "has no text; its id or a placeholder is shown");
    }
    if (shape?.tail.startsWith("%%")) comment(shape.tail, number);
    if (shape?.approximated) report.grouping(SHAPES, number);
    if (!shape && hidesText(statement)) report.grouping(TEXT_ONLY, number);
    if (shape?.tail.startsWith(":::")) report.grouping(STYLES, number);
    else if (shape && isIcon(shape.tail)) report.grouping(ICONS, number);
    place(entry, label);
  }

  if (leftOut)
    report.note(
      `Line ${leftOut.line}: the result reached the size the app's Mindmap editor can read, so ${leftOut.count === 1 ? "this node was" : `this node and ${leftOut.count - 1} after it were`} left out.`,
    );
  if (!roots) {
    // The engine shows an error for a mindmap without a node.
    out.push("* (empty)");
    report.note("The mindmap has no nodes; one reading (empty) was added so that it can be drawn.");
  }
  out.push("@endmindmap");
  return { kind: "mindmap", source: `${out.join("\n")}\n`, dropped: report.list() };
}
