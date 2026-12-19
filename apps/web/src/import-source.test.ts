import { describe, expect, it } from "vitest";
import { importedDiagramKind } from "./import-source";

describe("importedDiagramKind", () => {
  it("opens every @start family, mapping the ones without an editor to the generic kind", () => {
    expect(importedDiagramKind("@startuml\nA -> B: hi\n@enduml")).toBe("sequence");
    expect(importedDiagramKind("@startgantt\n[A] lasts 2 days\n@endgantt")).toBe("gantt");
    expect(importedDiagramKind('@startuml\nrobust "Web" as W\n@0\nW is Idle\n@100\nW is Busy\n@enduml')).toBe(
      "plantuml",
    );
    expect(importedDiagramKind('@startjson\n{"a": 1}\n@endjson')).toBe("plantuml");
    for (const family of ["yaml", "salt", "ditaa", "ebnf", "regex", "creole", "chen", "files", "nwdiag", "wire"])
      expect(importedDiagramKind(`@start${family}\nbody\n@end${family}`), family).toBe("plantuml");
  });

  it("keeps an empty @startuml a blank Sequence", () => {
    expect(importedDiagramKind("@startuml\n@enduml")).toBe("sequence");
  });

  it("still needs exactly one matching start and end", () => {
    expect(() => importedDiagramKind("not a diagram")).toThrow(/Import one PlantUML diagram/);
    expect(() => importedDiagramKind("@startjson\n{}\n@endjson\n@startuml\nA -> B\n@enduml")).toThrow(
      /Import one PlantUML diagram/,
    );
    expect(() => importedDiagramKind("@startjson\n{}\n@endyaml")).toThrow(/matching @endjson/);
    expect(() => importedDiagramKind("@startsalt\n{}\n")).toThrow(/matching @endsalt/);
    expect(() => importedDiagramKind(`@startjson\n${"x".repeat(500_001)}\n@endjson`)).toThrow(/500 kB/);
  });
});
