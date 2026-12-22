import { describe, expect, it } from "vitest";
import { activityQuickFixes } from "./activity-language";
import { analyzeDiagram } from "./diagram-diagnostics";

const fix = (source: string) => {
  const [quickFix, ...rest] = analyzeDiagram("activity", source).quickFixes;
  expect(rest).toEqual([]);
  return source.slice(0, quickFix!.from) + quickFix!.replacement + source.slice(quickFix!.to);
};

describe("legacy Activity arrow labels", () => {
  it("offers the working form, keeping indentation, modifiers and line endings", () => {
    const source = "@startuml\r\nstart\r\n  -[#red,dashed]-> [go on]\r\n:A;\r\n@enduml";
    expect(analyzeDiagram("activity", source).diagnostics).toMatchObject([{ severity: "warning" }]);
    expect(fix(source)).toBe("@startuml\r\nstart\r\n  -[#red,dashed]-> go on;\r\n:A;\r\n@enduml");
  });

  it.each(["--> [go]", "--> go;", "--> go", "--> [go];"])("rewrites %j with one dash", (line) => {
    expect(fix(`@startuml\n  ${line}\n:A;\n@enduml`)).toBe("@startuml\n  -> go;\n:A;\n@enduml");
  });

  it("rewrites a bare --> to ->", () => {
    expect(fix("@startuml\n  -->\n:A;\n@enduml")).toBe("@startuml\n  ->\n:A;\n@enduml");
  });

  it("drops empty brackets", () => {
    expect(fix("@startuml\n-> []\n:A;\n@enduml")).toBe("@startuml\n->\n:A;\n@enduml");
  });

  it("has nothing to fix for the working form", () => {
    expect(activityQuickFixes("@startuml\n-> [x];\n:A;\n@enduml")).toEqual([]);
  });
});

describe("Activity repairs around arrow labels and repeat loops", () => {
  it.each([
    "@startuml\n->\n:A;\n@enduml",
    "@startuml\n-> first\nif\nendwhile\nlast;\n:A;\n@enduml",
    "@startuml\nrepeat\n:A;\nrepeat while (ok?) is (yes) not (no);\n@enduml",
  ])("reports nothing for %j", (source) => {
    expect(analyzeDiagram("activity", source).diagnostics).toEqual([]);
    expect(analyzeDiagram("activity", source).quickFixes).toEqual([]);
  });
});

describe("Activity repairs below an arrow label", () => {
  const lines = (source: string) =>
    analyzeDiagram("activity", source).diagnostics.map((item) => source.slice(item.from, item.to).trim());

  it.each([
    ["an unfinished label", "->open"],
    ["a label stopped by a note", "->open\nnote right: hi\nlast;"],
    ["a --> arrow", "--> open"],
  ])("still reports problems after %s", (_, arrow) => {
    expect(lines(`@startuml\n${arrow}\nif\n@enduml`)).toContain("if");
  });

  it("stays quiet inside a finished label, whatever its lines look like", () => {
    expect(lines("@startuml\n->open\n' not a comment\nlegend\nif\nlast;\n@enduml")).toEqual([]);
  });
});

it("analyzes many unfinished arrow labels in linear time", () => {
  const source = `@startuml\n${"->x\n".repeat(24_000)}@enduml`;
  const started = Date.now();
  const analysis = analyzeDiagram("activity", source);
  expect([analysis.diagnostics, analysis.quickFixes]).toEqual([[], []]);
  expect(Date.now() - started).toBeLessThan(4_000);
});
