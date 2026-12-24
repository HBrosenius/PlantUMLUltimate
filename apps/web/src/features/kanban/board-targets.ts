/** Puts a hit box behind every node found in the rendered board, and reads the boxes back for dragging. */
import { visualColumns, type KanbanBoard } from "@plantuml-studio/diagram-kanban";
import { boardTitlesOnly } from "../../render/board-detail";
import { shortenBoard } from "../../render/board-short";
import { BOX, LANE, NODE } from "./board-layout";
import { matchBoard, svgShapes, type BoardSegment, type ShapeBounds } from "./board-svg";
import type { Area, ColumnArea } from "./board-drop";
import { cardTitle, columnTitle, count } from "./kanban-text";

export type BoardItem = "title" | "column" | "card";

const NS = "http://www.w3.org/2000/svg";
export const ID = "data-wbs-node-id";
/** On the box, the words and the hit box of an item, to draw them as one. */
export const PART = "data-kanban-part";

interface Described {
  id: string;
  kind: BoardItem;
  /** Undefined for a sub-item: its box belongs to the card, which is the one named and focused. */
  name: string | undefined;
}

/** What every node of the board stands for. A sub-item stands for its card. */
function describe(board: KanbanBoard): Map<string, Described> {
  const items = new Map<string, Described>();
  const root = board.tree.roots[0];
  if (root) items.set(root.id, { id: root.id, kind: "title", name: `Board title ${board.title || "(no title)"}` });
  for (const column of board.columns) {
    const limit = column.limit === undefined ? "" : `, limit ${column.limit}`;
    items.set(column.id, {
      id: column.id,
      kind: "column",
      name: `Column ${columnTitle(column)}, ${count(column.cards.length, "card")}${limit}`,
    });
    column.cards.forEach((card, index) => {
      const label = card.label && card.text ? `, ${card.label}` : "";
      items.set(card.id, {
        id: card.id,
        kind: "card",
        name: `Card ${cardTitle(card)}${label}, ${columnTitle(column)}, ${index + 1} of ${column.cards.length}`,
      });
    });
  }
  const parents = new Map(board.tree.nodes.map((node) => [node.id, node.parentId]));
  for (const node of board.tree.nodes) {
    let parent = node.parentId;
    while (parent && !items.has(parent)) parent = parents.get(parent);
    const owner = parent ? items.get(parent) : undefined;
    if (!items.has(node.id) && owner) items.set(node.id, { ...owner, name: undefined });
  }
  return items;
}

/** The card, column or title a node id stands for, which for a sub-item is its card. */
export function boardItem(board: KanbanBoard, id: string | undefined) {
  return id ? describe(board).get(id) : undefined;
}

/** The smallest area around them all. A loop, as a spread of a very long list overflows the stack. */
function around(boxes: Iterable<Area>): Area {
  const area = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const box of boxes) {
    area.left = Math.min(area.left, box.left);
    area.top = Math.min(area.top, box.top);
    area.right = Math.max(area.right, box.right);
    area.bottom = Math.max(area.bottom, box.bottom);
  }
  return area;
}

/** The laid-out picture says which node every element belongs to; the engine's own picture has to be read. */
function segmentsOf(svg: Element, board: KanbanBoard): Map<string, BoardSegment<SVGGraphicsElement>> {
  const marked = svg.querySelectorAll<SVGGraphicsElement>(`[${NODE}]`);
  // Not laid out: the engine's picture has the words of the cards as it was given them.
  if (!marked.length) return matchBoard(shortenBoard(board, boardTitlesOnly()), svgShapes(svg, ".kanban-hit"));
  const found = new Map<string, BoardSegment<SVGGraphicsElement>>();
  for (const element of marked) {
    const id = element.getAttribute(NODE)!;
    let segment = found.get(id);
    if (!segment) found.set(id, (segment = { box: undefined, texts: [] }));
    if (element.hasAttribute(BOX)) {
      const bounds = Object.fromEntries(
        ["x", "y", "width", "height"].map((name) => [name, Number(element.getAttribute(name))]),
      ) as unknown as ShapeBounds;
      segment.box = { bounds, element };
    } else if (element.localName === "text")
      segment.texts.push({ element, text: element.textContent ?? "", y: Number(element.getAttribute("y")) });
  }
  return found;
}

export function bindBoard(host: Element, board: KanbanBoard): void {
  host.querySelectorAll(".kanban-hit").forEach((item) => item.remove());
  const svg = host.querySelector("svg");
  if (!svg) return;
  const items = describe(board);
  const found = segmentsOf(svg, board);
  // Words, icons and the limit's mark of a laid-out board; those of a sub-item stand for its card.
  for (const element of svg.querySelectorAll(`[${NODE}]:not([${BOX}])`)) {
    const item = items.get(element.getAttribute(NODE)!);
    if (!item) continue;
    element.setAttribute(ID, item.id);
    element.setAttribute(PART, item.id);
  }
  for (const [nodeId, segment] of found) {
    const item = items.get(nodeId);
    if (!item) continue;
    let bounds = segment.box?.bounds;
    if (!bounds) {
      if (!segment.texts.length) continue;
      const words = around(
        segment.texts.map((text) => {
          const { x, y, width, height } = text.element.getBBox();
          return { left: x, top: y, right: x + width, bottom: y + height };
        }),
      );
      bounds = {
        x: words.left - 8,
        y: words.top - 6,
        width: words.right - words.left + 16,
        height: words.bottom - words.top + 12,
      };
    }
    for (const text of segment.texts) {
      text.element.setAttribute(ID, item.id);
      text.element.setAttribute(PART, item.id);
    }
    segment.box?.element.setAttribute(PART, item.id);
    const hit = document.createElementNS(NS, "rect");
    for (const [key, value] of Object.entries({ ...bounds, rx: 6, class: "kanban-hit" }))
      hit.setAttribute(key, String(value));
    hit.setAttribute(ID, item.id);
    hit.setAttribute(PART, item.id);
    hit.setAttribute("data-kanban", item.kind);
    if (item.name) {
      hit.setAttribute("tabindex", "0");
      hit.setAttribute("role", "button");
      hit.setAttribute("aria-label", item.name);
    }
    // Behind the words, so a link in a card can still be followed.
    if (segment.box) segment.box.element.after(hit);
    else segment.texts[0]!.element.before(hit);
  }
}

/** The element that takes focus for an item, if it was found in the picture. */
export const itemElement = (host: Element, id: string) =>
  host.querySelector<SVGElement>(`.kanban-hit[${ID}="${id}"][tabindex]`);

/** The columns on screen. `complete` is false when a column is missing, and then columns can't be reordered. */
export function boardAreas(host: Element, board: KanbanBoard): { columns: ColumnArea[]; complete: boolean } {
  // One pass over the hit boxes: a look-up per card would be quadratic on a large board.
  const hits = new Map<string, DOMRect[]>();
  for (const hit of host.querySelectorAll(".kanban-hit")) {
    const id = hit.getAttribute(ID)!;
    const list = hits.get(id);
    if (list) list.push(hit.getBoundingClientRect());
    else hits.set(id, [hit.getBoundingClientRect()]);
  }
  const areaOf = (id: string) => {
    const boxes = hits.get(id);
    return boxes && around(boxes);
  };
  const lanes = new Map(
    [...host.querySelectorAll(`[${LANE}]`)].map((lane) => [lane.getAttribute(LANE)!, lane.getBoundingClientRect()]),
  );
  const columns: ColumnArea[] = [];
  for (const column of visualColumns(board)) {
    const head = areaOf(column.id);
    const lane = lanes.get(column.id);
    if (head)
      columns.push({
        id: column.id,
        head,
        ...(lane ? { lane } : {}),
        cards: column.cards.map((card) => ({ id: card.id, area: areaOf(card.id) })),
      });
  }
  return { columns, complete: columns.length === board.columns.length };
}
