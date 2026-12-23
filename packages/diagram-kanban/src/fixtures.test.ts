/// <reference types="node" />
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { boardData } from "./board-data";
import { parseKanban } from "./parser";

const folder = new URL("../fixtures/", import.meta.url);
const names = readdirSync(folder)
  .filter((name) => name.endsWith(".puml"))
  .map((name) => name.slice(0, -5));

describe("example boards", () => {
  it("has about a dozen", () => expect(names.length).toBeGreaterThanOrEqual(12));

  it.each(names)("%s reads as its JSON file says", (name) => {
    const board = parseKanban(readFileSync(new URL(`${name}.puml`, folder), "utf8"));
    const json = new URL(`${name}.json`, folder);
    if (process.env.UPDATE_BOARD_JSON) writeFileSync(json, `${JSON.stringify(boardData(board), null, 2)}\n`);
    expect(boardData(board)).toEqual(JSON.parse(readFileSync(json, "utf8")));
    expect(board.diagnostics.filter((item) => item.severity === "error")).toEqual([]);
  });
});
