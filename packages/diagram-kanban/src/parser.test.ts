import { moveWbsSubtree, parseWbs } from "@plantuml-studio/diagram-wbs";
import { describe, expect, it } from "vitest";
import { parseKanban, splitColumnName } from "./parser";
import { addCard } from "./operations";

const BOARD = `@startkanban
* Website relaunch
** To do
*** Write the start page
*** Choose photos <<high>>
** Doing (max 3)
***:Build the page
Kim, due 30 December; <<blocked>>
*** Set up hosting
**** Domain
***** DNS
*** [[https://example.com Docs]]
**[#pink] Review
** Done
***[#D1FAE5] Pick a name
@endkanban
`;

describe("parseKanban", () => {
  it("reads the title, columns, limits, cards and sub-items", () => {
    const board = parseKanban(BOARD);
    expect(board.title).toBe("Website relaunch");
    expect(board.columns.map((column) => [column.name, column.limit, column.color, column.cards.length])).toEqual([
      ["To do", undefined, undefined, 2],
      ["Doing", 3, undefined, 3],
      ["Review", undefined, "#pink", 0],
      ["Done", undefined, undefined, 1],
    ]);
    const [, doing, , done] = board.columns;
    expect(doing!.cards[0]).toMatchObject({ text: "Build the page\nKim, due 30 December", label: "blocked" });
    expect(doing!.cards[1]!.subItems.map((item) => [item.text, item.level])).toEqual([
      ["Domain", 1],
      ["DNS", 2],
    ]);
    expect(doing!.cards[2]!.text).toBe("Docs");
    expect(done!.cards[0]).toMatchObject({ text: "Pick a name", color: "#D1FAE5" });
    expect(board.diagnostics).toEqual([]);
  });

  it("gives source ranges, with ids the WBS operations accept", () => {
    const board = parseKanban(BOARD);
    const card = board.columns[1]!.cards[0]!;
    expect(BOARD.slice(card.sourceRange.from, card.sourceRange.to)).toBe(
      "***:Build the page\nKim, due 30 December; <<blocked>>",
    );
    const column = board.columns[0]!;
    expect(BOARD.slice(column.subtreeRange.from, column.subtreeRange.to)).toBe(
      "** To do\n*** Write the start page\n*** Choose photos <<high>>",
    );
    const node = board.tree.nodes.find((item) => item.id === card.id)!;
    const target = board.tree.nodes.find((item) => item.id === board.columns[3]!.id)!;
    const moved = parseKanban(moveWbsSubtree(BOARD, board.tree, node, target));
    expect(moved.columns[3]!.cards.map((item) => item.text)).toContain("Build the page\nKim, due 30 December");
    expect(moved.columns[1]!.cards).toHaveLength(2);
  });

  it("keeps offsets with CRLF line endings", () => {
    const source = BOARD.replace(/\n/g, "\r\n");
    const board = parseKanban(source);
    expect(board.columns.map((column) => column.name)).toEqual(["To do", "Doing", "Review", "Done"]);
    const range = board.columns[0]!.sourceRange;
    expect(source.slice(range.from, range.to).trimEnd()).toBe("** To do");
  });

  it("ignores columns inside a block comment, as the engine does", () => {
    const source = "@startkanban\n* B\n/'\n** Old\n*** Gone\n'/\n** New\n@endkanban";
    const board = parseKanban(source);
    expect(board.columns.map((column) => column.name)).toEqual(["New"]);
    const range = board.columns[0]!.sourceRange;
    expect(source.slice(range.from, range.to)).toBe("** New");
  });

  it("keeps the WBS problems", () => {
    const codes = parseKanban("@startkanban\n* B\n*** Lost\n").diagnostics.map((item) => item.code);
    expect(codes).toEqual(["missing-parent", "missing-end"]);
  });
});

describe("column limits", () => {
  const board = (column: string, cards: number) =>
    parseKanban(`@startkanban\n* B\n** ${column}\n${"*** Card\n".repeat(cards)}@endkanban`);

  it("warns on the column line when there are more cards than the limit", () => {
    const source = "@startkanban\n* B\n** Doing (max 1)\n*** A\n**** sub\n*** B\n@endkanban";
    const [warning, ...rest] = parseKanban(source).diagnostics;
    expect(rest).toEqual([]);
    expect(warning).toMatchObject({
      severity: "warning",
      code: "kanban-limit",
      message: "Doing has 2 cards, but the limit is 1",
    });
    expect(source.slice(warning!.range.from, warning!.range.to)).toBe("** Doing (max 1)");
  });

  it("is quiet at the limit and does not count sub-items", () => {
    expect(board("Doing (max 2)", 2).diagnostics).toEqual([]);
  });

  it("treats (max 0) as a limit of no cards", () => {
    expect(board("Stop (max 0)", 0).diagnostics).toEqual([]);
    expect(board("Stop (max 0)", 1).diagnostics[0]!.message).toBe("Stop has 1 card, but the limit is 0");
  });

  it.each(["x", "-1", "2.5", "", "3 cards"])("does not read (max %s) as a limit and says so", (value) => {
    const result = board(`Doing (max ${value})`, 9);
    expect(result.columns[0]).toMatchObject({ name: `Doing (max ${value})` });
    expect(result.columns[0]!.limit).toBeUndefined();
    expect(result.diagnostics.map((item) => [item.severity, item.code])).toEqual([["info", "kanban-limit-unreadable"]]);
  });

  it("accepts a huge number, which is never exceeded", () => {
    expect(board(`Doing (max ${"9".repeat(400)})`, 3).diagnostics).toEqual([]);
    expect(board("Doing (max 99999999999999999999)", 3).diagnostics).toEqual([]);
  });

  it("reads only a trailing limit, in any case", () => {
    expect(splitColumnName("Doing (MAX 3)")).toEqual({ name: "Doing", limit: 3 });
    expect(splitColumnName("Doing (max 3) now")).toEqual({ name: "Doing (max 3) now" });
    expect(splitColumnName("Effort (maximum)")).toEqual({ name: "Effort (maximum)" });
    expect(board("Effort (maximum)", 1).diagnostics).toEqual([]);
  });
});

describe("parseKanban limits of its input", () => {
  it("has an empty title when the root is only the mark", () => {
    const board = parseKanban("@startkanban\n*\n** To do\n@endkanban");
    expect([board.title, board.columns.map((column) => column.name)]).toEqual(["", ["To do"]]);
  });

  it.each([";<<", ";<<\n", "<<", " <<", "\n", "; ", "(max ", "[["])("stays quick on repeated %j", (piece) => {
    const bad = piece.repeat(Math.ceil(100_000 / piece.length));
    for (const head of ["@startkanban\n*:<<kanban>>", "@startkanban\n*\n** ", "@startkanban\n*:a\n"]) {
      // The parser refuses more than 100,000 characters.
      const source = head + bad.slice(0, 100_000 - head.length);
      const start = Date.now();
      parseKanban(source);
      expect(Date.now() - start).toBeLessThan(1500);
    }
  });
});

describe("a text that is never closed", () => {
  const open = (body: string) => parseKanban(`@startkanban\n${body}\n@endkanban\n`);
  const errors = (body: string) =>
    open(body)
      .diagnostics.filter((item) => item.code === "unclosed-text")
      .map((item) => item.message);
  const end = "is not closed. End its last line with a semicolon (;).";

  it.each([
    ["card", "* B\n** To do\n***:First\nmore\n** Doing", `The card "First" ${end}`],
    ["card on the last line", "* B\n** To do\n***:First", `The card "First" ${end}`],
    ["column", "* B\n**:Doing\n*** A", `The column "Doing" ${end}`],
    ["title", "*:Release\n** To do", `The title "Release" ${end}`],
    ["sub-item", "* B\n** A\n*** C\n****:Deep\n** D", `The sub-item "Deep" ${end}`],
    ["card without words", "* B\n** A\n***:\nmore", `The card "more" ${end}`],
  ])("is an error that names the %s", (_name, body, message) => {
    expect(errors(body)).toEqual([message]);
  });

  it("points at the line that opens it, also with CRLF", () => {
    const source = "@startkanban\r\n* B\r\n** To do\r\n***:First\r\nmore\r\n@endkanban\r\n";
    const [error] = parseKanban(source).diagnostics;
    expect(source.slice(error!.range.from, error!.range.to)).toBe("***:First");
  });

  it.each(["more;", "more; <<high>>", "more;<<high>>", "more; #pink", "more; <<high>> #pink", "more;\r"])(
    "is quiet when the last line is %j",
    (last) => {
      expect(errors(`* B\n** To do\n***:First\n${last}\n** Done`)).toEqual([]);
      expect(errors(`* B\n** To do\n***:First ${last}\n** Done`)).toEqual([]);
    },
  );

  it("is quiet for a WBS, which misses its end line instead", () => {
    const codes = parseWbs("@startwbs\n* B\n** A\n***:First\n@endwbs").diagnostics.map((item) => item.code);
    expect(codes).toEqual(["missing-end"]);
  });

  it("stops the board edits", () => {
    const source = "@startkanban\n* B\n** To do\n***:First\nmore\n@endkanban";
    const column = parseKanban(source).columns[0]!;
    expect(addCard(source, column.id, { text: "New" })).toMatchObject({
      source,
      error: "Fix the errors in the source first.",
    });
  });
});
