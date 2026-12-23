import { parseWbs, type WbsNode } from "@plantuml-studio/diagram-wbs";
import type { LanguageDiagnostic } from "@plantuml-studio/language-core";
import type { KanbanBoard, KanbanCard, KanbanColumn, KanbanSubItem } from "./model";

const LIMIT = /^([\s\S]*?)\(\s*max\s+(\d+)\s*\)$/i;
const UNREADABLE_LIMIT = /\(\s*max\b[^()]*\)$/i;

/**
 * Blanks `/' ... '/` comments that start a line, keeping every offset. The WBS parser would otherwise read a
 * commented-out `** Column` as a column, while the engine ignores it.
 */
function maskComments(source: string): string {
  let inside = false;
  return source
    .split("\n")
    .map((line) => {
      let from = 0;
      if (!inside) {
        if (!line.trimStart().startsWith("/'")) return line;
        from = line.indexOf("/'") + 2;
        inside = true;
      }
      const close = line.indexOf("'/", from);
      if (close < 0) return line.replace(/[^\r]/g, " ");
      inside = false;
      return line.slice(0, close + 2).replace(/[^\r]/g, " ") + line.slice(close + 2);
    })
    .join("\n");
}

const START_LINE = /^[^\S\r\n]*@startkanban\b/i;
const END_LINE = /^[^\S\r\n]*@end(?:kanban|wbs)\b/i;

/**
 * Blanks what is outside the board's block, keeping every offset: the lines before the first `@startkanban` line, and
 * those after the first `@endkanban` (or mismatched `@endwbs`) line that follows it. The engine ignores them, so
 * they are never read as columns or cards, and edits leave them as they are. Without a start line nothing before is
 * blanked, and without an end line nothing after.
 */
function maskOutsideBlock(source: string): string {
  const lines = source.split("\n");
  const start = Math.max(
    0,
    lines.findIndex((line) => START_LINE.test(line)),
  );
  const found = lines.findIndex((line, index) => index >= start && END_LINE.test(line));
  const end = found < 0 ? lines.length : found;
  return lines.map((line, index) => (index < start || index > end ? line.replace(/[^\r]/g, " ") : line)).join("\n");
}

/** "Doing (max 3)" is the column "Doing" with limit 3. Anything else after `max` stays part of the name. */
export function splitColumnName(text: string): { name: string; limit?: number } {
  const match = LIMIT.exec(text);
  return match ? { name: match[1]!.trim(), limit: Number(match[2]) } : { name: text };
}

/** The text of a node without the carriage returns a CRLF file leaves inside its lines. */
export const nodeText = (node: WbsNode) => node.label.replace(/\r(?=\n)/g, "");

/** A card that is nothing but a label, `*** <<done>>`: the engine draws it empty, in the label's look. */
export function cardContent(node: WbsNode): { text: string; label?: string } {
  const text = nodeText(node);
  if (!node.stereotype && text.startsWith("<<") && text.endsWith(">>")) {
    const label = text.slice(2, -2).trim();
    if (label && !/[<>]/.test(label)) return { text: "", label };
  }
  return { text, ...(node.stereotype ? { label: node.stereotype } : {}) };
}

const item = (node: WbsNode) => ({ id: node.id, sourceRange: node.sourceRange, subtreeRange: node.subtreeRange });
const styling = (node: WbsNode) => ({
  ...(node.stereotype ? { label: node.stereotype } : {}),
  ...(node.color ? { color: node.color } : {}),
});

/**
 * Reads an `@startkanban` source as a board: the first root is the title, its children the columns and their children the
 * cards. Deeper nodes are sub-items. Only the first `@startkanban` block is read. It does not require the start line;
 * that decides the diagram kind.
 */
export function parseKanban(source: string): KanbanBoard {
  const tree = parseWbs(maskOutsideBlock(maskComments(source)), "kanban");
  const root = tree.roots[0];
  const columns: KanbanColumn[] = [];
  const columnById = new Map<string, KanbanColumn>();
  const cardByNode = new Map<string, { card: KanbanCard; level: number }>();
  for (const node of tree.nodes) {
    if (!node.parentId) continue;
    if (node.parentId === root?.id) {
      const column: KanbanColumn = { ...item(node), ...splitColumnName(nodeText(node)), ...styling(node), cards: [] };
      columns.push(column);
      columnById.set(node.id, column);
      continue;
    }
    const column = columnById.get(node.parentId);
    if (column) {
      const card: KanbanCard = { ...item(node), ...styling(node), ...cardContent(node), subItems: [] };
      column.cards.push(card);
      cardByNode.set(node.id, { card, level: 0 });
      continue;
    }
    const above = cardByNode.get(node.parentId);
    if (!above) continue;
    const subItem: KanbanSubItem = { ...item(node), text: nodeText(node), level: above.level + 1 };
    above.card.subItems.push(subItem);
    cardByNode.set(node.id, { card: above.card, level: subItem.level });
  }
  // A title is optional (a plain `*` line). A leftover `<<kanban>>` mark alone on that line is no title either.
  const title = root && !/^<<\s*kanban\s*>>$/i.test(root.label) ? root.label : "";
  return { title, columns, diagnostics: [...tree.diagnostics, ...limitDiagnostics(columns)], tree };
}

function limitDiagnostics(columns: readonly KanbanColumn[]): LanguageDiagnostic[] {
  return columns.flatMap((column): LanguageDiagnostic[] => {
    const name = column.name.replace(/\s+/g, " ") || "This column";
    const count = column.cards.length;
    if (column.limit !== undefined)
      return count > column.limit
        ? [
            {
              severity: "warning",
              code: "kanban-limit",
              message: `${name} has ${count} ${count === 1 ? "card" : "cards"}, but the limit is ${column.limit}`,
              range: column.sourceRange,
            },
          ]
        : [];
    return UNREADABLE_LIMIT.test(column.name)
      ? [
          {
            severity: "info",
            code: "kanban-limit-unreadable",
            message: `${name} has no limit that can be read. Write a whole number, as in (max 3)`,
            range: column.sourceRange,
          },
        ]
      : [];
  });
}
