// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { applyReviewGroups, isSelectableGroup } from "@plantuml-studio/review-core";
import { parseKanban } from "@plantuml-studio/diagram-kanban";
import { kanbanAnalysis } from "../kanban/kind-analysis";
import type { AiRangeContext } from "../../ai-ranges";
import { wbsQuickFixes } from "../../wbs-language";
import { linkWarningsByGroup } from "./added-links";
import { BOARD_FORM } from "./board-form";
import { checkPastedReply } from "./copy-prompt";
import { scoreResponse } from "./eval-scoring";
import { selectionFromOffsets, systemPromptFor } from "./prompt";
import { checkProposal, groupsOutsideSelection, reviewProposal } from "./proposal-checks";

/** A board in today's form; the only place in this file that writes its first and last lines. */
const board = (...lines: string[]) => [BOARD_FORM.start, "* Release", ...lines, BOARD_FORM.end].join("\n");
const BOARD = board(
  "** To do", // line 3
  "*** Write notes", // 4
  "**** Outline", // 5
  "*** Choose photos <<high>>", // 6
  "** Doing (max 2)", // 7
  "***:Build the page", // 8
  "Kim; <<blocked>>", // 9
  "*** Set up hosting", // 10
  "-- Done", // 11
  "--- Pick a name", // 12
);
/** The same lines as a plain WBS, and as a board written the old way. */
const AS_WBS = BOARD.replace(BOARD_FORM.start, "@startwbs").replace(BOARD_FORM.end, "@endwbs");
const OLD_FORM = AS_WBS.replace("* Release", "* Release <<kanban>>");
const MOVED = BOARD.replace("*** Set up hosting\n", "").replace(
  "--- Pick a name",
  "--- Pick a name\n--- Set up hosting",
);

const check = (proposal: string, selection?: { startLine: number; endLine: number }) =>
  checkProposal({ kind: "kanban", original: BOARD, current: BOARD, proposal, selection });

/** The selected lines for a node of the board, as "Ask AI to change this…" computes them. */
function linesOf(label: string) {
  const document = parseKanban(BOARD).tree;
  const node = document.nodes.find((item) => item.label.startsWith(label))!;
  const slot = kanbanAnalysis.aiRange;
  if (slot === "none") throw new Error("Boards have an AI range");
  const range = slot.selected({ wbs: { document, selectedNodeId: node.id } } as unknown as AiRangeContext)!;
  return selectionFromOffsets(BOARD, range.from, range.to);
}

describe("Kanban AI ranges", () => {
  it("covers a card with its sub-items or lines, a column with its cards, and the board", () => {
    expect(linesOf("Write notes")).toEqual({ startLine: 4, endLine: 5 });
    expect(linesOf("Build the page")).toEqual({ startLine: 8, endLine: 9 });
    expect(linesOf("To do")).toEqual({ startLine: 3, endLine: 6 });
    expect(linesOf("Doing")).toEqual({ startLine: 7, endLine: 10 });
    expect(linesOf("Done")).toEqual({ startLine: 11, endLine: 12 });
    expect(linesOf("Release")).toEqual({ startLine: 2, endLine: 12 });
  });
});

describe("Kanban proposals", () => {
  it("accepts a move between columns, also onto a -- column, and reviews it in board words", () => {
    const result = check(MOVED);
    expect(result).toMatchObject({ ok: true, source: MOVED });
    expect(result).not.toHaveProperty("notices");
    const { groups } = reviewProposal("kanban", BOARD, MOVED, undefined);
    expect(groups.map((group) => group.title)).toEqual(['Card "Set up hosting" moved from Doing to Done']);
    expect(groups.every(isSelectableGroup)).toBe(true);
    expect(applyReviewGroups(BOARD, groups, new Set(groups.map((group) => group.id)))).toBe(MOVED);
  });

  it("counts a move of the selected card as inside the selection", () => {
    const selection = linesOf("Set up hosting");
    expect(check(MOVED, selection)).not.toHaveProperty("rewrite");
    expect(reviewProposal("kanban", BOARD, MOVED, selection).outsideGroupIds.size).toBe(0);
  });

  it("flags a change outside the selected card or column, also next to a move of the selected card", () => {
    const also = MOVED.replace("*** Choose photos <<high>>", "*** Choose pictures <<high>>");
    const card = reviewProposal("kanban", BOARD, also, linesOf("Set up hosting"));
    expect(card.outsideGroupIds.size).toBeGreaterThan(0);
    // The same move is outside when another card is selected.
    const other = reviewProposal("kanban", BOARD, MOVED, linesOf("Write notes"));
    expect(other.outsideGroupIds.size).toBe(1);
    expect(other.initiallySelected.size).toBe(0);
  });

  it("flags a card moved into the selected column from outside it", () => {
    const review = reviewProposal("kanban", BOARD, MOVED, linesOf("Done"));
    expect(review.outsideGroupIds.size).toBe(1);
  });

  /** A move with a change between its two places: one change of two regions. */
  const APART = MOVED.replace("*** Choose photos", "*** Plan the launch\n*** Choose photos");

  it("offers a move and a change between its two places each on its own", () => {
    const after = APART.replace("--- Set up hosting", "--- Set up hosting <<done>>");
    const { groups, initiallySelected } = reviewProposal("kanban", BOARD, after, undefined);
    expect(groups.map((group) => [group.title, isSelectableGroup(group), group.more?.length ?? 0])).toEqual([
      ['Card "Plan the launch" added to To do', true, 0],
      ['Card "Set up hosting" moved from Doing to Done and marked as done', true, 1],
    ]);
    expect(initiallySelected.size).toBe(2);
  });

  it("looks at every region of a change for added links and for the selection", () => {
    const linked = APART.replace("--- Set up hosting", "--- Set up hosting\n---- [[https://example.com/x go]]");
    const review = reviewProposal("kanban", BOARD, linked, linesOf("Set up hosting"));
    const move = review.groups.find((group) => group.more)!;
    // The selected line holds the first region of the move, but not the second.
    const [first] = groupsOutsideSelection([move], { startLine: move.startLeft + 1, endLine: move.startLeft + 1 });
    expect(first).toBe(move.id);
    expect([...linkWarningsByGroup(BOARD, review.groups, linked).keys()]).toEqual([move.id]);
    const only = reviewProposal("kanban", BOARD, APART, linesOf("Set up hosting"));
    expect(only.groups.map((group) => only.outsideGroupIds.has(group.id))).toEqual([true, false]);
  });

  it("refuses an answer that is no longer a readable board", () => {
    const refuses = (proposal: string, message: RegExp) => {
      const result = check(proposal);
      expect(result).toMatchObject({ ok: false, reason: "invalid" });
      expect(result.ok ? "" : result.message).toMatch(message);
    };
    refuses(AS_WBS, /does not start with @startkanban, so it is no longer a board/);
    refuses(OLD_FORM, /does not start with @startkanban/);
    // A board without a title says so too, not that its plain `*` line has no text.
    refuses(AS_WBS.replace("* Release", "*"), /does not start with @startkanban/);
    refuses(BOARD.replace(BOARD_FORM.end, `* Second\n${BOARD_FORM.end}`), /more than one root/);
    refuses(BOARD.replace("**** Outline", "***** Outline"), /level/);
    refuses(BOARD.replace("Kim; <<blocked>>", "Kim <<blocked>>"), /never closed/);
    refuses(board(), /no columns left/);
    refuses(BOARD.replace("** To do", "!include https://example.com/x.puml\n** To do"), /!include/);
    refuses(BOARD.replace("** To do", "!$x = 1\n** To do"), /starts with ! or @/);
    refuses(BOARD.replace("** To do", "!define A B\n** To do"), /starts with ! or @/);
    refuses(BOARD.replace("** To do", "!theme x from https://example.com\n** To do"), /starts with ! or @/);
    refuses(`${BOARD}\n@startuml\na->b\n@enduml`, /starts with ! or @/);
    refuses(BOARD.replace("** To do", "!if (1)\n** To do\n!endif"), /!if/);
  });

  it("takes a <<kanban>> mark as the meaningless text it is on a board", () => {
    const marked = BOARD.replace("* Release", "* Release <<kanban>>");
    expect(check(marked)).toMatchObject({ ok: true, source: marked });
    expect(parseKanban(marked).title).toBe("Release");
  });

  it("accepts a board without a title", () => {
    const untitled = BOARD.replace("* Release", "*");
    expect(
      checkProposal({
        kind: "kanban",
        original: untitled,
        current: untitled,
        proposal: untitled.replace("Set up hosting", "Set up the host"),
      }),
    ).toMatchObject({ ok: true });
  });

  it("refuses a WBS that comes back as a board", () => {
    const paste = checkPastedReply({
      request: { kind: "wbs", source: AS_WBS, instruction: "Change it" },
      reply: JSON.stringify({ revisedSource: BOARD, summary: "Changed.", questions: [] }),
      getCurrentSource: () => AS_WBS,
    });
    expect(paste).toMatchObject({ type: "failed", message: expect.stringContaining("into a Kanban board") });
    expect(checkProposal({ kind: "wbs", original: AS_WBS, current: AS_WBS, proposal: BOARD })).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    // A WBS that a Gantt is linked to may say `@startkanban` already.
    const linked = BOARD.replace("Set up hosting", "Set up the host");
    expect(checkProposal({ kind: "wbs", original: BOARD, current: BOARD, proposal: linked })).toMatchObject({
      ok: true,
    });
  });

  it("allows a plain theme line", () => {
    expect(check(BOARD.replace("* Release", "!theme plain\n* Release"))).toMatchObject({ ok: true });
  });

  it("says which cards, columns and sub-items the proposal takes off the board", () => {
    const result = check(BOARD.replace("*** Choose photos <<high>>\n", "").replace("**** Outline\n", ""));
    expect(result.ok && result.notices).toEqual([
      'Removes or replaces 1 card: "Choose photos". Check that you asked for this.',
      'Removes or replaces 1 sub-item: "Outline". Check that you asked for this.',
    ]);
    const column = check(BOARD.replace("-- Done\n--- Pick a name\n", ""));
    expect(column.ok && column.notices?.[0]).toMatch(/1 column: "Done"/);
  });

  it("does not call a moved, edited or relabelled card lost", () => {
    const result = check(MOVED.replace("*** Write notes", "*** Write the notes <<done>>"));
    expect(result).not.toHaveProperty("notices");
  });

  it("warns when a column goes over its limit", () => {
    const result = check(BOARD.replace("*** Set up hosting", "*** Set up hosting\n*** Add tests"));
    expect(result.ok && result.warnings).toEqual(["Doing has 3 cards, but the limit is 2"]);
  });

  it("keeps the move joined when another change lies between its ends", () => {
    const after = MOVED.replace("***:Build the page", "***:Build the site")
      .replace("*** Choose photos <<high>>\n", "")
      .replace("--- Pick a name", "--- Pick a name\n--- Choose photos <<high>>");
    const review = reviewProposal("kanban", BOARD, after, undefined);
    expect(applyReviewGroups(BOARD, review.groups, new Set(review.groups.map((group) => group.id)))).toBe(after);
    expect(review.groups.map((group) => group.title).join()).not.toContain("(part");
    expect(review.groups.every(isSelectableGroup)).toBe(true);
  });

  it("flags an added link", () => {
    const linked = BOARD.replace("*** Write notes", "*** Write notes [[https://example.com/x here]]");
    const { groups } = reviewProposal("kanban", BOARD, linked, undefined);
    expect(linkWarningsByGroup(BOARD, groups, linked).get(groups[0]!.id)).toContain("example.com");
  });

  it("checks a pasted reply the same way", () => {
    const paste = (revisedSource: string) =>
      checkPastedReply({
        request: { kind: "kanban", source: BOARD, instruction: "Move it" },
        reply: JSON.stringify({ revisedSource, summary: "Moved.", questions: [] }),
        getCurrentSource: () => BOARD,
      });
    expect(paste(MOVED)).toMatchObject({ type: "proposal", source: MOVED });
    for (const reply of [AS_WBS, OLD_FORM])
      expect(paste(reply)).toMatchObject({
        type: "failed",
        message: expect.stringContaining("no longer a board"),
      });
    expect(paste(BOARD.replace("*** Set up hosting\n", ""))).toMatchObject({
      type: "proposal",
      notices: [expect.stringContaining('"Set up hosting"')],
    });
  });

  it("scores eval tasks that name cards", () => {
    const score = scoreResponse(
      {
        id: "k",
        title: "Add a card",
        kind: "kanban",
        source: BOARD,
        selection: { startLine: 1, endLine: 13 },
        instruction: "Add it",
        expect: { nodes: ["Add tests"] },
      },
      { revisedSource: BOARD.replace("-- Done", "*** Add tests\n-- Done"), summary: "", questions: [] },
      { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
      "claude-sonnet-4-5",
    );
    expect(score.valid).toBe(true);
  });
});

describe("Kanban prompt", () => {
  it("is the board rules after the shared rules", () => {
    expect(systemPromptFor("kanban")).toMatchSnapshot("edit");
    expect(systemPromptFor("kanban", "create")).toContain("Kanban board rules");
    expect(systemPromptFor("wbs")).not.toContain("Kanban");
  });
});

describe("a card that is never closed", () => {
  const open = BOARD.replace("Kim; <<blocked>>", "Kim <<blocked>>");

  it("has a quick fix that closes it before its label and the next card", () => {
    const [fix] = wbsQuickFixes(open, "kanban");
    expect(open.slice(0, fix!.from) + fix!.replacement + open.slice(fix!.to)).toBe(
      BOARD.replace("Kim; <<blocked>>", "Kim; <<blocked>>"),
    );
  });
});
