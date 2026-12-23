import { parseKanban, visualColumns, type KanbanCard, type KanbanColumn } from "@plantuml-studio/diagram-kanban";
import { matchCards, matchColumns, matchSubItems, slotsOf } from "./kanban-match";

/**
 * Which columns, cards and sub-items of one board are on another one, matched by content as the change review does
 * (ids follow positions). Used to check an AI proposal for a board.
 */
export interface KanbanComparison {
  /** Every column and card of the first board, with the one it became on the second, if any. */
  items: Array<{ before: KanbanColumn | KanbanCard; after?: KanbanColumn | KanbanCard }>;
  /** What the second board no longer has. A text rewritten beyond recognition counts too. */
  lost: { columns: string[]; cards: string[]; subItems: string[] };
}

export function compareKanbanBoards(beforeSource: string, afterSource: string): KanbanComparison {
  const before = slotsOf(visualColumns(parseKanban(beforeSource)));
  const after = slotsOf(visualColumns(parseKanban(afterSource)));
  matchColumns(before.columns, after.columns);
  matchCards(before.columns, before.cards, after.cards);
  const subItems = matchSubItems(before.cards).left;
  return {
    items: [
      ...before.columns.map((slot) => ({ before: slot.column, ...(slot.pair ? { after: slot.pair.column } : {}) })),
      ...before.cards.map((slot) => ({ before: slot.card, ...(slot.pair ? { after: slot.pair.card } : {}) })),
    ],
    lost: {
      columns: before.columns.filter((slot) => !slot.pair).map((slot) => slot.column.name),
      cards: before.cards.filter((slot) => !slot.pair).map((slot) => slot.card.text || (slot.card.label ?? "")),
      subItems: subItems.filter((slot) => !slot.pair).map((slot) => slot.item.text),
    },
  };
}
