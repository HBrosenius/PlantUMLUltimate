import { describe, expect, it } from "vitest";
import { parseKanban } from "@plantuml-studio/diagram-kanban";
import { drawOrder } from "../features/kanban/board-svg";
import { planForPlantUmlRenderer } from "./plantuml-source";
import { MORE, shortenBoard, shortenLines, sizeHint } from "./board-short";
import { mapSyntaxErrorToSource } from "./syntax-error";

const LONG = "A long line of words that makes the card wide and tall once the engine has wrapped it a few times over";

/** The board of the report: 10 columns, 25 cards of 3 long lines each, a label and a sub-item on some. */
function bigBoard() {
  const lines = ["@startkanban", "* plantuml-board"];
  for (let column = 0; column < 10; column += 1) {
    lines.push(`** Column ${column}`);
    for (let card = 0; card < (column < 5 ? 3 : 2); card += 1) {
      const n = column * 3 + card;
      lines.push(`***:Card ${n}: ${LONG}`, `${LONG} second`, `${LONG} third;${n % 4 === 0 ? " <<blocked>>" : ""}`);
      if (n % 3 === 0) lines.push(`**** Sub ${n}`);
    }
  }
  lines.push("@endkanban");
  return lines.join("\n");
}

describe("a board that shows only the title of each card", () => {
  const source = bigBoard();

  it("has the size of the board that could not be drawn", () => {
    const board = parseKanban(source);
    expect(board.columns).toHaveLength(10);
    expect(board.columns.flatMap((column) => column.cards)).toHaveLength(25);
  });

  it("gives the engine one short line for each card, and everything when that is off", () => {
    const short = planForPlantUmlRenderer(source, undefined, true).text;
    const full = planForPlantUmlRenderer(source, undefined, false).text;
    expect(short).not.toContain("second");
    expect(short).not.toContain("Sub ");
    expect(short).toContain(`*** Card 0: ${LONG} ${MORE} <<blocked>>`);
    expect(short.length).toBeLessThan(full.length / 2);
    expect(full).toContain(`${LONG} second`);
    expect(full).toContain("**** Sub 0");
    // The source itself is not touched.
    expect(parseKanban(source).columns[0]!.cards[0]!.text.split("\n")).toHaveLength(3);
  });

  it("draws what the shortened board says, in the order the layout and the hit boxes expect", () => {
    const full = parseKanban(source);
    const board = shortenBoard(full, true);
    const cut = shortenLines(source.split("\n"))!;
    const engine = parseKanban(cut.lines.join("\n"));
    const wanted = drawOrder(board);
    const drawn = drawOrder(engine);
    expect(drawn.map((node) => node.text)).toEqual(wanted.map((node) => node.text));
    expect(drawn.map((node) => node.boxed)).toEqual(wanted.map((node) => node.boxed));
    // The ids are those of the full source, and sub-items have none.
    const ids = new Set(full.tree.nodes.map((node) => node.id));
    for (const node of wanted) expect(ids.has(node.id)).toBe(true);
    expect(wanted.length).toBe(1 + 10 + 25);
    const cards = board.columns.flatMap((column) => column.cards);
    expect(cards.map((card) => card.id)).toEqual(full.columns.flatMap((column) => column.cards).map((card) => card.id));
    expect(cards.every((card) => card.subItems.length === 0 && !card.text.includes("\n"))).toBe(true);
    expect(cards[0]!.label).toBe("blocked");
  });

  it("leaves a board with short cards as it is", () => {
    const plain = "@startkanban\n* B\n** To do\n*** One\n*** Two <<high>>\n@endkanban";
    expect(shortenLines(plain.split("\n"))).toBeUndefined();
    const board = parseKanban(plain);
    expect(shortenBoard(board, true)).toBe(board);
    expect(shortenBoard(parseKanban(source), false).columns[0]!.cards[0]!.subItems).toHaveLength(1);
  });

  it("marks a card that has only sub-items and keeps its label", () => {
    const text = "@startkanban\n* B\n** To do\n*** Set up <<blocked>>\n**** Domain\n*** Next\n@endkanban";
    const plan = planForPlantUmlRenderer(text, undefined, true);
    expect(plan.text).toContain(`*** Set up ${MORE} <<blocked>>`);
    expect(plan.text).not.toContain("Domain");
  });

  it("keeps the numbers of the person's own lines in an error", () => {
    const text = `${source.replace("@endkanban", "bad line\n@endkanban")}`;
    const plan = planForPlantUmlRenderer(text, undefined, true);
    const engineLine = plan.text.split("\n").indexOf("bad line") + 1;
    const authored = text.split("\n").indexOf("bad line") + 1;
    expect(engineLine).toBeLessThan(authored);
    expect(mapSyntaxErrorToSource(`Syntax Error? — line ${engineLine}`, plan.map!)).toBe(
      `Syntax Error? — line ${authored}`,
    );
  });

  it("suggests titles only for a board that is too large and shows everything", () => {
    expect(sizeHint("Image too large", source, false)).toMatch(/Show card titles only/);
    expect(sizeHint("Image too large", source, true)).toBeUndefined();
    expect(sizeHint("Syntax Error? — line 3", source, false)).toBeUndefined();
    expect(sizeHint("Image too large", "@startuml\nA -> B\n@enduml", false)).toBeUndefined();
  });
});
