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
