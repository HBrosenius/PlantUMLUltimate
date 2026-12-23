import type { MermaidSource } from "./detect";
import { metadataStart, readBlock, readMetadata, scalar } from "./kanban-metadata";
import { clean, closesBefore, hidesText, isIcon, nextWhere, opening, readShape, readText, writeLines } from "./mindmap";
import { Report, type MermaidConversion } from "./types";

/*
 * Mermaid kanban to this app's board: WBS lines between `@startkanban` and `@endkanban`. The first node is the title,
 * a plain `*` when there is none.
 *
 * Hierarchy is Mermaid's: the first node's indentation is that of the columns, and everything indented further is a
 * card of the column above, however deep. There are no sub-items. Every whitespace character counts as one.
 *
 * What a card's metadata says is written as further lines of the card (the person, the ticket, the priority); High and
 * Very High also give the card the board's `<<high>>` label.
 */

/** The app's board reads no more than 100,000 characters; this leaves room for the closing lines. */
const MAX_OUTPUT = 99_000;
const MAX_LINE = 2000;
const TICKET_LINK_KEY = "config.kanban.ticketBaseUrl";

const ICONS = "icons were left out";
const STYLES = "styles and classes were left out";
const TEXT_ONLY = "Mermaid shows only the text in the brackets; the whole line was kept";
const SHALLOW = "is indented less than the first column, which Mermaid refuses; it became a column";
const FLATTENED = "a card indented below another is a card of its own, as Mermaid shows it";
const VERY_HIGH = 'priority Very High gets the High label, and "Very High priority" is written on the card';
const OTHER_PRIORITY = "a priority other than High is written as text on the card";
const COLUMN_DATA = "a column has no person, ticket or priority on a board, so these were left out";

/** What only a board, the WBS reader or Creole would take from a line. */
const boardLine = (line: string) =>
  line
    // `--` and `__` alone on a line are separators, `(name)` an alias and `@end…` the end of the board, even inside a
    // text of several lines.
    .replace(
      /^(?:[-_](?=[-_])|@(?=start|end)|\((?=[A-Za-z_][\w-]*\)))/i,
      (mark) => `<U+${mark.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}>`,
    )
    // The engine reads a code again after an escaped `<`; a zero width space keeps `<U+0041>` as written.
    .replaceAll("<U+003C>U+", "<U+003C>\u200BU+");

const written = (text: string, markdown: boolean, multiline: boolean) =>
  writeLines(text, markdown, multiline).map(boardLine);

/** `config.kanban.ticketBaseUrl` of the front matter, and the other keys that are left out. */
function frontMatter(source: MermaidSource) {
  const path: { indent: number; key: string }[] = [];
  const config: string[] = [];
  let base: string | undefined;
  for (const line of source.frontMatter ?? []) {
    const match = /^([ \t]*)([A-Za-z][\w-]*)[ \t]*:(.*)$/.exec(line);
    if (!match) continue;
    const indent = match[1]!.length;
    while (path.length && path.at(-1)!.indent >= indent) path.pop();
    path.push({ indent, key: match[2]! });
    const value = scalar(match[3]!);
    if (value === undefined || path[0]!.key !== "config") continue;
    const name = path
      .slice(0, 8)
      .map((part) => part.key)
      .join(".");
    if (name === TICKET_LINK_KEY) base = value;
    else config.push(name);
  }
  // `config` as a whole is reported only when it holds nothing that can be named.
  const named = base !== undefined || config.length > 0;
  const ignored = source.frontMatterIgnored.filter((key) => !(named && key === "config"));
  return { base, ignored: [...new Set([...ignored, ...config])] };
}

/** The ticket's address, when it is a web address that can stand inside `[[…]]`. */
function ticketUrl(base: string, ticket: string): string | undefined {
  // As Mermaid does: the first `#TICKET#` is replaced.
  const url = base
    .replace("#TICKET#", () => ticket)
    .replace(/[\s"<>[\\\]^`{|}\p{Cc}]/gu, (mark) => encodeURIComponent(mark));
  return /^https?:\/\/[^/]/i.test(url) && url.length <= MAX_LINE ? url : undefined;
}

interface Card {
  lines: string[];
  high: boolean;
}

export function convertKanban(source: MermaidSource): MermaidConversion {
  const report = new Report();
  const { base, ignored } = frontMatter(source);
  if (ignored.length) report.note(`Front matter or directives left out: ${ignored.join(", ")}.`);
  // The length bound keeps the work per ticket small.
  const linkable = base !== undefined && base.length <= MAX_LINE && /^https?:\/\//i.test(base);
  if (base !== undefined && !linkable)
    report.note("The ticket address (ticketBaseUrl) is not a web address, so tickets are plain text.");

  const title = written(readText((source.frontMatterTitle ?? "").slice(0, MAX_LINE)).text, false, false).join(" ");
  const out = ["@startkanban", title ? `* ${title}` : "*"];
  let size = out.join("\n").length;
  let columns = 0;
  let columnIndent: number | undefined;
  let cardIndent: number | undefined;
  let leftOut: { line: number; count: number } | undefined;

  const fits = (text: string) => size + text.length + 1 <= MAX_OUTPUT;
  const write = (text: string) => {
    out.push(text);
    size += text.length + 1;
  };
  const place = (text: string, line: number) => {
    if (leftOut || !fits(text)) {
      if (leftOut) leftOut.count++;
      else leftOut = { line, count: 1 };
      return false;
    }
    write(text);
    return true;
  };
  const comment = (text: string, line: number) => {
    const out = `' ${clean(text.slice(2))}`;
    if (!leftOut && fits(out)) write(out);
    else report.grouping("the result is too large for the app, so comments were left out", line);
  };

  const { lines } = source;
  const markdownEnd = nextWhere(lines, (text) => text.includes('`"'));
  const markdownStart = nextWhere(lines, (text) => text.includes('"`'));
  const quoteEnd = nextWhere(lines, (text) => text.includes('"'));
  const directiveEnd = nextWhere(lines, (text) => text.includes("}%%"));

  for (let at = 0; at < lines.length; at++) {
    const { number, text } = lines[at]!;
    const indent = source.indents[at]!;
    if (text === "") continue;
    if (text.startsWith("%%{")) {
      report.dropped(number, text, "is a Mermaid directive (configuration) and was left out");
      const end = directiveEnd[at]!;
      if (end !== Infinity) at = end;
      continue;
    }
    if (text.length > MAX_LINE) {
      report.dropped(number, text, `is longer than ${MAX_LINE} characters and was left out`);
      continue;
    }
    if (text.startsWith("%%")) {
      comment(text, number);
      continue;
    }
    if (text.startsWith(":::") || isIcon(text)) {
      report.grouping(text.startsWith(":::") ? STYLES : ICONS, number);
      continue;
    }

    // A quoted or markdown text may run over several lines.
    let statement = text;
    const body = opening(text)?.body;
    if (body?.startsWith('"')) {
      const markdown = body.startsWith('"`');
      if (!body.slice(markdown ? 2 : 1).includes(markdown ? '`"' : '"')) {
        const end = (markdown ? markdownEnd : quoteEnd)[at + 1]!;
        if (end !== Infinity && (!markdown || closesBefore(lines[end]!.text, end, markdownStart[at + 1]!))) {
          const rest = lines.slice(at + 1, end + 1);
          if (rest.every((line) => line.text.length <= MAX_LINE)) {
            const joined = [text, ...rest.map((line) => line.text)].join("\n");
            const head = metadataStart(joined);
            if (readShape(head < 0 ? joined : joined.slice(0, head).trimEnd())) {
              statement = joined;
              at = end;
            }
          }
        }
      }
    }

    let head = statement;
    let tail = "";
    let values = new Map<string, string>();
    const start = metadataStart(statement);
    if (start >= 0) {
      const block = readBlock(statement.slice(start + 2), (offset) => lines[at + offset]?.text);
      head = statement.slice(0, start).trimEnd();
      if (block) {
        at += block.lines;
        tail = block.tail;
        const read = readMetadata(block.body);
        values = read.values;
        for (const part of read.unread) report.dropped(number, part, "is not metadata that could be read");
      } else report.dropped(number, statement, "has a metadata block that is not closed; the block was left out");
    }
    if (tail.startsWith("%%")) comment(tail, number);
    else if (tail.startsWith(":::")) report.grouping(STYLES, number);
    else if (isIcon(tail)) report.grouping(ICONS, number);
    else if (tail) report.dropped(number, tail, "follows the metadata and was left out");

    const shape = readShape(head);
    if (!shape && hidesText(head)) report.grouping(TEXT_ONLY, number);
    if (shape?.tail.startsWith("%%")) comment(shape.tail, number);
    else if (shape?.tail.startsWith(":::")) report.grouping(STYLES, number);
    else if (shape && isIcon(shape.tail)) report.grouping(ICONS, number);

    // As in Mermaid, `label` in the metadata replaces the text.
    const override = values.get("label");
    const read = readText(override ?? (shape ? shape.label : head));
    for (const lost of read.lost) report.grouping(lost, number);
    const markdown = override === undefined && (shape?.markdown ?? false);
    for (const [key] of values) {
      if (key === "icon") report.grouping(ICONS, number);
      else if (!["label", "assigned", "ticket", "priority"].includes(key))
        report.dropped(number, key, "is metadata that a board has no place for, and was left out");
    }

    columnIndent ??= indent;
    const isColumn = indent <= columnIndent;
    /** The text's lines; the id or a placeholder when there is none. */
    const label = (multiline: boolean) => {
      const found = written(read.text, markdown, multiline);
      if (found.length) return found;
      report.dropped(number, text, "has no text; its id or a placeholder is shown");
      return written(shape?.id || "(no text)", false, multiline);
    };

    if (isColumn) {
      if (indent < columnIndent) report.grouping(SHALLOW, number);
      if (["assigned", "ticket", "priority"].some((key) => values.has(key))) report.grouping(COLUMN_DATA, number);
      // A name that ends like a limit would set one that Mermaid does not have.
      const name = label(false)
        .join(" ")
        .replace(/\((?=\s*max\b[^()]*\)$)/i, "<U+0028>");
      cardIndent = undefined;
      if (place(`** ${name}`, number)) columns++;
      continue;
    }

    cardIndent ??= indent;
    if (indent > cardIndent) report.grouping(FLATTENED, number);
    const card = writeCard(label, values, linkable ? base : undefined, number, report);
    const marked = card.lines.length > 1 ? `***:${card.lines.join("\n")};` : `*** ${card.lines[0]}`;
    place(`${marked}${card.high ? " <<high>>" : ""}`, number);
  }

  if (leftOut)
    report.note(
      `Line ${leftOut.line}: the result reached the size the app's board can read, so ${leftOut.count === 1 ? "this item was" : `this item and ${leftOut.count - 1} after it were`} left out.`,
    );
  if (!columns) {
    out.push("** (empty)");
    report.note("The board has no columns; one reading (empty) was added so that it can be drawn.");
  }
  out.push("@endkanban");
  return { kind: "kanban", source: `${out.join("\n")}\n`, dropped: report.list() };
}

/** The card's text, then the person, the ticket and a priority the label does not say, one line each. */
function writeCard(
  label: (multiline: boolean) => string[],
  values: Map<string, string>,
  base: string | undefined,
  line: number,
  report: Report,
): Card {
  const extra = (value: string | undefined) => {
    if (value === undefined) return [];
    const read = readText(value);
    for (const lost of read.lost) report.grouping(lost, line);
    return written(read.text, false, true);
  };

  const assigned = extra(values.get("assigned"));

  let ticket = extra(values.get("ticket"));
  if (ticket.length && base !== undefined) {
    const url = ticketUrl(base, values.get("ticket")!);
    if (url && ticket.length === 1) ticket = [`[[${url} ${ticket[0]!.replaceAll("]", "<U+005D>")}]]`];
    else report.grouping("a ticket could not be made a link and is plain text", line);
  }

  const priority = values.get("priority")?.trim() ?? "";
  const rank = priority.toLowerCase().replace(/\s+/g, " ");
  let shown: string[] = [];
  if (rank === "very high") {
    report.grouping(VERY_HIGH, line);
    shown = ["Very High priority"];
  } else if (rank && rank !== "high") {
    report.grouping(OTHER_PRIORITY, line);
    const known = { low: "Low priority", "very low": "Very Low priority" }[rank];
    shown = known ? [known] : extra(`Priority: ${priority}`);
  }

  const further = [...assigned, ...ticket, ...shown];
  return { lines: [...label(further.length > 0), ...further], high: rank === "high" || rank === "very high" };
}
