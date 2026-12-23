/**
 * What a proposal for a Kanban board is checked for beyond the tree checks it shares with WBS. Boards are compared
 * by their content (`compareKanbanBoards`), never by the position of a line or card.
 */
import { parseKanban } from "@plantuml-studio/diagram-kanban";
import { breakdownStartKind, compareKanbanBoards, sanitizeDisplayText } from "@plantuml-studio/review-core";
import type { TextRange } from "@plantuml-studio/language-core";
import { BOARD_FORM } from "./board-form";
import type { AiSelection } from "./prompt";

/** Lines the preprocessor or the start and end tags read. A plain `!theme name` may be changed. */
const directives = (source: string) =>
  source
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => (line.startsWith("!") && !/^!theme [\w-]+$/.test(line)) || line.startsWith("@"));

/**
 * An answer under another start line is no board, also `@startwbs` with `<<kanban>>`. This comes before the tree
 * checks, which would read such an answer as a WBS and name the wrong fault.
 */
export function startProblem(after: string): string | undefined {
  return breakdownStartKind(after) === "kanban"
    ? undefined
    : `The proposal does not start with ${BOARD_FORM.start}, so it is no longer a board: keep the ${BOARD_FORM.start} and ${BOARD_FORM.end} lines.`;
}

/** Why the answer is not the same board any more, or undefined. */
export function boardProblem(before: string, after: string): string | undefined {
  if (parseKanban(before).columns.length && !parseKanban(after).columns.length)
    return "The proposal has no columns left.";
  const known = directives(before);
  const next = directives(after);
  if (known.length !== next.length || known.some((line, index) => line !== next[index]))
    return "The proposal added or changed a line that starts with ! or @: those must stay as written, and none may be added.";
  return undefined;
}

const SHOWN = 3;
const names = (values: readonly string[]) => {
  const shown = values.slice(0, SHOWN).map((value) => {
    const line = sanitizeDisplayText(value.split("\n")[0]!.trim()).slice(0, 60);
    return line ? `"${line}"` : "without a text";
  });
  return shown.join(", ") + (values.length > SHOWN ? ` and ${values.length - SHOWN} more` : "");
};

/** What the proposal takes off the board, for the person to check that they asked for it. */
export function boardNotices(before: string, after: string): string[] {
  const { lost } = compareKanbanBoards(before, after);
  return (
    [
      ["column", lost.columns],
      ["card", lost.cards],
      ["sub-item", lost.subItems],
    ] as const
  )
    .filter(([, values]) => values.length)
    .map(
      ([noun, values]) =>
        `Removes or replaces ${values.length} ${noun}${values.length === 1 ? "" : "s"}: ${names(values)}. Check that you asked for this.`,
    );
}

/** The source without the lines of the ranges. */
function without(source: string, ranges: readonly TextRange[]): string {
  let offset = 0;
  return source
    .split("\n")
    .filter((line) => {
      const from = offset;
      offset += line.length + 1;
      return !ranges.some((range) => range.from <= from + line.length && range.to > from);
    })
    .map((line) => line.trimEnd())
    .join("\n");
}

/**
 * Whether nothing but the selected cards and columns differs: their own change, their move to another place, or their
 * removal. A moved card leaves the selected lines, which the line check alone would read as a change outside them.
 * False when the selection holds no whole card or column.
 */
export function onlySelectedChanged(before: string, after: string, selection: AiSelection): boolean {
  const lineStarts = [0];
  for (let at = before.indexOf("\n"); at >= 0; at = before.indexOf("\n", at + 1)) lineStarts.push(at + 1);
  const from = lineStarts[selection.startLine - 1] ?? before.length;
  const to = lineStarts[selection.endLine] ?? before.length + 1;
  const inside = (range: TextRange) => range.from >= from && range.to <= to;
  const chosen = compareKanbanBoards(before, after).items.filter((item) => inside(item.before.subtreeRange));
  if (!chosen.length) return false;
  return (
    without(
      before,
      chosen.map((item) => item.before.subtreeRange),
    ) ===
    without(
      after,
      chosen.flatMap((item) => (item.after ? [item.after.subtreeRange] : [])),
    )
  );
}
