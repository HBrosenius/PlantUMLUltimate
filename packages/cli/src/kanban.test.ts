import { describe, expect, it } from "vitest";
import { checkSource } from "./checks";
import { KIND_LABEL, REVIEWED_KINDS } from "./model";
import { compare } from "./review";

const BOARD = "@startkanban\n* Board\n** Doing (max 1)\n*** A\n** Done\n@endkanban\n";

describe("Kanban boards in the CLI", () => {
  it("has a label and is reviewed", () => {
    expect(KIND_LABEL.kanban).toBe("Kanban");
    expect(REVIEWED_KINDS.has("kanban")).toBe(true);
  });

  it("check reports a column over its limit as a warning on its line", () => {
    expect(checkSource("board.puml", BOARD)).toMatchObject({
      diagram: { kind: "kanban", syntax: "checked" },
      findings: [],
    });
    expect(checkSource("board.puml", BOARD.replace("*** A", "*** A\n*** B")).findings).toEqual([
      {
        file: "board.puml",
        line: 3,
        column: 1,
        severity: "warning",
        code: "kanban-limit",
        message: "Doing has 2 cards, but the limit is 1",
      },
    ]);
  });

  it("review describes board changes in board words", () => {
    const after = BOARD.replace("*** A\n** Done", "** Done\n*** A <<done>>");
    expect(compare(BOARD, after, "kanban", "kanban")).toMatchObject({
      status: "reviewed",
      groups: [{ title: 'Card "A" moved from Doing to Done and marked as done', confidence: "confirmed" }],
    });
  });

  it("review still compares a diagram when a WBS becomes a board or back", () => {
    const tree = BOARD.replace("@startkanban", "@startwbs").replace("@endkanban", "@endwbs");
    expect(compare(tree, BOARD, "wbs", "kanban")).toMatchObject({ status: "reviewed" });
    expect(compare(BOARD, tree, "kanban", "wbs")).toMatchObject({ status: "reviewed" });
  });
});
