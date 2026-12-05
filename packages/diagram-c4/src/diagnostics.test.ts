import { describe, expect, it } from "vitest";
import { c4Diagnostics, c4Problems } from "./diagnostics";

const HEADER = "@startuml\n!include <C4/C4_Container>\n";

describe("c4Diagnostics", () => {
  it("accepts a diagram that includes the library and declares what it uses", () => {
    const source = `${HEADER}Person(user, "User")\nSystem(app, "App")\nRel(user, app, "Uses")\n@enduml`;
    expect(c4Diagnostics(source)).toEqual([]);
  });

  it("asks for the library include when a C4 macro has none", () => {
    const [problem] = c4Diagnostics('@startuml\nPerson(user, "User")\n@enduml');
    expect(problem).toMatchObject({ severity: "error", source: "PlantUML C4" });
    expect(problem!.message).toContain("doesn't include the C4 library");
  });

  it("reports a boundary that is never closed and an extra closing brace", () => {
    expect(c4Diagnostics(`${HEADER}System_Boundary(b, "B") {\n@enduml`).map((item) => item.message)).toEqual([
      "This boundary or node is never closed. Add a } after its contents.",
    ]);
    expect(c4Diagnostics(`${HEADER}}\n@enduml`).map((item) => item.message)).toEqual([
      "This } has no matching boundary or node.",
    ]);
  });

  it("warns about a relationship to an alias nothing declares", () => {
    const source = `${HEADER}Person(user, "User")\nRel(user, ghost, "Uses")\n@enduml`;
    expect(c4Diagnostics(source)).toMatchObject([{ severity: "warning" }]);
  });

  it("attaches fixes that add the include, close the boundary and remove the extra brace", () => {
    const apply = (source: string) => {
      const [problem] = c4Problems(source);
      const fix = problem!.fix!;
      return source.slice(0, fix.from) + fix.replacement + source.slice(fix.to);
    };
    expect(apply('@startuml\nPerson(user, "User")\n@enduml')).toContain("!include <C4/C4_Context>");
    expect(apply(`${HEADER}System_Boundary(b, "B") {\n@enduml`)).toBe(`${HEADER}System_Boundary(b, "B") {\n}\n@enduml`);
    expect(apply(`${HEADER}}\n@enduml`)).toBe(`${HEADER}@enduml`);
  });

  it("stays quiet about undeclared aliases when another include could declare them", () => {
    const source = `${HEADER}!include other.puml\nRel(user, ghost, "Uses")\n@enduml`;
    expect(c4Diagnostics(source)).toEqual([]);
  });
});
