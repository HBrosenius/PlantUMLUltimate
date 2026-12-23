import { parseKanban } from "@plantuml-studio/diagram-kanban";
import { describe, expect, it } from "vitest";
import { createReviewMarkdown } from "./review-markdown";
import { applyReviewGroups, buildReviewGroups, isSelectableGroup } from "./semantic-review";

const wrap = (body: string, title = "* Website") => `@startkanban\n${title}\n${body}\n@endkanban\n`;
const wbs = (body: string, title = "* Website") => `@startwbs\n${title}\n${body}\n@endwbs\n`;

const BASE = [
  "** To do",
  "*** Write the start page",
  "*** Choose photos <<high>>",
  "** Doing (max 3)",
  "***:Build the page",
  "Kim, due 30 December; <<blocked>>",
  "*** Set up hosting",
  "**** Buy domain",
  "** Review",
  "** Done",
  "*** Pick a name",
].join("\n");

const edit = (from: string, to: string, source = BASE) => {
  expect(source).toContain(from);
  return source.replace(from, () => to);
};
const move = (card: string, after: string, source = BASE) =>
  edit(after, `${after}\n${card}`, edit(`${card}\n`, "", source));

function review(before: string, after: string) {
  const groups = buildReviewGroups(before, after, "kanban");
  expect(applyReviewGroups(before, groups, new Set(groups.map((group) => group.id)))).toBe(after);
  return groups;
}
const titles = (after: string, before = BASE) => review(wrap(before), wrap(after)).map((group) => group.title);

describe("Kanban change review", () => {
  it("says where a card moved, as one change that can be applied alone", () => {
    const after = move("***:Build the page\nKim, due 30 December; <<blocked>>", "*** Pick a name");
    const groups = review(wrap(BASE), wrap(after));
    expect(groups.map((group) => group.title)).toEqual(['Card "Build the page" moved from Doing to Done']);
    expect(groups[0]).toMatchObject({ confidence: "confirmed" });
    expect(isSelectableGroup(groups[0]!)).toBe(true);
    expect(groups[0]!.leftTargets).toEqual([{ kind: "tree-node", id: expect.any(String), label: "Build the page" }]);
    expect(groups[0]!.rightTargets).toEqual([{ kind: "tree-node", id: expect.any(String), label: "Build the page" }]);
    expect(applyReviewGroups(wrap(BASE), groups, new Set([groups[0]!.id]))).toBe(wrap(after));
  });

  it("reads a move the line diff shows as a moved column line", () => {
    const after = edit(
      "*** Set up hosting\n**** Buy domain\n** Review",
      "** Review\n*** Set up hosting\n**** Buy domain",
    );
    expect(titles(after)).toEqual(['Card "Set up hosting" moved from Doing to Review']);
  });

  it("reports only the card whose order changed", () => {
    const cards = ["a1", "b2", "c3", "d4", "e5"].map((name) => `*** Card ${name}`);
    const before = ["** Doing", ...cards].join("\n");
    const toEnd = ["** Doing", ...cards.slice(1), cards[0]!].join("\n");
    expect(titles(toEnd, before)).toEqual(['Card "Card a1" moved within Doing']);
    const toTop = ["** Doing", cards[4]!, ...cards.slice(0, 4)].join("\n");
    const groups = review(wrap(before), wrap(toTop));
    expect(groups.map((group) => group.title)).toEqual(['Card "Card e5" moved within Doing']);
    expect(groups[0]!.detail).toContain('It is now above "Card a1".');
  });

  it("does not call a card moved when others are added or removed around it", () => {
    const after = edit("*** Write the start page\n", "*** New first\n");
    expect(titles(after)).toEqual(['Card "Write the start page" changed to "New first"']);
    expect(titles(edit("*** Write the start page\n", ""))).toEqual(['Card "Write the start page" removed from To do']);
    expect(titles(edit("** Doing (max 3)", "*** Zebra crossing\n** Doing (max 3)"))).toEqual([
      'Card "Zebra crossing" added to To do',
    ]);
  });

  it.each([
    ["*** Pick a name", "*** Pick a name <<blocked>>", 'Card "Pick a name" marked as blocked'],
    ["photos <<high>>", "photos", 'Card "Choose photos" no longer marked as high'],
    ["photos <<high>>", "photos <<done>>", 'Card "Choose photos" marked as done instead of high'],
    ["*** Pick a name", "***[#pink] Pick a name", 'Card "Pick a name" coloured pink'],
    ["*** Pick a name", "*** Pick the name", 'Card "Pick a name" changed to "Pick the name"'],
    ["(max 3)", "(max 5)", 'Column "Doing": limit changed from 3 to 5'],
    ["(max 3)", "", 'Column "Doing": limit 3 removed'],
    ["** Review", "** Review (max 2)", 'Column "Review": limit 2 added'],
    ["** Review", "** Testing", 'Column "Review" renamed to "Testing"'],
    ["** Done", "**[#lightgreen] Done", 'Column "Done" coloured lightgreen'],
    ["** Review", "** Review\n** Later", 'Column "Later" added'],
    ["** Review\n", "", 'Column "Review" removed'],
    ["**** Buy domain", "**** Buy domain\n**** Add TLS", 'Sub-item "Add TLS" added to card "Set up hosting"'],
    ["\n**** Buy domain", "", 'Sub-item "Buy domain" removed from card "Set up hosting"'],
    [
      "**** Buy domain",
      "**** Buy a domain",
      'Sub-item "Buy domain" of card "Set up hosting" changed to "Buy a domain"',
    ],
  ])("turns %j into %j", (from, to, title) => {
    expect(titles(edit(from, to))).toEqual([title]);
  });

  it("colours, recolours and removes a colour", () => {
    const pink = edit("*** Pick a name", "***[#pink] Pick a name");
    expect(titles(edit("[#pink]", "[#yellow]", pink), pink)).toEqual([
      'Card "Pick a name" colour changed from pink to yellow',
    ]);
    expect(titles(BASE, pink)).toEqual(['Card "Pick a name" colour removed (was pink)']);
  });

  it("reads a move with other edits as one change", () => {
    const after = edit(
      "*** Pick a name",
      "*** Pick a name\n*** Choose the photos <<done>>",
      edit("*** Choose photos <<high>>\n", ""),
    );
    const groups = review(wrap(BASE), wrap(after));
    expect(groups.map((group) => group.title)).toEqual([
      'Card "Choose photos" moved from To do to Done, changed to "Choose the photos" and marked as done instead of high',
    ]);
    // A changed text is a good guess, and the group can still be ticked.
    expect(groups[0]).toMatchObject({ confidence: "probable", rename: true });
    expect(isSelectableGroup(groups[0]!)).toBe(true);
  });

  it("names a card by its first line without markup, shortened", () => {
    const long =
      "*** **Bold** <color:red>red</color> [[https://example.com/a the link]] <&star> and much more text here";
    const groups = review(wrap("** To do"), wrap(`** To do\n${long}`));
    expect(groups[0]!.title).toBe('Card "Bold red the link  and much more text h…" added to To do');
    expect(titles("** A\n*** see http://a.example//b <<high>>", "** A\n*** see http://a.example//b")).toEqual([
      'Card "see http://a.example//b" marked as high',
    ]);
  });

  it("describes a change below the first line of a card", () => {
    const groups = review(wrap(BASE), wrap(edit("due 30 December", "due 2 January")));
    expect(groups.map((group) => group.title)).toEqual(['Card "Build the page": text changed']);
    expect(groups[0]!.detail).toContain('"Kim, due 30 December" → "Kim, due 2 January"');
  });

  it("says added and removed rather than guessing between equal cards", () => {
    const before = "** To do\n*** Review\n** Doing\n*** Review\n** Done\n** Later";
    const after = "** To do\n** Doing\n** Done\n*** Review\n** Later\n*** Review";
    expect(titles(after, before).join("; ")).not.toContain(" moved ");
  });

  it("follows one of two equal cards when only one can have moved", () => {
    const before = "** To do\n*** Review\n*** Review\n** Done";
    const after = "** To do\n*** Review\n** Done\n*** Review";
    expect(titles(after, before)).toEqual(['Card "Review" moved from To do to Done']);
  });

  it("removes one of two equal cards, whichever line the diff keeps", () => {
    const before = "** To do\n*** Echo\n*** Echo\n**** Sub\n** Done";
    expect(titles("** To do\n*** Echo\n**** Sub\n** Done", before)).toEqual(['Card "Echo" removed from To do']);
  });

  it("does not take numbered cards for one another", () => {
    const groups = titles("** A\n** B\n*** Ship sprint 2", "** A\n*** Ship sprint 1\n** B");
    expect(groups.join("; ")).not.toContain(" moved ");
  });

  it("moves a sub-item between cards and along with its card", () => {
    const toOther = edit("*** Pick a name", "*** Pick a name\n**** Buy domain", edit("\n**** Buy domain", ""));
    expect(titles(toOther)).toEqual(['Sub-item "Buy domain" moved from card "Set up hosting" to card "Pick a name"']);
    const withCard = move("*** Set up hosting\n**** Buy domain", "*** Pick a name");
    expect(titles(withCard)).toEqual(['Card "Set up hosting" moved from Doing to Done']);
  });

  it("reports columns added or removed with their cards, and moved columns", () => {
    expect(titles(`${BASE}\n** Archive\n*** Old news`)).toEqual(['Column "Archive" added with 1 card']);
    expect(titles(BASE, `${BASE}\n** Archive\n*** Old news`)).toEqual(['Column "Archive" removed with 1 card']);
    const after = edit("\n** Review", "", edit("** To do", "** Review\n** To do"));
    expect(titles(after)).toEqual(['Column "Review" moved']);
  });

  it("orders left-side columns as they are drawn", () => {
    const before = "** To do\n*** A thing\n-- Ideas\n*** Some idea";
    expect(titles("** To do\n-- Ideas\n*** Some idea\n*** A thing", before)).toEqual([
      'Card "A thing" moved from To do to Ideas',
    ]);
    expect(titles(`${before}\n-- Someday`, before)).toEqual(['Column "Someday" added']);
  });

  it("describes the board title, also when a board has none", () => {
    const titled = (from: string, to: string) => review(wrap(BASE, from), wrap(BASE, to)).map((group) => group.title);
    expect(titled("* Website", "* New site")).toEqual(['Board title changed: "Website" → "New site"']);
    expect(titled("*", "* New site")).toEqual(['Board title "New site" added']);
    expect(titled("* Website", "*")).toEqual(['Board title "Website" removed']);
    // A leftover mark means nothing on a board.
    expect(titled("* Website <<kanban>>", "* Website")).toEqual(["Reorder or reformat board lines"]);
    expect(titled("* <<kanban>>", "*")).toEqual(["Reorder or reformat board lines"]);
  });

  it.each([
    ["with a title", "* Website <<kanban>>", "* Website"],
    ["without a title", "* <<kanban>>", "*"],
    ["from an unmarked WBS", "* Website", "* Website"],
  ])("reads a WBS turned into a board, %s, as one change", (_name, old, title) => {
    const groups = review(wbs(BASE, old), wrap(BASE, title));
    expect(groups.map((group) => group.title)).toEqual(["Converted to a Kanban board"]);
    expect(groups[0]).toMatchObject({ confidence: "confirmed" });
    expect(isSelectableGroup(groups[0]!)).toBe(true);
  });

  it("describes the way back, under either kind", () => {
    const before = wrap(BASE);
    const after = wbs(BASE, "* Website <<kanban>>");
    for (const kind of ["wbs", "kanban"] as const)
      expect(
        buildReviewGroups(before, after, kind).map((group) => group.title),
        kind,
      ).toEqual(["Converted to a WBS"]);
  });

  it("keeps the conversion and a move it encloses as one change, not every card", () => {
    const moved = move("*** Set up hosting\n**** Buy domain", "*** Pick a name");
    const groups = review(wbs(BASE, "* Website <<kanban>>"), wrap(moved));
    expect(groups.map((group) => group.title)).toEqual(["Converted to a Kanban board, with other changes"]);
    expect(groups[0]!.detail).toBe('Converted to a Kanban board; Card "Set up hosting" moved from Doing to Done.');
    expect(isSelectableGroup(groups[0]!)).toBe(true);
  });

  it("keeps the conversion as one change around another between the start and end lines", () => {
    const before = wbs(BASE, "* Website <<kanban>>");
    const after = wrap(BASE.replace("(max 3)", "(max 5)"));
    const groups = review(before, after);
    expect(groups.map((group) => [group.title, isSelectableGroup(group)])).toEqual([
      ["Converted to a Kanban board", true],
      ['Column "Doing": limit changed from 3 to 5', true],
    ]);
    expect(applyReviewGroups(before, groups, new Set([groups[0]!.id]))).toBe(wrap(BASE));
    expect(applyReviewGroups(before, groups, new Set([groups[1]!.id]))).toBe(
      wbs(BASE.replace("(max 3)", "(max 5)"), "* Website <<kanban>>"),
    );
  });

  it("names the conversion when another edit shares its lines", () => {
    const groups = review(wbs("** To do\n** Done", "* Old <<kanban>>"), wrap("** To do\n** Done", "* New"));
    expect(groups.map((group) => group.title)).toEqual(["Converted to a Kanban board, with other changes"]);
    expect(groups[0]!.detail).toContain('Board title changed: "Old" → "New"');
  });

  it("has nothing to say about equal boards, and calls layout edits by their name", () => {
    expect(review(wrap(BASE), wrap(BASE))).toEqual([]);
    expect(titles(edit("** Review", "' later\n** Review"))).toEqual(["Edit comments or blank lines"]);
    expect(titles(edit("** Review", "**   Review"))).toEqual(["Reorder or reformat board lines"]);
    expect(titles(edit("** Review", "<style>\n</style>\n** Review"))).toEqual(["Unclassified source change"]);
  });

  it("works with CRLF files", () => {
    const crlf = (body: string) => wrap(body).replace(/\n/g, "\r\n");
    const groups = review(crlf(BASE), crlf(move("*** Set up hosting\n**** Buy domain", "*** Pick a name")));
    expect(groups.map((group) => group.title)).toEqual(['Card "Set up hosting" moved from Doing to Done']);
  });

  it("applies each change on its own", () => {
    const after = edit("(max 3)", "(max 5)", edit("*** Pick a name", "*** Pick a name <<done>>"));
    const groups = review(wrap(BASE), wrap(after));
    expect(groups).toHaveLength(2);
    expect(applyReviewGroups(wrap(BASE), groups, new Set([groups[1]!.id]))).toBe(
      wrap(edit("*** Pick a name", "*** Pick a name <<done>>")),
    );
  });

  it.each([
    ["LF", "\n"],
    ["CRLF", "\r\n"],
  ])("makes a move with a change between its two places one change to tick (%s)", (_name, eol) => {
    const text = (body: string) => wrap(body).replace(/\n/g, eol);
    const moved = move("*** Write the start page", "*** Pick a name");
    const after = edit("(max 3)", "(max 5)", moved);
    const groups = review(text(BASE), text(after));
    expect(groups.map((group) => [group.title, group.confidence, isSelectableGroup(group)])).toEqual([
      ['Card "Write the start page" moved from To do to Done', "confirmed", true],
      ['Column "Doing": limit changed from 3 to 5', "confirmed", true],
    ]);
    expect(groups[0]!.more).toHaveLength(1);
    expect(applyReviewGroups(text(BASE), groups, new Set([groups[0]!.id]))).toBe(text(moved));
    expect(applyReviewGroups(text(BASE), groups, new Set([groups[1]!.id]))).toBe(text(edit("(max 3)", "(max 5)")));
  });

  it("keeps two crossing moves apart, each correct alone", () => {
    const first = move("*** Choose photos <<high>>", "** Review");
    const after = edit("** To do", "** To do\n*** Pick a name", edit("\n*** Pick a name", "", first));
    const groups = review(wrap(BASE), wrap(after));
    expect(groups.map((group) => [group.title, isSelectableGroup(group)])).toEqual([
      ['Card "Pick a name" moved from Done to To do', true],
      ['Card "Choose photos" moved from To do to Review', true],
    ]);
    expect(applyReviewGroups(wrap(BASE), groups, new Set([groups[1]!.id]))).toBe(wrap(first));
    expect(applyReviewGroups(wrap(BASE), groups, new Set([groups[0]!.id]))).toBe(
      wrap(edit("** To do", "** To do\n*** Pick a name", edit("\n*** Pick a name", ""))),
    );
  });

  it("ties a move into a new column to that column", () => {
    const after = `${move("*** Write the start page", "*** Pick a name").replace("*** Pick a name\n*** Write", "*** Pick a name\n** Later\n*** Write")}`;
    const groups = review(wrap(BASE), wrap(after));
    expect(groups).toHaveLength(1);
    expect(isSelectableGroup(groups[0]!)).toBe(true);
    expect(groups[0]!.detail).toContain('Column "Later" added with 1 card');
  });

  it("leaves a rename of the target column apart from the move into it", () => {
    const moved = move("*** Write the start page", "*** Pick a name");
    const groups = review(wrap(BASE), wrap(edit("** Done", "** Finished", moved)));
    expect(groups.map(isSelectableGroup)).toEqual([true, true]);
    const move1 = groups.find((group) => group.title.startsWith("Card"))!;
    expect(applyReviewGroups(wrap(BASE), groups, new Set([move1.id]))).toBe(wrap(moved));
  });

  it("moves a card of several lines and a left-side column's card around another change", () => {
    const before = "** To do\n***:Long\ntext; <<high>>\n**** Sub\n** Doing\n*** Stay\n-- Ideas\n--- Idea";
    const after = "** To do\n** Doing\n*** Stay <<done>>\n-- Ideas\n---:Long\ntext; <<high>>\n---- Sub\n--- Idea";
    const groups = review(wrap(before), wrap(after));
    expect(groups.map((group) => [group.title, isSelectableGroup(group)])).toEqual([
      ['Card "Long" moved from To do to Ideas', true],
      ['Card "Stay" marked as done', true],
    ]);
    expect(applyReviewGroups(wrap(before), groups, new Set([groups[0]!.id]))).toBe(
      wrap(after.replace(" <<done>>", "")),
    );
  });

  it("offers no part of a move to tick when the whole cannot be described", () => {
    const moved = move("*** Write the start page", "*** Pick a name");
    const after = edit("(max 3)", "(max 5)", `${moved}\n<style>\n</style>`);
    const groups = review(wrap(BASE), wrap(after));
    expect(groups.map((group) => [group.more, isSelectableGroup(group)])).toEqual([
      [undefined, false],
      [undefined, true],
      [undefined, false],
    ]);
  });

  it("leaves sources it cannot read as boards to the tree review", () => {
    const before = wrap("!include cards.iuml\n** To do");
    expect(review(before, before.replace("To do", "Doing"))[0]!.title).not.toContain("Column");
  });

  it("writes the same words to Markdown", () => {
    const before = wrap(BASE);
    const after = wrap(move("*** Set up hosting\n**** Buy domain", "*** Pick a name"));
    const markdown = createReviewMarkdown("board.puml", before, after, buildReviewGroups(before, after, "kanban"));
    expect(markdown).toContain('**Card "Set up hosting" moved from Doing to Done**');
  });

  it("leaves the WBS review of the same edit as it was", () => {
    const groups = buildReviewGroups(wrap(BASE), wrap(edit("*** Pick a name", "*** Pick the name")), "wbs");
    expect(groups[0]!.title).toBe('Possible rename: "Pick a name" → "Pick the name"');
  });

  it("stays quick on a board of 400 cards", () => {
    const columns = [0, 1, 2, 3].map((column) => [
      `** Column ${column}`,
      ...Array.from({ length: 100 }, (_, card) => `*** Task ${column}-${card} for the website`),
    ]);
    const before = wrap(columns.flat().join("\n"));
    expect(parseKanban(before).columns.flatMap((column) => column.cards)).toHaveLength(400);
    const variants = {
      "one move": before
        .replace("*** Task 0-5 for the website\n", "")
        .replace("** Column 2\n", "** Column 2\n*** Task 0-5 for the website\n"),
      "all edited": before.replaceAll("for the website", "on the site"),
      "all reversed": wrap(
        columns
          .map(([head, ...cards]) => [head, ...cards.reverse()])
          .flat()
          .join("\n"),
      ),
    };
    for (const [name, after] of Object.entries(variants)) {
      const start = Date.now();
      review(before, after);
      const took = Date.now() - start;
      expect(took, name).toBeLessThan(10_000);
    }
  });
});
