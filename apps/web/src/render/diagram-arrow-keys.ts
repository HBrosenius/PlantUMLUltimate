/**
 * A rendered diagram is one tab stop (a roving tabindex, as in gantt-date-strip). Arrow keys, Home and End move the
 * focus between its elements by their position on screen, which is only measured when a key is pressed. Moving never
 * selects. Gantt keeps its own keys; Mindmap shares the single stop but moves through its tree with its own arrows.
 * Loaded on demand by useDiagramNavigation, which keeps it out of the main bundle.
 */
const MOVED = ["class", "usecase", "sequence", "activity", "state", "c4", "wbs", "kanban"];
const CONTAINERS = [...MOVED, "mindmap"].map((kind) => `.${kind}-diagram`);
const SVGS = CONTAINERS.map((container) => `${container} svg`).join();
const KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"];
const HELP_ID = "diagram-arrow-keys-help";

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const midX = (box: Box) => box.left + box.width / 2;
const midY = (box: Box) => box.top + box.height / 2;

/**
 * The boxes as rows, top to bottom and each row left to right: reading order. A box belongs to a row when its centre
 * is within half a height (the smaller of the two) of the centre of the row's first box.
 */
export function readingRows(boxes: readonly Box[]): number[][] {
  const order = boxes.map((_, index) => index).sort((a, b) => midY(boxes[a]!) - midY(boxes[b]!) || a - b);
  const rows: number[][] = [];
  let first: Box | undefined;
  for (const index of order) {
    const box = boxes[index]!;
    if (!first || midY(box) - midY(first) > Math.min(first.height, box.height) / 2) {
      first = box;
      rows.push([]);
    }
    rows.at(-1)!.push(index);
  }
  for (const row of rows) row.sort((a, b) => midX(boxes[a]!) - midX(boxes[b]!) || a - b);
  return rows;
}

/**
 * The box a key moves to, or `from` at an edge. Left and Right step along the row; at its end they take the nearest box
 * further that way in another row. Up and Down go to the next row, to a box that overlaps sideways if it has one, then
 * the closest. No box is a dead end: Up and Down reach every row, and Left and Right every box of a row.
 */
export function moveTarget(boxes: readonly Box[], from: number, key: string): number {
  const rows = readingRows(boxes);
  if (key === "Home") return rows[0]![0]!;
  if (key === "End") return rows.at(-1)!.at(-1)!;
  const current = boxes[from]!;
  const sideways = key === "ArrowLeft" || key === "ArrowRight";
  const step = key === "ArrowLeft" || key === "ArrowUp" ? -1 : 1;
  const at = rows.findIndex((row) => row.includes(from));
  let candidates: number[];
  if (sideways) {
    const next = rows[at]![rows[at]!.indexOf(from) + step];
    if (next !== undefined) return next;
    candidates = rows.flat().filter((index) => (midX(boxes[index]!) - midX(current)) * step > 0);
  } else candidates = rows[at + step] ?? [];
  const score = (index: number): [number, number] => {
    const box = boxes[index]!;
    const overlaps = sideways
      ? box.top < current.top + current.height && current.top < box.top + box.height
      : box.left < current.left + current.width && current.left < box.left + box.width;
    const distance = sideways
      ? Math.hypot(midX(box) - midX(current), midY(box) - midY(current))
      : Math.abs(midX(box) - midX(current));
    return [overlaps ? 0 : 1, distance];
  };
  let best = from;
  let bestScore: [number, number] = [2, 0];
  for (const index of candidates) {
    const next = score(index);
    if (next[0] < bestScore[0] || (next[0] === bestScore[0] && next[1] < bestScore[1])) {
      best = index;
      bestScore = next;
    }
  }
  return best;
}

const ids = (element: Element) =>
  [...element.attributes].filter(({ name }) => name.startsWith("data-") && name.endsWith("-id"));
const identity = (element: Element) =>
  [element.localName, element.getAttribute("aria-label"), ...ids(element).map((a) => `${a.name}=${a.value}`)].join(
    "\n",
  );

/** The element that stands for the selection, found through the classes the previews mark it with. */
function selectedItem(svg: Element, items: SVGElement[]) {
  const marks = svg.querySelectorAll('[class*="-selected"], .selected, .sequence-message-endpoint');
  for (const mark of marks) {
    if (items.includes(mark as SVGElement)) return mark as SVGElement;
    const values = ids(mark).map((attribute) => attribute.value);
    const item = values.length && items.find((element) => ids(element).some(({ value }) => values.includes(value)));
    if (item) return item;
  }
  return undefined;
}

/** The element focused before, also after a render has replaced it: same identity, else the only one of its name. */
function recall(items: SVGElement[], last: { key: string; label: string | null } | undefined) {
  if (!last) return undefined;
  const same = items.find((item) => identity(item) === last.key);
  if (same) return same;
  const named = items.filter((item) => last.label !== null && item.getAttribute("aria-label") === last.label);
  return named.length === 1 ? named[0] : undefined;
}

/** Scrolls the preview, never the page, far enough to show the element. */
function reveal(viewport: HTMLElement, element: Element) {
  const view = viewport.getBoundingClientRect();
  const box = element.getBoundingClientRect();
  const shift = (start: number, end: number, from: number, size: number) =>
    start < from + 8 ? start - from - 8 : end > from + size - 8 ? Math.min(end - from - size + 8, start - from - 8) : 0;
  viewport.scrollLeft += shift(box.left, box.right, view.left, viewport.clientWidth);
  viewport.scrollTop += shift(box.top, box.bottom, view.top, viewport.clientHeight);
}

/**
 * Keeps the diagram in `viewport` to one tab stop: the focused element, else the selected one, else the one focused
 * last, else the first in reading order. It watches the DOM because the previews draw and annotate the SVG in their own
 * effects, at times the viewport does not see.
 */
export function manageDiagramTabStop(viewport: HTMLElement): () => void {
  let last: { key: string; label: string | null } | undefined;
  let unordered = false;
  const find = () => {
    const svg = viewport.querySelector(SVGS);
    return { svg, items: [...(svg?.querySelectorAll<SVGElement>("[tabindex], a[href]") ?? [])] };
  };
  const setStop = (items: SVGElement[], stop: SVGElement) => {
    for (const item of items) {
      const value = item === stop ? "0" : "-1";
      if (item.getAttribute("tabindex") !== value) item.setAttribute("tabindex", value);
    }
    observer.takeRecords();
  };
  const update = () => {
    const { svg, items } = find();
    if (!svg || !items.length) return;
    if (!document.getElementById(HELP_ID)) {
      const help = Object.assign(document.createElement("span"), { id: HELP_ID, hidden: true });
      help.textContent = "Use the arrow keys to move between elements";
      document.body.append(help);
    }
    if (svg.getAttribute("aria-describedby") !== HELP_ID) svg.setAttribute("aria-describedby", HELP_ID);
    const active = items.find((item) => item === document.activeElement);
    const stop = active ?? selectedItem(svg, items) ?? recall(items, last);
    unordered = !stop;
    setStop(items, stop ?? items[0]!);
  };
  // Positions cost a layout, so reading order is worked out when a key is about to use the stop, not on each render.
  const order = (event: KeyboardEvent) => {
    if (!unordered || (event.key !== "Tab" && event.key !== "Enter")) return;
    const { items } = find();
    if (!items.length) return;
    const boxes = items.map((item) => item.getBoundingClientRect());
    unordered = false;
    setStop(items, items[readingRows(boxes)[0]![0]!]!);
  };
  const focused = (event: FocusEvent) => {
    const element = event.target as SVGElement;
    if (!find().items.includes(element)) return;
    last = { key: identity(element), label: element.getAttribute("aria-label") };
    update();
  };
  const left = (event: FocusEvent) => {
    if (!viewport.contains(event.relatedTarget as Node | null)) update();
  };
  const move = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !KEYS.includes(event.key)) return;
    const target = event.target as SVGElement;
    const items = find().items;
    if (!items.includes(target)) return;
    // Also where nothing moves: WebKit's default for these keys moves the editor's caret, and the focus with it.
    event.preventDefault();
    if (target.closest(".mindmap-diagram")) return;
    const shown: SVGElement[] = [];
    const boxes: Box[] = [];
    for (const item of items) {
      const box = item.getBoundingClientRect();
      if (item !== target && !box.width && !box.height) continue;
      shown.push(item);
      boxes.push(box);
    }
    const next = shown[moveTarget(boxes, shown.indexOf(target), event.key)]!;
    next.focus({ preventScroll: true });
    reveal(viewport, next);
  };
  const observer = new MutationObserver(update);
  observer.observe(viewport, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["tabindex", "class"],
  });
  viewport.addEventListener("keydown", move);
  viewport.addEventListener("focusin", focused);
  viewport.addEventListener("focusout", left);
  document.addEventListener("keydown", order, true);
  update();
  return () => {
    observer.disconnect();
    viewport.removeEventListener("keydown", move);
    viewport.removeEventListener("focusin", focused);
    viewport.removeEventListener("focusout", left);
    document.removeEventListener("keydown", order, true);
  };
}
