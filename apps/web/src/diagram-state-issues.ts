import { parseState, scanStateArrow, type StateDocument } from "@plantuml-studio/diagram-state";
import { opensNoteBlock } from "./block-repair-safety";

/**
 * Quote, brace and statement checks for state diagrams, used by `diagram-quote-issues.ts`, `diagram-brace-issues.ts`
 * and `diagram-statement-issues.ts`. The parser already reports an unclosed or unexpected `}`, a duplicate alias and a
 * missing note end (`state-language.ts`), so those are not repeated. Only text the parser cannot use is checked, and
 * only declarations are read for quotes: transition labels, descriptions and note bodies may contain quotes.
 */

export interface StateIssue {
  from: number;
  to: number;
  message: string;
  replacement?: string;
  label?: string;
}

interface StateLine {
  /** Offset of the line in the source. */
  from: number;
  /** The line without its line ending. */
  raw: string;
  text: string;
  /** The line with the text of quoted strings blanked out and without a trailing `'` comment. Same offsets as `raw`. */
  code: string;
  indent: number;
}

/** The block openers that have no text of their own on the line, with the line that closes each. */
const BLOCK_CLOSERS: Record<string, RegExp | undefined> = {
  legend: /^end\s*legend\b/i,
  title: /^end\s*title\b/i,
  header: /^end\s*header\b/i,
  footer: /^end\s*footer\b/i,
  caption: /^end\s*caption\b/i,
};
const BLOCK_PLACEMENTS = new Set(["left", "right", "center", "top", "bottom"]);

/** Where a `'` comment starts: at the line start or after whitespace. */
function commentStart(text: string): number {
  for (let index = 0; index < text.length; index++)
    if (text[index] === "'" && (index === 0 || /\s/.test(text[index - 1]!))) return index;
  return -1;
}

/**
 * The offset in a declaration value where a trailing `as Name` begins (before the whitespace that leads it), when it
 * has exactly one `as` word and that word is followed by the name and any `<<stereotype>>`, `#colour` or `{`.
 */
function asBoundary(value: string): number | undefined {
  let end = value.length;
  for (;;) {
    const trimmed = value.slice(0, end).trimEnd();
    const word = trimmed.slice(Math.max(trimmed.lastIndexOf(" "), trimmed.lastIndexOf("\t")) + 1);
    let next: number;
    if (trimmed.endsWith("{")) next = trimmed.length - 1;
    else if (trimmed.endsWith(">>") && trimmed.lastIndexOf("<<") >= 0) next = trimmed.lastIndexOf("<<");
    else if (word.startsWith("#")) next = trimmed.length - word.length;
    else break;
    end = next;
  }
  const core = value.slice(0, end).trimEnd();
  const words = core.split(/\s+/);
  if (words.filter((word) => word.toLowerCase() === "as").length !== 1) return undefined;
  const name = words.at(-1)!;
  if (words.at(-2)?.toLowerCase() !== "as" || !ENDPOINT_WORD.test(name)) return undefined;
  let at = core.length - name.length;
  while (at > 0 && /\s/.test(core[at - 1]!)) at--;
  at -= 2;
  while (at > 0 && /\s/.test(core[at - 1]!)) at--;
  return at;
}

const ENDPOINT_WORD = /^[\p{L}_][\p{L}\p{N}_.]*$/u;

function readLine(raw: string, from: number): StateLine {
  let code = "";
  let quoted = false;
  for (let index = 0; index < raw.length; index++) {
    const char = raw[index]!;
    if (quoted && char === "\\" && index + 1 < raw.length) {
      code += "xx";
      index++;
      continue;
    }
    if (char === '"') {
      quoted = !quoted;
      code += '"';
      continue;
    }
    if (!quoted && char === "'" && (index === 0 || /\s/.test(raw[index - 1]!))) break;
    code += quoted ? "x" : char;
  }
  return { from, raw, text: raw.trim(), code, indent: raw.length - raw.trimStart().length };
}

/**
 * The statement lines of a state diagram: not comments, notes, titles, legends, styles, skinparam blocks or
 * lines inside an `!if` or procedure.
 */
function scanStateLines(source: string, document: StateDocument): StateLine[] {
  const lines: StateLine[] = [];
  const protectedAt = (offset: number) => document.protectedRanges.some((r) => offset >= r.from && offset < r.to);
  let offset = 0;
  let comment = false;
  let style = false;
  let freeText: RegExp | undefined;
  let skinparam = 0;
  for (const raw of source.split("\n")) {
    const from = offset;
    offset += raw.length + 1;
    const line = raw.replace(/\r$/, "");
    const text = line.trim();
    if (comment) {
      if (text.includes("'/")) comment = false;
      continue;
    }
    if (text.startsWith("/'")) {
      comment = !text.includes("'/", 2);
      continue;
    }
    if (!text || text.startsWith("'")) continue;
    if (style) {
      if (/<\/style>/i.test(text)) style = false;
      continue;
    }
    if (/^<style>/i.test(text)) {
      style = !/<\/style>/i.test(text);
      continue;
    }
    if (freeText) {
      if (freeText.test(text)) freeText = undefined;
      continue;
    }
    if (text.startsWith("!") || /^@(?:start|end)uml\b/i.test(text) || protectedAt(from + line.indexOf(text))) continue;
    if (skinparam) {
      skinparam = Math.max(0, skinparam + (text.match(/\{/g)?.length ?? 0) - (text.match(/\}/g)?.length ?? 0));
      continue;
    }
    if (/^skinparam\b/i.test(text)) {
      skinparam = Math.max(0, (text.match(/\{/g)?.length ?? 0) - (text.match(/\}/g)?.length ?? 0));
      continue;
    }
    if (opensNoteBlock(text)) {
      freeText = /^end\s*note\b/i;
      continue;
    }
    const words = text.toLowerCase().split(/\s+/);
    const closer = BLOCK_CLOSERS[words[0]!];
    if (closer && words.slice(1).every((word) => BLOCK_PLACEMENTS.has(word))) {
      freeText = closer;
      continue;
    }
    lines.push(readLine(line, from));
  }
  return lines;
}

// -- Quotes -----------------------------------------------------------------------------------------------

/** The offsets of the unescaped quotes in the identity part of a declaration, which ends at a ` : ` description. */
function declarationQuotes(value: string): number[] {
  const positions: number[] = [];
  for (let index = 0; index < value.length; index++) {
    const char = value[index]!;
    const open = positions.length % 2 === 1;
    if (!open && char === "'" && /\s/.test(value[index - 1] ?? "")) break;
    if (!open && char === ":" && /\s/.test(value[index - 1] ?? "") && /\s/.test(value[index + 1] ?? "")) break;
    if (char !== '"') continue;
    let slashes = 0;
    for (let previous = index - 1; previous >= 0 && value[previous] === "\\"; previous--) slashes++;
    if (slashes % 2 === 0) positions.push(index);
  }
  return positions;
}

/** A `state` declaration whose quoted name or label is never closed. A repair is offered only for the clear cases. */
export function stateQuoteIssues(source: string): StateIssue[] {
  const issues: StateIssue[] = [];
  for (const line of scanStateLines(source, parseState(source))) {
    const declaration = /^(\s*state\s+)(.*)$/i.exec(line.raw);
    if (!declaration) continue;
    const prefix = declaration[1]!;
    const value = declaration[2]!;
    const positions = declarationQuotes(value);
    if (positions.length % 2 === 0) continue;
    let replacement: string | undefined;
    let label: string | undefined;
    const at = positions[0]!;
    if (positions.length === 1 && at === 0) {
      // `state "Long name as L` has its closing quote missing before `as`; without `as` it belongs at the end.
      const end = asBoundary(value);
      if (end !== undefined) {
        replacement = `${value.slice(0, end)}"${value.slice(end)}`;
      } else if (!value.split(/\s+/).some((word) => word.toLowerCase() === "as") && !/[{}<:]|\s#\w+/.test(value)) {
        const trimmed = value.trimEnd();
        replacement = `${trimmed}"${value.slice(trimmed.length)}`;
      }
      if (replacement) label = "Add missing closing quote";
    }
    issues.push({
      from: line.from + prefix.length,
      to: line.from + line.raw.trimEnd().length,
      message: "Quoted state name has an unmatched quote",
      ...(replacement ? { replacement, label: label! } : {}),
    });
  }
  return issues;
}

// -- Braces -----------------------------------------------------------------------------------------------

interface StateBraceIssue {
  from: number;
  to: number;
  replacement: string;
  label: string;
  message: string;
}

/** A line that declares a state and can open a composite: no description, so a `{` is part of the declaration. */
const opensBlock = (line: StateLine) => /^\s*state\s+\S/i.test(line.code) && !/\s:\s/.test(line.code);

/**
 * Composite states open with `{` at the end of the declaration. This finds a doubled `{{`, a second `{` on the
 * next line, and a block that is indented and closed but never opened. An unclosed or unexpected `}` is reported by the
 * parser.
 */
export function stateBraceIssues(source: string): StateBraceIssue[] {
  const lines = scanStateLines(source, parseState(source));
  const issues: StateBraceIssue[] = [];
  for (const [index, line] of lines.entries()) {
    if (!opensBlock(line)) continue;
    const next = lines[index + 1];
    const doubled = trailingBraces(line.code);
    if (doubled) {
      const from = line.from + doubled.index;
      issues.push({
        from,
        to: from + doubled.length,
        replacement: "{",
        label: "Remove duplicated opening brace",
        message: "Composite state has duplicated opening braces",
      });
    } else if (line.code.trimEnd().endsWith("{")) {
      if (next && next.code.trim() === "{")
        issues.push({
          from: next.from,
          to: next.from + next.raw.length + 1,
          replacement: "",
          label: "Remove duplicated opening brace",
          message: "Composite state has duplicated opening braces",
        });
    } else if (next && next.indent > line.indent && next.code.trim() !== "{") {
      const closing = lines.slice(index + 1).find((item) => item.indent <= line.indent);
      if (closing && closing.indent === line.indent && /^\s*}\s*$/.test(closing.code)) {
        const end = closing.from + closing.raw.length;
        const insertion = line.code.trimEnd().length;
        const original = source.slice(line.from, end);
        issues.push({
          from: line.from,
          to: end,
          replacement: `${original.slice(0, insertion)} {${original.slice(insertion)}`,
          label: "Add missing opening brace",
          message: "Indented composite state is missing its opening brace",
        });
      }
    }
  }
  return issues;
}

/**
 * Two or more `{` at the end of a line (before trailing whitespace): where the run starts and how long it is.
 * A scan from the end instead of an unanchored regex, so a long run of braces stays linear.
 */
function trailingBraces(code: string): { index: number; length: number } | undefined {
  const end = code.trimEnd().length;
  let start = end;
  while (start > 0 && code[start - 1] === "{") start -= 1;
  return end - start >= 2 ? { index: start, length: end - start } : undefined;
}

// -- Statements -------------------------------------------------------------------------------------------

const ENDPOINT = /^(?:\[\*\]|[\p{L}_][\p{L}\p{N}_.]*)$/u;

/**
 * Lines the parser could not place that were clearly meant as a declaration or a transition: a bare `state`, an
 * arrow with one end missing, and two declared states with no arrow between them. Everything else it cannot place
 * (`scale`, `hide`, `mainframe`, other directives) is left alone, since the engine may know it.
 */
export function stateStatementIssues(source: string): StateIssue[] {
  const document = parseState(source);
  const issues: StateIssue[] = [];
  const declared = new Set(document.states.filter((item) => !item.implicit && !item.synthetic).map((item) => item.id));
  for (const item of document.unknown) {
    const text = item.text;
    if (text.includes("\n") || document.protectedRanges.some((r) => item.range.from >= r.from && item.range.to <= r.to))
      continue;
    const comment = commentStart(text);
    const statement = (comment < 0 ? text : text.slice(0, comment)).trimEnd();
    const colon = statement.search(/\s:(?:\s|$)/);
    const head = (colon < 0 ? statement : statement.slice(0, colon)).trim();
    const tail = colon < 0 ? "" : statement.slice(colon);
    const add = (message: string, replacement?: string) =>
      issues.push({
        from: item.range.from,
        to: item.range.from + statement.length,
        message,
        ...(replacement === undefined ? {} : { replacement, label: "Add arrow" }),
      });
    if (/^state$/i.test(head)) {
      add("Incomplete declaration; specify a name");
      continue;
    }
    const parts = head.split(/\s+/);
    if (parts.length !== 2) continue;
    const [left, right] = parts as [string, string];
    const isArrow = (token: string) => scanStateArrow(token, 0) === token.length;
    if ((ENDPOINT.test(left) && isArrow(right)) || (isArrow(left) && ENDPOINT.test(right)))
      add("Incomplete transition; specify both endpoints");
    else if (ENDPOINT.test(left) && ENDPOINT.test(right) && declared.has(left) && declared.has(right))
      add("Missing transition arrow between declared states", `${left} --> ${right}${tail}`);
  }
  return issues;
}
