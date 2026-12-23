import { describe, expect, it } from "vitest";
import { parseKanban } from "@plantuml-studio/diagram-kanban";
import { alignSegments, boardSegments, drawOrder, matchBoard, type BoardShape } from "./board-svg";

let y = 0;
const box = (...words: string[]): BoardShape[] => {
  const top = (y += 40);
  return [
    { kind: "rect", bounds: { x: 0, y: top, width: 100, height: 30 }, element: words.join(" ") },
    ...words.map((text): BoardShape => ({ kind: "text", x: 8, y: top + 18, text, element: text })),
  ];
};
const loose = (text: string): BoardShape => ({ kind: "text", x: 8, y: (y += 40), text, element: text });
const line: BoardShape = { kind: "line", x1: -5, y1: 80, x2: -5, y2: 240 };
const bound = (source: string, shapes: BoardShape[]) =>
  [...matchBoard(parseKanban(source), shapes)].map(([id, segment]) => [
    id,
    segment.texts.map((item) => item.text).join(" "),
    segment.box?.bounds.y,
  ]);

const BOARD = "@startwbs\n* B <<kanban>>\n** To do\n*** Same\n*** Same\n** Done\n@endwbs";

describe("matching a board to its picture", () => {
  it("knows the engine's draw order: left columns reversed, the title last", () => {
    const source = "@startwbs\n* T <<kanban>>\n** R\n*** b\n--- a\n-- L1\n-- L2\n@endwbs";
    expect(drawOrder(parseKanban(source)).map((node) => node.text)).toEqual(["L2", "L1", "R", "a", "b", "T"]);
  });

  it("tells duplicate texts apart by their place, past a title and a legend", () => {
    y = 0;
    const shapes = [loose("Above"), line, ...box("To", "do"), ...box("Same"), ...box("Same"), line];
    shapes.push(...box("Done"), ...box("B"), line, loose("Legend"));
    expect(bound(BOARD, shapes).map(([id, , top]) => [id, top])).toEqual([
      ["wbs-1", 80],
      ["wbs-2", 120],
      ["wbs-3", 160],
      ["wbs-4", 200],
      ["wbs-0", 240],
    ]);
  });

  it("does not take a title or a legend with a card's words for a node", () => {
    y = 0;
    const shapes = [...box("Same"), ...box("To", "do"), ...box("Same"), ...box("Same"), line, ...box("Done")];
    shapes.push(...box("B"), ...box("Same"));
    expect(bound(BOARD, shapes).map(([, , top]) => top)).toEqual([80, 120, 160, 200, 240]);
  });

  it("leaves an item out rather than guessing", () => {
    y = 40;
    // One of the two "Same" boxes is missing: which card the other is can't be told.
    const shapes = [...box("To", "do"), ...box("Same"), line, ...box("Done"), ...box("B")];
    expect(bound(BOARD, shapes).map(([id]) => id)).toEqual(["wbs-1", "wbs-4", "wbs-0"]);
  });

  it("places a box whose words it can't predict between its neighbours", () => {
    y = 0;
    const source = "@startwbs\n* B <<kanban>>\n** A\n*** one\n*** <&star>\n*** two\n@endwbs";
    const shapes = [...box("A"), ...box("one"), ...box("*"), ...box("two"), ...box("B")];
    expect(bound(source, shapes)).toHaveLength(5);
  });

  it("keeps inner boxes and rules inside their card", () => {
    const [segment, ...rest] = boardSegments([
      { kind: "rect", bounds: { x: 0, y: 0, width: 100, height: 60 }, element: 0 },
      { kind: "rect", bounds: { x: 5, y: 5, width: 30, height: 10 }, element: 1 },
      { kind: "line", x1: 1, y1: 30, x2: 99, y2: 30 },
      { kind: "text", x: 8, y: 50, text: "x", element: 2 },
    ]);
    expect(rest).toHaveLength(0);
    expect(segment!.texts).toHaveLength(1);
  });

  it("has nothing to say about an empty picture", () => {
    expect(alignSegments(drawOrder(parseKanban(BOARD)), [])).toEqual(Array(5).fill(undefined));
  });
});

/** A board of `count` cards in ten columns, and the shapes the engine would draw for it. */
function large(count: number, text: (index: number) => string) {
  const lines = ["@startwbs", "* B <<kanban>>"];
  for (let column = 0; column < 10; column += 1) {
    lines.push(`** C${column}`);
    for (let index = 0; index < count / 10; index += 1) lines.push(`*** ${text(column * (count / 10) + index)}`);
  }
  const board = parseKanban([...lines, "@endwbs"].join("\n"));
  y = 0;
  const shapes = drawOrder(board).flatMap((node) => box(node.text));
  // The connectors, from the top of the board to its bottom.
  shapes.push({ kind: "line", x1: -5, y1: 40, x2: -5, y2: y });
  return { board, shapes };
}

const timed = <T>(run: () => T) => {
  const start = performance.now();
  return { result: run(), ms: performance.now() - start };
};

describe("matching a large board", () => {
  // The limits are far above what an idle computer needs, to hold on a busy one; a quadratic step would pass them.
  for (const [count, limit] of [
    [300, 1_500],
    [1_000, 3_000],
    [10_000, 8_000],
  ] as const) {
    it(`finds every one of ${count} cards, alike or not, in under ${limit} ms`, () => {
      for (const text of [(index: number) => index.toString(36), () => "same"]) {
        const { board, shapes } = large(count, text);
        const { result, ms } = timed(() => matchBoard(board, shapes));
        expect(result.size).toBe(count + 11);
        expect(ms).toBeLessThan(limit);
      }
    });
  }

  it("still finds the rest of 10,000 cards with their own texts when one is missing from the picture", () => {
    const { board, shapes } = large(10_000, (index) => index.toString(36));
    const gone = shapes.findIndex((shape) => shape.kind === "text" && shape.text === (5000).toString(36));
    shapes.splice(gone - 1, 2);
    const { result, ms } = timed(() => matchBoard(board, shapes));
    expect(result.size).toBe(10_010);
    expect(ms).toBeLessThan(8_000);
  });

  it("finds nothing, quickly, when the table would be too large to work out", () => {
    const { board, shapes } = large(10_000, () => "same");
    shapes.splice(5, 2);
    const { result, ms } = timed(() => matchBoard(board, shapes));
    expect(result.size).toBe(0);
    expect(ms).toBeLessThan(8_000);
  });

  it("leaves a repeated text at an end unmatched when another box could be it", () => {
    y = 0;
    const node = (id: string, text: string) => ({ id, text, boxed: true });
    const segments = boardSegments([...box("same"), ...box("same"), ...box("end")]);
    expect(alignSegments([node("a", "same"), node("b", "end")], segments)).toEqual([undefined, 2]);
  });
});
