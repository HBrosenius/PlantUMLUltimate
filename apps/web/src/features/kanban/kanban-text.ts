import { visualColumns, type KanbanBoard, type KanbanCard, type KanbanColumn } from "@plantuml-studio/diagram-kanban";

export const cardTitle = (card: KanbanCard) =>
  card.text.split("\n")[0] || (card.label ? `${card.label} (no text)` : "(no text)");

export const columnTitle = (column: KanbanColumn) => column.name || "(no name)";

export const count = (amount: number, noun: string) => `${amount} ${noun}${amount === 1 ? "" : "s"}`;

export function findCard(board: KanbanBoard, id: string | undefined) {
  for (const column of board.columns) {
    const index = column.cards.findIndex((card) => card.id === id);
    if (index >= 0) return { column, card: column.cards[index]!, index };
  }
  return undefined;
}

/** Where an item is now, said after a move. */
export function describePosition(board: KanbanBoard, id: string): string {
  const found = findCard(board, id);
  if (found)
    return `Moved card ${cardTitle(found.card)} to ${columnTitle(found.column)}, position ${found.index + 1} of ${found.column.cards.length}`;
  const columns = visualColumns(board);
  const index = columns.findIndex((column) => column.id === id);
  return index < 0
    ? "Moved"
    : `Moved column ${columnTitle(columns[index]!)} to position ${index + 1} of ${columns.length}`;
}

/** A column with cards is only removed after the person has seen how many go with it. */
export function confirmDeleteColumn(column: KanbanColumn): boolean {
  return (
    !column.cards.length ||
    window.confirm(`Delete the column "${columnTitle(column)}" and its ${count(column.cards.length, "card")}?`)
  );
}
