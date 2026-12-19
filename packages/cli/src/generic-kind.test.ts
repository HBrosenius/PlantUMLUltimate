import { describe, expect, it } from "vitest";
import { checkSource } from "./checks";
import { KIND_LABEL, REVIEWED_KINDS, kindLabel } from "./model";
import { compare } from "./review";

const TIMING = '@startuml\nrobust "Web" as W\n@0\nW is Idle\n@100\nW is Busy\n@enduml\n';
const JSON_DOC = '@startjson\n{"a": 1}\n@endjson\n';

describe("the generic PlantUML kind in the CLI", () => {
  it("has a label and no semantic review", () => {
    expect(KIND_LABEL.plantuml).toBe("PlantUML");
    expect(kindLabel("plantuml")).toBe("PlantUML");
    expect(REVIEWED_KINDS.has("plantuml")).toBe(false);
  });

  it("check keeps the boundary and include checks but claims no syntax diagnostics", () => {
    for (const source of [TIMING, JSON_DOC]) {
      const { diagram, findings } = checkSource("docs/x.puml", source);
      expect(diagram).toEqual({ path: "docs/x.puml", kind: "plantuml", syntax: "not-available" });
      expect(findings).toEqual([]);
    }
    const unclosed = checkSource("docs/x.puml", "@startjson\n{}\n");
    expect(unclosed.diagram.kind).toBe("plantuml");
    expect(unclosed.findings.map((finding) => finding.code)).toEqual(["missing-end"]);
  });

  it("review skips the semantic comparison without failing", () => {
    expect(compare(TIMING, TIMING.replace("Idle", "Ready"), "plantuml", "plantuml")).toEqual({
      status: "not-reviewed",
      reason: "unsupported-kind",
      message: "PlantUML",
    });
    expect(compare("@startuml\nAlice -> Bob\n@enduml", TIMING, "sequence", "plantuml")).toMatchObject({
      status: "not-reviewed",
      reason: "kind-changed",
    });
  });
});
