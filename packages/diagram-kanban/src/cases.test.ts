/// <reference types="node" />
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseWbs } from "@plantuml-studio/diagram-wbs";
import { detectDiagramKind } from "@plantuml-studio/review-core";
import { describe, expect, it } from "vitest";
import { boardData } from "./board-data";
import { parseKanban } from "./parser";

const folder = new URL("../fixtures/cases/", import.meta.url);
const names = readdirSync(folder)
  .filter((name) => name.endsWith(".puml"))
  .map((name) => name.slice(0, -5));

/** What a case file says about its source; see `fixtures/README.md`. */
function read(source: string) {
  const kind = detectDiagramKind(source);
  const board = kind === "kanban" ? parseKanban(source) : undefined;
  const problems = (board ?? parseWbs(source)).diagnostics.map(({ severity, code }) => ({ severity, code }));
  return { kind, problems, ...(board ? { board: boardData(board) } : {}) };
}

describe("rule cases", () => {
  it("are there", () => expect(names.length).toBeGreaterThanOrEqual(16));

  it.each(names)("%s reads as its JSON file says", (name) => {
    const found = read(readFileSync(new URL(`${name}.puml`, folder), "utf8"));
    const json = new URL(`${name}.json`, folder);
    if (process.env.UPDATE_BOARD_JSON) writeFileSync(json, `${JSON.stringify(found, null, 2)}\n`);
    expect(found).toEqual(JSON.parse(readFileSync(json, "utf8")));
  });
});
