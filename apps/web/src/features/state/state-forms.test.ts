import { describe, expect, it } from "vitest";
import { parseState } from "@plantuml-studio/diagram-state";
import {
  changedRange,
  stateContainers,
  stateEditBlocker,
  stateRangeOf,
  stateSelectionAtChange,
  stateSelectionAtPosition,
  stateSelectionExists,
  stateSelectionFromKey,
  stateSelectionKey,
  statesInScope,
  stateWithin,
  suggestStateName,
} from "./state-forms";

const SOURCE = `@startuml
[*] --> Idle
state Busy {
  [*] --> Inner
  Inner --> Inner : again
}
Idle --> Busy : go
note right of Idle : hello
@enduml`;

describe("suggestStateName", () => {
  it("makes a PascalCase identifier from a label", () => {
    expect(suggestStateName("Waiting for review", [])).toBe("WaitingForReview");
    expect(suggestStateName("  ", [])).toBe("");
  });

  it("keeps accented letters, which names allow, and avoids a leading digit", () => {
    expect(suggestStateName("zustände", [])).toBe("Zustände");
    expect(suggestStateName("3 retries", [])).toBe("_3Retries");
  });

  it("makes the name unique", () => {
    expect(suggestStateName("Idle", ["Idle", "Idle2"])).toBe("Idle3");
  });
});

describe("selection keys", () => {
  it("round-trips the keys of states, transitions and notes", () => {
    expect(stateSelectionKey({ kind: "state", id: "top:start" })).toBe("state:top:start");
    expect(stateSelectionFromKey("state:top:start")).toEqual({ kind: "state", id: "top:start" });
    expect(stateSelectionFromKey("transition:transition-3")).toEqual({ kind: "transition", id: "transition-3" });
    expect(stateSelectionFromKey("note:note-0")).toEqual({ kind: "note", id: "note-0" });
  });

  it("gives nothing for a key that stands for no document item", () => {
    expect(stateSelectionFromKey("shape:4")).toBeUndefined();
    expect(stateSelectionFromKey("nonsense")).toBeUndefined();
    expect(stateSelectionFromKey("state:")).toBeUndefined();
  });

  it("knows whether a selection still exists", () => {
    const document = parseState(SOURCE);
    expect(stateSelectionExists(document, { kind: "state", id: "Idle" })).toBe(true);
    expect(stateSelectionExists(document, { kind: "state", id: "Gone" })).toBe(false);
    expect(stateSelectionExists(document, { kind: "transition", id: "transition-0" })).toBe(true);
    expect(stateSelectionExists(document, { kind: "note", id: "note-9" })).toBe(false);
  });
});

describe("stateSelectionAtPosition", () => {
  const document = parseState(SOURCE);
  const at = (text: string, offset = 1) => SOURCE.indexOf(text) + offset;

  it("finds the transition, the state in a composite, the composite and the note", () => {
    expect(stateSelectionAtPosition(document, at("Idle --> Busy"))).toMatchObject({ kind: "transition" });
    expect(stateSelectionAtPosition(document, at("Inner --> Inner"))).toMatchObject({ kind: "transition" });
    expect(stateSelectionAtPosition(document, at("state Busy"))).toEqual({ kind: "state", id: "Busy" });
    expect(stateSelectionAtPosition(document, at("note right"))).toMatchObject({ kind: "note" });
  });

  it("finds nothing on a line that is no object", () => {
    expect(stateSelectionAtPosition(document, 2)).toBeUndefined();
  });
});

describe("stateSelectionAtChange", () => {
  it("finds the transition or note an edit added", () => {
    const before = "@startuml\nstate A\nstate B\n@enduml";
    const withTransition = "@startuml\nstate A\nstate B\nA --> B : go\n@enduml";
    expect(stateSelectionAtChange(before, withTransition)).toEqual({ kind: "transition", id: "transition-0" });
    const withNote = "@startuml\nstate A\nstate B\nnote left of A : hi\n@enduml";
    expect(stateSelectionAtChange(before, withNote)).toEqual({ kind: "note", id: "note-0" });
    expect(stateSelectionAtChange(before, before)).toBeUndefined();
  });

  it("reports the shortest range that differs", () => {
    expect(changedRange("abcdef", "abXXdef")).toEqual({ from: 2, to: 4 });
    expect(changedRange("abc", "abc")).toEqual({ from: 3, to: 3 });
  });
});

describe("scopes", () => {
  const document = parseState(SOURCE);

  it("lists the composites that can hold a state", () => {
    expect(stateContainers(document).map((item) => item.id)).toEqual(["Busy"]);
  });

  it("lists the states of a scope", () => {
    expect(statesInScope(document, "").map((item) => item.id)).toEqual(["Idle", "Busy", "Inner"]);
    expect(statesInScope(document, "top").map((item) => item.id)).toEqual(["Idle", "Busy"]);
    expect(statesInScope(document, "Busy").map((item) => item.id)).toEqual(["Inner"]);
  });

  it("collects a state and everything inside it", () => {
    expect([...stateWithin(document, "Busy")].sort()).toEqual(["Busy", "Busy:start", "Inner"].sort());
  });
});

describe("what can be edited and shown", () => {
  const document = parseState(SOURCE);

  it("refuses the [*] markers and allows plain states", () => {
    const marker = document.states.find((item) => item.synthetic)!;
    expect(stateEditBlocker(document, marker)).toMatch(/\[\*\]/);
    expect(
      stateEditBlocker(
        document,
        document.states.find((item) => item.id === "Idle")!,
      ),
    ).toBeUndefined();
  });

  it("refuses a state inside an !if block", () => {
    const guarded = parseState("@startuml\n!if true\nstate A\n!endif\n@enduml");
    expect(
      stateEditBlocker(
        guarded,
        guarded.states.find((item) => item.id === "A")!,
      ),
    ).toMatch(/!if/);
  });

  it("shows a composite by its opening line, not its whole block", () => {
    const range = stateRangeOf(document, { kind: "state", id: "Busy" })!;
    expect(SOURCE.slice(range.from, range.to)).toContain("state Busy");
    expect(SOURCE.slice(range.from, range.to)).not.toContain("Inner");
  });
});
