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

  it("suggests the keyword a typo was meant to be", () => {
    const source = "@startuml\nparticipan Alice\nAlice -> Bob: Hi\n@enduml";
    const messages = sequenceDiagnostics(source).map((item) => item.message);
    expect(messages).toContain('Unknown Sequence keyword "participan"; did you mean "participant"?');
  });

  it("reports duplicate and unknown participants", () => {
    const source = "@startuml\nparticipant Alice\nparticipant Alice\nactivate Ghost\n@enduml";
    const messages = sequenceDiagnostics(source).map((item) => item.message);
    expect(messages).toContain("Duplicate participant name Alice");
    expect(messages).toContain("Unknown Sequence participant Ghost");
  });
});
