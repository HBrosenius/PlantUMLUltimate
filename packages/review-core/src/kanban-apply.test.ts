import { parseKanban, visualColumns } from "@plantuml-studio/diagram-kanban";
import { describe, expect, it } from "vitest";
import { applyReviewGroups, buildReviewGroups, isSelectableGroup, type ReviewGroup } from "./semantic-review";

/**
 * Any choice of the changes that can be ticked must give a board where no column, card or sub-item is lost,
 * doubled or hung in a place that neither board has. Boards are generated from a seed, so a failure can be run
 * again. Every item carries a tag (`c3`, `s5`) that its edits keep.
 */

interface Card {
  tag: string;
  edit: number;
  label: string;
  multiline: boolean;
  /** A comment above the card: none, one line, or a block of several. */
  note: number;
  subs: string[];
}
interface Column {
  tag: string;
  edit: number;
  left: boolean;
  limit: number;
  cards: Card[];
}
interface Board {
  title: string;
  columns: Column[];
  wbs: boolean;
}

function random(seed: number): (below: number) => number {
  let state = seed % 2147483646 || 1;
  return (below) => {
    state = (state * 48271) % 2147483647;
    return state % below;
  };
}

/** Long enough for an edited text to be taken as the same item. */
const tagged = (tag: string, edit: number) => `${tag} arrange the venue booking${" again".repeat(edit)}`;

function write(board: Board, eol: string): string {
  const lines = [board.wbs ? "@startwbs" : "@startkanban", board.title];
  for (const column of board.columns) {
    const marker = column.left ? "-" : "*";
    lines.push(`${marker.repeat(2)} ${tagged(column.tag, column.edit)}${column.limit ? ` (max ${column.limit})` : ""}`);
    for (const card of column.cards) {
      const label = card.label ? ` <<${card.label}>>` : "";
      lines.push(...[[], ["' note", ""], ["/'", "*** not a card", "'/"]][card.note]!);
      if (card.multiline) lines.push(`${marker.repeat(3)}:${tagged(card.tag, card.edit)}`, `more;${label}`);
      else lines.push(`${marker.repeat(3)} ${tagged(card.tag, card.edit)}${label}`);
      for (const sub of card.subs) lines.push(`${marker.repeat(4)} ${sub}`);
    }
  }
  lines.push(board.wbs ? "@endwbs" : "@endkanban", "");
  return lines.join(eol);
}

interface Numbers {
  column: number;
  card: number;
  sub: number;
}

function newBoard(next: (below: number) => number, numbers: Numbers): Board {
  const card = (): Card => ({
    tag: `c${numbers.card++}`,
    edit: 0,
    label: next(5) ? "" : "high",
    multiline: !next(5),
    note: next(12) ? 0 : 1 + next(2),
    subs: next(5) ? [] : [`s${numbers.sub++}`],
  });
  const columns = Array.from({ length: 2 + next(3) }, () => ({
    tag: `k${numbers.column++}`,
    edit: 0,
    left: false,
    limit: next(4) ? 0 : 3,
    cards: Array.from({ length: next(4) }, card),
  }));
  if (!next(5)) columns.at(-1)!.left = true;
  // Now and then two cards with the same text.
  const cards = columns.flatMap((column) => column.cards);
  if (cards.length > 1 && !next(4)) cards[next(cards.length)]!.tag = cards[next(cards.length)]!.tag;
  return { title: next(8) ? "* Board" : "* Board <<kanban>>", columns, wbs: false };
}

function change(board: Board, next: (below: number) => number, numbers: Numbers): void {
  const column = () => board.columns[next(board.columns.length)]!;
  const holder = () => {
    const full = board.columns.filter((item) => item.cards.length);
    return full.length ? full[next(full.length)] : undefined;
  };
  const insert = <T>(list: T[], item: T) => list.splice(next(list.length + 1), 0, item);
  const what = next(17);
  const from = holder();
  if (what < 4 && from) {
    const [card] = from.cards.splice(next(from.cards.length), 1);
    insert(column().cards, card!);
  } else if (what === 4 && from) from.cards[next(from.cards.length)]!.edit += 1;
  else if (what === 5 && from) from.cards[next(from.cards.length)]!.label = next(2) ? "done" : "";
  else if (what === 6 && from) from.cards.splice(next(from.cards.length), 1);
  else if (what === 7)
    insert(column().cards, { tag: `c${numbers.card++}`, edit: 0, label: "", multiline: !next(5), note: 0, subs: [] });
  else if (what === 8) column().edit += 1;
  else if (what === 9) column().limit = next(2) ? 5 : 0;
  else if (what === 10 && board.columns.length > 1) {
    const [moved] = board.columns.splice(next(board.columns.length), 1);
    insert(board.columns, moved!);
  } else if (what === 11) {
    if (next(2) && board.columns.length > 1) board.columns.splice(next(board.columns.length), 1);
    else insert(board.columns, { tag: `k${numbers.column++}`, edit: 0, left: column().left, limit: 0, cards: [] });
  } else if (what === 12 && from) {
    const card = from.cards[next(from.cards.length)]!;
    const to = holder()!;
    const other = to.cards[next(to.cards.length)]!;
    if (card.subs.length) other.subs.push(card.subs.pop()!);
    else card.subs.push(`s${numbers.sub++}`);
  } else if (what === 13 && !next(3)) board.wbs = !board.wbs;
  // A column goes and its cards are moved elsewhere first.
  else if (what === 14 && board.columns.length > 1) {
    const [gone] = board.columns.splice(next(board.columns.length), 1);
    column().cards.push(...gone!.cards);
  } else if (what === 15) {
    // A new column takes a card.
    const added = { tag: `k${numbers.column++}`, edit: 0, left: false, limit: 0, cards: [] as Card[] };
    if (from) added.cards.push(...from.cards.splice(next(from.cards.length), 1));
    insert(board.columns, added);
  } else if (what === 16 && from) from.cards[next(from.cards.length)]!.note = next(3);
  // Left-side columns are written last, as the engine draws them.
  board.columns.sort((a, b) => Number(a.left) - Number(b.left));
}

/** What a board holds: every item by its tag, with the tag of what it sits under. */
function contents(source: string) {
  const board = parseKanban(source.replace("@startwbs", "@startkanban").replace("@endwbs", "@endkanban"));
  const tag = (text: string) => text.split(/\s/)[0]!;
  const places: string[] = [];
  const texts: string[] = [];
  for (const column of visualColumns(board)) {
    places.push(`column ${tag(column.name)}`);
    texts.push(column.name);
    for (const card of column.cards) {
      places.push(`card ${tag(card.text)} in ${tag(column.name)}`);
      texts.push(card.text);
      for (const sub of card.subItems) places.push(`sub ${sub.text} in ${tag(card.text)}`);
    }
  }
  const errors = board.diagnostics.filter((item) => item.severity === "error").map((item) => item.message);
  return { places, texts, errors };
}

const count = (items: readonly string[]) =>
  items.reduce((found, item) => found.set(item, (found.get(item) ?? 0) + 1), new Map<string, number>());

/** Every count of `found` lies between the counts of the two boards. */
function between(found: readonly string[], left: readonly string[], right: readonly string[]): string[] {
  const [a, b, c] = [count(left), count(right), count(found)];
  return [...new Set([...a.keys(), ...b.keys(), ...c.keys()])].filter((key) => {
    const [x, y, z] = [a.get(key) ?? 0, b.get(key) ?? 0, c.get(key) ?? 0];
    return z < Math.min(x, y) || z > Math.max(x, y);
  });
}

function faults(before: string, after: string, groups: ReviewGroup[], chosen: ReviewGroup[]): string[] {
  const result = applyReviewGroups(before, groups, new Set(chosen.map((group) => group.id)));
  const [left, right, found] = [contents(before), contents(after), contents(result)];
  // An item the review calls removed and added again may be ticked one way only.
  const words = groups.map((group) => group.detail).join(" ");
  const readded = new Set(
    [...words.matchAll(/(?:Card|Column|Sub-item) "(\w+)[^"]{0,60}" (removed|added)/g)].map((match) => match[1]!),
  );
  // An item it reads as turned into another one (by place or similarity) is that one from then on.
  const same = new Map<string, string>();
  const root = (tag: string): string => (same.has(tag) ? root(same.get(tag)!) : tag);
  for (const match of words.matchAll(
    /(?:Card|Column|Sub-item) "(\w+)[^"]{0,60}" [^.;]{0,60}?(?:changed|renamed) to "(\w+)/g,
  ))
    if (root(match[1]!) !== root(match[2]!)) same.set(root(match[2]!), root(match[1]!));
  // A column removed or added "with cards" takes those the review does not call moved.
  const whole = new Set([...words.matchAll(/Column "(\w+)[^"]{0,60}" (?:removed|added)/g)].map((match) => match[1]!));
  const moved = new Set(
    [...words.matchAll(/(?:Card|Sub-item) "(\w+)[^"]{0,60}" [^.;]{0,30}?moved/g)].map((m) => m[1]!),
  );
  for (const place of [...left.places, ...right.places]) {
    const [noun, tag, , parent] = place.split(" ");
    if (noun === "card" && whole.has(parent!) && !moved.has(tag!)) readded.add(tag!);
  }
  // What sits under such an item goes with it.
  for (const place of [...left.places, ...right.places]) {
    const [noun, tag, , parent] = place.split(" ");
    if (noun === "sub" && (readded.has(parent!) || left.texts.filter((t) => t.startsWith(`${parent} `)).length > 1))
      readded.add(tag!);
  }
  const strict = (items: string[]) =>
    items
      .filter((item) => !readded.has(item.split(" ")[1]!))
      .map((item) =>
        item
          .split(" ")
          .map((word) => root(word))
          .join(" "),
      );
  // Two cards with one text can trade places: only their number is fixed, not where each of the two is.
  const tags = (side: { places: string[] }) => side.places.map((place) => place.split(" in ")[0]!);
  const twice = new Set([left, right].flatMap((side) => tags(side).filter((tag, i, all) => all.indexOf(tag) !== i)));
  const single = (items: string[]) => strict(items.filter((item) => !twice.has(item.split(" in ")[0]!)));
  const known = new Set([...left.texts, ...right.texts]);
  const lines = result.split("\n").map((line) => line.trim());
  return [
    ...found.errors,
    ...between(single(found.places), single(left.places), single(right.places)),
    ...between(strict(tags(found)), strict(tags(left)), strict(tags(right))),
    ...found.texts.filter((text) => !known.has(text)).map((text) => `new text ${text}`),
    ...(lines.filter((line) => /^@(start|end)(wbs|kanban)/.test(line)).length === 2 ? [] : ["start and end lines"]),
    ...(lines[0]!.slice(6) === lines.filter(Boolean).at(-1)!.slice(4) ? [] : ["start and end differ"]),
  ];
}

function check(seed: number, eol: string): { tickable: number; joined: number } {
  const next = random(seed * 7919 + 17);
  const numbers = { column: 0, card: 0, sub: 0 };
  const board = newBoard(next, numbers);
  const changed = JSON.parse(JSON.stringify(board)) as Board;
  for (let step = 1 + next(8); step > 0; step -= 1) change(changed, next, numbers);
  const before = write(board, eol);
  const after = write(changed, eol);
  if (contents(before).errors.length || contents(after).errors.length) return { tickable: 0, joined: 0 };
  const groups = buildReviewGroups(before, after, "kanban");
  const at = `seed ${seed}\n${before}\n---\n${after}`;
  const all = new Set(groups.map((group) => group.id));
  expect(applyReviewGroups(before, groups, all), at).toBe(after);
  expect(applyReviewGroups(before, groups, new Set()), at).toBe(before);
  // A board that can be read is never shown in parts.
  expect(
    groups.filter((group) => group.title.includes("(part")),
    at,
  ).toEqual([]);
  const tickable = groups.filter(isSelectableGroup);
  // Every subset of a few changes; of many, each alone and all but each.
  const subsets =
    tickable.length <= 6
      ? Array.from({ length: 1 << tickable.length }, (_, bits) => tickable.filter((_, i) => bits & (1 << i)))
      : tickable.flatMap((group) => [[group], tickable.filter((other) => other !== group)]);
  for (const chosen of subsets)
    expect(
      faults(before, after, groups, chosen),
      `${at}\nticked: ${chosen.map((group) => group.title).join(" | ")}`,
    ).toEqual([]);
  for (const group of tickable) {
    const moved = /^Card "(\w+)[^"]*" moved from \w+[^"]*? to (\w+) arrange the venue booking$/.exec(group.title);
    if (!moved) continue;
    const places = contents(applyReviewGroups(before, groups, new Set([group.id]))).places;
    const [, card, column] = moved;
    // The column may still have its old name, when the rename is a change of its own.
    const old = new RegExp(`Column "(\\w+)[^"]*" (?:moved and )?renamed to "${column} `).exec(
      groups.map((item) => item.detail).join(" "),
    )?.[1];
    if (before.split(`${card} `).length === 2)
      expect(
        [`card ${card} in ${column}`, `card ${card} in ${old}`].filter((p) => places.includes(p)),
        at,
      ).toHaveLength(1);
  }
  return { tickable: tickable.length, joined: groups.filter((group) => group.more).length };
}

/** Raise this to search further after a change to the matching or the ties. */
const SEEDS = 400;

describe("applying ticked changes of generated boards", () => {
  it.each([
    ["LF", "\n"],
    ["CRLF", "\r\n"],
  ])("never loses, doubles or misplaces an item (%s)", (_name, eol) => {
    let tickable = 0;
    let joined = 0;
    for (let seed = 1; seed <= SEEDS; seed += 1) {
      const found = check(seed, eol);
      tickable += found.tickable;
      joined += found.joined;
    }
    // The boards are varied enough to mean something.
    expect(tickable).toBeGreaterThan(200);
    expect(joined).toBeGreaterThan(20);
  });
});
