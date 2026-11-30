import { describe, expect, it } from "vitest";
import { analyzeDiagram, diagnosticsForDiagram, quickFixesForDiagram } from "./diagram-diagnostics";
import { stateOutlineEntries } from "./state-outline";
import { stateDiagnostics, stateQuickFixes } from "./state-language";
import { starterSource } from "./use-workspace-documents";
import { DEFAULT_STATE_SOURCE } from "./model";
import { diagramTagSuffix } from "./diagram-tags";

describe("state diagnostics", () => {
  it("accepts the starter and the blank source without errors", () => {
    for (const source of [DEFAULT_STATE_SOURCE, "@startuml\n[*] --> Idle\n@enduml"])
      expect(diagnosticsForDiagram("state", source).filter((item) => item.severity === "error")).toEqual([]);
    expect(starterSource("state")).toBe(DEFAULT_STATE_SOURCE);
    expect(diagramTagSuffix("state")).toBe("uml");
  });

  it("marks an unclosed composite state and offers to close it", () => {
    const source = "@startuml\n[*] --> A\nstate A {\n  [*] --> B\n@enduml";
    expect(stateDiagnostics(source).map((item) => item.message)).toEqual(["State A is missing }"]);
    const [fix] = stateQuickFixes(source);
    expect(fix?.message).toBe("Close composite state");
    const repaired = source.slice(0, fix!.from) + fix!.replacement + source.slice(fix!.to);
    expect(repaired).toBe("@startuml\n[*] --> A\nstate A {\n  [*] --> B\n}\n@enduml");
    expect(stateDiagnostics(repaired)).toEqual([]);
  });

  it("marks and removes an unexpected closing brace", () => {
    const source = "@startuml\n[*] --> A\n}\n@enduml";
    expect(stateDiagnostics(source).map((item) => item.message)).toEqual(["Unexpected closing brace"]);
    const [fix] = stateQuickFixes(source);
    expect(source.slice(0, fix!.from) + fix!.replacement + source.slice(fix!.to)).toBe("@startuml\n[*] --> A\n@enduml");
  });

  it("closes a composite before @enduml with the document's line ending", () => {
    const [fix] = stateQuickFixes("@startuml\r\nstate A {\r\n@enduml");
    expect(fix?.replacement).toBe("}\r\n");
  });

  it("reports a missing @enduml through the shared boundary repair, once", () => {
    const messages = diagnosticsForDiagram("state", "@startuml\n[*] --> A").map((item) => item.message);
    expect(messages.filter((message) => /@enduml/.test(message))).toHaveLength(1);
    expect(quickFixesForDiagram("state", "@startuml\n[*] --> A").some((fix) => /@enduml/.test(fix.message))).toBe(true);
    expect(analyzeDiagram("state", "@startuml\n[*] --> A\n@enduml").diagnostics).toEqual([]);
  });
});

describe("state outline", () => {
  it("lists states and transitions, with composite children grouped", () => {
    const source =
      '@startuml\n[*] --> Idle\nstate "Busy now" as Busy {\n  [*] --> Inner\n}\nIdle --> Busy : go\n@enduml';
    const entries = stateOutlineEntries(source);
    expect(entries.filter((item) => item.kind !== "state-transition").map((item) => item.label)).toEqual([
      "Idle",
      "Busy now",
      "Inner",
    ]);
    expect(entries.find((item) => item.label === "Inner")).toMatchObject({ group: "Busy now", depth: 1, line: 4 });
    expect(entries.filter((item) => item.kind === "state-transition").map((item) => item.label)).toEqual([
      "[*] → Idle",
      "[*] → Inner",
      "go",
    ]);
    expect(entries.every((item) => item.target.type === "state-object")).toBe(true);
  });

  it("gives each entry the key its canvas shape has, and lists notes", () => {
    const source = "@startuml\n[*] --> Idle\nIdle --> Busy : go\nnote right of Idle : hello\nstate Busy\n@enduml";
    const entries = stateOutlineEntries(source);
    expect(entries.map((item) => (item.target.type === "state-object" ? item.target.id : ""))).toEqual([
      "state:Idle",
      "state:Busy",
      "transition:transition-0",
      "transition:transition-1",
      "note:note-0",
    ]);
    expect(entries.find((item) => item.kind === "state-note")).toMatchObject({ label: "hello", group: "Idle" });
  });
});
