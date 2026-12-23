/**
 * A board as plain JSON data: the form of the example files in `../fixtures`, which other tools (such as the board
 * orchestrator) can copy and test against. `fixtures/README.md` documents it.
 */
import type { KanbanBoard } from "./model";

export interface BoardData {
  title: string;
  columns: {
    name: string;
    limit: number | null;
    cards: {
      text: string;
      label: string | null;
      color: string | null;
      subItems: { text: string; level: number }[];
    }[];
  }[];
}

export function boardData(board: KanbanBoard): BoardData {
  return {
    title: board.title,
    columns: board.columns.map((column) => ({
      name: column.name,
      limit: column.limit ?? null,
      cards: column.cards.map((card) => ({
        text: card.text,
        label: card.label ?? null,
        color: card.color ?? null,
        subItems: card.subItems.map((item) => ({ text: item.text, level: item.level })),
      })),
    })),
  };
}
