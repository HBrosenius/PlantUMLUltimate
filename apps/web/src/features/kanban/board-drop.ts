/** Where a dragged card or column would land, from the boxes of the board on screen. Pure, in client pixels. */
export interface Area {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** A column as drawn, left to right. A card that could not be found in the picture has no area. */
export interface ColumnArea {
  id: string;
  head: Area;
  /** The column's lane, when the board is drawn with lanes; a drop anywhere in it belongs to the column. */
  lane?: Area;
  cards: { id: string; area: Area | undefined }[];
}

export interface Marker {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface CardDrop {
  columnId: string;
  /** Position among the column's cards, counted without the dragged one. */
  index: number;
  marker: Marker;
}

export interface ColumnDrop {
  /** Position in the drawn order, counted without the dragged column. */
  index: number;
  marker: Marker;
}

const LINE = 4;
/** How far a column reaches: cards are drawn further right than the column's name, sub-items further still. */
// Loops and reductions, not `Math.min(...list)`: a spread of a very long list overflows the stack.
const leftOf = (column: ColumnArea) =>
  column.cards.reduce((left, card) => Math.min(left, card.area?.left ?? Infinity), column.head.left);
const rightOf = (column: ColumnArea) =>
  column.cards.reduce((right, card) => Math.max(right, card.area?.right ?? -Infinity), column.head.right);
const bottomOf = (column: ColumnArea) =>
  column.cards.reduce((bottom, card) => Math.max(bottom, card.area?.bottom ?? 0), column.head.bottom);

export function planCardDrop(
  columns: readonly ColumnArea[],
  cardId: string,
  x: number,
  y: number,
): CardDrop | undefined {
  const distance = (column: ColumnArea) =>
    Math.max(0, (column.lane?.left ?? leftOf(column)) - x, x - (column.lane?.right ?? rightOf(column)));
  const column = [...columns].sort((a, b) => distance(a) - distance(b))[0];
  if (!column) return undefined;
  const width = column.head.right - column.head.left;
  if (distance(column) > width / 2 || y < column.head.top - width / 2) return undefined;
  const others = column.cards.filter((card) => card.id !== cardId);
  const found = others.findIndex((card) => card.area && (card.area.top + card.area.bottom) / 2 > y);
  const index = found < 0 ? others.length : found;
  const above = others
    .slice(0, index)
    .reverse()
    .find((card) => card.area)?.area;
  const top = found < 0 ? (above?.bottom ?? column.head.bottom) + LINE / 2 : others[index]!.area!.top - LINE * 1.5;
  const left = leftOf(column);
  return { columnId: column.id, index, marker: { left, top, width: rightOf(column) - left, height: LINE } };
}

export function planColumnDrop(columns: readonly ColumnArea[], columnId: string, x: number): ColumnDrop | undefined {
  const others = columns.filter((column) => column.id !== columnId);
  if (!columns.length) return undefined;
  const index = others.filter((column) => (leftOf(column) + rightOf(column)) / 2 < x).length;
  const next = others[index];
  const last = others[others.length - 1];
  const left = next ? leftOf(next) - LINE * 1.5 : last ? rightOf(last) + LINE / 2 : leftOf(columns[0]!);
  const top = columns.reduce((highest, column) => Math.min(highest, column.head.top), Infinity);
  const bottom = columns.reduce((lowest, column) => Math.max(lowest, column.lane?.bottom ?? bottomOf(column)), 0);
  return { index, marker: { left, top, width: LINE, height: bottom - top } };
}
