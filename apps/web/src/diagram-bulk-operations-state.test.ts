import { describe, expect, it } from "vitest";
import { parseState } from "@plantuml-studio/diagram-state";
import {
  changeDiagramItems,
  copyDiagramItems,
  deleteStateItems,
  diagramBulkItems,
  pasteDiagramItems,
} from "./diagram-bulk-operations";

const SOURCE = [
  "@startuml",
  "[*] --> Idle",
  "state Idle",
  "state Working {",
  "  [*] --> Running",
  "  state Running",
  "  Running --> Paused : pause",
  "}",
  "Idle --> Working : start",
  "Working --> [*] : done",
  "note right of Idle : waiting",
  "@enduml",
].join("\n");

const keys = (source: string, ...ids: string[]) =>
  diagramBulkItems("state", source)
    .filter((item) => ids.includes(item.id))
    .map((item) => item.key);

describe("state bulk operations", () => {
  it("lists declared states, transitions and notes with the keys the canvas uses", () => {
    const items = diagramBulkItems("state", SOURCE);
    expect(items.every((item) => item.attribute === "data-state-object-id")).toBe(true);
    const ids = items.map((item) => item.id);
    expect(ids).toEqual(expect.arrayContaining(["state:Idle", "state:Working", "state:Running"]));
    expect(ids.filter((id) => id.startsWith("transition:"))).toHaveLength(parseState(SOURCE).transitions.length);
    expect(ids.some((id) => id.startsWith("note:"))).toBe(true);
    // `[*]` markers and implicit states have nothing to select here.
    expect(ids.some((id) => id.includes("[*]") || id.includes("start") || id === "state:Paused")).toBe(false);
    const working = items.find((item) => item.id === "state:Working")!;
    expect(SOURCE.slice(working.copyRange.from, working.copyRange.to)).toContain("Running --> Paused");
  });

  it("colours states and transitions, one statement each", () => {
    const [idle, working] = keys(SOURCE, "state:Idle", "state:Working");
    const transition = diagramBulkItems("state", SOURCE).find(
      (item) => item.id.startsWith("transition:") && item.label === "start",
    )!;
    const result = changeDiagramItems("state", SOURCE, [idle!, working!, transition.key], "color", "red");
    expect(result.applied).toBe(3);
    expect(result.source).toContain("state Idle #red");
    expect(result.source).toContain("state Working #red {");
    expect(result.source).toContain("Idle -[#red]-> Working : start");
  });

  it("deletes states with their transitions, notes and contents in one edit", () => {
    const result = deleteStateItems(SOURCE, keys(SOURCE, "state:Working"));
    expect(result.applied).toBe(1);
    expect(result.source).not.toContain("Working");
    expect(result.source).not.toContain("Running");
    expect(result.source).toContain("[*] --> Idle");
    expect(result.removed).toBeGreaterThan(result.applied);
  });

  it("deletes a transition and a note together", () => {
    const items = diagramBulkItems("state", SOURCE);
    const pause = items.find((item) => item.label === "pause")!;
    const note = items.find((item) => item.id.startsWith("note:"))!;
    const result = deleteStateItems(SOURCE, [pause.key, note.key]);
    expect(result.source).not.toContain("pause");
    expect(result.source).not.toContain("note right");
    expect(result.removed).toBe(2);
  });

  it("refuses what sits in an !if", () => {
    const source = "@startuml\n!if (true)\nstate A\n!endif\nstate B\n@enduml";
    const a = diagramBulkItems("state", source).find((item) => item.id === "state:A")!;
    expect(a.deletable).toBe(false);
    expect(() => deleteStateItems(source, [a.key])).toThrow(/!if/);
    expect(() => copyDiagramItems("state", source, [a.key])).toThrow(/!if/);
  });

  it("copies a composite with its contents and the transitions between copied states", () => {
    const copied = copyDiagramItems("state", SOURCE, keys(SOURCE, "state:Working", "state:Idle"))!;
    expect(copied.kind).toBe("state");
    expect(copied.text).toContain("state Working {");
    expect(copied.text).toContain("Running --> Paused : pause");
    expect(copied.text).toContain("Idle --> Working : start");
    expect(copied.text).not.toContain("Working --> [*]");
  });

  it("pastes with new names where a copied name is taken", () => {
    const copied = copyDiagramItems("state", SOURCE, keys(SOURCE, "state:Idle"))!;
    const pasted = pasteDiagramItems("state", SOURCE, copied);
    expect(pasted.source).toContain("state Idle_copy");
    expect(pasted.keys).toContain("data-state-object-id:state:Idle_copy");
    expect(parseState(pasted.source).states.filter((item) => item.id === "Idle")).toHaveLength(1);
  });
});
