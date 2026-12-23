import { parseWbs } from "@plantuml-studio/diagram-wbs";
import { describe, expect, it } from "vitest";
import {
  comparableKind,
  detectDiagramKind,
  followBoardMark,
  isKanbanSource,
  redetectDiagramKind,
} from "./diagram-kind";

const wrap = (body: string) => `@startwbs\n${body}\n@endwbs`;

const BOARDS: Record<string, string> = {
  plain: wrap("* Board <<kanban>>\n** To do"),
  crlf: wrap("* Board <<kanban>>\n** To do").replace(/\n/g, "\r\n"),
  comments: wrap("' * Not this\n/'\n* Nor this\n'/\n\n* Board <<kanban>>"),
  "title line": wrap("title Plan\n* Board <<kanban>>"),
  "title block": wrap("title\n* bullet in the title\nend title\n* Board <<kanban>>"),
  style: wrap("<style>\n* { FontColor red }\n</style>\n* Board <<kanban>>"),
  "one-line style": wrap("<style>wbsDiagram { Shadowing 0 }</style>\n* Board <<kanban>>"),
  theme: wrap("!theme cerulean\n* Board <<kanban>>"),
  procedure: wrap("!procedure $x()\n* inside\n!endprocedure\n* Board <<kanban>>"),
  "skinparam block": wrap("skinparam {\n* shadowing false\n}\n* Board <<kanban>>"),
  "plus root": wrap("+ Board <<kanban>>"),
  "minus root": wrap("- Board <<kanban>>"),
  "coloured root": wrap("*[#pink] Board <<kanban>>"),
  "boxless root": wrap("*_ Board <<kanban>>"),
  "alias root": wrap("*(b) Board <<kanban>>"),
  "multi-line root": wrap("*:Board\nsecond line; <<kanban>>\n** To do"),
  "coloured multi-line root": wrap("*[#pink]:Board\nsecond line; <<kanban>>"),
  "spaces and case": wrap("* Board << Kanban >>"),
  // The engine reads the mark on an empty title as a stereotype, so this is a board.
  "mark without a title": wrap("* <<kanban>>\n** To do"),
};

const NOT_BOARDS: Record<string, string> = {
  unmarked: wrap("* Board\n** To do"),
  "later node": wrap("* Board\n** To do <<kanban>>"),
  "second root": wrap("* Board\n* Other <<kanban>>"),
  "first node is a column": wrap("** To do <<kanban>>"),
  "card text": wrap("* Board\n** C\n*** Explain <<kanban>> boards"),
  "mark not last": wrap("* The <<kanban>> board"),
  // A syntax error in the engine: the mark needs a space before it.
  "mark stuck to the marker": wrap("*<<kanban>>"),
  "line comment": wrap("' * Board <<kanban>>\n* Board"),
  "block comment": wrap("/'\n* Board <<kanban>>\n'/\n* Board"),
  "inside style": wrap("<style>\n* Board <<kanban>>\n</style>\n* Board"),
  "multi-line root with the mark inside": wrap("*:Board <<kanban>>\nsecond line;\n** To do"),
  "unclosed multi-line root": wrap("*:Board\nsecond line"),
  "other stereotype": wrap("* Board <<kanbanish>>"),
  "no nodes": wrap("title <<kanban>>"),
};

describe("Kanban recognition", () => {
  it.each(Object.entries(BOARDS))("is a board: %s", (_name, source) => {
    expect(isKanbanSource(source)).toBe(true);
    expect(detectDiagramKind(source)).toBe("kanban");
  });

  it.each(Object.entries(NOT_BOARDS))("is not a board: %s", (_name, source) => {
    expect(isKanbanSource(source)).toBe(false);
    expect(detectDiagramKind(source)).toBe("wbs");
  });

  it("applies only to @startwbs", () => {
    expect(detectDiagramKind("@startmindmap\n* A <<kanban>>\n@endmindmap")).toBe("mindmap");
    expect(isKanbanSource("@startuml\n* A <<kanban>>\n@enduml")).toBe(false);
  });

  it("agrees with the WBS parser on the root's stereotype", () => {
    for (const name of ["plain", "crlf", "coloured root", "multi-line root", "plus root", "alias root"]) {
      const source = BOARDS[name]!;
      expect(parseWbs(source).roots[0]?.stereotype, name).toBe("kanban");
      expect(parseWbs(source).roots[0]?.label, name).toContain("Board");
    }
  });

  it("stays quick on a long unclosed first node", () => {
    const source = wrap(`*:<<kanban>>${" ;<<".repeat(5000)}\n${"text ;<<   \n".repeat(20000)}`);
    const start = Date.now();
    isKanbanSource(source);
    expect(Date.now() - start).toBeLessThan(2000);
  });

  it.each([";<<", "<<", "<< kanban ", "; ", "(", "*", "\n"])("stays linear on repeated %j", (piece) => {
    const bad = piece.repeat(Math.ceil(100_000 / piece.length)).slice(0, 100_000);
    for (const source of [`*:<<kanban>>${bad}`, `* <<kanban>>${bad}x`, `*:a\n${bad}\n<<kanban>>`, bad]) {
      const start = Date.now();
      isKanbanSource(wrap(source));
      expect(Date.now() - start).toBeLessThan(500);
    }
  });

  it("follows the mark both ways, and only between WBS and Kanban", () => {
    const board = BOARDS.plain!;
    const tree = NOT_BOARDS.unmarked!;
    expect(followBoardMark("wbs", board)).toBe("kanban");
    expect(followBoardMark("kanban", tree)).toBe("wbs");
    expect(followBoardMark("kanban", "* half typed")).toBe("kanban");
    expect(followBoardMark("plantuml", board)).toBe("plantuml");
    expect(redetectDiagramKind("wbs", board)).toBe("kanban");
    expect(redetectDiagramKind("kanban", tree)).toBe("wbs");
  });

  it("compares a board with the same diagram as a WBS", () => {
    expect(comparableKind("kanban")).toBe("wbs");
    expect(comparableKind("class")).toBe("component");
    expect(comparableKind("gantt")).toBe("gantt");
  });
});
