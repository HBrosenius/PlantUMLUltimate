import { describe, expect, it } from "vitest";
import { buildReviewGroups, detectDiagramKind, isMarkedWbs } from "@plantuml-studio/review-core";
import { boardAsWbs, withBoardLook } from "./board-copy";
import { boardFromMarkedWbs, boardLookAt } from "./board-look";
import { sourceForPlantUmlRenderer } from "./plantuml-source";

const BOARD = "@startkanban\n* B\n** To do\n@endkanban";
const BOARDS: Array<[string, string]> = [
  ["a plain board", BOARD],
  ["CRLF", BOARD.replace(/\n/g, "\r\n")],
  ["no title", "@startkanban\n*\n** To do\n@endkanban"],
  ["no title, CRLF", "@startkanban\r\n*\r\n** To do\r\n@endkanban"],
  ["a coloured title", "@startkanban\n*[#pink] B\n@endkanban"],
  ["a title of two lines", "@startkanban\n*:B\nsecond;\n** To do\n@endkanban"],
  ["their own style", "@startkanban\n<style>\nwbsDiagram { .high { BackGroundColor red } }\n</style>\n* B\n@endkanban"],
  ["text before the start line", "' note\n@startkanban\n* B\n@endkanban"],
];

describe("withBoardLook", () => {
  it.each(BOARDS)("writes an @startwbs text that draws as the board does: %s", (_name, source) => {
    const copied = withBoardLook(source);
    expect(copied).not.toContain("kanban>\n@");
    expect(copied).not.toMatch(/@(?:start|end)kanban/);
    expect(copied).toContain("<<kanban>>");
    // The one difference from what the renderer draws is the mark on a title line.
    const unmarked = (text: string) => text.replace(/\r/g, "").replace(/ <<kanban>>/g, "");
    expect(unmarked(copied)).toBe(unmarked(sourceForPlantUmlRenderer(source)));
    expect(detectDiagramKind(copied)).toBe("wbs");
    expect(isMarkedWbs(copied)).toBe(true);
    expect(withBoardLook(copied)).toBe(copied);
    expect(sourceForPlantUmlRenderer(copied)).toBe(copied.replace(/\r\n/g, "\n"));
    if (source.includes("\r")) expect(copied.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  });

  it.each(BOARDS)("can be turned back into the same board: %s", (_name, source) => {
    expect(boardFromMarkedWbs(withBoardLook(source))).toBe(source);
    expect(boardFromMarkedWbs(boardAsWbs(source))).toBe(source);
  });

  it("goes after a theme or an include above the first node", () => {
    for (const head of ["!theme hacker", "!include look"])
      expect(boardLookAt(["@startwbs", head, "* B <<kanban>>", "@endwbs"])).toBe(2);
    expect(boardLookAt(["no diagram"])).toBeUndefined();
  });

  it("leaves other sources alone when asked for a plain WBS", () => {
    for (const source of ["@startwbs\n* A\n@endwbs", "@startuml\n@enduml"]) expect(boardAsWbs(source)).toBe(source);
  });
});

describe("boardFromMarkedWbs", () => {
  it("rewrites the start and end lines and removes only the title's mark", () => {
    const source = "' c\n  @startwbs\n!theme plain\n* B <<kanban>>\n** A\n*** Explain <<kanban>>\n  @endwbs\n";
    expect(boardFromMarkedWbs(source)).toBe(
      "' c\n  @startkanban\n!theme plain\n* B\n** A\n*** Explain <<kanban>>\n  @endkanban\n",
    );
  });

  it("writes a board with no title as a plain marker", () => {
    expect(boardFromMarkedWbs("@startwbs\n* <<kanban>>\n@endwbs")).toBe("@startkanban\n*\n@endkanban");
  });

  it("keeps a style that is not an exact copy of the board look", () => {
    const own = "@startwbs\n<style>\nwbsDiagram {\n}\n</style>\n* B <<kanban>>\n@endwbs";
    expect(boardFromMarkedWbs(own)).toContain("<style>\nwbsDiagram {\n}\n</style>");
  });
});

describe("change review of a conversion", () => {
  // The review knows the look by its content, so this fails if the two drift apart.
  it("counts the written look as part of the conversion", () => {
    const board = "@startkanban\n* Board\n** To do\n*** Write\n@endkanban\n";
    expect(buildReviewGroups(withBoardLook(board), board, "kanban").map((group) => group.title)).toEqual([
      "Converted to a Kanban board",
    ]);
  });
});
