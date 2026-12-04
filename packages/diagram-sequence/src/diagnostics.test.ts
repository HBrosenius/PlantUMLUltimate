import { describe, expect, it } from "vitest";
import { sequenceDiagnostics } from "./index";

describe("sequenceDiagnostics", () => {
  it("accepts a valid diagram", () => {
    expect(sequenceDiagnostics("@startuml\nAlice -> Bob: Hi\n@enduml")).toEqual([]);
  });

  it("reports an unclosed fragment", () => {
    const source = "@startuml\nalt Ready\nAlice -> Bob: Hi\n@enduml";
    expect(sequenceDiagnostics(source)).toMatchObject([
      { severity: "error", message: "Unclosed alt block", source: "PlantUML Sequence" },
    ]);
  });

  it("reports an unexpected end", () => {
    const [problem] = sequenceDiagnostics("@startuml\nAlice -> Bob: Hi\nend\n@enduml");
    expect(problem).toMatchObject({ severity: "error", message: "Unexpected end" });
  });

  it("reports a message arrow without an arrowhead", () => {
    const source = "@startuml\nAlice - Bob: Hi\n@enduml";
    expect(sequenceDiagnostics(source).map((item) => item.message)).toEqual([
      "Sequence message arrow is missing an arrowhead",
    ]);
  });
});
