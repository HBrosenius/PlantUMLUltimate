import type { KanbanCard, KanbanColumn, KanbanSubItem } from "@plantuml-studio/diagram-kanban";

/**
 * Finds which columns, cards and sub-items of two boards are the same ones. Ids follow positions, so only the
 * content can tell: equal texts first, then similar texts, then the only item left in the same place. A choice
 * that could go two ways is not made, and the items are reported as removed and added. No module-level Set or Map,
 * so that the module stays in the lazy review chunk.
 */

export interface ColumnSlot {
  column: KanbanColumn;
  /** Place in the order the columns are drawn. */
  index: number;
  pair?: ColumnSlot;
  /** Paired only because it is in the same place. */
  guessed?: boolean;
}

export interface CardSlot {
  card: KanbanCard;
  home: ColumnSlot;
  index: number;
  pair?: CardSlot;
  /** The pairing is a good guess, not a certainty. */
  guessed?: boolean;
}

/** Similarity is quadratic, so above this many comparisons it is not tried. */
const MAX_COMPARISONS = 20_000;
const MAX_COMPARED = 200;
const SIMILAR = 0.75;

const signature = (card: KanbanCard) =>
  JSON.stringify([card.label ?? "", card.color ?? "", card.subItems.map((item) => [item.level, item.text])]);

/** Pairs the free items that have the same key, in order. With `onlyUnique`, just the keys with one item a side. */
function pairByKey<T extends { pair?: T }>(
  left: readonly T[],
  right: readonly T[],
  keyOf: (item: T, side: "left" | "right") => string | undefined,
  onlyUnique = false,
): void {
  const buckets = (items: readonly T[], side: "left" | "right") => {
    const map = new Map<string, T[]>();
    for (const item of items) {
      if (item.pair) continue;
      const key = keyOf(item, side);
      if (key === undefined) continue;
      const list = map.get(key);
      if (list) list.push(item);
      else map.set(key, [item]);
    }
    return map;
  };
  const after = buckets(right, "right");
  for (const [key, befores] of buckets(left, "left")) {
    const afters = after.get(key);
    if (!afters || (onlyUnique && (befores.length !== 1 || afters.length !== 1))) continue;
    for (let at = 0; at < Math.min(befores.length, afters.length); at += 1) link(befores[at]!, afters[at]!);
  }
}

function link<T extends { pair?: T }>(before: T, after: T): void {
  before.pair = after;
  after.pair = before;
}

interface Gram {
  counts: Map<string, number>;
  total: number;
  digits: string;
}

function grams(text: string): Gram {
  const value = text.slice(0, MAX_COMPARED).toLowerCase();
  const counts = new Map<string, number>();
  for (let at = 0; at + 1 < value.length; at += 1) {
    const gram = value.slice(at, at + 2);
    counts.set(gram, (counts.get(gram) ?? 0) + 1);
  }
  return { counts, total: Math.max(0, value.length - 1), digits: (value.match(/\d+/g) ?? []).join(",") };
}

/** Shared letter pairs, from 0 to 1. Texts that differ in their numbers ("Sprint 1", "Sprint 2") are not alike. */
export function similarity(a: Gram, b: Gram): number {
  if (a.digits !== b.digits || !a.total || !b.total) return 0;
  if (Math.min(a.total, b.total) * 2 < (a.total + b.total) * SIMILAR) return 0;
  let shared = 0;
  for (const [gram, count] of a.counts) shared += Math.min(count, b.counts.get(gram) ?? 0);
  return (2 * shared) / (a.total + b.total);
}

/** Pairs free items whose texts are each other's one best match. */
function pairBySimilarity<T extends { pair?: T; guessed?: boolean }>(
  left: readonly T[],
  right: readonly T[],
  textOf: (item: T) => string,
): void {
  const befores = left.filter((item) => !item.pair);
  const afters = right.filter((item) => !item.pair);
  if (!befores.length || !afters.length || befores.length * afters.length > MAX_COMPARISONS) return;
  const theirs = afters.map((item) => grams(textOf(item)));
  type Best = { score: number; at: number; tied: boolean };
  const none = (): Best => ({ score: 0, at: -1, tied: false });
  const offer = (best: Best, score: number, at: number) => {
    if (score > best.score) Object.assign(best, { score, at, tied: false });
    else if (score === best.score) best.tied = true;
  };
  const forLeft = befores.map(none);
  const forRight = afters.map(none);
  befores.forEach((item, i) => {
    const mine = grams(textOf(item));
    theirs.forEach((other, j) => {
      const score = similarity(mine, other);
      if (score < SIMILAR) return;
      offer(forLeft[i]!, score, j);
      offer(forRight[j]!, score, i);
    });
  });
  forLeft.forEach((best, i) => {
    if (best.at < 0 || best.tied) return;
    const back = forRight[best.at]!;
    if (back.at !== i || back.tied) return;
    link(befores[i]!, afters[best.at]!);
    befores[i]!.guessed = true;
    afters[best.at]!.guessed = true;
  });
}

/**
 * Pairs the free items that are alone in the same gap: the same number of anchored items stands before them, and
 * nothing else free is there on either side.
 */
function pairInGap<T extends { pair?: T; guessed?: boolean }>(
  left: readonly T[],
  right: readonly T[],
  anchored: (item: T) => boolean,
  same: (before: T, after: T) => boolean,
): void {
  const gaps = (items: readonly T[]) => {
    const found = new Map<number, T[]>();
    let before = 0;
    for (const item of items) {
      if (item.pair) {
        if (anchored(item)) before += 1;
        continue;
      }
      const list = found.get(before);
      if (list) list.push(item);
      else found.set(before, [item]);
    }
    return found;
  };
  const after = gaps(right);
  for (const [gap, befores] of gaps(left)) {
    const afters = after.get(gap);
    if (befores.length !== 1 || afters?.length !== 1 || !same(befores[0]!, afters[0]!)) continue;
    link(befores[0]!, afters[0]!);
    befores[0]!.guessed = true;
    afters[0]!.guessed = true;
  }
}

/** How many card texts two columns share. */
function shared(a: KanbanColumn, b: KanbanColumn): number {
  const counts = new Map<string, number>();
  for (const card of b.cards) counts.set(card.text, (counts.get(card.text) ?? 0) + 1);
  let total = 0;
  for (const card of a.cards) {
    const left = counts.get(card.text) ?? 0;
    if (!left || !card.text) continue;
    counts.set(card.text, left - 1);
    total += 1;
  }
  return total;
}

export function matchColumns(left: readonly ColumnSlot[], right: readonly ColumnSlot[]): void {
  const named = (item: ColumnSlot) => item.column.name;
  // Columns of one name: first the ones that hold the same cards.
  pairByKey(left, right, named, true);
  pairByKey(left, right, (item) =>
    JSON.stringify([item.column.name, item.column.cards.map((card) => card.text).sort()]),
  );
  pairByKey(left, right, named);
  // A renamed column keeps at least half of the cards.
  const free = () => right.filter((item) => !item.pair);
  if (left.filter((item) => !item.pair).length * free().length <= MAX_COMPARISONS) {
    for (const before of left) {
      if (before.pair) continue;
      const scored = free()
        .map((after) => ({ after, count: shared(before.column, after.column) }))
        .filter(
          ({ after, count }) => count && count * 2 >= Math.min(before.column.cards.length, after.column.cards.length),
        )
        .sort((a, b) => b.count - a.count);
      if (scored.length && scored[0]!.count !== scored[1]?.count) link(before, scored[0]!.after);
    }
  }
  pairInGap(
    left,
    right,
    () => true,
    (before, after) =>
      (!before.column.cards.length && !after.column.cards.length) ||
      similarity(grams(before.column.name), grams(after.column.name)) >= SIMILAR,
  );
}

export function matchCards(columns: readonly ColumnSlot[], left: CardSlot[], right: CardSlot[]): void {
  // Both sides are keyed by the right-hand column, so "the same column" survives a rename.
  const home = (item: CardSlot, side: "left" | "right") => (side === "left" ? item.home.pair?.index : item.home.index);
  const inColumn = (key: (card: KanbanCard) => string) => (item: CardSlot, side: "left" | "right") => {
    const column = home(item, side);
    return column === undefined ? undefined : `${column}\n${key(item.card)}`;
  };
  const anywhere = (key: (card: KanbanCard) => string) => (item: CardSlot) =>
    item.card.text ? key(item.card) : undefined;
  const whole = (card: KanbanCard) => JSON.stringify([card.text, signature(card)]);
  pairByKey(left, right, inColumn(whole));
  pairByKey(left, right, anywhere(whole), true);
  pairByKey(
    left,
    right,
    inColumn((card) => card.text),
  );
  pairByKey(
    left,
    right,
    anywhere((card) => card.text),
    true,
  );

  // Columns are paired both ways, so this reads the same from either side.
  const stays = (item: CardSlot) => item.home.pair === item.pair!.home;
  const byColumn = (items: readonly CardSlot[]) => {
    const found = new Map<ColumnSlot, CardSlot[]>();
    for (const item of items) {
      const list = found.get(item.home);
      if (list) list.push(item);
      else found.set(item.home, [item]);
    }
    return found;
  };
  const before = byColumn(left);
  const after = byColumn(right);
  const text = (item: CardSlot) => item.card.text;
  for (const column of columns) {
    if (!column.pair) continue;
    const mine = before.get(column) ?? [];
    const theirs = after.get(column.pair) ?? [];
    pairBySimilarity(mine, theirs, text);
    pairInGap(mine, theirs, stays, (a, b) => signature(a.card) === signature(b.card));
  }
  pairBySimilarity(left, right, text);
}

export interface SubSlot {
  item: KanbanSubItem;
  card: CardSlot;
  index: number;
  pair?: SubSlot;
  guessed?: boolean;
}

/** Sub-items are matched within their card pair first; a text left over once on each side moved between cards. */
export function matchSubItems(cards: readonly CardSlot[]): { left: SubSlot[]; right: SubSlot[] } {
  const left: SubSlot[] = [];
  const right: SubSlot[] = [];
  const slots = (card: CardSlot) => card.card.subItems.map((item, index): SubSlot => ({ item, card, index }));
  const groups: Array<[SubSlot[], SubSlot[]]> = [];
  for (const card of cards) {
    if (!card.pair) continue;
    const mine = slots(card);
    const theirs = slots(card.pair);
    pairByKey(mine, theirs, (slot) => JSON.stringify([slot.item.level, slot.item.text]));
    pairByKey(mine, theirs, (slot) => slot.item.text);
    pairBySimilarity(mine, theirs, (slot) => slot.item.text);
    groups.push([mine, theirs]);
    left.push(...mine);
    right.push(...theirs);
  }
  pairByKey(left, right, (slot) => slot.item.text, true);
  const same = (slot: SubSlot) => slot.pair!.card === slot.card.pair || slot.card === slot.pair!.card.pair;
  for (const [mine, theirs] of groups) pairInGap(mine, theirs, same, () => true);
  return { left, right };
}

/**
 * The items of a sequence that keep their order, out of items given their place on the other side. It keeps as
 * many as it can, and among equal choices the ones the line diff also left alone, so that "moved" names the line
 * that was moved.
 */
export function inOrder(places: readonly number[], untouched: readonly boolean[]): Set<number> {
  const weight = untouched.map((value) => places.length + 1 + (value ? 1 : 0));
  const best = [...weight];
  const previous = places.map(() => -1);
  let end = -1;
  for (let index = 0; index < places.length; index += 1) {
    for (let before = 0; before < index; before += 1) {
      if (places[before]! < places[index]! && best[before]! + weight[index]! > best[index]!) {
        best[index] = best[before]! + weight[index]!;
        previous[index] = before;
      }
    }
    if (end < 0 || best[index]! > best[end]!) end = index;
  }
  const kept = new Set<number>();
  for (let index = end; index >= 0; index = previous[index]!) kept.add(index);
  return kept;
}

export function slotsOf(columns: readonly KanbanColumn[]): { columns: ColumnSlot[]; cards: CardSlot[] } {
  const slots = columns.map((column, index): ColumnSlot => ({ column, index }));
  return {
    columns: slots,
    cards: slots.flatMap((home) => home.column.cards.map((card, index): CardSlot => ({ card, home, index }))),
  };
}
