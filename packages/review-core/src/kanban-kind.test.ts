import { parseWbs } from "@plantuml-studio/diagram-wbs";
import { describe, expect, it } from "vitest";
import {
  breakdownStartKind,
  comparableKind,
  detectDiagramKind,
  followStartLine,
  isMarkedWbs,
  normalizeDiagramKind,
  reclassifyStoredKind,
  redetectDiagramKind,
} from "./diagram-kind";

const wrap = (body: string) => `@startwbs\n${body}\n@endwbs`;

const board = (body: string) => `@startkanban\n${body}\n@endkanban`;

// Written as boards were before `@startkanban`: WBS diagrams that can be turned into boards.
const MARKED: Record<string, string> = {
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
  // The engine reads the mark on an empty title as a stereotype.
  "mark without a title": wrap("* <<kanban>>\n** To do"),
};

const UNMARKED: Record<string, string> = {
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
  it.each([
    ["plain", board("* Board\n** To do")],
    ["CRLF", board("* Board\n** To do").replace(/\n/g, "\r\n")],
    ["leading spaces and another case", "  @StartKanban\n* Board\n  @EndKanban"],
    ["no title", board("*\n** To do")],
    ["no end line yet", "@startkanban\n* Board"],
    ["a comment before it", "' note\n@startkanban\n* Board\n@endkanban"],
  ])("is a board: %s", (_name, source) => {
    expect(detectDiagramKind(source)).toBe("kanban");
    expect(isMarkedWbs(source)).toBe(false);
  });

  it.each(Object.entries(MARKED))("is a WBS that can become a board: %s", (_name, source) => {
    expect(detectDiagramKind(source)).toBe("wbs");
    expect(isMarkedWbs(source)).toBe(true);
  });

  it.each(Object.entries(UNMARKED))("is a WBS with no offer: %s", (_name, source) => {
    expect(isMarkedWbs(source)).toBe(false);
    expect(detectDiagramKind(source)).toBe("wbs");
  });

  it("reads the start line only of WBS and Kanban", () => {
    expect(detectDiagramKind("@startmindmap\n* A <<kanban>>\n@endmindmap")).toBe("mindmap");
    expect(isMarkedWbs("@startuml\n* A <<kanban>>\n@enduml")).toBe(false);
    expect(breakdownStartKind("@startkanbanish\n@endkanbanish")).toBeUndefined();
    expect(detectDiagramKind("@startkanbanish\n@endkanbanish")).toBe("plantuml");
  });

  it("agrees with the WBS parser on the root's stereotype", () => {
    for (const name of ["plain", "crlf", "coloured root", "multi-line root", "plus root", "alias root"]) {
      const source = MARKED[name]!;
      expect(parseWbs(source).roots[0]?.stereotype, name).toBe("kanban");
      expect(parseWbs(source).roots[0]?.label, name).toContain("Board");
    }
  });

  it("stays quick on a long unclosed first node", () => {
    const source = wrap(`*:<<kanban>>${" ;<<".repeat(5000)}\n${"text ;<<   \n".repeat(20000)}`);
    const start = Date.now();
    isMarkedWbs(source);
    expect(Date.now() - start).toBeLessThan(2000);
  });

  it.each([";<<", "<<", "<< kanban ", "; ", "(", "*", "\n"])("stays linear on repeated %j", (piece) => {
    const bad = piece.repeat(Math.ceil(100_000 / piece.length)).slice(0, 100_000);
    for (const source of [`*:<<kanban>>${bad}`, `* <<kanban>>${bad}x`, `*:a\n${bad}\n<<kanban>>`, bad]) {
      const start = Date.now();
      isMarkedWbs(wrap(source));
      expect(Date.now() - start).toBeLessThan(500);
    }
  });

  it("follows the start line both ways, and only between WBS and Kanban", () => {
    const kanban = board("* Board\n** To do");
    const tree = UNMARKED.unmarked!;
    expect(followStartLine("wbs", kanban)).toBe("kanban");
    expect(followStartLine("kanban", tree)).toBe("wbs");
    expect(followStartLine("kanban", MARKED.plain!)).toBe("wbs");
    expect(followStartLine("kanban", "* half typed")).toBe("kanban");
    expect(followStartLine("plantuml", kanban)).toBe("plantuml");
    expect(redetectDiagramKind("wbs", kanban)).toBe("kanban");
    expect(redetectDiagramKind("kanban", tree)).toBe("wbs");
  });

  it("opens a stored board that was saved as @startwbs as a WBS", () => {
    for (const source of [MARKED.plain!, MARKED.crlf!]) {
      expect(normalizeDiagramKind("kanban", source)).toBe("wbs");
      expect(reclassifyStoredKind("kanban", source)).toBe("wbs");
    }
    expect(normalizeDiagramKind("kanban", board("* B"))).toBe("kanban");
    expect(normalizeDiagramKind("kanban", "* half typed")).toBe("kanban");
    // A WBS linked to a Gantt keeps its kind whatever its start line says.
    expect(normalizeDiagramKind("wbs", board("* B"))).toBe("wbs");
    // A board stored under an older kind is not moved to the generic one.
    expect(reclassifyStoredKind("sequence", board("* B"))).toBe("sequence");
  });

  it("compares a board with the same diagram as a WBS", () => {
    expect(comparableKind("kanban")).toBe("wbs");
    expect(comparableKind("class")).toBe("component");
    expect(comparableKind("gantt")).toBe("gantt");
  });
});
