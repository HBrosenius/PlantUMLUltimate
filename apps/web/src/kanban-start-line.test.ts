// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  addCard,
  addColumn,
  deleteColumn,
  moveCard,
  parseKanban,
  setBoardTitle,
} from "@plantuml-studio/diagram-kanban";
import { parseWbs } from "@plantuml-studio/diagram-wbs";
import { diagnosticsForDiagram, quickFixesForDiagram } from "./diagram-diagnostics";
import { PERSONAL_STARTERS_KEY, loadPersonalStarters } from "./personal-starters";
import { withBoardLook } from "./render/board-copy";
import { normalizeSession } from "./workspace-storage";

const BOARD = "@startkanban\n* Plan\n** To do\n*** A\n** Done\n@endkanban";
const OLD = "@startwbs\n* Plan <<kanban>>\n** To do\n*** A\n** Done\n@endwbs";

const apply = (source: string, fix: { from: number; to: number; replacement: string }) =>
  source.slice(0, fix.from) + fix.replacement + source.slice(fix.to);

describe("a board written as @startwbs with a mark", () => {
  it("is a WBS with an information note and a fix that turns it into a board", () => {
    const notes = diagnosticsForDiagram("wbs", OLD).filter((item) => item.message.includes("@startkanban"));
    expect(notes).toHaveLength(1);
    expect(notes[0]!.severity).toBe("info");
    const fix = quickFixesForDiagram("wbs", OLD).find((item) => item.message === "Turn into a Kanban board")!;
    expect(apply(OLD, fix)).toBe(BOARD);
    // The note and the fix meet, so the problem list offers the fix beside the note.
    expect(fix.from <= notes[0]!.to && fix.to >= notes[0]!.from).toBe(true);
  });

  it("removes the copied board look with the mark, and keeps CRLF", () => {
    for (const source of [BOARD, BOARD.replace(/\n/g, "\r\n")]) {
      const copied = withBoardLook(source);
      const fix = quickFixesForDiagram("wbs", copied).find((item) => item.message === "Turn into a Kanban board")!;
      expect(apply(copied, fix)).toBe(source);
    }
  });

  it("offers nothing on an ordinary WBS", () => {
    const wbs = "@startwbs\n* Plan\n** Explain <<kanban>>\n@endwbs";
    expect(diagnosticsForDiagram("wbs", wbs)).toEqual([]);
    expect(quickFixesForDiagram("wbs", wbs)).toEqual([]);
  });

  it("opens from a stored session as a WBS with its source unchanged", () => {
    const stored = { version: 8, documents: [{ id: "a", source: OLD, diagramKind: "kanban" }] };
    const session = normalizeSession(stored);
    expect(session.documents[0]).toMatchObject({ diagramKind: "wbs", source: OLD });
    expect(normalizeSession({ diagramKind: "kanban", source: OLD }).documents[0]).toMatchObject({
      diagramKind: "wbs",
      source: OLD,
    });
  });

  it("does not stop the personal starter library from loading", () => {
    const starter = { title: "Old board", description: "", kind: "kanban", source: OLD };
    localStorage.setItem(
      PERSONAL_STARTERS_KEY,
      JSON.stringify({ format: "plantuml-ultimate-starters", version: 1, starters: [starter] }),
    );
    expect(loadPersonalStarters()).toMatchObject([{ kind: "wbs", source: OLD }]);
    localStorage.clear();
  });
});

describe("an @startkanban board", () => {
  it("has no problems, with or without a title", () => {
    for (const source of [BOARD, BOARD.replace("* Plan", "*")]) {
      expect(diagnosticsForDiagram("kanban", source)).toEqual([]);
      expect(parseKanban(source).diagnostics).toEqual([]);
    }
  });

  it("can be edited without a title, and gets and clears one", () => {
    const untitled = BOARD.replace("* Plan", "*");
    const board = parseKanban(untitled);
    expect(board.title).toBe("");
    const [todo, done] = board.columns;
    for (const edit of [
      addColumn(untitled, "Review"),
      addCard(untitled, todo!.id, { text: "B" }),
      moveCard(untitled, todo!.cards[0]!.id, done!.id),
      deleteColumn(untitled, done!.id),
    ]) {
      expect(edit.error).toBeUndefined();
      expect(edit.source).toContain("\n*\n");
    }
    const titled = setBoardTitle(untitled, "Plan");
    expect(titled.source).toBe(BOARD);
    expect(setBoardTitle(titled.source, "").source).toBe(untitled);
    const crlf = untitled.replace(/\n/g, "\r\n");
    expect(setBoardTitle(setBoardTitle(crlf, "Plan").source, "").source).toBe(crlf);
  });

  it.each([
    ["@startwbs", "@endkanban", "@endwbs", "wbs"],
    ["@startkanban", "@endwbs", "@endkanban", "kanban"],
  ] as const)("reports %s closed by %s, and fixes the end line", (start, wrong, right, kind) => {
    const source = `${start}\n* Plan\n** To do\n${wrong}`;
    const errors = (kind === "kanban" ? parseKanban(source) : parseWbs(source)).diagnostics;
    expect(errors).toMatchObject([
      { code: "missing-end", message: `${wrong} does not close ${start}. Write ${right}` },
    ]);
    const fixes = quickFixesForDiagram(kind, source);
    expect(fixes).toHaveLength(1);
    expect(apply(source, fixes[0]!)).toBe(`${start}\n* Plan\n** To do\n${right}`);
  });

  it("names the kanban lines in its problems and fixes", () => {
    for (const source of ["* Plan\n** To do\n@endkanban", "@startkanban\n* Plan\n** To do", "* Plan\n** To do"]) {
      const text = [
        ...diagnosticsForDiagram("kanban", source).map((item) => item.message),
        ...quickFixesForDiagram("kanban", source).map((fix) => `${fix.message} ${fix.replacement}`),
      ].join("\n");
      expect(text).toMatch(/kanban/);
      expect(text).not.toMatch(/wbs|WBS/);
    }
  });
});
