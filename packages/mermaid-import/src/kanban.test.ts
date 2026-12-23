import { boardData, parseKanban } from "@plantuml-studio/diagram-kanban";
import { detectDiagramKind } from "@plantuml-studio/review-core";
import { describe, expect, it } from "vitest";
import { convertMermaid } from "./mermaid-converter";

function convert(text: string) {
  const result = convertMermaid(text);
  if (!("source" in result)) throw new Error("not converted");
  expect(result.kind).toBe("kanban");
  expect(detectDiagramKind(result.source), result.source).toBe("kanban");
  return result;
}

/** A card or name as a reader sees it: the engine's character codes written out. */
const shown = (text: string) =>
  text.replace(/<U\+([0-9A-F]{4})>\u200B?/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));

/** The converted board: its title, and each column as its name followed by its cards. */
function board(text: string) {
  const result = convert(text);
  const parsed = parseKanban(result.source);
  expect(parsed.diagnostics, result.source).toEqual([]);
  const data = boardData(parsed);
  expect(data.columns.flatMap((column) => column.cards.flatMap((card) => card.subItems))).toEqual([]);
  expect(data.columns.map((column) => column.limit)).toEqual(data.columns.map(() => null));
  return {
    title: shown(data.title),
    columns: data.columns.map((column) => [
      shown(column.name),
      ...column.cards.map((card) => `${shown(card.text)}${card.label ? ` <${card.label}>` : ""}`),
    ]),
    dropped: result.dropped,
    source: result.source,
  };
}

const lines = (...parts: string[]) => parts.join("\n");

describe("Mermaid kanban import", () => {
  it("reads columns and cards, with and without ids", () => {
    const result = board(
      lines(
        "kanban",
        "  todo[To do]",
        "    [Create Documentation]",
        "    docs[Write the blog]",
        "    Plain card",
        "  Doing",
        "    a(Rounded)",
        "    b((Circle))",
        "  [Done]",
      ),
    );
    expect(result.columns).toEqual([
      ["To do", "Create Documentation", "Write the blog", "Plain card"],
      ["Doing", "Rounded", "Circle"],
      ["Done"],
    ]);
    expect(result.title).toBe("");
    expect(result.source.startsWith("@startkanban\n*\n** To do\n*** Create Documentation\n")).toBe(true);
    expect(result.dropped).toEqual([]);
  });

  it("writes the person, the ticket and the priority on the card", () => {
    const result = board(
      lines(
        "kanban",
        "  Todo",
        "    a[Build the page]@{ assigned: 'Kim', ticket: MC-2037, priority: 'High' }",
        '    b[Fix, then "ship"]@{ assigned: "Lee, Kim", priority: \'Very High\' }',
        "    c[Later]@{ priority: 'Low' }",
        "    d[Much later]@{ priority: 'Very Low' }",
        "    e[Odd]@{ priority: Urgent }",
        "    f[Block form]@{",
        "      assigned: K.Sveidqvist   # who",
        "      ticket: 2038",
        "      priority: high",
        "    }",
        "    g[Nothing]@{ }",
      ),
    );
    expect(result.columns).toEqual([
      [
        "Todo",
        "Build the page\nKim\nMC-2037 <high>",
        'Fix, then "ship"\nLee, Kim\nVery High priority <high>',
        "Later\nLow priority",
        "Much later\nVery Low priority",
        "Odd\nPriority: Urgent",
        "Block form\nK.Sveidqvist\n2038 <high>",
        "Nothing",
      ],
    ]);
    expect(result.dropped).toEqual([
      'Line 4: priority Very High gets the High label, and "Very High priority" is written on the card',
      "Lines 5, 6, 7: a priority other than High is written as text on the card",
    ]);
  });

  it("takes the title and links tickets as the front matter says", () => {
    const result = board(
      lines(
        "```mermaid",
        "---",
        "title: 'Website relaunch'",
        "config:",
        "  kanban:",
        "    ticketBaseUrl: 'https://example.com/browse/#TICKET#'",
        "---",
        "kanban",
        "  Todo",
        "    a[Build]@{ ticket: MC-1 }",
        "    b[Odd]@{ ticket: 'a b]' }",
        "```",
      ),
    );
    expect(result.title).toBe("Website relaunch");
    expect(result.columns[0]!.slice(1)).toEqual([
      "Build\n[[https://example.com/browse/MC-1 MC-1]]",
      "Odd\n[[https://example.com/browse/a%20b%5D a b]]]",
    ]);
    expect(result.source).toContain("a b<U+005D>]]");
    expect(result.dropped).toEqual([]);
  });

  it("does not link to anything but a web address, and reports other configuration", () => {
    const result = board(
      lines(
        "---",
        "config:",
        "  theme: dark",
        "  kanban:",
        "    ticketBaseUrl: 'javascript:alert(#TICKET#)'",
        "---",
        '%%{init: {"theme": "forest"}}%%',
        "kanban",
        "  Todo",
        "    a[Build]@{ ticket: MC-1 }",
      ),
    );
    expect(result.columns[0]!.slice(1)).toEqual(["Build\nMC-1"]);
    expect(result.dropped).toEqual([
      "Front matter or directives left out: %%{…}%% directive, config.theme.",
      "The ticket address (ticketBaseUrl) is not a web address, so tickets are plain text.",
    ]);
  });

  it("follows Mermaid's indentation: everything deeper is a card, tabs count as one", () => {
    const result = board(
      lines(
        "kanban",
        "    Todo",
        "          one",
        "      two",
        "             three",
        "    Empty",
        "\t\t\t\t\tfour",
        "  Shallow",
        "\t\t\t\t\t\tfive",
      ),
    );
    expect(result.columns).toEqual([
      ["Todo", "one", "two", "three"],
      ["Empty", "four"],
      ["Shallow", "five"],
    ]);
    expect(result.dropped).toEqual([
      "Line 5: a card indented below another is a card of its own, as Mermaid shows it",
      "Line 8: is indented less than the first column, which Mermaid refuses; it became a column",
    ]);
    expect(board("kanban\nTodo\n  a\n    b").dropped).toEqual([
      "Line 4: a card indented below another is a card of its own, as Mermaid shows it",
    ]);
  });

  it("makes a card before any column a column, as Mermaid does", () => {
    expect(board("kanban\n    [Early card]\n    Todo\n      a").columns).toEqual([["Early card"], ["Todo", "a"]]);
  });

  it("reads quoted and markdown texts, also over several lines", () => {
    const result = board(
      lines(
        "kanban",
        '  todo["To [do]"]',
        '    a["A (quoted) text"]',
        '    b["`**Bold** and *italic*',
        '    second line`"]@{ assigned: Kim }',
        '    c["plain over',
        '    two lines"]',
        "    d[With<br/>a break]",
      ),
    );
    expect(result.columns).toEqual([
      [
        "To [do]",
        "A (quoted) text",
        "**Bold** and //italic//\nsecond line\nKim",
        "plain over\ntwo lines",
        "With\na break",
      ],
    ]);
  });

  it("keeps comments and reports what it leaves out", () => {
    const result = board(
      lines(
        "%% before",
        "kanban",
        "  %% columns",
        "  Todo@{ assigned: Kim }",
        "    a[One]:::urgent",
        "    :::urgent",
        "    ::icon(fa fa-book)",
        "    b[Two]@{ icon: bug, shape: kanbanItem, owner: x } %% note",
        "    c[Three]@{ label: 'Replaced' }",
        "    Fix (urgent)",
        "    d[Open]@{ assigned: Kim",
        "  Done",
      ),
    );
    expect(result.columns).toEqual([["Todo", "One", "Two", "Replaced", "Fix (urgent)", "Open"], ["Done"]]);
    expect(result.source).toContain("' columns");
    expect(result.source).toContain("' note");
    expect(result.dropped).toEqual([
      'Line 8: "shape" is metadata that a board has no place for, and was left out',
      'Line 8: "owner" is metadata that a board has no place for, and was left out',
      'Line 11: "d[Open]@{ assigned: Kim" has a metadata block that is not closed; the block was left out',
      "Line 4: a column has no person, ticket or priority on a board, so these were left out",
      "Lines 5, 6: styles and classes were left out",
      "Lines 7, 8: icons were left out",
      "Line 10: Mermaid shows only the text in the brackets; the whole line was kept",
    ]);
  });

  it("reads Mermaid's entity codes", () => {
    expect(board("kanban\n  Todo\n    a[&#x41; #quot;x#quot; #35;1]").columns[0]![1]).toBe('&#x41; "x" #1');
  });

  it("draws an empty board with one column", () => {
    const result = board("kanban");
    expect(result.columns).toEqual([["(empty)"]]);
    expect(result.dropped).toHaveLength(1);
  });

  it("stops at the size the board editor reads", () => {
    const result = convert(`kanban\n  Todo\n${`    ${"x".repeat(1500)}\n`.repeat(100)}`);
    expect(result.source.length).toBeLessThanOrEqual(100_000);
    expect(result.dropped.at(-1)).toContain("were left out");
    expect(parseKanban(result.source).columns[0]!.cards.length).toBeGreaterThan(50);
  });

  it("writes the title as the board reads it, and none as a plain line", () => {
    const titled = (title: string) => board(`---\ntitle: '${title}'\n---\nkanban\n  Todo`);
    for (const title of ["<<kanban>>", "Plan <<kanban>>", "@endkanban", "(x) alias", "--", "ends;"]) {
      expect(titled(title).title, title).toBe(title);
    }
    for (const text of ["kanban\n  Todo", "---\ntitle: ''\n---\nkanban\n  Todo"]) {
      const result = board(text);
      expect(result.title).toBe("");
      expect(result.source).toBe("@startkanban\n*\n** Todo\n@endkanban\n");
    }
  });

  it("keeps a comment that names an end line from ending the board", () => {
    expect(board("kanban\n  %% @endkanban\n  Todo\n    a").columns).toEqual([["Todo", "a"]]);
  });

  const NASTY = [
    "a -> b",
    "(x) alias",
    "a /' b '/ c",
    "a <<high>>",
    "<<kanban>>",
    "<<done>>",
    "ends;",
    "ends; #red",
    "text (max 3)",
    "(max x)",
    "[[http://example.com x]]",
    "**a** //b// __c__ --d--",
    "--",
    "__",
    "==",
    "..",
    "* bullet",
    "# number",
    "| a | b |",
    "@enduml",
    "@endwbs",
    "@endkanban",
    "@startkanban",
    "@startgantt",
    "!include foo",
    "%date()",
    "~tilde",
    "back\\slash \\n",
    "&#x41; & more",
    "<color:red>r</color>",
    "<&star>",
    "{{ sub }}",
    "' quote",
    "[#red] x",
    ":colon",
    "_boxless",
    "legend",
    "title x",
    "<U+0041>",
    "trailing >>",
    "{ brace }",
    "a #abc",
  ];

  it("writes nasty texts so that the board reads exactly them", () => {
    // An entity is read as Mermaid shows it, so that one is left to its own test.
    for (const text of NASTY.filter((item) => !item.includes("&#"))) {
      const quoted = `["${text}"]`;
      const result = board(
        lines(
          "kanban",
          `  c${quoted}`,
          `    one${quoted}`,
          `    two${quoted}@{ assigned: "${text.replaceAll("\\", "\\\\")}", priority: 'High' }`,
          "    last[x]@{",
          `      assigned: "${text.replaceAll("\\", "\\\\")}"`,
          "    }",
        ),
      );
      expect(result.columns, `${text}\n${result.source}`).toEqual([
        [text, text, `${text}\n${text} <high>`, `x\n${text}`],
      ]);
    }
  });

  it("reads random mixes of them", () => {
    // A fixed sequence, so that a failure can be repeated.
    let seed = 7;
    const next = (below: number) => (seed = (seed * 48271) % 2147483647) % below;
    const plain = NASTY.filter((item) => !/&#|^\[\[|<\/|\{ brace/.test(item));
    const word = () => plain[next(plain.length)]!;
    for (let round = 0; round < 60; round++) {
      const columns = Array.from({ length: 1 + next(3) }, () =>
        Array.from({ length: 1 + next(4) }, () => `${word()} ${word()}`),
      );
      const result = board(
        lines(
          "kanban",
          ...columns.flatMap(([name, ...cards]) => [`  k["${name}"]`, ...cards.map((card) => `    k["${card}"]`)]),
        ),
      );
      expect(result.columns, result.source).toEqual(columns);
    }
  });
});
