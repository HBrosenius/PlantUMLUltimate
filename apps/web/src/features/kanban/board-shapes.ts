/**
 * The elements of the engine's picture, for the board layout: where one is, whether it paints anything, and how it is
 * moved. Coordinates are rewritten rather than wrapped in a transform, so everything that reads them (hit areas, dark
 * stage colours, exports) keeps working. A shape that can't be read or moved makes the layout give up.
 */
export interface Extent {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const num = (element: Element, name: string) => {
  const value = Number(element.getAttribute(name) ?? Number.NaN);
  if (!Number.isFinite(value)) throw new Unplaceable();
  return value;
};

/** Thrown when a part of the picture can't be read, moved or assigned; the engine's picture is then kept. */
export class Unplaceable extends Error {}

const CONTAINERS = new Set(["a", "g"]);
/** The width of a letter as part of its font size; only used where the engine leaves a width open. */
const LETTER = 0.6;

export const textWidth = (text: string, size: number) => text.length * size * LETTER;

/** The elements that draw something, inside links and groups too. */
export function leaves(element: Element): Element[] {
  if (element.hasAttribute("transform")) throw new Unplaceable();
  if (element.localName === "title") return [];
  return CONTAINERS.has(element.localName) ? [...element.children].flatMap(leaves) : [element];
}

const PATH_TOKEN = /[A-Za-z]|-?(?:\d+(?:\.\d*)?|\.\d+)(?:e-?\d+)?/g;
/** For each path command: how many numbers it takes, and which of them are x and which y. */
const PATH_COMMANDS: Record<string, [count: number, x: readonly number[], y: readonly number[]]> = {
  M: [2, [0], [1]],
  L: [2, [0], [1]],
  T: [2, [0], [1]],
  H: [1, [0], []],
  V: [1, [], [0]],
  C: [6, [0, 2, 4], [1, 3, 5]],
  S: [4, [0, 2], [1, 3]],
  Q: [4, [0, 2], [1, 3]],
  A: [7, [5], [6]],
  Z: [0, [], []],
};

/** Rewrites the absolute coordinates of a path; relative ones move with them. */
function mapPath(d: string, x: (value: number) => number, y: (value: number) => number): string {
  const out: (string | number)[] = [];
  let command = "";
  let index = 0;
  let first = true;
  for (const token of d.match(PATH_TOKEN) ?? []) {
    if (/^[A-Za-z]$/.test(token)) {
      if (!PATH_COMMANDS[token.toUpperCase()]) throw new Unplaceable();
      command = token;
      index = 0;
      out.push(token);
      continue;
    }
    const spec = PATH_COMMANDS[command.toUpperCase()];
    if (!spec || !spec[0]) throw new Unplaceable();
    const at = index % spec[0];
    // A path that starts with a relative move starts at an absolute place.
    const absolute = command === command.toUpperCase() || (first && command === "m" && index < 2);
    const value = Number(token);
    out.push(absolute && spec[1].includes(at) ? x(value) : absolute && spec[2].includes(at) ? y(value) : value);
    index += 1;
    if (index >= 2) first = false;
  }
  return out.join(" ");
}

const points = (element: Element) => {
  const values = (element.getAttribute("points") ?? "")
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number);
  if (values.some((value) => !Number.isFinite(value))) throw new Unplaceable();
  return values;
};

/** The place of one element. A text is only known by the start of its line, its width is a guess. */
export function extentOf(element: Element): Extent {
  const xs: number[] = [];
  const ys: number[] = [];
  const add = (x: number, y: number) => {
    xs.push(x);
    ys.push(y);
  };
  switch (element.localName) {
    case "rect":
    case "image":
    case "use":
      add(num(element, "x"), num(element, "y"));
      add(num(element, "x") + num(element, "width"), num(element, "y") + num(element, "height"));
      break;
    case "text":
      add(num(element, "x"), num(element, "y"));
      break;
    case "line":
      add(num(element, "x1"), num(element, "y1"));
      add(num(element, "x2"), num(element, "y2"));
      break;
    case "ellipse":
    case "circle": {
      const rx = num(element, element.hasAttribute("r") ? "r" : "rx");
      const ry = element.hasAttribute("r") ? rx : num(element, "ry");
      add(num(element, "cx") - rx, num(element, "cy") - ry);
      add(num(element, "cx") + rx, num(element, "cy") + ry);
      break;
    }
    case "polygon":
    case "polyline": {
      const values = points(element);
      for (let i = 0; i + 1 < values.length; i += 2) add(values[i]!, values[i + 1]!);
      break;
    }
    case "path":
      mapPath(
        element.getAttribute("d") ?? "",
        (value) => (xs.push(value), value),
        (value) => (ys.push(value), value),
      );
      break;
    default:
      throw new Unplaceable();
  }
  if (!xs.length || !ys.length) throw new Unplaceable();
  return xs.reduce<Extent>(
    (area, value) => ({ ...area, left: Math.min(area.left, value), right: Math.max(area.right, value) }),
    ys.reduce<Extent>(
      (area, value) => ({ ...area, top: Math.min(area.top, value), bottom: Math.max(area.bottom, value) }),
      { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity },
    ),
  );
}

const rounded = (value: number) => Math.round(value * 100) / 100;

/** Moves one element (and the lines of a text that carry their own place). */
export function move(element: Element, dx: number, dy: number): void {
  const shift = (name: string, by: number) => {
    if (element.hasAttribute(name)) element.setAttribute(name, String(rounded(num(element, name) + by)));
  };
  const x = (value: number) => rounded(value + dx);
  const y = (value: number) => rounded(value + dy);
  switch (element.localName) {
    case "path":
      element.setAttribute("d", mapPath(element.getAttribute("d") ?? "", x, y));
      return;
    case "polygon":
    case "polyline":
      element.setAttribute(
        "points",
        points(element)
          .map((value, index) => (index % 2 ? y(value) : x(value)))
          .join(" "),
      );
      return;
    case "line":
      shift("x1", dx);
      shift("x2", dx);
      shift("y1", dy);
      shift("y2", dy);
      return;
    case "ellipse":
    case "circle":
      shift("cx", dx);
      shift("cy", dy);
      return;
    case "text":
      for (const line of element.querySelectorAll("tspan")) move(line, dx, dy);
    // falls through
    case "tspan":
    case "rect":
    case "image":
    case "use":
      shift("x", dx);
      shift("y", dy);
      return;
    default:
      throw new Unplaceable();
  }
}

const unpainted = (value: string | null) =>
  value === null || value === "none" || value === "transparent" || /^#[0-9a-f]{6}00$/i.test(value);

/** A connector of the tree, which the board look draws in no colour. */
export function paintsNothing(element: Element): boolean {
  if (element.localName === "line") return unpainted(element.getAttribute("stroke"));
  if (element.localName !== "path" && element.localName !== "polygon") return false;
  return unpainted(element.getAttribute("stroke")) && unpainted(element.getAttribute("fill"));
}
