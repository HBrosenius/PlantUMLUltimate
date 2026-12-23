/** The text of a one-line `title`, or undefined when the line is something else (a bare `title` block opener too). */
const titleText = (line: string): string | undefined => {
  const trimmed = line.trim();
  if (!/^title\s/i.test(trimmed)) return undefined;
  return trimmed.slice(5).trim() || undefined;
};
const START_LINE = /^\s*@start(?:wbs|kanban)\b/i;

/** The first one-line `title` in the source, or an empty text. Checked one line at a time. */
export function wbsTitleOf(source: string): string {
  for (const line of source.split(/\r?\n/)) {
    const text = titleText(line);
    if (text !== undefined) return text;
  }
  return "";
}

/**
 * Sets, replaces or (with an empty title) removes the one-line `title`, leaving every other line untouched: side and
 * direction lines, comments and nodes stay exactly where they are. A new title goes right after `@startwbs`.
 * Returns the source unchanged when it has no `@startwbs` line to anchor a new title to.
 */
export function setWbsTitle(source: string, titleValue: string): string {
  const title = titleValue.trim();
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.split(/\r?\n/);
  const at = lines.findIndex((line) => titleText(line) !== undefined);
  if (at >= 0) {
    if (wbsTitleOf(source) === title) return source;
    if (title) {
      const indent = /^\s*/.exec(lines[at]!)?.[0] ?? "";
      lines[at] = `${indent}title ${title}`;
    } else lines.splice(at, 1);
    return lines.join(newline);
  }
  if (!title) return source;
  const start = lines.findIndex((line) => START_LINE.test(line));
  if (start < 0) return source;
  lines.splice(start + 1, 0, `title ${title}`);
  return lines.join(newline);
}
