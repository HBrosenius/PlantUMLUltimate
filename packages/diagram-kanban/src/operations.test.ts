import { describe, expect, it } from "vitest";
import { boardData } from "./board-data";
import {
  addCard,
  addColumn,
  deleteCard,
  deleteColumn,
  editCard,
  moveCard,
  moveColumn,
  renameColumn,
  setBoardTitle,
  setColumnColor,
  setColumnLimit,
  visualColumns,
  type KanbanEdit,
} from "./operations";
import { parseKanban } from "./parser";

const BOARD = `@startkanban
' a comment
<style>
.mine { BackGroundColor pink }
</style>
* Release

** To do
*** Write notes <<high>>
**** Sub item
***** Deeper
***[#pink] [[https://example.com Choose photos]]
** Doing (max 3)
/' block comment
*** not a card
'/
***:Build the page
Kim; <<blocked>>
** Done
@endkanban
`;

const board = (source: string) => parseKanban(source);
const names = (source: string) => visualColumns(board(source)).map((column) => column.name);
const texts = (source: string) =>
  visualColumns(board(source)).map((column) => column.cards.map((card) => card.text.split("\n")[0]));
const column = (source: string, name: string) => board(source).columns.find((item) => item.name === name)!;
const card = (source: string, text: string) =>
  board(source)
    .columns.flatMap((item) => item.cards)
    .find((item) => item.text.split("\n")[0] === text)!;
const ok = (edit: KanbanEdit) => {
  expect(edit.error).toBeUndefined();
  return edit.source;
};
/** Everything that is not a node line survives. */
const keeps = (source: string) => {
  for (const line of ["' a comment", ".mine { BackGroundColor pink }", "/' block comment", "*** not a card", "'/"])
    expect(source).toContain(line);
};

describe("columns", () => {
  it("adds, renames, limits and moves", () => {
    let source = ok(addColumn(BOARD, "Review", 2));
    expect(names(source)).toEqual(["To do", "Doing", "Done", "Review"]);
    expect(source).toContain("** Review (max 2)\n@endkanban");
    source = ok(addColumn(source, "First (max 5)", undefined, 0));
    expect(names(source)[0]).toBe("First");
    expect(column(source, "First").limit).toBe(5);
    source = ok(renameColumn(source, column(source, "Doing").id, "In progress"));
    expect(source).toContain("** In progress (max 3)");
    source = ok(setColumnLimit(source, column(source, "In progress").id, 0));
    expect(column(source, "In progress").limit).toBe(0);
    source = ok(setColumnLimit(source, column(source, "In progress").id, undefined));
    expect(source).toContain("** In progress\n/'");
    source = ok(moveColumn(source, column(source, "To do").id, 4));
    expect(names(source)).toEqual(["First", "In progress", "Done", "Review", "To do"]);
    expect(texts(source)[4]).toEqual(["Write notes", "Choose photos"]);
    expect(card(source, "Write notes").subItems.map((item) => item.text)).toEqual(["Sub item", "Deeper"]);
    keeps(source);
  });

  it("deletes a column with its cards, and reports the new ids", () => {
    const edit = deleteColumn(BOARD, column(BOARD, "To do").id);
    expect(names(ok(edit))).toEqual(["Doing", "Done"]);
    expect(edit.ids!.get(column(BOARD, "Done").id)).toBe(column(edit.source, "Done").id);
    expect(edit.ids!.has(column(BOARD, "To do").id)).toBe(false);
    expect(edit.source).toContain("' a comment");
  });

  it("defines names that end like a limit", () => {
    const limited = ok(renameColumn(BOARD, column(BOARD, "Doing").id, "Sprint (max 9)"));
    expect(column(limited, "Sprint (max 9)").limit).toBe(3);
    const bare = ok(renameColumn(BOARD, column(BOARD, "Done").id, "Done (max 9)"));
    expect(column(bare, "Done").limit).toBe(9);
    expect(setColumnLimit(BOARD, column(BOARD, "Done").id, -1).error).toBeDefined();
    expect(setColumnLimit(BOARD, column(BOARD, "Done").id, 1.5).error).toBeDefined();
    expect(renameColumn(BOARD, column(BOARD, "Done").id, "  ").error).toBeDefined();
    expect(ok(renameColumn(BOARD, column(BOARD, "Done").id, "Done\nnow"))).toContain("** Done now");
  });

  it("sets and removes a column colour, keeping name, limit and cards", () => {
    const colored = ok(setColumnColor(BOARD, column(BOARD, "Doing").id, "red"));
    expect(column(colored, "Doing").color).toBe("#red");
    expect(column(colored, "Doing").limit).toBe(3);
    expect(column(colored, "Doing").cards).toHaveLength(column(BOARD, "Doing").cards.length);
    keeps(colored);
    const cleared = ok(setColumnColor(colored, column(colored, "Doing").id, ""));
    expect(column(cleared, "Doing").color).toBeUndefined();
    expect(cleared).toBe(BOARD);
    expect(setColumnColor(BOARD, column(BOARD, "Doing").id, "not a colour!").error).toBeDefined();
  });

  it("starts a board without columns", () => {
    const empty = "@startkanban\n* Board\n@endkanban";
    expect(addCard(empty, "wbs-0", { text: "x" }).error).toBe("Add a column first.");
    const source = ok(addColumn(empty, "To do"));
    expect(source).toBe("@startkanban\n* Board\n** To do\n@endkanban");
    expect(ok(addCard(source, column(source, "To do").id, { text: "First" }))).toBe(
      "@startkanban\n* Board\n** To do\n*** First\n@endkanban",
    );
    expect(ok(deleteColumn(source, column(source, "To do").id))).toBe(empty + "");
  });

  const SIDES = "@startkanban\n* T\n++ R1\n-- L1\n*** a\n** R2\n-- L2\n@endkanban";

  it("moves left-side columns in the order they are drawn", () => {
    expect(names(SIDES)).toEqual(["L2", "L1", "R1", "R2"]);
    const source = ok(moveColumn(SIDES, column(SIDES, "L2").id, 1));
    expect(names(source)).toEqual(["L1", "L2", "R1", "R2"]);
    const crossed = ok(moveColumn(source, column(source, "L1").id, 3));
    expect(names(crossed)).toEqual(["L2", "R1", "R2", "L1"]);
    expect(texts(crossed)[3]).toEqual(["a"]);
    const back = ok(moveColumn(crossed, column(crossed, "R1").id, 0));
    expect(names(back)).toEqual(["R1", "L2", "R2", "L1"]);
    expect(back).toContain("-- R1");
  });
});

describe("cards", () => {
  it("adds at a position, edits and deletes", () => {
    let source = ok(addCard(BOARD, column(BOARD, "To do").id, { text: "New", label: "done", color: "gold" }, 1));
    expect(texts(source)[0]).toEqual(["Write notes", "New", "Choose photos"]);
    expect(source).toContain("***[#gold] New <<done>>");
    source = ok(editCard(source, card(source, "New").id, { text: "Newer\nsecond line", label: "", color: "" }));
    expect(source).toContain("***: Newer\nsecond line;\n");
    source = ok(editCard(source, card(source, "Newer").id, { label: "waiting for Kim" }));
    expect(card(source, "Newer").label).toBe("waiting for Kim");
    source = ok(deleteCard(source, card(source, "Write notes").id));
    expect(source).not.toContain("Sub item");
    keeps(source);
  });

  it("keeps a link, a colour and the label when the text changes", () => {
    const source = ok(editCard(BOARD, card(BOARD, "Choose photos").id, { text: "Pick images" }));
    expect(source).toContain("***[#pink] [[https://example.com Pick images]]");
    expect(card(source, "Pick images").color).toBe("#pink");
  });

  it("moves within a column, to another and to an empty one, with its sub-items", () => {
    let source = ok(moveCard(BOARD, card(BOARD, "Write notes").id, column(BOARD, "To do").id, 1));
    expect(texts(source)[0]).toEqual(["Choose photos", "Write notes"]);
    const edit = moveCard(source, card(source, "Write notes").id, column(source, "Done").id, 0);
    source = ok(edit);
    expect(texts(source)).toEqual([["Choose photos"], ["Build the page"], ["Write notes"]]);
    expect(card(source, "Write notes")).toMatchObject({ label: "high", id: edit.id });
    expect(card(source, "Write notes").subItems.map((item) => [item.text, item.level])).toEqual([
      ["Sub item", 1],
      ["Deeper", 2],
    ]);
    source = ok(moveCard(source, card(source, "Build the page").id, column(source, "Done").id));
    expect(card(source, "Build the page").text).toBe("Build the page\nKim");
    keeps(source);
  });

  it("changes nothing when an item is moved where it is", () => {
    const edit = moveCard(BOARD, card(BOARD, "Write notes").id, column(BOARD, "To do").id, 0);
    expect(edit).toMatchObject({ source: BOARD, id: card(BOARD, "Write notes").id });
    expect(moveColumn(BOARD, column(BOARD, "Done").id, 2).source).toBe(BOARD);
  });

  it("gives a moved left-side card the marker of its column", () => {
    const sides = "@startkanban\n* T\n** A\n--- left\n** B\n@endkanban";
    expect(ok(moveCard(sides, card(sides, "left").id, column(sides, "B").id))).toBe(
      "@startkanban\n* T\n** A\n** B\n*** left\n@endkanban",
    );
  });

  it("writes card texts that look like syntax, or refuses them", () => {
    const id = card(BOARD, "Write notes").id;
    for (const text of [
      "a; b",
      "a;\u00a0b",
      "has << one",
      "<<lead> and",
      "[x] y",
      "(draft) x",
      "# hash",
      "a\nb;",
      "a\n\nb",
    ]) {
      const edit = editCard(BOARD, id, { text, label: "" });
      expect(edit.error, text).toBeUndefined();
      expect(board(edit.source).columns[0]!.cards[0]!.text, text).toBe(text);
    }
    // The first "<<" of a line starts its label, also when a label follows.
    expect(editCard(BOARD, id, { text: "x <<y>>" }).error).toMatch(/Label field/);
    for (const text of ["", "   ", "a; b;", ";", "a;\nb", "a\n@endkanban", ":colon", "[#red] x", "[[http://x y]]"])
      expect(editCard(BOARD, id, { text }).error, text).toBeDefined();
    expect(editCard(BOARD, id, { text: "x <<y>>", label: "" }).error).toMatch(/Label field/);
    expect(editCard(BOARD, id, { label: "a>b" }).error).toBeDefined();
    expect(editCard(BOARD, id, { color: "red|blue" }).error).toBeDefined();
  });

  it("moves and relabels a card that is only a label", () => {
    const source = "@startkanban\n* T\n** A\n*** <<done>>\n** B\n@endkanban";
    const empty = board(source).columns[0]!.cards[0]!;
    expect(empty).toMatchObject({ text: "", label: "done" });
    const moved = ok(moveCard(source, empty.id, column(source, "B").id));
    expect(board(moved).columns[1]!.cards[0]).toMatchObject({ text: "", label: "done" });
    const high = ok(editCard(source, empty.id, { label: "high" }));
    expect(board(high).columns[0]!.cards[0]).toMatchObject({ text: "", label: "high" });
    expect(editCard(source, empty.id, { label: "" }).error).toBeDefined();
    expect(board(ok(editCard(source, empty.id, { text: "Now with text" }))).columns[0]!.cards[0]!.label).toBe("done");
  });

  it("refuses what is gone, and boards it can't read safely", () => {
    expect(deleteCard(BOARD, "wbs-99").error).toBeDefined();
    expect(addColumn("@startkanban\n* T\n", "x").error).toBeDefined();
    expect(addColumn("@startkanban\n* T\n* second\n@endkanban", "x").error).toBeDefined();
  });
});

describe("title", () => {
  it("sets and empties it, keeping the mark", () => {
    const source = ok(setBoardTitle(BOARD, "Next release"));
    expect(source).toContain("\n* Next release\n");
    expect(ok(setBoardTitle(source, ""))).toContain("\n*\n");
    expect(board(ok(setBoardTitle(source, ""))).title).toBe("");
  });
});

describe("line endings", () => {
  it("keeps CRLF through every operation", () => {
    const crlf = BOARD.replace(/\n/g, "\r\n");
    let source = ok(addColumn(crlf, "Review"));
    source = ok(addCard(source, column(source, "Review").id, { text: "two\nlines" }));
    source = ok(moveCard(source, card(source, "Write notes").id, column(source, "Review").id, 0));
    source = ok(moveColumn(source, column(source, "Review").id, 0));
    source = ok(editCard(source, card(source, "two").id, { text: "three\nshort\nlines" }));
    source = ok(setColumnLimit(source, column(source, "Review").id, 4));
    source = ok(setBoardTitle(source, "CRLF"));
    source = ok(deleteCard(source, card(source, "Build the page").id));
    source = ok(deleteColumn(source, column(source, "Done").id));
    expect(source.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    keeps(source.replace(/\r\n/g, "\n"));
  });
});

/** A small deterministic random generator, so a failure can be repeated. */
const random = (seed: number) => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};

describe("random sequences of operations", () => {
  const TEXTS = ["Card", "Same", "a; b", "two\nlines", "x << y", "(max 2)", "Name (max 1)", "- dash", "é ✓"];

  it.each(Array.from({ length: 30 }, (_, seed) => seed + 1))("keeps a board and loses nothing (seed %i)", (seed) => {
    const next = random(seed);
    const pick = <T>(items: T[]) => items[Math.floor(next() * items.length)]!;
    let source = seed % 2 ? BOARD : BOARD.replace(/\n/g, "\r\n");
    const flat = () =>
      board(source)
        .columns.flatMap((item) => item.cards)
        .map((item) => JSON.stringify([item.text, item.label, item.color, item.subItems.map((sub) => sub.text)]))
        .sort();
    for (let step = 0; step < 25; step += 1) {
      const columns = board(source).columns;
      const cards = columns.flatMap((item) => item.cards);
      const before = flat();
      const count = columns.length;
      const operation = Math.floor(next() * 8);
      const text = pick(TEXTS);
      const at = Math.floor(next() * 4);
      let edit: KanbanEdit | undefined;
      let change = 0;
      if (operation === 0) edit = addColumn(source, text, undefined, at);
      else if (operation === 1 && count) edit = renameColumn(source, pick(columns).id, text);
      else if (operation === 2 && count) edit = setColumnLimit(source, pick(columns).id, next() < 0.5 ? undefined : at);
      else if (operation === 3 && count) edit = moveColumn(source, pick(columns).id, at);
      else if (operation === 4 && count) {
        edit = addCard(source, pick(columns).id, { text, label: next() < 0.3 ? "done" : "" }, at);
        change = 1;
      } else if (operation === 5 && cards.length) edit = moveCard(source, pick(cards).id, pick(columns).id, at);
      else if (operation === 6 && cards.length) {
        edit = deleteCard(source, pick(cards).id);
        change = -1;
      } else if (operation === 7 && cards.length) edit = editCard(source, pick(cards).id, { color: "red" });
      if (!edit) continue;
      if (edit.error) {
        expect(edit.source).toBe(source);
        continue;
      }
      source = edit.source;
      const parsed = board(source);
      expect(parsed.tree.diagnostics.filter((item) => item.severity === "error")).toEqual([]);
      expect(source).toContain("' a comment");
      expect(source).toContain(".mine { BackGroundColor pink }");
      const after = flat();
      expect(after.length).toBe(before.length + change);
      // Moving keeps every card as it was.
      if ([0, 3, 5].includes(operation)) expect(after).toEqual(before);
      expect(() => boardData(parsed)).not.toThrow();
    }
  });
});

describe("text outside the board's block", () => {
  const AFTER = "** Stray\n*** Stray card\n\n@startkanban\n* Second\n** Other\n@endkanban\n";
  const BEFORE = "@startuml\nAlice -> Bob\n** Stray\n@enduml\n";
  const BLOCK = "@startkanban\n* Plan\n** To do\n*** A\n*** B\n** Done\n@endkanban\n";

  it.each([
    ["after", "", AFTER],
    ["before and after", BEFORE, AFTER],
    ["after, with CRLF", "", AFTER],
  ])("is left as it is by every edit: %s", (name, before, after) => {
    const eol = name.includes("CRLF") ? (text: string) => text.replace(/\n/g, "\r\n") : (text: string) => text;
    const [head, block, tail] = [eol(before), eol(BLOCK), eol(after)];
    const source = head + block + tail;
    const [todo, done] = [column(source, "To do").id, column(source, "Done").id];
    const a = card(source, "A").id;
    expect(names(source)).toEqual(["To do", "Done"]);
    for (const edit of [
      addColumn(source, "Review"),
      addColumn(source, "First", undefined, 0),
      addCard(source, done, { text: "C" }),
      addCard(source, todo, { text: "C" }, 0),
      moveCard(source, a, done),
      moveColumn(source, todo, 1),
      renameColumn(source, done, "Shipped"),
      setColumnLimit(source, done, 2),
      editCard(source, a, { text: "A2" }),
      deleteCard(source, a),
      deleteColumn(source, todo),
      deleteColumn(source, done),
      setBoardTitle(source, "New"),
      setBoardTitle(source, ""),
    ]) {
      const next = ok(edit);
      expect(next).not.toBe(source);
      expect(next.startsWith(head + eol("@startkanban\n"))).toBe(true);
      expect(next.endsWith(eol("@endkanban\n") + tail)).toBe(true);
    }
  });
});
