import type { LineMap } from "./includes";

/**
 * The bundled engine overflows its stack on a long one-line WBS or MindMap node (from about 750 characters in
 * Chromium's worker), and a Kanban board is given to it as a WBS. Its `:...;` form takes long lines, so such a node is
 * given to the engine as `**:text` with `%newline();` under it, which draws the same picture: that closing line adds no
 * text. A one-line `**:text;` is not an option, the engine rejects it. The `\n` of the text become real lines, because
 * the `:...;` form prints them. The long closing line of an authored MindMap `:...;` text overflows too.
 */
export const LONG_NODE_LINE = 300;

// Indent, markers, what may stand between them and the text, and the text. WBS needs a space before the text.
const WBS_NODE = /^([ \t]*)([*+-]+)((?:[_<>]|\[#\w+\]|\([\p{L}\p{N}_]+\))*)[ \t]+(?![ \t])(.*)$/u;
// MindMap has no `:...;` form for `+` and `-`, so those lines stay.
const MINDMAP_NODE = /^([ \t]*)([*#]+)((?:\[#\w+\])?_?)(?![*#+_:-]|\[#\w+\])[ \t]*(?![ \t])(.*)$/;
/** In a MindMap with indented one-marker lines the indent is the depth, which the `:...;` form does not keep. */
const MINDMAP_INDENTED = /^[ \t]+[*#](?![*#])/;
// Not `;;`, not a comment: those read differently once another line closes the text.
const CLOSING = /^(?![ \t]*')(.*[^;\s]);((?:<<[^<>]*>>)?)$/;

// A `:...;` text that is still open, and the blocks whose lines may start like a node, with what closes each.
const OPEN_TEXT: Readonly<Record<string, RegExp>> = {
  wbs: /^[*+-]+(?:[_<>]|\[#\w+\]|\([\p{L}\p{N}_]+\))*:/u,
  mindmap: /^[*#]+(?:\[#\w+\])?_?:/,
};
const TEXT_END = /;[ \t]*(?:<<[^<>]*>>[ \t]*)*(?:#\w+)?$/;
const BLOCKS: ReadonlyArray<readonly [start: RegExp, end: RegExp]> = [
  [/^\/'(?!.*'\/)/, /'\//],
  [/^<style>(?!.*<\/style>)/i, /<\/style>/i],
  [
    /^(?:(?:left|right|center)[ \t]+)?(?:title|caption|header|footer)$/i,
    /^end[ \t]*(?:title|caption|header|footer)\b/i,
  ],
  [/^legend(?:[ \t]+(?:top|bottom|left|right|center))*$/i, /^end[ \t]*legend\b/i],
];

/** The text as the lines of a `:...;` text: one for each `\n` (or `\l`, `\r`), with `\\` written as the one `\`. */
function textLines(text: string): string[] {
  const lines = [""];
  for (const [token] of text.matchAll(/\[\[.*?\]\]|\\\\|\\[nlr]|[^\\[]+|./g)) {
    if (/^\\[nlr]$/.test(token)) lines.push("");
    else lines[lines.length - 1] += token === "\\\\" ? "\\" : token;
  }
  // A line that would be read as a comment, a directive or an embedded diagram stays on the line before it, and one
  // that would close the `:...;` text early stays on the line after it.
  return lines.reduce<string[]>((joined, line) => {
    const last = joined.length - 1;
    if (last >= 0 && (/^\s*(?:'|!|\/'|\{\{)/.test(line) || (last > 0 && TEXT_END.test(joined[last]!))))
      joined[last] += `%newline()${line}`;
    else joined.push(line);
    return joined;
  }, []);
}

/** The lines for one long node line, or undefined when the line stays as it is. */
function blockForm(line: string, kind: string, rootIndent: number): string[] | undefined {
  const match = (kind === "wbs" ? WBS_NODE : MINDMAP_NODE).exec(line);
  if (!match) return undefined;
  const [, indent = "", markers = "", modifiers = "", rest = ""] = match;
  let text = rest.trimEnd();
  // `"text" as alias` is a form of its own.
  if (/^".*"[ \t]+as[ \t]+\S+$/.test(text)) return undefined;
  let stereotypes = "";
  if (text.endsWith(">>") && text.includes("<<")) {
    stereotypes = text.slice(text.indexOf("<<"));
    // The engine takes everything from the first `<<`; anything but stereotypes there is left to it.
    if (!/^(?:<<[^<>]*>>[ \t]*)+$/.test(stereotypes)) return undefined;
    text = text.slice(0, -stereotypes.length).trimEnd();
  }
  // A WBS counts the indent of a one-line node as depth (from the root's indent), but not that of a `:...;` node.
  let prefix = indent + markers;
  if (kind === "wbs") {
    const depth = indent.length - rootIndent;
    if (depth < 0) return undefined;
    prefix = markers[0]!.repeat(depth) + markers;
  }
  const [first = "", ...others] = textLines(text);
  const block = [`${prefix}${modifiers}:${first}`, ...others];
  // The last of several lines closes the text itself, unless it is too long for a MindMap closing line.
  const last = others.at(-1);
  if (last !== undefined && (kind === "wbs" || last.length <= LONG_NODE_LINE))
    block[block.length - 1] += `;${stereotypes}`;
  else if (last !== undefined && TEXT_END.test(last)) return undefined;
  else block.push(`%newline();${stereotypes}`);
  return block;
}

/** Rewrites long node lines. Added lines are mapped to the line they come from, so engine errors keep their place. */
export function splitLongNodes(
  lines: string[],
  map: LineMap | undefined,
): { lines: string[]; map: LineMap | undefined } {
  if (!lines.some((line) => line.length > LONG_NODE_LINE)) return { lines, map };
  const result: string[] = [];
  const file: number[] = [];
  const line: number[] = [];
  let kind: string | undefined;
  let end: RegExp | undefined;
  let rootIndent: number | undefined;
  let added = false;
  lines.forEach((authored, index) => {
    const text = authored.trim();
    const start = /^@start(wbs|mindmap)\b/i.exec(text)?.[1]?.toLowerCase();
    const long = authored.length > LONG_NODE_LINE;
    let split: string[] | undefined;
    if (start) {
      kind = start;
      rootIndent = end = undefined;
      if (kind === "mindmap") {
        for (let at = index + 1; at < lines.length && !/^\s*@end/i.test(lines[at]!); at += 1)
          if (MINDMAP_INDENTED.test(lines[at]!)) kind = undefined;
      }
    } else if (/^@end/i.test(text)) kind = end = undefined;
    else if (end) {
      // A comment line is gone before the engine looks for the closing `;`.
      if (end.test(text) && !(end === TEXT_END && text.startsWith("'"))) {
        const closing = end === TEXT_END && kind === "mindmap" && long ? CLOSING.exec(authored) : null;
        if (closing) split = [closing[1]!, `%newline();${closing[2]}`];
        end = undefined;
      }
    } else if (kind && !text.startsWith("'")) {
      const isRoot = rootIndent === undefined && /^[*#+-]/.test(text);
      const indent = authored.length - authored.trimStart().length;
      if (isRoot) rootIndent = indent;
      end = OPEN_TEXT[kind]!.test(text) ? TEXT_END : BLOCKS.find(([opens]) => opens.test(text))?.[1];
      // An indented WBS root sets where the depths count from, which its `:...;` form would lose.
      if (!end && long && !(isRoot && indent && kind === "wbs")) split = blockForm(authored, kind, rootIndent ?? 0);
    }
    added ||= split !== undefined;
    for (const output of split ?? [authored]) {
      result.push(output);
      file.push(map?.file[index] ?? 0);
      line.push(map?.line[index] ?? index + 1);
    }
  });
  if (!added) return { lines, map };
  const files = map?.files ?? [{ id: "main", label: "this diagram", origin: "main" as const }];
  return { lines: result, map: { files, file, line } };
}
