// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseKanban } from "@plantuml-studio/diagram-kanban";
import { layoutKanbanSvg, NODE } from "./board-layout";
import { findBoardItem } from "./find-board-item";

const source = readFileSync(join(process.cwd(), "packages", "diagram-kanban", "fixtures", "limits.puml"), "utf8");
const engine = readFileSync(join(process.cwd(), "tests", "fixtures", "kanban-svg", "limits.svg"), "utf8").trim();
const parse = (svg: string) => new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
const laid = parse(layoutKanbanSvg(engine, source));
const columns = parseKanban(source).columns;
const words = (elements: Element[] | undefined, root: Element) =>
  elements!.map((element) =>
    [...root.querySelectorAll(`text[${NODE}="${element.getAttribute(NODE)}"]`)]
      .filter((text) => !text.getAttribute("class"))
      .map((text) => text.textContent)
      .join("")
      .replace(/\s+/g, " ")
      .trim(),
  );

describe("findBoardItem", () => {
  it("finds the box of a heading whose limit the board does not write", () => {
    const over = columns.find((column) => column.name === "Over")!;
    const found = findBoardItem(laid, over.id)!;
    expect(found.map((element) => element.localName)).toEqual(["rect"]);
    expect(words(found, laid)).toEqual(["Over"]);
  });

  it("tells cards with the same text apart", () => {
    const [full, over] = [columns[1]!, columns[2]!];
    const first = findBoardItem(laid, full.cards[0]!.id)!;
    const second = findBoardItem(laid, over.cards[0]!.id)!;
    expect(words(first, laid)).toEqual(["One"]);
    expect(words(second, laid)).toEqual(["One"]);
    expect(first[0]).not.toBe(second[0]);
  });

  it("finds nothing for an id the board does not have, and leaves other pictures to the text search", () => {
    expect(findBoardItem(laid, 'wbs-999"] , rect[x="1')).toEqual([]);
    expect(findBoardItem(parse(engine), columns[0]!.id)).toBeUndefined();
  });
});
