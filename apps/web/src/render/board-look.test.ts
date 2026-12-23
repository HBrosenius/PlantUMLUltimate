import { describe, expect, it } from "vitest";
import { isKanbanSource } from "@plantuml-studio/review-core";
import { boardLookAt, withBoardLook } from "./board-look";
import { sourceForPlantUmlRenderer } from "./plantuml-source";

const BOARD = "@startwbs\n* B <<kanban>>\n** To do\n@endwbs";

describe("withBoardLook", () => {
  it.each([
    ["a plain board", BOARD],
    ["CRLF", BOARD.replace(/\n/g, "\r\n")],
    [
      "their own style",
      "@startwbs\n<style>\nwbsDiagram { .high { BackGroundColor red } }\n</style>\n* B <<kanban>>\n@endwbs",
    ],
    ["text before @startwbs", "' note\n@startwbs\n* B <<kanban>>\n@endwbs"],
  ])("writes what the renderer draws, once, and stays a board: %s", (_name, source) => {
    const copied = withBoardLook(source);
    expect(copied.replace(/\r/g, "")).toBe(sourceForPlantUmlRenderer(source).replace(/\r/g, ""));
    expect(isKanbanSource(copied)).toBe(true);
    expect(withBoardLook(copied)).toBe(copied);
    expect(sourceForPlantUmlRenderer(copied)).toBe(copied.replace(/\r\n/g, "\n"));
    if (source.includes("\r")) expect(copied.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  });

  it("goes after a theme or an include above the first node", () => {
    for (const head of ["!theme hacker", "!include look"])
      expect(boardLookAt(["@startwbs", head, "* B <<kanban>>", "@endwbs"])).toBe(2);
    expect(boardLookAt(["no diagram"])).toBeUndefined();
  });
});
