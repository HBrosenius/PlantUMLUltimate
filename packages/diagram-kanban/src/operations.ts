/**
 * Board edits, built on the WBS tree operations. Each one is pure: it takes the source and returns a new source.
 *
 * Every edit is checked by reading the result again and comparing it with the board it should give. An edit that
 * would change anything else (a text that reads as a label, a line that ends a card early) is refused, so nothing
 * is lost. The same comparison tells which id each item has afterwards, as ids follow positions.
 */
import {
  deleteWbsNode,
  insertWbsNode,
  moveWbsSubtree,
  updateWbsNode,
  type WbsNode,
  type WbsNodeInput,
} from "@plantuml-studio/diagram-wbs";
import type { KanbanBoard, KanbanColumn } from "./model";
import { cardContent, nodeText, parseKanban, splitColumnName } from "./parser";

export interface KanbanEdit {
  /** The source after the edit; the source given when it was refused or changed nothing. */
  source: string;
  /** Why the edit was refused, for the person to read. */
  error?: string;
  /** The id of the added, edited or moved item in the new source. */
  id?: string;
  /** Old id to new id for every item that is still there. */
  ids?: Map<string, string>;
}

/** A label, a colour, or `""` to remove it. An absent key leaves it as it is. */
export interface KanbanCardChange {
  text?: string;
  label?: string;
  color?: string;
}

/** A node of the board as plain data: everything an edit must keep. */
interface Snap {
  id: string;
  text: string;
  limit?: number | undefined;
  label: string;
  color: string;
  /** Link, icon, text colour, alias and box: kept by every edit. */
  extra: string;
  side: string;
  children: Snap[];
}

const extraOf = (node: WbsNode) =>
  JSON.stringify([node.alias ?? "", node.link ?? "", node.icon ?? "", node.textColor ?? "", Boolean(node.boxless)]);

function snapshot(board: KanbanBoard): Snap {
  const nodes = board.tree.nodes;
  const root = board.tree.roots[0]!;
  const children = new Map<string, WbsNode[]>();
  for (const node of nodes) {
    if (!node.parentId) continue;
    const list = children.get(node.parentId);
    if (list) list.push(node);
    else children.set(node.parentId, [node]);
  }
  const snap = (node: WbsNode): Snap => {
    const column = node.parentId === root.id ? splitColumnName(nodeText(node)) : undefined;
    const card = node.depth === 3 ? cardContent(node) : undefined;
    return {
      id: node.id,
      text: node.id === root.id ? board.title : (column?.name ?? card?.text ?? nodeText(node)),
      limit: column?.limit,
      label: node.id === root.id ? "" : ((card ? card.label : node.stereotype) ?? ""),
      color: node.color ?? "",
      extra: extraOf(node),
      side: node.side,
      children: (children.get(node.id) ?? []).map(snap),
    };
  };
  return snap(root);
}

/** Compares two snapshots apart from ids, and collects how the ids map. Sides are compared for columns only. */
function same(expected: Snap, actual: Snap, depth: number, ids: Map<string, string>): boolean {
  if (
    expected.text !== actual.text ||
    expected.limit !== actual.limit ||
    expected.label !== actual.label ||
    expected.color !== actual.color ||
    expected.extra !== actual.extra ||
    expected.children.length !== actual.children.length ||
    (depth === 1 && expected.side !== actual.side)
  )
    return false;
  if (expected.id) ids.set(expected.id, actual.id);
  // The order of left and right columns in the source says nothing about each other (see `visualColumns`).
  const order = (items: Snap[]) =>
    depth === 0
      ? [...items.filter((item) => item.side === "left"), ...items.filter((item) => item.side !== "left")]
      : items;
  const after = order(actual.children);
  return order(expected.children).every((child, index) => same(child, after[index]!, depth + 1, ids));
}

/** Columns in the order they are drawn: left-side (`--`) columns come first, the last of them leftmost. */
export function visualColumns(board: KanbanBoard): KanbanColumn[] {
  const side = new Map(board.tree.nodes.map((node) => [node.id, node.side]));
  const left = board.columns.filter((column) => side.get(column.id) === "left");
  return [...left.reverse(), ...board.columns.filter((column) => side.get(column.id) !== "left")];
}

const NEW = "";
const blank = (text: string, over: Partial<Snap> = {}): Snap => ({
  id: NEW,
  text,
  label: "",
  color: "",
  extra: JSON.stringify(["", "", "", "", false]),
  side: "right",
  children: [],
  ...over,
});

const refuse = (source: string, error: string): KanbanEdit => ({ source, error });
const unchanged = (source: string, board: KanbanBoard, id?: string): KanbanEdit => ({
  source,
  ...(id ? { id } : {}),
  ids: new Map(board.tree.nodes.map((node) => [node.id, node.id])),
});

/** A board that the edits can work on. */
function editable(source: string): { board: KanbanBoard } | { error: string } {
  let board: KanbanBoard;
  try {
    board = parseKanban(source);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "The board could not be read." };
  }
  const nodes = board.tree.nodes;
  if (board.tree.roots.length !== 1 || nodes[0]?.depth !== 1)
    return { error: "A board has one title line. Fix that in the source." };
  const broken = ["missing-end", "missing-parent", "unclosed-text"];
  if (board.tree.diagnostics.some((item) => broken.includes(item.code!)))
    return { error: "Fix the errors in the source first." };
  return { board };
}

/**
 * Reads `next` and checks it against the expected board. `expected` is the snapshot of the old board with the
 * change applied; `pick` returns the item the caller wants the new id of.
 */
function checked(
  source: string,
  next: string,
  expected: Snap,
  pick: (root: Snap) => Snap | undefined,
  refusal: string,
): KanbanEdit {
  if (next === source) return refuse(source, refusal);
  let actual: Snap;
  const ids = new Map<string, string>();
  try {
    const board = parseKanban(next);
    if (board.tree.roots.length !== 1) return refuse(source, refusal);
    actual = snapshot(board);
  } catch {
    return refuse(source, refusal);
  }
  const wanted = pick(expected);
  const found: { id?: string } = {};
  const seek = (left: Snap, right: Snap) => {
    if (left === wanted) found.id = right.id;
  };
  if (!same(expected, actual, 0, ids)) return refuse(source, refusal);
  if (wanted) {
    const walk = (left: Snap, right: Snap, depth: number) => {
      seek(left, right);
      const order = (items: Snap[]) =>
        depth === 0
          ? [...items.filter((item) => item.side === "left"), ...items.filter((item) => item.side !== "left")]
          : items;
      const after = order(right.children);
      order(left.children).forEach((child, index) => walk(child, after[index]!, depth + 1));
    };
    walk(expected, actual, 0);
  }
  return { source: next, ids, ...(found.id ? { id: found.id } : {}) };
}

const nodeOf = (board: KanbanBoard, id: string) => board.tree.nodes.find((node) => node.id === id);
const columnOf = (board: KanbanBoard, id: string) => board.columns.find((column) => column.id === id);
const cardOf = (board: KanbanBoard, id: string) => {
  for (const column of board.columns) {
    const index = column.cards.findIndex((card) => card.id === id);
    if (index >= 0) return { column, card: column.cards[index]!, index };
  }
  return undefined;
};

const clampIndex = (index: number | undefined, length: number) =>
  index === undefined || !Number.isFinite(index) ? length : Math.max(0, Math.min(length, Math.trunc(index)));

const inputOf = (node: WbsNode): WbsNodeInput => ({
  label: nodeText(node),
  ...(node.color ? { color: node.color } : {}),
  ...(node.textColor ? { textColor: node.textColor } : {}),
  ...(node.stereotype ? { stereotype: node.stereotype } : {}),
  ...(node.link ? { link: node.link } : {}),
  ...(node.icon ? { icon: node.icon } : {}),
});

/** Rewrites one node's lines, keeping the indentation in front of the marker. */
function rewrite(source: string, node: WbsNode, value: WbsNodeInput): string {
  const indent = /^[ \t]*/.exec(source.slice(node.sourceRange.from, node.sourceRange.to))![0];
  const next = updateWbsNode(source, node, value);
  return `${next.slice(0, node.sourceRange.from)}${indent}${next.slice(node.sourceRange.from)}`;
}

/** Why a card text cannot be written, or the text as it is written. */
function cardText(text: string): { text: string } | { error: string } {
  const value = text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .trim();
  if (!value) return { error: "A card needs some text." };
  const lines = value.split("\n");
  // The reader takes a `;` at the end of a single line as the end of a long form, and would drop it.
  if (lines.length === 1 && value.endsWith(";")) return { error: "A card of one line can't end with a semicolon." };
  if (lines.slice(0, -1).some((line) => /;\s*(?:<<[^<>]*>>\s*)?(?:#[\w-]+)?$/.test(line)))
    return { error: "Only the last line of a card can end with a semicolon." };
  if (lines.some((line) => /^@(?:start|end)/i.test(line))) return { error: "A line can't start with @start or @end." };
  return { text: value };
}

function cardLabel(label: string): { label: string } | { error: string } {
  const value = label.trim();
  return /[<>\r\n]/.test(value) ? { error: "A label can't contain < or >." } : { label: value };
}

function cardColor(color: string): { color: string } | { error: string } {
  const value = color.trim();
  if (!value) return { color: "" };
  if (!/^#?[\w-]+$/.test(value)) return { error: "Write a colour name or a hex value such as #FFCC00." };
  return { color: value.startsWith("#") ? value : `#${value}` };
}

const columnText = (name: string, limit: number | undefined) =>
  limit === undefined ? name : `${name} (max ${limit})`.trim();

const oneLine = (text: string) => text.replace(/\s*[\r\n]+\s*/g, " ").trim();

const TEXT_REFUSED =
  "That text can't be written on a card as it is. A label is written as <<name>>: use the Label field.";
const NAME_REFUSED = "That name can't be written as it is.";

export function setBoardTitle(source: string, title: string): KanbanEdit {
  const read = editable(source);
  if ("error" in read) return refuse(source, read.error);
  const { board } = read;
  const value = oneLine(title);
  if (value === board.title) return unchanged(source, board, board.tree.roots[0]!.id);
  const root = board.tree.roots[0]!;
  const line = source.slice(root.sourceRange.from, root.sourceRange.to);
  const carriage = line.endsWith("\r") ? "\r" : "";
  const prefix = /^[ \t]*[*+-]+(?:\([A-Za-z_][\w-]*\))?(?:\[#[\w-]+\])?_?/.exec(line)![0];
  // With no title the line is only its marker, `*`.
  const written = `${prefix}${value ? ` ${value}` : ""}${carriage}`;
  const next = `${source.slice(0, root.sourceRange.from)}${written}${source.slice(root.sourceRange.to)}`;
  const expected = snapshot(board);
  expected.text = value;
  return checked(source, next, expected, (snap) => snap, "That title can't be written as it is.");
}

/**
 * Adds a column at a position in the drawn order; at the end without one. A name that ends in "(max 3)" sets the
 * limit when none is given.
 */
export function addColumn(source: string, name: string, limit?: number, index?: number): KanbanEdit {
  const read = editable(source);
  if ("error" in read) return refuse(source, read.error);
  const { board } = read;
  let value = oneLine(name);
  let max = limit;
  if (max === undefined) {
    const split = splitColumnName(value);
    value = split.name;
    max = split.limit;
  }
  if (!value) return refuse(source, "A column needs a name.");
  if (max !== undefined && !(Number.isSafeInteger(max) && max >= 0))
    return refuse(source, "A limit is a whole number, 0 or more.");
  const root = board.tree.roots[0]!;
  const next = insertWbsNode(source, board.tree, { label: columnText(value, max) }, root);
  const expected = snapshot(board);
  const added = blank(value, { limit: max });
  expected.children.push(added);
  const result = checked(source, next, expected, () => added, NAME_REFUSED);
  if (result.error || index === undefined) return result;
  const moved = moveColumn(result.source, result.id!, index);
  if (moved.error) return moved;
  const ids = new Map(
    [...result.ids!].flatMap(([from, to]) => (moved.ids!.has(to) ? [[from, moved.ids!.get(to)!]] : [])) as [
      string,
      string,
    ][],
  );
  return { ...moved, ids };
}

function writeColumn(source: string, board: KanbanBoard, columnId: string, name: string, limit: number | undefined) {
  const node = nodeOf(board, columnId)!;
  const next = rewrite(source, node, { ...inputOf(node), label: columnText(name, limit) });
  const expected = snapshot(board);
  const item = expected.children.find((child) => child.id === columnId)!;
  // A name left without a limit that ends in "(max N)" is that limit: it is the same text.
  const read = limit === undefined ? splitColumnName(name) : { name, limit };
  item.text = read.name;
  item.limit = read.limit;
  return checked(source, next, expected, () => item, NAME_REFUSED);
}

export function renameColumn(source: string, columnId: string, name: string): KanbanEdit {
  const read = editable(source);
  if ("error" in read) return refuse(source, read.error);
  const column = columnOf(read.board, columnId);
  if (!column) return refuse(source, "That column is no longer there.");
  const value = oneLine(name);
  if (!value) return refuse(source, "A column needs a name.");
  if (value === column.name) return unchanged(source, read.board, columnId);
  return writeColumn(source, read.board, columnId, value, column.limit);
}

export function setColumnLimit(source: string, columnId: string, limit: number | undefined): KanbanEdit {
  const read = editable(source);
  if ("error" in read) return refuse(source, read.error);
  const column = columnOf(read.board, columnId);
  if (!column) return refuse(source, "That column is no longer there.");
  if (limit !== undefined && !(Number.isSafeInteger(limit) && limit >= 0))
    return refuse(source, "A limit is a whole number, 0 or more.");
  if (limit === column.limit) return unchanged(source, read.board, columnId);
  if (limit === undefined && !column.name) return refuse(source, "Give the column a name before removing its limit.");
  return writeColumn(source, read.board, columnId, column.name, limit);
}

/** Sets the colour of a column (`**[#red] Doing`), or removes it with `""`. */
export function setColumnColor(source: string, columnId: string, colorValue: string): KanbanEdit {
  const read = editable(source);
  if ("error" in read) return refuse(source, read.error);
  const { board } = read;
  const column = columnOf(board, columnId);
  if (!column) return refuse(source, "That column is no longer there.");
  const color = cardColor(colorValue);
  if ("error" in color) return refuse(source, color.error);
  const node = nodeOf(board, columnId)!;
  if (color.color === (node.color ?? "")) return unchanged(source, board, columnId);
  const next = rewrite(source, node, {
    ...inputOf(node),
    label: columnText(column.name, column.limit),
    color: color.color,
  });
  const expected = snapshot(board);
  const item = expected.children.find((child) => child.id === columnId)!;
  item.color = color.color;
  return checked(source, next, expected, () => item, "That colour can't be written on the column.");
}

/** Removes a column with its cards, and the arrows that touch them. */
export function deleteColumn(source: string, columnId: string): KanbanEdit {
  const read = editable(source);
  if ("error" in read) return refuse(source, read.error);
  const { board } = read;
  if (!columnOf(board, columnId)) return refuse(source, "That column is no longer there.");
  const next = deleteWbsNode(source, board.tree, nodeOf(board, columnId)!);
  const expected = snapshot(board);
  expected.children = expected.children.filter((child) => child.id !== columnId);
  return checked(source, next, expected, () => undefined, "The column could not be deleted.");
}

/** Moves a column to `index` in the drawn order, counted without the column itself. */
export function moveColumn(source: string, columnId: string, index: number): KanbanEdit {
  const read = editable(source);
  if ("error" in read) return refuse(source, read.error);
  const { board } = read;
  const column = columnOf(board, columnId);
  if (!column) return refuse(source, "That column is no longer there.");
  const drawn = visualColumns(board);
  const others = drawn.filter((item) => item.id !== columnId);
  const at = clampIndex(index, others.length);
  if (drawn.indexOf(column) === at) return unchanged(source, board, columnId);
  const node = nodeOf(board, columnId)!;
  const sideOf = (item: KanbanColumn) => nodeOf(board, item.id)!.side;
  const lefts = others.filter((item) => sideOf(item) === "left").length;
  // Between the last left and the first right column, the column keeps its side.
  const side = at < lefts ? "left" : at > lefts ? "right" : node.side === "left" ? "left" : "right";
  const before =
    side === "left"
      ? // Left columns are drawn in reverse source order.
        others.slice(0, lefts).reverse()[lefts - at]
      : others.slice(lefts)[at - lefts];
  const next = moveWbsSubtree(
    source,
    board.tree,
    node,
    board.tree.roots[0],
    before ? nodeOf(board, before.id) : undefined,
    side === "left" ? "left" : node.marker[0] === "+" || node.marker[0] === "-" ? "right" : undefined,
  );
  const expected = snapshot(board);
  const moved = expected.children.find((child) => child.id === columnId)!;
  moved.side = side;
  const rest = expected.children.filter((child) => child.id !== columnId);
  const position = before ? rest.findIndex((child) => child.id === before.id) : rest.length;
  rest.splice(position, 0, moved);
  expected.children = rest;
  return checked(source, next, expected, () => moved, "The column could not be moved there.");
}

/** Adds a card to a column, at `index` among its cards or last. */
export function addCard(
  source: string,
  columnId: string,
  value: { text: string; label?: string; color?: string },
  index?: number,
): KanbanEdit {
  const read = editable(source);
  if ("error" in read) return refuse(source, read.error);
  const { board } = read;
  const column = columnOf(board, columnId);
  if (!column) return refuse(source, "Add a column first.");
  const text = cardText(value.text);
  if ("error" in text) return refuse(source, text.error);
  const label = cardLabel(value.label ?? "");
  if ("error" in label) return refuse(source, label.error);
  const color = cardColor(value.color ?? "");
  if ("error" in color) return refuse(source, color.error);
  const next = insertWbsNode(
    source,
    board.tree,
    { label: text.text, stereotype: label.label, color: color.color },
    nodeOf(board, columnId),
  );
  const expected = snapshot(board);
  const added = blank(text.text, { label: label.label, color: color.color });
  expected.children.find((child) => child.id === columnId)!.children.push(added);
  const result = checked(source, next, expected, () => added, TEXT_REFUSED);
  if (result.error || index === undefined || index >= column.cards.length) return result;
  const moved = moveCard(result.source, result.id!, result.ids!.get(columnId)!, index);
  if (moved.error) return moved;
  const ids = new Map(
    [...result.ids!].flatMap(([from, to]) => (moved.ids!.has(to) ? [[from, moved.ids!.get(to)!]] : [])) as [
      string,
      string,
    ][],
  );
  return { ...moved, ids };
}

export function editCard(source: string, cardId: string, change: KanbanCardChange): KanbanEdit {
  const read = editable(source);
  if ("error" in read) return refuse(source, read.error);
  const { board } = read;
  const found = cardOf(board, cardId);
  if (!found) return refuse(source, "That card is no longer there.");
  const node = nodeOf(board, cardId)!;
  const current = cardContent(node);
  const text =
    change.text === undefined || change.text === current.text ? { text: current.text } : cardText(change.text);
  if ("error" in text) return refuse(source, text.error);
  const label = change.label === undefined ? { label: current.label ?? "" } : cardLabel(change.label);
  if ("error" in label) return refuse(source, label.error);
  const color = change.color === undefined ? { color: node.color ?? "" } : cardColor(change.color);
  if ("error" in color) return refuse(source, color.error);
  if (text.text === current.text && label.label === (current.label ?? "") && color.color === (node.color ?? ""))
    return unchanged(source, board, cardId);
  if (!text.text && !label.label) return refuse(source, "A card needs some text.");
  const next = rewrite(source, node, {
    ...inputOf(node),
    label: text.text,
    stereotype: label.label,
    color: color.color,
  });
  const expected = snapshot(board);
  const item = expected.children.flatMap((child) => child.children).find((child) => child.id === cardId)!;
  item.text = text.text;
  item.label = label.label;
  item.color = color.color;
  return checked(source, next, expected, () => item, TEXT_REFUSED);
}

/** Removes a card with its sub-items. */
export function deleteCard(source: string, cardId: string): KanbanEdit {
  const read = editable(source);
  if ("error" in read) return refuse(source, read.error);
  const { board } = read;
  if (!cardOf(board, cardId)) return refuse(source, "That card is no longer there.");
  const next = deleteWbsNode(source, board.tree, nodeOf(board, cardId)!);
  const expected = snapshot(board);
  for (const column of expected.children) column.children = column.children.filter((child) => child.id !== cardId);
  return checked(source, next, expected, () => undefined, "The card could not be deleted.");
}

/**
 * Moves a card, with its sub-items, to `index` among the cards of `columnId`, counted without the card itself. It
 * takes the marker of its new column.
 */
export function moveCard(source: string, cardId: string, columnId: string, index?: number): KanbanEdit {
  const read = editable(source);
  if ("error" in read) return refuse(source, read.error);
  const { board } = read;
  const found = cardOf(board, cardId);
  const column = columnOf(board, columnId);
  if (!found) return refuse(source, "That card is no longer there.");
  if (!column) return refuse(source, "That column is no longer there.");
  const others = column.cards.filter((card) => card.id !== cardId);
  const at = clampIndex(index, others.length);
  if (found.column.id === columnId && found.index === at) return unchanged(source, board, cardId);
  const before = others[at];
  const next = moveWbsSubtree(
    source,
    board.tree,
    nodeOf(board, cardId)!,
    nodeOf(board, columnId),
    before ? nodeOf(board, before.id) : undefined,
  );
  const expected = snapshot(board);
  const from = expected.children.find((child) => child.id === found.column.id)!;
  const moved = from.children.find((child) => child.id === cardId)!;
  from.children = from.children.filter((child) => child !== moved);
  expected.children.find((child) => child.id === columnId)!.children.splice(at, 0, moved);
  return checked(source, next, expected, () => moved, "The card could not be moved there.");
}
