/**
 * The attributes `board-layout.ts` writes (its `NODE` and `BOX`), repeated here: importing them would tie the layout
 * code, which only boards load, to Version history. The unit test reads a laid-out picture with these.
 */
const NODE = "data-kanban-node";
const BOX = "data-kanban-box";

/**
 * What to mark for a node on a laid-out board: its box, or its words when it has none. Nothing is undefined when the
 * picture is not a laid-out board, and the node is then looked for by its words. Ids follow positions, so `id` must
 * come from the source the picture was drawn from.
 */
export function findBoardItem(root: Element, id: string): SVGElement[] | undefined {
  const all = [...root.querySelectorAll<SVGElement>(`[${NODE}]`)];
  if (!all.length) return undefined;
  const mine = all.filter((element) => element.getAttribute(NODE) === id);
  const boxes = mine.filter((element) => element.hasAttribute(BOX));
  return boxes.length ? boxes : mine.filter((element) => element.localName === "text");
}
