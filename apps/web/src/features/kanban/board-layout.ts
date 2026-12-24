/**
 * Draws the engine's picture of a board as a board: lanes side by side with the cards inside them. The engine lays a
 * board out as a tree (WBS); it still draws all the words, so rich text, links, colours and the person's own style
 * stay, and only places change. When a part of the picture can't be assigned with certainty, the engine's picture is
 * returned as it is: nothing is ever dropped or put in another card.
 */
import { parseKanban, visualColumns, type KanbanBoard, type KanbanColumn } from "@plantuml-studio/diagram-kanban";
import { shortenBoard } from "../../render/board-short";
import { drawOrder, matchBoard, svgShapes } from "./board-svg";
import { extentOf, leaves, move, num, paintsNothing, textWidth, Unplaceable, type Extent } from "./board-shapes";

/** The space around the whole picture, inside a lane, between lanes, between cards and above a sub-item. */
const MARGIN = 10;
const PADDING = 10;
const GAP = 12;
const CARD_GAP = 8;
const SUB_GAP = 4;
const SUB_INDENT = 8;
const TAG_ROW = 14;
const BADGE_ROW = 18;
const LANE_FILL = "#F1F5F9";
/** The column colour of the board look; a column with it blends into its lane, any other colour is kept. */
const COLUMN_FILL = "#E2E8F0";
const TAGS: Record<string, string> = { blocked: "Blocked", high: "High", done: "Done" };
const SURROUNDINGS = new Set(["header", "title", "legend", "caption", "footer"]);
const NS = "http://www.w3.org/2000/svg";

/** On every element of a card, column or the title, the node it belongs to. */
export const NODE = "data-kanban-node";
/** On the box of that node. */
export const BOX = "data-kanban-box";
/** On the lane of a column, the column's node. */
export const LANE = "data-kanban-lane";

interface Item {
  id: string;
  box: Element | undefined;
  /** The elements that move with the node, its box among them. */
  parts: Element[];
}

interface Picture {
  items: Map<string, Item>;
  /** Connectors, which the board does not draw. */
  connectors: Element[];
  surroundings: Element[];
  background: Element | undefined;
}

const inside = (box: Extent, area: Extent) =>
  area.left >= box.left - 1 && area.right <= box.right + 1 && area.top >= box.top - 1 && area.bottom <= box.bottom + 1;

/** Gives every element of the picture to one node, or to the surroundings. */
function assign(svg: Element, board: KanbanBoard): Picture {
  const roots = [...svg.children].filter((child) => child.localName !== "defs" && child.localName !== "title");
  const page = svg
    .getAttribute("viewBox")!
    .split(/[\s,]+/)
    .map(Number);
  if (roots.length !== 1 || roots[0]!.localName !== "g") throw new Unplaceable();
  const nodes = drawOrder(board);
  const items: Item[] = [];
  const picture: Picture = { items: new Map(), connectors: [], surroundings: [], background: undefined };
  let open: { item: Item; area: Extent | undefined } | undefined;
  for (const child of [...roots[0]!.children]) {
    if (child.localName === "g" && SURROUNDINGS.has(child.getAttribute("class") ?? "")) {
      picture.surroundings.push(child);
      open = undefined;
      continue;
    }
    const parts = leaves(child);
    if (!parts.length) throw new Unplaceable();
    // A line outside every box connects two of them. The engine gives it the line colour of a labelled card.
    const loose = child.localName === "line" && !(open && (!open.area || inside(open.area, extentOf(child))));
    if (loose || parts.every(paintsNothing)) {
      picture.connectors.push(child);
      open = undefined;
      continue;
    }
    const rect = child.localName === "rect";
    const areas = parts.map(extentOf);
    if (
      rect &&
      areas[0]!.right - areas[0]!.left > page[2]! * 0.97 &&
      areas[0]!.bottom - areas[0]!.top > page[3]! * 0.97
    ) {
      if (items.length || picture.background) throw new Unplaceable();
      picture.background = child;
      continue;
    }
    if (open && (!open.area || areas.every((area) => inside(open!.area!, area))) && !(rect && !open.area)) {
      open.item.parts.push(...parts);
      continue;
    }
    const node = nodes[items.length];
    if (!node || node.boxed !== rect) throw new Unplaceable();
    const item = { id: node.id, box: rect ? child : undefined, parts: [...parts] };
    items.push(item);
    open = { item, area: rect ? areas[0] : undefined };
  }
  if (items.length !== nodes.length) throw new Unplaceable();
  for (const item of items) picture.items.set(item.id, item);
  agrees(svg, board, picture.items);
  return picture;
}

/** The words must agree with the drawing order: every node the words alone can place must be where it was put. */
function agrees(svg: Element, board: KanbanBoard, items: ReadonlyMap<string, Item>) {
  for (const [id, segment] of matchBoard(board, svgShapes(svg, "[data-none]"))) {
    const item = items.get(id);
    const element = segment.box?.element ?? segment.texts[0]?.element;
    if (element && !item?.parts.includes(element)) throw new Unplaceable();
  }
}

/** The box of a node, or for one drawn without a box, its words with the room a box would give them. */
function frame(item: Item): Extent {
  if (item.box) return extentOf(item.box);
  const areas = item.parts.map((part) => {
    const area = extentOf(part);
    if (part.localName !== "text") return area;
    const size = num(part, "font-size");
    return { ...area, top: area.top - size, bottom: area.bottom + size * 0.3 };
  });
  const words = areas.reduce((all, area) => ({
    left: Math.min(all.left, area.left),
    top: Math.min(all.top, area.top),
    right: Math.max(all.right, area.right),
    bottom: Math.max(all.bottom, area.bottom),
  }));
  return { left: words.left - 8, top: words.top - 6, right: words.right + 8, bottom: words.bottom + 6 };
}

/** The width a node needs; a node without a box is as wide as the engine wraps its words. */
const widthOf = (item: Item) => (item.box ? num(item.box, "width") : 0);

/** Takes the raw "(max 3)" out of a column's heading; its count is shown instead. Returns the height that frees. */
function removeLimit(head: Item): { removed: boolean; freed: number } {
  const texts = head.parts.filter((part) => part.localName === "text");
  let tail = "";
  for (let at = texts.length - 1; at >= 0 && tail.length < 24; at -= 1) {
    tail = (texts[at]!.textContent ?? "").replace(/\s+/g, "") + tail;
    if (!/^\(max\d+\)$/i.test(tail)) continue;
    while (at > 0 && !(texts[at - 1]!.textContent ?? "").trim()) at -= 1;
    const gone = texts.slice(at);
    const last = (list: Element[]) => Math.max(...list.map((text) => num(text, "y")));
    const freed = at > 0 ? last(texts) - last(texts.slice(0, at)) : 0;
    for (const text of gone) {
      head.parts.splice(head.parts.indexOf(text), 1);
      const parent = text.parentElement!;
      text.remove();
      // A link whose words are all gone goes with them.
      if (parent.localName === "a" && !parent.querySelector("text, path, rect, image")) parent.remove();
    }
    return { removed: true, freed };
  }
  return { removed: false, freed: 0 };
}

function element(document: Document, name: string, attributes: Record<string, string | number>, text?: string) {
  const node = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  if (text !== undefined) node.textContent = text;
  return node;
}

/** A small word on the board, in the font and colour of the words it belongs to. */
function note(beside: Element | undefined, x: number, y: number, words: string, extra: Record<string, string>) {
  return element(
    beside?.ownerDocument ?? document,
    "text",
    {
      x,
      y,
      "text-anchor": "end",
      "font-family": beside?.getAttribute("font-family") ?? "sans-serif",
      "font-size": 10,
      fill: beside?.getAttribute("fill") ?? "#0F172A",
      ...extra,
    },
    words,
  );
}

const textsOf = (item: Item) => item.parts.filter((part) => part.localName === "text");

/** Moves a node so its frame starts at `x`, `y`; returns the height of the frame. */
function place(item: Item, from: Extent, x: number, y: number, width: number | undefined): number {
  for (const part of item.parts) move(part, x - from.left, y - from.top);
  if (item.box && width !== undefined) {
    // A rule across the whole card grows with it.
    const before = num(item.box, "width");
    for (const part of item.parts)
      if (part.localName === "line" && Math.abs(num(part, "x2") - num(part, "x1") - before) < 1)
        part.setAttribute("x2", String(num(part, "x1") + width));
    item.box.setAttribute("width", String(width));
  }
  return from.bottom - from.top;
}

const setHeight = (item: Item, height: number) => item.box?.setAttribute("height", String(height));

/** Lays out one column from `top`; returns where its contents end. */
function column(
  entry: KanbanColumn,
  items: ReadonlyMap<string, Item>,
  x: number,
  top: number,
  width: number,
  added: Element[],
): number {
  const head = items.get(entry.id)!;
  const words = textsOf(head)[0];
  const { removed, freed } = entry.limit === undefined ? { removed: false, freed: 0 } : removeLimit(head);
  const from = frame(head);
  place(head, from, x, top, width);
  let height = from.bottom - from.top - freed;
  const count = entry.cards.length;
  const over = entry.limit !== undefined && count > entry.limit;
  const badge = over ? `${count} / ${entry.limit} over` : removed ? `${count} / ${entry.limit}` : String(count);
  const badgeWidth = textWidth(badge, 10) + (over ? 12 : 0);
  const ends = textsOf(head).map((text) => num(text, "x") + textWidth(text.textContent ?? "", num(text, "font-size")));
  // Beside the name when there is room, else on a line of its own.
  const beside = Math.max(x, ...ends) + 8 + badgeWidth <= x + width - 6;
  const first = textsOf(head)[0];
  let baseline = first ? num(first, "y") : top + 19;
  if (!beside) {
    baseline = top + height + 8;
    height += BADGE_ROW;
  }
  setHeight(head, height);
  const mine = { [NODE]: entry.id, class: "kanban-count" };
  if (over)
    added.push(
      element(head.parts[0]!.ownerDocument, "rect", {
        x: x + width - 8 - badgeWidth,
        y: baseline - 11,
        width: badgeWidth + 2,
        height: 15,
        rx: 7.5,
        fill: "#FEE2E2",
        stroke: "#DC2626",
        [NODE]: entry.id,
        class: "kanban-over",
      }),
    );
  added.push(
    note(words, over ? x + width - 7 - badgeWidth / 2 : x + width - 8, baseline, badge, {
      ...mine,
      ...(over ? { "text-anchor": "middle", "font-weight": "bold", fill: "#7F1D1D" } : {}),
    }),
  );
  let cursor = top + height;
  for (const card of entry.cards) {
    cursor += CARD_GAP;
    const item = items.get(card.id)!;
    const area = frame(item);
    let tall = place(item, area, x, cursor, width);
    const tag = card.label ? TAGS[card.label.toLowerCase()] : undefined;
    if (tag && item.box) {
      tall += TAG_ROW;
      added.push(
        note(textsOf(item)[0], x + width - 8, cursor + tall - 7, tag, {
          [NODE]: card.id,
          class: "kanban-tag",
          "font-weight": "bold",
        }),
      );
    }
    for (const sub of card.subItems) {
      const part = items.get(sub.id)!;
      const indent = SUB_INDENT * sub.level;
      tall += SUB_GAP;
      tall += place(part, frame(part), x + indent, cursor + tall, width - indent - SUB_INDENT);
    }
    if (card.subItems.length) tall += SUB_INDENT;
    setHeight(item, tall);
    cursor += tall;
  }
  return cursor;
}

/** Moves title, header, legend, caption and footer to the new size; returns the size the picture needs for them. */
function surroundings(
  groups: readonly Element[],
  old: { width: number; top: number; bottom: number },
  width: number,
  grown: number,
): { width: number; below: boolean } {
  const placed = groups.map((group) => {
    const parts = leaves(group);
    const areas = parts.map((part) => {
      const area = extentOf(part);
      return part.localName === "text"
        ? { ...area, right: area.left + textWidth(part.textContent ?? "", num(part, "font-size")) * 0.9 }
        : area;
    });
    const left = Math.min(...areas.map((area) => area.left));
    const right = Math.max(...areas.map((area) => area.right));
    const above = areas.every((area) => area.bottom <= old.top + 1);
    const below = areas.every((area) => area.top >= old.bottom - 1);
    if (!parts.length || (!above && !below)) throw new Unplaceable();
    // The engine centres, or aligns to the right; the width of its words follows from where they start.
    const span = right - left;
    const align =
      Math.abs((left + right) / 2 - old.width / 2) <= Math.max(12, span * 0.2)
        ? "center"
        : old.width - right <= Math.max(14, span * 0.25)
          ? "right"
          : "left";
    const needs = align === "center" ? old.width - 2 * left + 4 : align === "right" ? old.width - left + 4 : right + 4;
    return { parts, align, needs, below };
  });
  const wide = Math.max(width, ...placed.map((group) => group.needs));
  for (const group of placed) {
    const dx = group.align === "center" ? (wide - old.width) / 2 : group.align === "right" ? wide - old.width : 0;
    for (const part of group.parts) move(part, dx, group.below ? grown : 0);
  }
  return { width: wide, below: placed.some((group) => group.below) };
}

/** Lays the board out in place; throws `Unplaceable` before or after changing `svg`, which is then not used. */
function layout(svg: Element, board: KanbanBoard): void {
  const view = (svg.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
  if (view.length !== 4 || view[0] !== 0 || view[1] !== 0 || !(view[2]! > 0) || !(view[3]! > 0))
    throw new Unplaceable();
  const picture = assign(svg, board);
  const { items } = picture;
  const columns = visualColumns(board);
  const root = items.get(board.tree.roots[0]!.id)!;
  const frames = new Map([...items.values()].map((item) => [item.id, frame(item)]));
  const rootFrame = frames.get(root.id)!;
  // The tree the engine drew: the title above the columns, their tops level, the cards below them.
  const tops = columns.filter((entry) => items.get(entry.id)!.box).map((entry) => frames.get(entry.id)!.top);
  if (tops.some((top) => Math.abs(top - tops[0]!) > 0.5 || top < rootFrame.bottom)) throw new Unplaceable();
  for (const entry of columns)
    for (const card of entry.cards) if (frames.get(card.id)!.top < frames.get(entry.id)!.top) throw new Unplaceable();

  const width = Math.ceil(
    Math.max(
      170,
      ...columns.map((entry) => widthOf(items.get(entry.id)!)),
      ...columns.flatMap((entry) =>
        entry.cards.flatMap((card) => [
          widthOf(items.get(card.id)!),
          ...card.subItems.map((sub) => widthOf(items.get(sub.id)!) + SUB_INDENT * (sub.level + 1)),
        ]),
      ),
    ),
  );
  const lane = width + 2 * PADDING;
  // A board without a title has an empty box there, which would only push the lanes down.
  const titled = root.parts.some(
    (part) => part.localName !== "rect" && (part.localName !== "text" || Boolean(part.textContent?.trim())),
  );
  const laneTop = titled ? rootFrame.bottom + 4 : rootFrame.top;
  const added: Element[] = [];
  // The title's words start at the edge of the first lane: the box has 8 of padding before them.
  if (titled) place(root, rootFrame, MARGIN - 8, rootFrame.top, undefined);
  else root.parts.forEach((part) => part.remove());

  let end = laneTop + PADDING + 30 + CARD_GAP + 30;
  columns.forEach((entry, index) => {
    const x = MARGIN + index * (lane + GAP);
    end = Math.max(end, column(entry, items, x + PADDING, laneTop + PADDING, width, added));
    const head = items.get(entry.id)!.box;
    if (head?.getAttribute("fill")?.toUpperCase() === COLUMN_FILL) head.setAttribute("fill", LANE_FILL);
  });
  const bottom = end + PADDING;
  const document = svg.ownerDocument;
  const lanes = columns.map((entry, index) =>
    element(document, "rect", {
      x: MARGIN + index * (lane + GAP),
      y: laneTop,
      width: lane,
      height: bottom - laneTop,
      rx: 10,
      fill: LANE_FILL,
      class: "kanban-lane",
      [LANE]: entry.id,
    }),
  );

  const old = {
    width: view[2]!,
    top: rootFrame.top,
    bottom: Math.max(...[...frames.values()].map((area) => area.bottom)),
  };
  const right = MARGIN + columns.length * (lane + GAP) - GAP + MARGIN;
  const titleRight = titled ? MARGIN - 8 + widthOf(root) + MARGIN : 0;
  const around = surroundings(picture.surroundings, old, Math.max(right, titleRight), bottom - old.bottom);
  const wide = Math.ceil(around.width);
  const high = Math.ceil(around.below ? view[3]! + bottom - old.bottom : bottom + MARGIN);

  picture.connectors.forEach((connector) => connector.remove());
  const main = [...svg.children].find((child) => child.localName === "g")!;
  main.prepend(...lanes);
  main.append(...added);
  for (const item of items.values()) {
    for (const part of item.parts) part.setAttribute(NODE, item.id);
    item.box?.setAttribute(BOX, "");
  }
  if (picture.background) {
    picture.background.setAttribute("width", String(wide));
    picture.background.setAttribute("height", String(high));
  }
  // `scale` in the source makes the picture larger than its view box; keep that.
  for (const [name, before, after] of [
    ["width", view[2]!, wide],
    ["height", view[3]!, high],
  ] as const) {
    const size = Number.parseFloat(svg.getAttribute(name) ?? "");
    if (Number.isFinite(size)) svg.setAttribute(name, String(Math.round((after * size) / before)));
  }
  svg.setAttribute("viewBox", `0 0 ${wide} ${high}`);
}

/**
 * The engine's picture of the board in `source`, laid out as a board. Returns `picture` itself when any part of it
 * can't be placed with certainty (hand-drawn boards, error pictures, shapes the layout does not know).
 */
export function layoutKanbanSvg(picture: string, source: string, titlesOnly = false): string {
  const board = shortenBoard(parseKanban(source), titlesOnly);
  if (!board.columns.length) return picture;
  const parsed = new DOMParser().parseFromString(picture, "image/svg+xml");
  const svg = parsed.documentElement;
  if (svg.localName !== "svg" || parsed.getElementsByTagName("parsererror").length) return picture;
  for (const marked of svg.querySelectorAll(`[${NODE}], [${LANE}]`)) {
    marked.removeAttribute(NODE);
    marked.removeAttribute(LANE);
  }
  try {
    layout(svg, board);
  } catch {
    return picture;
  }
  return new XMLSerializer().serializeToString(svg);
}
