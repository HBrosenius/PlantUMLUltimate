/*
 * The `@{ … }` metadata of a Mermaid kanban card. Mermaid reads it as YAML: between braces when it is written on one
 * line, as a block of `key: value` lines when it runs over several. Only that much YAML is read here.
 */

/** A metadata block is not looked for further than this. */
const MAX_LINES = 100;
const MAX_CHARS = 4000;

/** Where `@{` starts the metadata: the first one that does not sit inside the node's brackets. */
export function metadataStart(statement: string): number {
  let at = statement.indexOf("@{");
  // A few are enough: card text rarely holds any.
  for (let tries = 0; at >= 0 && tries < 8; tries++, at = statement.indexOf("@{", at + 2)) {
    const head = statement.slice(0, at).replace(/"[^"]*"/g, "");
    let depth = 0;
    for (const mark of head) {
      if (mark === "(" || mark === "[" || mark === "{") depth++;
      else if (mark === ")" || mark === "]" || mark === "}") depth--;
    }
    // A cloud is written `)text(`, so only brackets that are still open count.
    if (depth <= 0) return at;
  }
  return -1;
}

export interface MetadataBlock {
  /** What stands between `@{` and `}`. A line break inside double quotes is `<br/>`, as in Mermaid. */
  body: string;
  /** What follows the `}` on its line. */
  tail: string;
  /** How many further lines belong to the block. */
  lines: number;
}

/** The block that starts with `first` (the text after `@{`) and may go on over `next` lines; undefined if unclosed. */
export function readBlock(first: string, next: (offset: number) => string | undefined): MetadataBlock | undefined {
  let body = "";
  let quoted = false;
  let chunk: string = first;
  for (let lines = 0; lines <= MAX_LINES;) {
    for (let at = 0; at < chunk.length; at++) {
      const mark = chunk[at]!;
      if (mark === '"') quoted = !quoted;
      else if (mark === "}" && !quoted)
        return { body: body + chunk.slice(0, at), tail: chunk.slice(at + 1).trim(), lines };
    }
    body += chunk + (quoted ? "<br/>" : "\n");
    const following = next(++lines);
    if (following === undefined || body.length + following.length > MAX_CHARS) return undefined;
    chunk = following;
  }
  return undefined;
}

/** A YAML scalar: quoted, or plain with a ` #` comment taken off. `null` and `~` are no value. */
export function scalar(raw: string): string | undefined {
  const text = raw.trim();
  const quote = text[0];
  if (quote === "'" || quote === '"') {
    let value = "";
    for (let at = 1; at < text.length; at++) {
      const mark = text[at]!;
      if (quote === "'" && mark === "'" && text[at + 1] === "'") value += text[++at];
      else if (mark === quote) return value;
      else if (quote === '"' && mark === "\\" && at + 1 < text.length) {
        const escaped = text[++at]!;
        value += escaped === "n" || escaped === "t" ? " " : escaped;
      } else value += mark;
    }
    // Not closed: kept as written rather than lost.
    return text;
  }
  const comment = text.search(/(?:^|[ \t])#/);
  const plain = (comment < 0 ? text : text.slice(0, comment)).trim();
  return plain === "" || plain === "~" || plain === "null" ? undefined : plain;
}

/** Splits `a: 'x, y', b: z` at the commas that are not inside quotes. */
function flowParts(body: string): string[] {
  const parts: string[] = [];
  let quote = "";
  let from = 0;
  for (let at = 0; at < body.length; at++) {
    const mark = body[at]!;
    if (quote) {
      if (mark === "\\" && quote === '"') at++;
      else if (mark === quote) quote = "";
    } else if ((mark === "'" || mark === '"') && /(?:^|[:,])[ \t]*$/.test(body.slice(Math.max(0, at - 40), at)))
      quote = mark;
    else if (mark === ",") {
      parts.push(body.slice(from, at));
      from = at + 1;
    }
  }
  parts.push(body.slice(from));
  return parts;
}

export interface Metadata {
  /** By key; a key without a value is left out. */
  values: Map<string, string>;
  /** Parts that are not `key: value`. */
  unread: string[];
}

export function readMetadata(body: string): Metadata {
  const values = new Map<string, string>();
  const unread: string[] = [];
  const block = body.includes("\n");
  for (let part of block ? body.split("\n") : flowParts(body)) {
    part = part.trim();
    // A comma after a line of the block form is a slip that would lose the card's person.
    if (block && part.endsWith(",")) part = part.slice(0, -1);
    if (part === "" || part.startsWith("#")) continue;
    const colon = part.indexOf(":");
    const key = colon > 0 ? scalar(part.slice(0, colon)) : undefined;
    if (!key) {
      unread.push(part);
      continue;
    }
    const value = scalar(part.slice(colon + 1));
    if (value !== undefined) values.set(key, value);
  }
  return { values, unread };
}
