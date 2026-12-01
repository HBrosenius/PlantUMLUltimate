import { describe, expect, it } from "vitest";
import { parseGantt } from "@plantuml-studio/diagram-gantt";
import { parseSequence } from "@plantuml-studio/diagram-sequence";
import { parseUseCase } from "@plantuml-studio/diagram-usecase";
import { parseClassDiagram } from "@plantuml-studio/diagram-class";
import { parseActivity } from "@plantuml-studio/diagram-activity";
import { parseWbs } from "@plantuml-studio/diagram-wbs";
import { createSemanticSymbolProvider } from "./semantic-symbol-provider";
import { inlineLabelRenameRequest } from "./inline-label-rename";

const provider = (source: string) =>
  createSemanticSymbolProvider({
    diagramKind: "state",
    source,
    gantt: parseGantt(source).document,
    sequence: parseSequence(source),
    useCase: parseUseCase(source),
    classDiagram: parseClassDiagram(source),
    activity: parseActivity(source),
    wbs: parseWbs(source),
  });

const SOURCE = [
  "@startuml",
  'state "Long label" as Idle',
  "state Working",
  "[*] --> Idle",
  "Idle --> Working : start",
  "Idle : waiting",
  "note right of Idle : hint",
  "@enduml",
].join("\n");

describe("state symbols", () => {
  it("finds every reference of a state", () => {
    const symbols = provider(SOURCE);
    const declaration = symbols.occurrences.find((item) => item.key === "Idle" && item.role === "declaration")!;
    const sites = symbols.occurrencesFor(declaration);
    // The alias, the label, one transition end, the description line and the note.
    expect(sites.filter((item) => item.role === "reference").length).toBe(4);
  });

  it("renames the name everywhere and leaves the label alone", () => {
    const symbols = provider(SOURCE);
    const alias = symbols.occurrences.find(
      (item) => item.key === "Idle" && "declaration" in item && item.declaration === "alias",
    )!;
    const request = symbols.renameRequest(alias)!;
    expect(request.mode).toBe("State");
    expect(symbols.validateRename(request, "Waiting")).toBeUndefined();
    const result = symbols.rename(request, "Waiting");
    expect(result.nextKey).toBe("Waiting");
    expect(result.source).toBe(
      [
        "@startuml",
        'state "Long label" as Waiting',
        "state Working",
        "[*] --> Waiting",
        "Waiting --> Working : start",
        "Waiting : waiting",
        "note right of Waiting : hint",
        "@enduml",
      ].join("\n"),
    );
  });

  it("renames the label on its own", () => {
    const symbols = provider(SOURCE);
    const label = symbols.occurrences.find((item) => "declaration" in item && item.declaration === "label")!;
    const request = symbols.renameRequest(label)!;
    expect(request.mode).toBe("State label");
    expect(symbols.renameOccurrenceCount(request)).toBe(1);
    expect(symbols.validateRename(request, 'say "hi"')).toMatch(/quotes/);
    expect(symbols.rename(request, "Resting").source).toContain('state "Resting" as Idle');
  });

  it("refuses a name that is taken or not a valid state name", () => {
    const symbols = provider(SOURCE);
    const working = symbols.occurrences.find((item) => item.key === "Working" && item.role === "declaration")!;
    const request = symbols.renameRequest(working)!;
    expect(symbols.validateRename(request, "Idle")).toMatch(/already used/);
    expect(symbols.validateRename(request, "two words")).toMatch(/letter or underscore/);
    expect(symbols.validateRename(request, "")).toMatch(/required/);
    expect(symbols.rename(request, "Idle").error).toBeDefined();
  });

  it("renames a state that is only used in transitions", () => {
    const source = "@startuml\n[*] --> Ghost\nGhost --> [*]\n@enduml";
    const symbols = provider(source);
    const reference = symbols.occurrences.find((item) => item.key === "Ghost")!;
    const request = symbols.renameRequest(reference)!;
    expect(symbols.rename(request, "Spirit").source).toBe("@startuml\n[*] --> Spirit\nSpirit --> [*]\n@enduml");
  });

  it("offers an inline rename for a declared name, and not when a name is declared twice", () => {
    const symbols = provider(SOURCE);
    expect(inlineLabelRenameRequest(symbols, "state", "Working")?.mode).toBe("State");
  });
});
