/** An id may hold dashes and dots between word characters; the separators and the word characters never overlap. */
export const ID = "[\\p{L}\\p{M}\\p{N}_]+(?:[-.]+[\\p{L}\\p{M}\\p{N}_]+)*";

/** `state A {`, `state "Text" as A:::x {`: the head of a composite, up to its brace. Sticky: tried where a statement starts. */
const OPENER = new RegExp(
  `state\\s+(?:"[^"]*"\\s*as\\s+)?${ID}\\s*(?:(?::::\\s*[\\w-]+|<<[^<>]*>>|\\[\\[[^[\\]]*\\]\\])\\s*)*\\{`,
  "uy",
);

/**
 * Splits one source line (without its comment) into the statements it holds, so that a composite written on one line
 * reads like its multi-line form. `open` is the number of blocks already open before the line.
 *
 * - A composite head ends at its `{`.
 * - A `}` with no `{` of its own in the statement closes a block. In a label or description it does so only when the
 *   block was opened on this line, or when nothing but closers follows; otherwise it is text.
 * - `;` separates statements only inside a block opened on this line.
 * - Anything else stays together, and braces and semicolons in quotes are text.
 */
export function splitStatements(line: string, open: number): string[] {
  const statements: string[] = [];
  let start = 0;
  /** Blocks opened on this line and not yet closed. */
  let opened = 0;
  /** `{` of the current statement that are still waiting for their `}`. */
  let balance = 0;
  let content = false;
  let label = false;
  let braced = false;
  let closers = line.length;
  while (closers > 0 && /[\s};]/.test(line[closers - 1]!)) closers--;
  const cut = (end: number, next: number) => {
    if (content) statements.push(line.slice(start, end).trim());
    start = next;
    balance = 0;
    content = false;
    label = false;
  };

  for (let at = 0; at < line.length; at++) {
    const char = line[at]!;
    if (/\s/.test(char)) continue;
    if (!content) {
      if (char === ";" && braced) {
        start = at + 1;
        continue;
      }
      OPENER.lastIndex = at;
      const head = OPENER.exec(line)?.[0];
      if (head) {
        content = true;
        at += head.length - 1;
        cut(at + 1, at + 1);
        open++;
        opened++;
        braced = true;
        continue;
      }
    }
    if (char === "}" && (!content || (open > 0 && balance === 0 && (!label || opened > 0 || at >= closers)))) {
      cut(at, at + 1);
      statements.push("}");
      braced = true;
      if (open > 0) open--;
      if (opened > 0) opened--;
      continue;
    }
    if (char === ";" && opened > 0 && balance === 0) {
      cut(at, at + 1);
      continue;
    }
    content = true;
    if (char === '"') {
      // A quote that is never closed is an ordinary character.
      const end = line.indexOf('"', at + 1);
      if (end > at) at = end;
    } else if (char === "{") balance++;
    else if (char === "}") balance = Math.max(0, balance - 1);
    else if (line.startsWith(":::", at)) at += 2;
    else if (char === ":") label = true;
  }
  cut(line.length, line.length);
  return statements;
}
