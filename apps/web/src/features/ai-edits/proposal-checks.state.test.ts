// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { parseState } from "@plantuml-studio/diagram-state";
import { stateAiEditRange } from "../state/state-forms";
import { systemPromptFor } from "./prompt";
import { checkProposal, reviewProposal } from "./proposal-checks";
import { aiEditSupports } from "./use-ai-edit-launcher";

const DIAGRAM = [
  "@startuml",
  "[*] --> Idle",
  "Idle --> Working : start",
  "state Working {",
  "  [*] --> Draft",
  "  Draft --> Review : submit",
  "}",
  "Working --> [*]",
  "@enduml",
].join("\n");
const REVISED = DIAGRAM.replace(": start", ": begin");
const WITH_PAUSED = DIAGRAM.replace(
  "Working --> [*]",
  "Working --> Paused : pause\nPaused --> Working : resume\nWorking --> [*]",
);
const selection = { startLine: 3, endLine: 3 };
const check = (proposal: string, original = DIAGRAM) =>
  checkProposal({ kind: "state", original, current: original, proposal, selection });

describe("State proposals", () => {
  it("is an AI edit kind with its own prompt rules", () => {
    expect(aiEditSupports("state")).toBe(true);
    const prompt = systemPromptFor("state");
    expect(prompt).toContain("State diagram rules");
    expect(prompt).toContain("Keep every arrow exactly as written");
    expect(prompt).toContain("Never edit inside an `!if`");
    expect(systemPromptFor("sequence")).not.toContain("State diagram rules");
  });

  it("accepts a valid change and reviews it by transition", () => {
    expect(check(REVISED)).toMatchObject({ ok: true, source: REVISED });
    expect(check("  ")).toMatchObject({ ok: false, reason: "empty" });
    expect(check(DIAGRAM)).toMatchObject({ ok: false, reason: "unchanged" });
    const review = reviewProposal("state", DIAGRAM, REVISED, selection);
    expect(review.groups.map((group) => group.title).join("\n")).toMatch(/Idle/);
    expect(review.outsideGroupIds.size).toBe(0);
  });

  it("splits additions into groups that reach outside the selection", () => {
    expect(check(WITH_PAUSED)).toMatchObject({ ok: true });
    const review = reviewProposal("state", DIAGRAM, WITH_PAUSED, selection);
    expect(review.groups.length).toBeGreaterThan(0);
    expect(review.outsideGroupIds.size).toBeGreaterThan(0);
  });

  it("refuses a proposal that breaks the braces of a composite state", () => {
    const unclosed = DIAGRAM.replace("  Draft --> Review : submit\n}\n", "  Draft --> Review : submit\n");
    expect(check(unclosed)).toMatchObject({ ok: false });
  });

  it("refuses a state name the editor cannot write", () => {
    const named = REVISED.replace("Working --> [*]", "Working --> Needs-Review\nWorking --> [*]");
    expect(check(named)).toMatchObject({ ok: false });
    const digit = REVISED.replace("Working --> [*]", "Working --> 2fast\nWorking --> [*]");
    expect(check(digit)).toMatchObject({ ok: false });
    expect(check(REVISED.replace("Working --> [*]", "Working --> Überprüfung\nWorking --> [*]"))).toMatchObject({
      ok: true,
    });
  });

  it("refuses a proposal that drops every state and transition", () => {
    expect(check("@startuml\n@enduml")).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("refuses edits inside a preprocessor block and to include lines", () => {
    const withIf = [
      "@startuml",
      "!include <C4/C4_Container>",
      "!if %true()",
      "A --> B",
      "!endif",
      "B --> C",
      "@enduml",
    ].join("\n");
    expect(check(withIf.replace("A --> B", "A --> B : x"), withIf)).toMatchObject({ ok: false, reason: "invalid" });
    expect(check(withIf.replace("C4_Container", "C4_Context"), withIf)).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(check(withIf.replace("B --> C", "B --> C : ok"), withIf)).toMatchObject({ ok: true });
  });
});

describe("State AI edit range", () => {
  const document = parseState(DIAGRAM);
  const lines = (range: { from: number; to: number } | undefined) =>
    range ? DIAGRAM.slice(range.from, range.to).split("\n") : undefined;

  it("sends a composite's whole block, a transition's line and a bare state id", () => {
    expect(lines(stateAiEditRange(document, "state:Working"))).toEqual([
      "state Working {",
      "  [*] --> Draft",
      "  Draft --> Review : submit",
      "}",
    ]);
    const transition = document.transitions.find((item) => item.label === "start");
    expect(lines(stateAiEditRange(document, `transition:${transition!.id}`))).toEqual(["Idle --> Working : start"]);
    // A state that is only used in transitions sends the first line that uses it.
    expect(lines(stateAiEditRange(document, "Draft"))).toEqual(["[*] --> Draft"]);
  });

  it("gives nothing for no key or an unknown one", () => {
    expect(stateAiEditRange(document, undefined)).toBeUndefined();
    expect(stateAiEditRange(document, "state:Nope")).toBeUndefined();
    expect(stateAiEditRange(document, "shape:3")).toBeUndefined();
  });
});
