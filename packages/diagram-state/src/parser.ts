import type { LanguageDiagnostic, TextRange } from "@plantuml-studio/language-core";
import type {
  StateDescription,
  StateDocument,
  StateNode,
  StateNodeKind,
  StateNote,
  StateRegion,
  StateTransition,
} from "./model";

const MAX_SOURCE_LENGTH = 100_000;

/** Stereotypes that decide a declared state's kind. Others are kept as `stereotype` on a plain state. */
const STEREOTYPE_KINDS: Record<string, StateNodeKind> = {
  choice: "choice",
  fork: "fork",
  join: "join",
  end: "end",
  start: "initial",
  history: "history",
  "history*": "deepHistory",
  entrypoint: "entryPoint",
  exitpoint: "exitPoint",
  inputpin: "pin",
  outputpin: "pin",
  expansioninput: "pin",
  expansionoutput: "pin",
  sdlreceive: "other",
};

/** Kinds the editor creates and changes. The rest is parsed and shown but never edited. */
export const EDITABLE_STATE_KINDS: readonly StateNodeKind[] = ["state", "choice", "fork", "join", "end"];

const WORD_CHAR = /^[\p{L}\p{N}_]$/u;
const NAME_CHAR = /^[\p{L}\p{N}_.]$/u;

export const STATE_NAME_PATTERN = /^[\p{L}_][\p{L}\p{N}_]*$/u;
/** `end legend`, `endheader`, `end footer`: the line that closes a legend, header or footer block. */
const END_BLOCK = /^end\s*(legend|header|footer)$/i;

function scanWhile(text: string, from: number, test: (ch: string) => boolean): number {
  let index = from;
  while (index < text.length) {
    const cp = text.codePointAt(index)!;
    const ch = String.fromCodePoint(cp);
    if (!test(ch)) break;
    index += ch.length;
  }
  return index;
}

const skipSpace = (text: string, from: number) => scanWhile(text, from, (ch) => ch === " " || ch === "\t");
export const isWordChar = (ch: string) => WORD_CHAR.test(ch);

interface Endpoint {
  kind: "name" | "initialOrFinal" | "history";
  /** `A`, `A.X` or the owner of `Comp[H]`. */
  name?: string;
  deep?: boolean;
  /** Where the name part of a name token starts and ends. */
  nameFrom: number;
  nameTo: number;
  from: number;
  to: number;
}

function parseEndpoint(text: string, from: number): Endpoint | undefined {
  if (text.startsWith("[*]", from))
    return { kind: "initialOrFinal", nameFrom: from, nameTo: from + 3, from, to: from + 3 };
  if (text.startsWith("[H*]", from))
    return { kind: "history", deep: true, nameFrom: from, nameTo: from, from, to: from + 4 };
  if (text.startsWith("[H]", from)) return { kind: "history", nameFrom: from, nameTo: from, from, to: from + 3 };
  const end = scanWhile(text, from, (ch) => NAME_CHAR.test(ch));
  if (end === from) return undefined;
  const name = text.slice(from, end);
  if (name.startsWith(".") || name.endsWith(".") || name.includes("..")) return undefined;
  if (text.startsWith("[H*]", end))
    return { kind: "history", name, deep: true, nameFrom: from, nameTo: end, from, to: end + 4 };
  if (text.startsWith("[H]", end)) return { kind: "history", name, nameFrom: from, nameTo: end, from, to: end + 3 };
  return { kind: "name", name, nameFrom: from, nameTo: end, from, to: end };
}

/**
 * Finds the end of the arrow that starts at `from`, or -1. A scanner instead of a regular expression: arrows
 * are `-`/`.` runs with optional `[style]` groups and direction words in between, and heads on either side.
 */
export function scanStateArrow(text: string, from: number): number {
  let index = from;
  const first = text[index];
  if (first === "<") {
    index += 1;
    if (text[index] === "|") index += 1;
  } else if (first && "xo*+#".includes(first) && (text[index + 1] === "-" || text[index + 1] === ".")) index += 1;
  if (text[index] !== "-" && text[index] !== ".") return -1;
  const leftHead = first === "<";
  for (;;) {
    const ch = text[index];
    if (ch === "-" || ch === ".") index += 1;
    else if (ch === "[") {
      const close = text.indexOf("]", index);
      if (close < 0) return -1;
      index = close + 1;
    } else if (ch === "|" && text[index + 1] === ">") index += 1;
    else if (ch === ">") {
      index += 1;
      if ((text[index] === "o" || text[index] === "x") && (index + 1 >= text.length || text[index + 1] === " "))
        index += 1;
      return index;
    } else if (ch !== undefined && /^[a-z]$/i.test(ch)) {
      const end = scanWhile(text, index, (c) => /^[a-z]$/i.test(c));
      const next = text[end];
      if (next !== "-" && next !== "." && next !== "[" && next !== ">") break;
      index = end;
    } else break;
  }
  return leftHead ? index : -1;
}

export interface StateArrowInfo {
  direction?: "left" | "right" | "up" | "down";
  color?: string;
  lineStyle?: "dashed" | "dotted" | "bold" | "hidden";
  /** `<--`: only the left end has a head, so the arrow runs from the right endpoint to the left one. */
  reversed: boolean;
}

const DIRECTIONS: Record<string, NonNullable<StateArrowInfo["direction"]>> = {
  up: "up",
  u: "up",
  down: "down",
  d: "down",
  left: "left",
  l: "left",
  right: "right",
  r: "right",
};

/** Splits an arrow token into dash runs, `[…]` groups, direction words and heads. */
export function tokenizeStateArrow(
  arrow: string,
): Array<{ type: "dash" | "bracket" | "word" | "other"; text: string }> {
  const tokens: Array<{ type: "dash" | "bracket" | "word" | "other"; text: string }> = [];
  let index = 0;
  const push = (type: "dash" | "bracket" | "word" | "other", end: number) => {
    tokens.push({ type, text: arrow.slice(index, end) });
    index = end;
  };
  while (index < arrow.length) {
    const ch = arrow[index]!;
    if (ch === "-" || ch === ".")
      push(
        "dash",
        scanWhile(arrow, index, (c) => c === "-" || c === "."),
      );
    else if (ch === "[") push("bracket", Math.max(arrow.indexOf("]", index) + 1, index + 1));
    else if (/^[a-z]$/i.test(ch)) {
      const end = scanWhile(arrow, index, (c) => /^[a-z]$/i.test(c));
      // A letter before the first dash or after the head is a head decoration (`x->`, `->o`), not a word.
      const insideBody = tokens.some((token) => token.type === "dash");
      const nextIsBody = arrow[end] === "-" || arrow[end] === "." || arrow[end] === "[" || arrow[end] === ">";
      push(insideBody && nextIsBody && arrow[index - 1] !== ">" ? "word" : "other", end);
    } else push("other", index + 1);
  }
  return tokens;
}

export function analyzeStateArrow(arrow: string): StateArrowInfo {
  const info: StateArrowInfo = { reversed: arrow.startsWith("<") && !arrow.includes(">") };
  for (const token of tokenizeStateArrow(arrow)) {
    if (token.type === "word") {
      const direction = DIRECTIONS[token.text.toLowerCase()];
      if (direction && !info.direction) info.direction = direction;
    } else if (token.type === "bracket") {
      for (const item of token.text.slice(1, -1).split(",")) {
        const value = item.trim();
        const lower = value.toLowerCase();
        if (value.startsWith("#") && !info.color) info.color = value;
        else if (
          (lower === "dashed" || lower === "dotted" || lower === "bold" || lower === "hidden") &&
          !info.lineStyle
        )
          info.lineStyle = lower;
      }
    }
  }
  if (!info.lineStyle) {
    const body = tokenizeStateArrow(arrow)
      .filter((token) => token.type === "dash")
      .map((token) => token.text)
      .join("");
    if (body.includes(".")) info.lineStyle = "dotted";
  }
  return info;
}

interface Declaration {
  name: string;
  qualifier?: string;
  nameRange: TextRange;
  quoted: boolean;
  label?: string;
  labelRange?: TextRange;
  alias: boolean;
  stereotype?: string;
  stereotypeRange?: TextRange;
  style?: string;
  /** End of the last declaration token, before `{`, `:` or the end of the line. */
  tokensEnd: number;
  open: boolean;
  description?: { text: string; from: number; to: number; colon: number };
}

/** Parses what follows the `state` keyword, with offsets relative to `text`. */
function parseDeclaration(text: string, from: number): Declaration | undefined {
  let index = skipSpace(text, from);
  let name: string;
  let nameFrom: number;
  let nameTo: number;
  let label: string | undefined;
  let labelRange: TextRange | undefined;
  let alias = false;
  let quoted = false;
  const readQuoted = (): { text: string; range: TextRange } | undefined => {
    if (text[index] !== '"') return undefined;
    const close = text.indexOf('"', index + 1);
    if (close < 0) return undefined;
    const value = { text: text.slice(index + 1, close), range: { from: index, to: close + 1 } };
    index = close + 1;
    return value;
  };
  const asKeyword = () => {
    const at = skipSpace(text, index);
    if (text.startsWith("as", at) && (text[at + 2] === " " || text[at + 2] === "\t")) return skipSpace(text, at + 2);
    return undefined;
  };
  if (text[index] === '"') {
    const first = readQuoted();
    if (!first) return undefined;
    const afterAs = asKeyword();
    if (afterAs !== undefined) {
      const end = scanWhile(text, afterAs, (ch) => NAME_CHAR.test(ch));
      if (end === afterAs) return undefined;
      name = text.slice(afterAs, end);
      nameFrom = afterAs;
      nameTo = end;
      index = end;
      label = first.text;
      labelRange = first.range;
      alias = true;
    } else {
      name = first.text;
      nameFrom = first.range.from + 1;
      nameTo = first.range.to - 1;
      quoted = true;
    }
  } else {
    const end = scanWhile(text, index, (ch) => NAME_CHAR.test(ch));
    if (end === index) return undefined;
    name = text.slice(index, end);
    nameFrom = index;
    nameTo = end;
    index = end;
    const afterAs = asKeyword();
    if (afterAs !== undefined) {
      index = afterAs;
      const second = readQuoted();
      if (!second) return undefined;
      label = second.text;
      labelRange = second.range;
      alias = true;
    }
  }
  let qualifier: string | undefined;
  if (!quoted) {
    if (name.startsWith(".") || name.endsWith(".") || name.includes("..")) return undefined;
    const dot = name.lastIndexOf(".");
    if (dot >= 0) {
      qualifier = name.slice(0, dot);
      nameFrom += dot + 1;
      name = name.slice(dot + 1);
    }
  }
  const result: Declaration = {
    name,
    nameRange: { from: nameFrom, to: nameTo },
    quoted,
    alias,
    tokensEnd: Math.max(nameTo + (quoted ? 1 : 0), labelRange?.to ?? 0),
    open: false,
    ...(qualifier ? { qualifier } : {}),
    ...(label !== undefined ? { label } : {}),
    ...(labelRange ? { labelRange } : {}),
  };
  const styles: string[] = [];
  for (;;) {
    index = skipSpace(text, index);
    if (index >= text.length) break;
    if (text.startsWith("<<", index)) {
      const close = text.indexOf(">>", index + 2);
      if (close < 0) return undefined;
      if (!result.stereotypeRange) {
        result.stereotype = text.slice(index + 2, close).trim();
        result.stereotypeRange = { from: index, to: close + 2 };
      }
      index = close + 2;
      result.tokensEnd = index;
    } else if (text[index] === "#") {
      const end = scanWhile(text, index, (ch) => ch !== " " && ch !== "\t");
      styles.push(text.slice(index, end));
      index = end;
      result.tokensEnd = index;
    } else if (text[index] === "{") {
      if (skipSpace(text, index + 1) < text.length) return undefined;
      result.open = true;
      break;
    } else if (text[index] === ":") {
      const textFrom = skipSpace(text, index + 1);
      const value = text.slice(textFrom).trimEnd();
      result.description = { text: value, from: textFrom, to: textFrom + value.length, colon: index };
      break;
    } else return undefined;
  }
  if (styles.length) result.style = styles.join(" ");
  return result;
}

function braceDelta(text: string): number {
  let delta = 0;
  let inQuote = false;
  for (const ch of text) {
    if (ch === '"') inQuote = !inQuote;
    else if (!inQuote && ch === "{") delta += 1;
    else if (!inQuote && ch === "}") delta -= 1;
  }
  return delta;
}

function splitLines(source: string): Array<{ text: string; from: number; to: number }> {
  const lines: Array<{ text: string; from: number; to: number }> = [];
  let offset = 0;
  for (const raw of source.split("\n")) {
    // Ignore the carriage return of CRLF line endings while keeping offsets in the original source.
    const text = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    lines.push({ text, from: offset, to: offset + text.length });
    offset += raw.length + 1;
  }
  return lines;
}

let lastSource: string | undefined;
let lastResult: StateDocument | undefined;

export function parseState(source: string): StateDocument {
  if (source === lastSource && lastResult) return lastResult;
  const result = parseStateUncached(source);
  lastSource = source;
  lastResult = result;
  return result;
}

const PP_OPEN = new Set(["if", "ifdef", "ifndef", "while", "foreach", "procedure", "function", "startsub", "unquoted"]);
const PP_CODE = new Set(["procedure", "function", "startsub", "unquoted"]);
const PP_CLOSE = new Set(["endif", "endwhile", "endfor", "endprocedure", "endfunction", "endsub"]);

interface Scope {
  node: StateNode;
  region: number;
  separators: number;
}

function parseStateUncached(source: string): StateDocument {
  if (source.length > MAX_SOURCE_LENGTH) throw new RangeError("State source exceeds the 100,000 character limit");
  const states: StateNode[] = [];
  const byId = new Map<string, StateNode>();
  const transitions: StateTransition[] = [];
  const notes: StateNote[] = [];
  const regions: StateRegion[] = [];
  const unknown: StateDocument["unknown"] = [];
  const diagnostics: LanguageDiagnostic[] = [];
  const settings: StateDocument["settings"] = {};
  const protectedRanges: TextRange[] = [];
  const scopes: Scope[] = [];
  const duplicateScopes: Array<{ node: StateNode; range: TextRange }> = [];
  const lines = splitLines(source);
  let hasInclude = false;
  let sawStart = false;
  let sawEnd = false;
  const ppStack: Array<{ code: boolean; from: number }> = [];

  const scopeId = () => scopes.at(-1)?.node.id;
  const trimmedRange = (line: { text: string; from: number }): TextRange => {
    const lead = line.text.length - line.text.trimStart().length;
    return { from: line.from + lead, to: line.from + line.text.trimEnd().length };
  };
  const pushUnknown = (first: number, last = first) => {
    const from = trimmedRange(lines[first]!).from;
    const to = trimmedRange(lines[last]!).to;
    unknown.push({ text: source.slice(from, to).replaceAll("\r\n", "\n"), range: { from, to } });
  };

  const newNode = (id: string, range: TextRange, extra: Partial<StateNode> = {}): StateNode => {
    const scope = scopes.at(-1);
    const node: StateNode = {
      id,
      name: id,
      kind: "state",
      composite: false,
      implicit: true,
      descriptions: [],
      sourceRange: range,
      ...(scope ? { parentId: scope.node.id, regionIndex: scope.region } : {}),
      ...extra,
    };
    states.push(node);
    byId.set(id, node);
    return node;
  };

  /** Resolves a name to the state of that name anywhere in the diagram, else a new implicit state here. */
  const resolveName = (name: string, range: TextRange): StateNode => {
    const parts = name.split(".");
    let node: StateNode | undefined;
    for (let index = 0; index < parts.length; index += 1) {
      const part = parts[index]!;
      const last = index === parts.length - 1;
      const existing = byId.get(part);
      if (existing) node = existing;
      else if (node) {
        const created = newNode(part, range);
        created.parentId = node.id;
        delete created.regionIndex;
        node = created;
      } else node = newNode(part, range);
      if (!last && !node.composite) node.composite = true;
    }
    return node!;
  };

  const syntheticNode = (id: string, kind: StateNodeKind, label: string, range: TextRange, parentId?: string) => {
    const existing = byId.get(id);
    if (existing) return existing;
    const node = newNode(id, range, { kind, name: label, synthetic: true });
    if (parentId !== undefined) {
      node.parentId = parentId;
      delete node.regionIndex;
    }
    return node;
  };

  const resolveEndpoint = (endpoint: Endpoint, side: "from" | "to", range: TextRange): StateNode => {
    if (endpoint.kind === "name") return resolveName(endpoint.name!, range);
    if (endpoint.kind === "history") {
      const owner = endpoint.name ? resolveName(endpoint.name, range) : scopes.at(-1)?.node;
      if (owner) owner.composite = true;
      const suffix = endpoint.deep ? "deepHistory" : "history";
      return syntheticNode(
        `${owner?.id ?? "top"}:${suffix}`,
        endpoint.deep ? "deepHistory" : "history",
        endpoint.deep ? "[H*]" : "[H]",
        range,
        owner?.id,
      );
    }
    const scope = scopes.at(-1);
    const region = scope && scope.separators > 0 && scope.region > 0 ? `${scope.region}:` : "";
    const which = side === "from" ? "start" : "end";
    const node = syntheticNode(
      `${scope?.node.id ?? "top"}:${region}${which}`,
      side === "from" ? "initial" : "final",
      "[*]",
      range,
      scope?.node.id,
    );
    if (scope) node.regionIndex = scope.region;
    return node;
  };

  const addDescription = (node: StateNode, description: StateDescription) => node.descriptions.push(description);

  const declare = (index: number, decl: Declaration) => {
    const line = lines[index]!;
    const range = trimmedRange(line);
    const abs = (offset: number) => line.from + offset;
    const kindFromStereotype = decl.stereotype ? STEREOTYPE_KINDS[decl.stereotype.toLowerCase()] : undefined;
    const kind: StateNodeKind = kindFromStereotype ?? "state";
    const id = decl.name;
    const nameRange = { from: abs(decl.nameRange.from), to: abs(decl.nameRange.to) };
    const labelRange = decl.labelRange ? { from: abs(decl.labelRange.from), to: abs(decl.labelRange.to) } : undefined;
    const stereotypeRange = decl.stereotypeRange
      ? { from: abs(decl.stereotypeRange.from), to: abs(decl.stereotypeRange.to) }
      : undefined;
    let node = byId.get(id);
    const scope = scopes.at(-1);
    const parent = decl.qualifier ? resolveName(decl.qualifier, range) : scope?.node;
    if (decl.qualifier && parent) parent.composite = true;
    if (node && !node.implicit) {
      // The engine merges a second declaration of the same name; keep the first and say so.
      const sameScope = node.parentId === parent?.id;
      if (decl.alias && (node.alias !== decl.name || node.label !== decl.label)) {
        diagnostics.push({
          severity: "error",
          message: `Duplicate alias: ${decl.name}`,
          range,
          code: "duplicate-alias",
        });
      } else if (!sameScope) duplicateScopes.push({ node, range });
      (node.duplicates ??= []).push(range);
    } else {
      if (!node) node = newNode(id, range);
      node.implicit = false;
      node.kind = kind;
      node.name = decl.name;
      if (parent) {
        node.parentId = parent.id;
        if (decl.qualifier) delete node.regionIndex;
        else node.regionIndex = scope!.region;
      } else {
        delete node.parentId;
        delete node.regionIndex;
      }
      if (decl.alias) node.alias = decl.name;
      if (decl.label !== undefined) node.label = decl.label;
      if (decl.quoted) node.quoted = true;
      if (decl.qualifier) node.qualifier = decl.qualifier;
      if (decl.stereotype) node.stereotype = decl.stereotype;
      if (decl.style) node.style = decl.style;
      node.declarationRange = range;
      node.nameRange = nameRange;
      if (labelRange) node.labelRange = labelRange;
      if (stereotypeRange) node.stereotypeRange = stereotypeRange;
      node.sourceRange = range;
    }
    if (decl.description) {
      addDescription(node, {
        text: decl.description.text,
        range: { from: abs(decl.description.from), to: abs(decl.description.to) },
        removeRange: { from: abs(decl.tokensEnd), to: abs(decl.description.to) },
        inline: true,
      });
    }
    if (decl.open) {
      node.composite = true;
      node.openRange = range;
      scopes.push({ node, region: 0, separators: 0 });
    }
  };

  const parseNote = (index: number): number | undefined => {
    const line = lines[index]!;
    const text = line.text.trim();
    const attached = text.match(/^note\s+(left|right|top|bottom)\s+of\s+([^\s#:]+)(?:\s+(#\w+))?\s*(?::\s*(.*))?$/i);
    const colon = (() => {
      let inQuote = false;
      for (let i = 0; i < text.length; i += 1) {
        if (text[i] === '"') inQuote = !inQuote;
        else if (text[i] === ":" && !inQuote) return i;
      }
      return -1;
    })();
    const singleLine = colon >= 0 || /^note\s+"[^"]*"\s+as\s+\S+/i.test(text);
    let end = index;
    let body = attached?.[4]?.trim() ?? "";
    if (!singleLine) {
      const collected: string[] = [];
      end = index + 1;
      while (end < lines.length && !/^end\s*note$/i.test(lines[end]!.text.trim())) collected.push(lines[end++]!.text);
      if (end >= lines.length) {
        diagnostics.push({
          severity: "error",
          message: "Note is missing end note",
          range: trimmedRange(line),
          code: "unterminated-note",
        });
        end = index;
      } else
        body = collected
          .map((item) => item.trim())
          .join("\n")
          .trim();
    }
    if (!attached) {
      pushUnknown(index, end);
      return end;
    }
    const range = { from: trimmedRange(line).from, to: trimmedRange(lines[end]!).to };
    const target = resolveName(attached[2]!, range);
    notes.push({
      id: `note-${notes.length}`,
      text: body,
      placement: attached[1]!.toLowerCase() as StateNote["placement"],
      targetId: target.id,
      block: !singleLine,
      ...(attached[3] ? { color: attached[3] } : {}),
      sourceRange: range,
    });
    return end;
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    const text = line.text.trim();
    const lead = line.text.length - line.text.trimStart().length;
    const range = trimmedRange(line);
    if (!text) continue;
    if (/^@startuml\b/i.test(text)) {
      sawStart = true;
      continue;
    }
    if (/^@enduml\b/i.test(text)) {
      sawEnd = true;
      continue;
    }
    if (text.startsWith("'")) continue;

    if (text.startsWith("!")) {
      const directive = /^!\s*([a-z_]+)/i.exec(text)?.[1]?.toLowerCase() ?? "";
      if (/^include|^import/.test(directive)) hasInclude = true;
      if (PP_OPEN.has(directive)) {
        const code = PP_CODE.has(directive);
        ppStack.push({ code, from: range.from });
      } else if (PP_CLOSE.has(directive)) {
        const open = ppStack.pop();
        if (open && ppStack.length === 0) protectedRanges.push({ from: open.from, to: range.to });
      }
      pushUnknown(index);
      continue;
    }
    if (ppStack.some((item) => item.code)) {
      pushUnknown(index);
      continue;
    }

    if (/^<style\b/i.test(text)) {
      let end = index;
      while (end < lines.length - 1 && !/<\/style>/i.test(lines[end]!.text)) end += 1;
      pushUnknown(index, end);
      index = end;
      continue;
    }
    if (/^skinparam\b/i.test(text) || /^json\b/i.test(text)) {
      let end = index;
      if (text.includes("{")) {
        let depth = braceDelta(text);
        while (depth > 0 && end < lines.length - 1) depth += braceDelta(lines[++end]!.text);
      }
      pushUnknown(index, end);
      index = end;
      continue;
    }
    if (/^left\s+to\s+right\s+direction$/i.test(text) || /^top\s+to\s+bottom\s+direction$/i.test(text)) {
      settings.direction = /^left/i.test(text) ? "left-to-right" : "top-to-bottom";
      settings.directionRange = range;
      continue;
    }
    if (/^hide\s+empty\s+description$/i.test(text)) {
      settings.hideEmptyDescription = true;
      settings.hideEmptyDescriptionRange = range;
      continue;
    }
    const titleMatch = /^title\b\s*(.*)$/i.exec(text);
    if (titleMatch) {
      const inline = titleMatch[1]!.trim();
      let end = index;
      let value = inline;
      if (!inline) {
        let close = index + 1;
        while (close < lines.length && !/^end\s*title$/i.test(lines[close]!.text.trim())) close += 1;
        if (close < lines.length) {
          end = close;
          value = lines
            .slice(index + 1, close)
            .map((item) => item.text.trim())
            .join("\n");
        }
      }
      settings.title = value;
      settings.titleRange = { from: range.from, to: trimmedRange(lines[end]!).to };
      index = end;
      continue;
    }
    const blockMatch = /^(legend|header|footer)\b\s*(.*)$/i.exec(text);
    if (blockMatch && (blockMatch[1]!.toLowerCase() === "legend" || /^(?:left|right|center)?$/i.test(blockMatch[2]!))) {
      const word = blockMatch[1]!.toLowerCase();
      let close = index + 1;
      const closes = (line: string) => END_BLOCK.exec(line.trim())?.[1]?.toLowerCase() === word;
      while (close < lines.length && !closes(lines[close]!.text)) close += 1;
      if (close < lines.length) {
        pushUnknown(index, close);
        index = close;
        continue;
      }
    }
    if (/^(?:r|h)?note\b/i.test(text)) {
      index = parseNote(index)!;
      continue;
    }
    if (text === "}") {
      const scope = scopes.pop();
      if (!scope)
        diagnostics.push({
          severity: "error",
          message: "Unexpected closing brace",
          range,
          code: "unexpected-state-end",
        });
      else {
        scope.node.closeRange = range;
        scope.node.sourceRange = { from: scope.node.sourceRange.from, to: range.to };
      }
      continue;
    }
    if ((text === "--" || text === "||") && scopes.length) {
      const scope = scopes.at(-1)!;
      scope.separators += 1;
      scope.region = scope.separators;
      regions.push({ parentId: scope.node.id, index: scope.separators, separator: text, range });
      continue;
    }
    if (/^state\s/i.test(text)) {
      const decl = parseDeclaration(line.text, lead + 5);
      if (decl) {
        declare(index, decl);
        continue;
      }
    }
    if (parseStatement(index, lead)) continue;
    if (text.endsWith("{")) {
      let end = index;
      let depth = braceDelta(text);
      while (depth > 0 && end < lines.length - 1) depth += braceDelta(lines[++end]!.text);
      pushUnknown(index, end);
      index = end;
      continue;
    }
    pushUnknown(index);
  }

  /** `A --> B : label`, `A : description`. */
  function parseStatement(index: number, lead: number): boolean {
    const line = lines[index]!;
    const text = line.text;
    const left = parseEndpoint(text, lead);
    if (!left) return false;
    const at = skipSpace(text, left.to);
    const range = trimmedRange(line);
    const abs = (offset: number) => line.from + offset;
    if (text[at] === ":") {
      if (left.kind !== "name") return false;
      const node = resolveName(left.name!, range);
      const textFrom = skipSpace(text, at + 1);
      const value = text.slice(textFrom).trimEnd();
      addDescription(node, {
        text: value,
        range: { from: abs(textFrom), to: abs(textFrom + value.length) },
        removeRange: range,
        inline: false,
      });
      return true;
    }
    const arrowEnd = scanStateArrow(text, at);
    if (arrowEnd < 0) return false;
    const rightFrom = skipSpace(text, arrowEnd);
    const right = parseEndpoint(text, rightFrom);
    if (!right) return false;
    const after = skipSpace(text, right.to);
    let label: string | undefined;
    let labelRange: TextRange | undefined;
    if (after < text.trimEnd().length) {
      if (text[after] !== ":") return false;
      const labelFrom = skipSpace(text, after + 1);
      const value = text.slice(labelFrom).trimEnd();
      if (value) {
        label = value;
        labelRange = { from: abs(labelFrom), to: abs(labelFrom + value.length) };
      }
    }
    const arrow = text.slice(at, arrowEnd);
    const info = analyzeStateArrow(arrow);
    const [first, second] = info.reversed ? [right, left] : [left, right];
    if (first.kind === "initialOrFinal" && second.kind === "initialOrFinal")
      diagnostics.push({
        severity: "error",
        message: "[*] cannot be on both sides of a transition",
        range,
        code: "initial-and-final",
      });
    const from = resolveEndpoint(first, "from", range);
    const to = resolveEndpoint(second, "to", range);
    transitions.push({
      id: `transition-${transitions.length}`,
      from: from.id,
      to: to.id,
      fromRange: { from: abs(first.from), to: abs(first.to) },
      toRange: { from: abs(second.from), to: abs(second.to) },
      arrow,
      arrowRange: { from: abs(at), to: abs(arrowEnd) },
      ...(info.direction ? { direction: info.direction } : {}),
      ...(info.color ? { color: info.color } : {}),
      ...(info.lineStyle ? { lineStyle: info.lineStyle } : {}),
      ...(label ? { label } : {}),
      ...(labelRange ? { labelRange } : {}),
      ...(scopeId() ? { scopeId: scopeId()! } : {}),
      index: transitions.length,
      sourceRange: range,
    });
    return true;
  }

  for (const scope of scopes)
    diagnostics.push({
      severity: "error",
      message: `State ${scope.node.name} is missing }`,
      range: scope.node.openRange ?? scope.node.sourceRange,
      code: "unterminated-state",
    });
  for (const open of ppStack.slice(0, 1)) protectedRanges.push({ from: open.from, to: source.length });
  for (const { node, range } of duplicateScopes)
    diagnostics.push({
      severity: "warning",
      message: `State ${node.name} is declared more than once; the engine merges them`,
      range,
      code: "duplicate-declaration",
    });
  if (source.trim() && !sawStart)
    diagnostics.push({
      severity: "error",
      message: "Missing @startuml",
      range: { from: 0, to: 0 },
      code: "missing-startuml",
    });
  if (source.trim() && !sawEnd)
    diagnostics.push({
      severity: "error",
      message: "Missing @enduml",
      range: { from: source.length, to: source.length },
      code: "missing-enduml",
    });

  const regionParents = new Set(regions.map((region) => region.parentId));
  for (const node of states)
    if (node.parentId === undefined || !regionParents.has(node.parentId)) delete node.regionIndex;
  for (const node of states)
    if (node.kind === "fork" && !transitions.some((item) => item.from === node.id))
      diagnostics.push({
        severity: "warning",
        message: `Fork ${node.name} has no outgoing transition`,
        range: node.sourceRange,
        code: "fork-without-outgoing",
      });

  return { states, transitions, notes, regions, settings, unknown, protectedRanges, hasInclude, diagnostics };
}

export function findStateObjectAt(document: StateDocument, position: number) {
  return [...document.states, ...document.transitions, ...document.notes].find(
    (item) => position >= item.sourceRange.from && position <= item.sourceRange.to,
  );
}
