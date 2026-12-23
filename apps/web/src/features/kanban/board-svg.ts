/**
 * Finds the nodes of a board in the picture. The engine's WBS drawing carries no source positions: it is a flat list of
 * boxes, one `<text>` per word, and lines. So the boxes are read in drawing order and aligned with the nodes in the
 * order the engine draws them. A node is only matched when every best alignment agrees on its box; otherwise it is
 * left out, so a press never picks the wrong card.
 */
import type { KanbanBoard } from "@plantuml-studio/diagram-kanban";
import { normalizeTreeLabel } from "../../tree-preview/use-tree-node-hit-targets";

export interface ShapeBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One element of the picture, in document order. */
export type BoardShape<T = unknown> =
  | { kind: "rect"; bounds: ShapeBounds; element: T }
  | { kind: "text"; x: number; y: number; text: string; element: T }
  | { kind: "line"; x1: number; y1: number; x2: number; y2: number };

export interface BoardSegment<T = unknown> {
  /** The box, or undefined for a node drawn without one. */
  box: { bounds: ShapeBounds; element: T } | undefined;
  texts: { element: T; text: string; y: number }[];
}

export interface DrawnNode {
  id: string;
  /** The text the box is expected to hold, without spaces. */
  text: string;
  boxed: boolean;
}

const within = (box: ShapeBounds, x: number, y: number) =>
  x >= box.x - 1 && x <= box.x + box.width + 1 && y >= box.y - 1 && y <= box.y + box.height + 1;

/** Groups the elements into one segment per box, and one per run of words outside any box. */
export function boardSegments<T>(shapes: readonly BoardShape<T>[]): BoardSegment<T>[] {
  const segments: BoardSegment<T>[] = [];
  let open: BoardSegment<T> | undefined;
  const start = (box: BoardSegment<T>["box"]) => {
    open = { box, texts: [] };
    segments.push(open);
    return open;
  };
  for (const shape of shapes) {
    const box = open?.box?.bounds;
    if (shape.kind === "rect") {
      const { x, y, width, height } = shape.bounds;
      if (box && within(box, x, y) && within(box, x + width, y + height)) continue;
      start({ bounds: shape.bounds, element: shape.element });
    } else if (shape.kind === "text") {
      const segment = open && (!box || within(box, shape.x, shape.y)) ? open : start(undefined);
      segment.texts.push({ element: shape.element, text: shape.text, y: shape.y });
    } else if (!box || !within(box, shape.x1, shape.y1) || !within(box, shape.x2, shape.y2)) open = undefined;
  }
  return segments;
}

const drawnText = (label: string) =>
  normalizeTreeLabel(
    label
      .replace(/<<\s*kanban\s*>>/i, "")
      .replace(/\\n/g, "")
      // A card that is only a label draws an empty box.
      .replace(/^<<[^<>]*>>$/, ""),
  );

/** The board's nodes in the order the engine draws them: each column with what is below it, and the title last. */
export function drawOrder(board: KanbanBoard): DrawnNode[] {
  const nodes = board.tree.nodes;
  const root = board.tree.roots[0];
  if (!root) return [];
  const children = new Map<string, typeof nodes>();
  for (const node of nodes) {
    if (!node.parentId) continue;
    const list = children.get(node.parentId);
    if (list) list.push(node);
    else children.set(node.parentId, [node]);
  }
  const drawn: DrawnNode[] = [];
  const item = (node: (typeof nodes)[number]) => ({
    id: node.id,
    text: drawnText(node.label),
    boxed: !node.boxless,
  });
  const visit = (node: (typeof nodes)[number]) => {
    drawn.push(item(node));
    const below = children.get(node.id) ?? [];
    for (const child of below.filter((entry) => entry.side === "left")) visit(child);
    for (const child of below.filter((entry) => entry.side !== "left")) visit(child);
  };
  const columns = children.get(root.id) ?? [];
  for (const column of columns.filter((entry) => entry.side === "left").reverse()) visit(column);
  for (const column of columns.filter((entry) => entry.side !== "left")) visit(column);
  drawn.push(item(root));
  return drawn;
}

/** The largest table `alignSegments` builds: two arrays of this many numbers, 32 MB together. */
export const MAX_ALIGN_CELLS = 4_000_000;

const countsOf = (keys: readonly string[]) => {
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return counts;
};

/**
 * How many nodes at the start and at the end are matched by every best alignment, so the table can leave them out.
 * Only a pair whose text is found once among the nodes and once among the boxes counts: with no other partner for
 * either, every longest alignment has to pair them. With a repeated text another alignment could be as good.
 */
function settledEnds(nodes: readonly string[], boxes: readonly string[]): [start: number, end: number] {
  const inNodes = countsOf(nodes);
  const inBoxes = countsOf(boxes);
  const settled = (i: number, j: number) =>
    nodes[i] === boxes[j] && inNodes.get(nodes[i]!) === 1 && inBoxes.get(boxes[j]!) === 1;
  const shortest = Math.min(nodes.length, boxes.length);
  let start = 0;
  while (start < shortest && settled(start, start)) start += 1;
  let end = 0;
  while (end < shortest - start && settled(nodes.length - 1 - end, boxes.length - 1 - end)) end += 1;
  return [start, end];
}

/**
 * For each node, the index of its box among `boxes`, when every longest common subsequence agrees on it.
 * Undefined when the table would be larger than `MAX_ALIGN_CELLS`.
 */
function certainMatches(nodes: readonly string[], boxes: readonly string[]): (number | undefined)[] | undefined {
  const rows = nodes.length;
  const columns = boxes.length;
  const width = columns + 1;
  if ((rows + 1) * width > MAX_ALIGN_CELLS) return undefined;
  // Longest common subsequence, from the start (`ahead`) and from the end (`behind`).
  const ahead = new Int32Array((rows + 1) * width);
  const behind = new Int32Array((rows + 1) * width);
  for (let i = 1; i <= rows; i += 1)
    for (let j = 1; j <= columns; j += 1)
      ahead[i * width + j] = Math.max(
        ahead[(i - 1) * width + j]!,
        ahead[i * width + j - 1]!,
        nodes[i - 1] === boxes[j - 1] ? ahead[(i - 1) * width + j - 1]! + 1 : 0,
      );
  for (let i = rows - 1; i >= 0; i -= 1)
    for (let j = columns - 1; j >= 0; j -= 1)
      behind[i * width + j] = Math.max(
        behind[(i + 1) * width + j]!,
        behind[i * width + j + 1]!,
        nodes[i] === boxes[j] ? behind[(i + 1) * width + j + 1]! + 1 : 0,
      );
  const best = behind[0]!;
  return nodes.map((key, i) => {
    let found: number | undefined;
    for (let j = 0; j <= columns; j += 1) {
      // Some best alignment leaves this node out.
      if (ahead[i * width + j]! + behind[(i + 1) * width + j]! === best) return undefined;
      if (j < columns && key === boxes[j] && ahead[i * width + j]! + 1 + behind[(i + 1) * width + j + 1]! === best) {
        if (found !== undefined) return undefined;
        found = j;
      }
    }
    return found;
  });
}

/** For each node, the index of its segment, or undefined when that isn't certain. */
export function alignSegments<T>(
  nodes: readonly DrawnNode[],
  segments: readonly BoardSegment<T>[],
): (number | undefined)[] {
  // Whether there is a box, then the words.
  const wanted = nodes.map((node) => `${node.boxed ? "+" : "-"}${node.text}`);
  const drawn = segments.map(
    (segment) => `${segment.box ? "+" : "-"}${segment.texts.map((item) => item.text.replace(/\s+/g, "")).join("")}`,
  );
  // Every node has its own box, in order: there is nothing to work out, however large the board is.
  if (wanted.length === drawn.length && wanted.every((key, i) => key === drawn[i])) return nodes.map((_, i) => i);
  const [start, end] = settledEnds(wanted, drawn);
  const middle = certainMatches(wanted.slice(start, wanted.length - end), drawn.slice(start, drawn.length - end));
  // Too much to work out: nothing can be pressed, which is better than a frozen tab.
  if (!middle) return nodes.map(() => undefined);
  const found = nodes.map((_, i) => {
    if (i < start) return i;
    if (i >= nodes.length - end) return i - nodes.length + segments.length;
    const at = middle[i - start];
    return at === undefined ? undefined : at + start;
  });
  // A node whose words can't be predicted (an icon, a table) is placed by its neighbours, if they leave one box.
  return found.map((value, i) => {
    if (value !== undefined) return value;
    const before = found[i - 1];
    const after = found[i + 1];
    return before !== undefined && after === before + 2 && nodes[i]!.boxed && segments[before + 1]!.box
      ? before + 1
      : undefined;
  });
}

/**
 * The segments that can be nodes: those reached by the connecting lines. A title, header, legend or footer lies
 * above or below all of them, and its words could otherwise pass for a card's.
 */
export function connected<T>(segments: readonly BoardSegment<T>[], shapes: readonly BoardShape<T>[]) {
  const boxes = shapes.flatMap((shape) => (shape.kind === "rect" ? [shape.bounds] : []));
  // A rule inside a card or a legend connects nothing. Only the outermost connectors matter, so the lines are read
  // from each end until one is found outside every box: testing every line against every box would be quadratic.
  const lines = shapes.flatMap((shape) => (shape.kind === "line" ? [shape] : []));
  type Line = (typeof lines)[number];
  const connects = (line: Line) => !boxes.some((box) => within(box, line.x1, line.y1) && within(box, line.x2, line.y2));
  const highest = (line: Line) => Math.min(line.y1, line.y2);
  const lowest = (line: Line) => Math.max(line.y1, line.y2);
  const first = [...lines].sort((a, b) => highest(a) - highest(b)).find(connects);
  if (!first) return [...segments];
  const top = highest(first);
  const bottom = lowest([...lines].sort((a, b) => lowest(b) - lowest(a)).find(connects)!);
  return segments.filter((segment) => {
    const bounds = segment.box?.bounds;
    const y = bounds ? bounds.y : segment.texts[0]?.y;
    if (y === undefined) return true;
    return y <= bottom + 1 && y + (bounds?.height ?? 0) >= top - 1;
  });
}

/** The segment of every node that could be found, by node id. */
export function matchBoard<T>(board: KanbanBoard, shapes: readonly BoardShape<T>[]): Map<string, BoardSegment<T>> {
  const nodes = drawOrder(board);
  const segments = connected(boardSegments(shapes), shapes);
  const at = alignSegments(nodes, segments);
  const found = new Map<string, BoardSegment<T>>();
  nodes.forEach((node, index) => {
    const segment = at[index] === undefined ? undefined : segments[at[index]!];
    if (segment) found.set(node.id, segment);
  });
  return found;
}

const number = (element: Element, name: string) => Number(element.getAttribute(name) ?? Number.NaN);

/** The elements of a rendered board that `matchBoard` reads. */
export function svgShapes(svg: Element, ignore: string): BoardShape<SVGGraphicsElement>[] {
  const shapes: BoardShape<SVGGraphicsElement>[] = [];
  const view = (svg.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
  const page = (view[2] ?? 0) * (view[3] ?? 0);
  for (const element of svg.querySelectorAll<SVGGraphicsElement>("rect, text, line")) {
    if (element.closest("defs") || element.matches(ignore)) continue;
    const name = element.localName;
    if (name === "text")
      shapes.push({
        kind: "text",
        x: number(element, "x"),
        y: number(element, "y"),
        text: element.textContent ?? "",
        element,
      });
    else if (name === "line")
      shapes.push({
        kind: "line",
        x1: number(element, "x1"),
        y1: number(element, "y1"),
        x2: number(element, "x2"),
        y2: number(element, "y2"),
      });
    else {
      const bounds = {
        x: number(element, "x"),
        y: number(element, "y"),
        width: number(element, "width"),
        height: number(element, "height"),
      };
      // A background behind the whole picture is not a box.
      if (page && bounds.width * bounds.height > page * 0.9) continue;
      shapes.push({ kind: "rect", bounds, element });
    }
  }
  return shapes;
}
