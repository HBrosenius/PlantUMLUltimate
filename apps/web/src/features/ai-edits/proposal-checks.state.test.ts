// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { checkProposal, reviewProposal } from "./proposal-checks";
import { aiEditSupports } from "./use-ai-edit-launcher";

const DIAGRAM = ["@startuml", "[*] --> Idle", "Idle --> Working : start", "Working --> [*]", "@enduml"].join("\n");
const REVISED = DIAGRAM.replace(": start", ": begin");
const selection = { startLine: 3, endLine: 3 };

// AI edits for State come in a later change, so the kind is not offered; the checks still must not throw on it.
describe("State proposals", () => {
  it("is not an AI edit kind yet", () => {
    expect(aiEditSupports("state")).toBe(false);
  });

  it("checks a state proposal without throwing", () => {
    expect(
      checkProposal({ kind: "state", original: DIAGRAM, current: DIAGRAM, proposal: REVISED, selection }),
    ).toMatchObject({
      ok: true,
      source: REVISED,
    });
    expect(
      checkProposal({ kind: "state", original: DIAGRAM, current: DIAGRAM, proposal: "  ", selection }),
    ).toMatchObject({
      ok: false,
      reason: "empty",
    });
    expect(() => reviewProposal("state", DIAGRAM, REVISED, selection)).not.toThrow();
  });
});
