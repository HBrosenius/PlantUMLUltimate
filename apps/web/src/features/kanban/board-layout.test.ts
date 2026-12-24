// @vitest-environment jsdom
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseKanban, visualColumns, type KanbanBoard } from "@plantuml-studio/diagram-kanban";
import { boardAsWbs, withBoardLook } from "../../render/board-copy";
import { pictureLayout } from "../../render/kanban-picture";
import { BOX, LANE, layoutKanbanSvg, NODE } from "./board-layout";
import { bindBoard } from "./board-targets";
// @ts-expect-error A plain script module without types.
import { sources as more } from "../../../../../scripts/kanban-fixture-sources.mjs";

/** Engine pictures from `scripts/render-kanban-fixtures.mjs`. */
const pictures = join(process.cwd(), "tests", "fixtures", "kanban-svg");
const examples = join(process.cwd(), "packages", "diagram-kanban", "fixtures");
const names = readdirSync(pictures).map((file) => file.replace(/\.svg$/, ""));
const sourceOf = (name: string): string =>
  (more as Record<string, string>)[name] ?? readFileSync(join(examples, `${name}.puml`), "utf8");
const engine = (name: string) => readFileSync(join(pictures, `${name}.svg`), "utf8").trim();
const parse = (svg: string) => new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;

/** The pictures that keep the engine's drawing, and why. */
const KEPT = new Set(["no-columns", "hand-drawn", "framed"]);
const laidOut = names.filter((name) => !KEPT.has(name));

const at = (element: Element) =>
  Object.fromEntries(["x", "y", "width", "height"].map((name) => [name, Number(element.getAttribute(name))])) as Record<
    "x" | "y" | "width" | "height",
    number
  >;
const boxOf = (svg: Element, id: string) => svg.querySelector(`[${NODE}="${id}"][${BOX}]`);
/** Every word of the picture, as one sorted string of letters per element. */
const words = (svg: Element) =>
  [...svg.querySelectorAll("text")]
    .filter((text) => !/kanban-(?:count|tag)/.test(text.getAttribute("class") ?? ""))
    .map((text) => (text.textContent ?? "").trim())
    .filter(Boolean);

function lay(name: string) {
  const source = sourceOf(name);
  const picture = layoutKanbanSvg(engine(name), source);
  return { source, board: parseKanban(source), picture, svg: parse(picture) };
}

/** Lanes of one size with equal gaps, everything exactly inside its lane, and nothing on top of anything. */
function checkBoard(board: KanbanBoard, svg: Element) {
  const columns = visualColumns(board);
  const lanes = [...svg.querySelectorAll(`[${LANE}]`)];
  expect(lanes.map((lane) => lane.getAttribute(LANE))).toEqual(columns.map((column) => column.id));
  const places = lanes.map(at);
  const [first] = places;
  places.forEach((place, index) => {
    expect([place.width, place.height, place.y]).toEqual([first!.width, first!.height, first!.y]);
    expect(place.x).toBe(10 + index * (first!.width + 12));
  });
  const view = svg.getAttribute("viewBox")!.split(" ").map(Number);
  expect(view[2]).toBeGreaterThanOrEqual(places.at(-1)!.x + first!.width + 10);
  expect(view[3]).toBeGreaterThanOrEqual(first!.y + first!.height + 10);
  columns.forEach((column, index) => {
    const lane = places[index]!;
    let below = lane.y;
    for (const entry of [column, ...column.cards]) {
      const rect = boxOf(svg, entry.id);
      if (!rect) continue;
      const box = at(rect);
      expect([box.x, box.width]).toEqual([lane.x + 10, lane.width - 20]);
      expect(box.y).toBeGreaterThanOrEqual(below);
      expect(box.y + box.height).toBeLessThanOrEqual(lane.y + lane.height - 10 + 0.01);
      below = box.y + box.height;
      if (!("subItems" in entry)) continue;
      let under = box.y;
      for (const sub of entry.subItems) {
        const inner = at(boxOf(svg, sub.id)!);
        expect(inner.x).toBeGreaterThan(box.x);
        expect(inner.x + inner.width).toBeLessThan(box.x + box.width);
        expect(inner.y).toBeGreaterThanOrEqual(under);
        expect(inner.y + inner.height).toBeLessThanOrEqual(box.y + box.height);
        under = inner.y + inner.height;
      }
    }
  });
  // The words of every node are inside its box.
  for (const node of board.tree.nodes) {
    const rect = boxOf(svg, node.id);
    if (!rect) continue;
    const box = at(rect);
    for (const text of svg.querySelectorAll(`text[${NODE}="${node.id}"]`)) {
      const x = Number(text.getAttribute("x"));
      const y = Number(text.getAttribute("y"));
      expect(x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height).toBe(true);
    }
  }
}

describe("laying out a board", () => {
  it("has a picture for every example board", () => {
    const sources = readdirSync(examples).filter((file) => file.endsWith(".puml"));
    expect(names).toEqual(expect.arrayContaining(sources.map((file) => file.replace(/\.puml$/, ""))));
  });

  it.each(laidOut)("%s: lanes of one size with every card inside, and no words lost", (name) => {
    const { board, picture, svg } = lay(name);
    expect(picture).not.toBe(engine(name));
    checkBoard(board, svg);
    // Only the raw limit goes; the count says it instead.
    const limits = board.columns.filter((column) => column.limit !== undefined).length;
    const gone = words(parse(engine(name)));
    for (const word of words(svg)) gone.splice(gone.indexOf(word), 1);
    expect(gone.filter((word) => !/^(\(max|\(MAX|\d+\))$/i.test(word))).toEqual([]);
    expect(gone.length).toBeLessThanOrEqual(limits * 2);
    for (const element of svg.querySelectorAll("image, path, line, circle, a"))
      expect(element.closest(`[${NODE}], g[class]`) ?? element.querySelector(`[${NODE}]`)).not.toBeNull();
  });

  it.each([...KEPT])("%s: keeps the engine's picture", (name) => {
    expect(lay(name).picture).toBe(engine(name));
  });

  it("keeps the engine's picture when a box is missing or left over", () => {
    const source = sourceOf("simple");
    const picture = engine("simple");
    expect(layoutKanbanSvg(picture, source.replace("** Review", "*** More\n** Review"))).not.toContain(LANE);
    expect(layoutKanbanSvg(picture.replace(/<rect [^>]*\/>/, ""), source)).not.toContain(LANE);
    expect(layoutKanbanSvg("<svg><broken", source)).toBe("<svg><broken");
  });

  it("shows the count, the limit, and in words that a column is over it", () => {
    const { svg } = lay("limits");
    const counts = [...svg.querySelectorAll(".kanban-count")].map((text) => text.textContent);
    expect(counts).toContain("0 / 0");
    expect(counts).toContain("2 / 2");
    expect(counts).toContain("2 / 1 over");
    expect(svg.querySelectorAll(".kanban-over")).toHaveLength(1);
    // "(max x)" is part of the name; the engine wrote it and it stays.
    expect(svg.textContent).toContain("x)");
  });

  it("names a label on its card, so the colour is not the only sign", () => {
    const { svg } = lay("labels-colours");
    expect([...svg.querySelectorAll(".kanban-tag")].map((text) => text.textContent)).toEqual([
      "Blocked",
      "High",
      "Done",
      "High",
    ]);
  });

  it("keeps left-side columns in the order they are drawn", () => {
    const { svg } = lay("sides");
    const names = [...svg.querySelectorAll(`[${LANE}]`)].map((lane) =>
      [...svg.querySelectorAll(`text[${NODE}="${lane.getAttribute(LANE)}"]:not([class])`)]
        .map((text) => text.textContent)
        .join(""),
    );
    expect(names.map((name) => name.trim())).toEqual(["Left two", "Left one", "Right one", "Right two"]);
  });

  it("keeps the source's scale", () => {
    const { svg } = lay("scaled");
    const view = svg.getAttribute("viewBox")!.split(" ").map(Number);
    expect(Number(svg.getAttribute("width"))).toBe(view[2]! * 2);
    expect(Number(svg.getAttribute("height"))).toBe(view[3]! * 2);
  });

  it("moves the title, header, legend, caption and footer out of the board's way", () => {
    const { svg } = lay("surroundings");
    const view = svg.getAttribute("viewBox")!.split(" ").map(Number);
    const lane = at(svg.querySelector(`[${LANE}]`)!);
    const y = (name: string) => Number(svg.querySelector(`g.${name} text`)!.getAttribute("y"));
    expect(y("header")).toBeLessThan(lane.y);
    expect(y("title")).toBeLessThan(lane.y);
    for (const name of ["legend", "caption", "footer"]) {
      expect(y(name)).toBeGreaterThan(lane.y + lane.height);
      expect(y(name)).toBeLessThanOrEqual(view[3]!);
    }
  });

  it("survives the sanitiser and lets every card and column be found", async () => {
    Object.assign(SVGElement.prototype, { getBBox: () => ({ x: 0, y: 0, width: 10, height: 10 }) });
    for (const name of laidOut) {
      const source = sourceOf(name);
      const board = parseKanban(source);
      const host = document.createElement("div");
      host.innerHTML = (await pictureLayout(source, false))(engine(name));
      bindBoard(host, board);
      const items = board.columns.flatMap((column) => [column, ...column.cards]);
      for (const item of items)
        expect(host.querySelector(`.kanban-hit[data-wbs-node-id="${item.id}"]`), `${name} ${item.id}`).not.toBeNull();
      expect(host.querySelectorAll(`[${LANE}]`)).toHaveLength(board.columns.length);
    }
  });

  it("lays out a board without a title, leaving no row for it", () => {
    const { board, svg } = lay("no-title");
    expect(board.title).toBe("");
    checkBoard(board, svg);
    expect(at(svg.querySelector(`[${LANE}]`)!).y).toBeLessThan(at(lay("simple").svg.querySelector(`[${LANE}]`)!).y);
    expect(svg.textContent).not.toContain("<<kanban>>");
  });

  it("does nothing to a WBS diagram, also a marked one or a copy with the board look", async () => {
    const picture = engine("simple");
    const source = sourceOf("simple");
    const marked = boardAsWbs(source);
    expect(marked).toContain("<<kanban>>");
    for (const wbs of [marked, withBoardLook(source), marked.replace(" <<kanban>>", "")]) {
      const layout = await pictureLayout(wbs);
      expect(layout(picture)).toBe(picture);
    }
  });
});
