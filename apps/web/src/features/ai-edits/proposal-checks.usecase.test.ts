// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { parseUseCase } from "@plantuml-studio/diagram-usecase";
import { usecaseAiEditRange, usecaseAiSelectionRange } from "../usecase/usecase-ai";
import { checkProposal, reviewProposal } from "./proposal-checks";

const DIAGRAM = [
  "@startuml",
  "actor Customer",
  "actor Clerk",
  'usecase "Place order" as UC1',
  'usecase "Pay" as UC2',
  "Customer --> UC1",
  "UC1 ..> UC2 : include",
  "@enduml",
].join("\n");
const REVISED = DIAGRAM.replace("Customer --> UC1", "Customer --> UC1 : starts");
const selection = { startLine: 6, endLine: 6 };
const check = (proposal: string, original = DIAGRAM) =>
  checkProposal({ kind: "usecase", original, current: original, proposal, selection });

describe("Use Case proposals", () => {
  it("accepts a valid change and reviews it per change", () => {
    expect(check(REVISED)).toMatchObject({ ok: true, source: REVISED });
    expect(check(DIAGRAM)).toMatchObject({ ok: false, reason: "unchanged" });
    expect(reviewProposal("usecase", DIAGRAM, REVISED, selection).groups.length).toBeGreaterThan(0);
  });

  it("refuses a proposal without the @startuml / @enduml frame", () => {
    expect(check(REVISED.replace("@enduml", ""))).toMatchObject({ ok: false, reason: "invalid" });
    expect(check(REVISED.replace("@startuml\n", ""))).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("refuses a package, rectangle or note that is never closed", () => {
    const open = DIAGRAM.replace('usecase "Pay"', 'rectangle Shop {\nusecase "Pay"');
    expect(check(open)).toMatchObject({ ok: false, reason: "invalid" });
    const note = DIAGRAM.replace("@enduml", "note right of Customer\nlong text\n@enduml");
    expect(check(note)).toMatchObject({ ok: false, reason: "invalid" });
    const closed = DIAGRAM.replace('usecase "Pay" as UC2', 'rectangle Shop {\nusecase "Pay" as UC2\n}');
    expect(check(closed)).toMatchObject({ ok: true });
  });

  it("keeps an unclosed package that was already broken in the original", () => {
    const broken = DIAGRAM.replace('usecase "Pay"', 'package Open {\nusecase "Pay"');
    expect(check(broken.replace("Clerk", "Cashier"), broken)).not.toMatchObject({ reason: "invalid" });
  });

  it("refuses a proposal that drops every element and relationship", () => {
    expect(check("@startuml\n@enduml")).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("refuses removing an element that a relationship or note still uses", () => {
    const dropped = DIAGRAM.replace('usecase "Pay" as UC2\n', "");
    const result = check(dropped);
    expect(result).toMatchObject({ ok: false });
    expect(JSON.stringify(result)).toMatch(/Pay/);
    expect(check(dropped.replace("UC1 ..> UC2 : include\n", ""))).toMatchObject({ ok: true });
    const noted = DIAGRAM.replace("@enduml", "note right of Clerk : on duty\n@enduml");
    const second = check(noted.replace("actor Clerk\n", ""), noted);
    expect(second).toMatchObject({ ok: false });
    expect(JSON.stringify(second)).toMatch(/Clerk/);
    // An element nothing uses can go.
    expect(check(DIAGRAM.replace("actor Clerk\n", ""))).toMatchObject({ ok: true });
  });

  it("refuses a new alias clash", () => {
    expect(check(DIAGRAM.replace("actor Clerk", 'actor Clerk\nactor "Other" as Customer'))).toMatchObject({
      ok: false,
      reason: "invalid",
    });
  });

  it("refuses edits inside a preprocessor block and to include lines", () => {
    const withIf = [
      "@startuml",
      "!include common.puml",
      "actor A",
      "!if %true()",
      "actor Conditional",
      "!endif",
      "actor B",
      "@enduml",
    ].join("\n");
    expect(check(withIf.replace("actor Conditional", "actor Changed"), withIf)).toMatchObject({ ok: false });
    expect(check(withIf.replace("common.puml", "other.puml"), withIf)).toMatchObject({ ok: false });
    expect(check(withIf.replace("actor B", "actor B <<Human>>"), withIf)).toMatchObject({ ok: true });
  });
});

describe("Use Case AI edit range", () => {
  const document = parseUseCase(DIAGRAM);
  const lines = (range: { from: number; to: number } | undefined) =>
    range ? DIAGRAM.slice(range.from, range.to).split("\n") : undefined;

  it("sends an element by its id", () => {
    const element = document.elements.find((item) => item.label === "Place order")!;
    expect(lines(usecaseAiEditRange(document, element.id))).toEqual(['usecase "Place order" as UC1']);
    expect(usecaseAiEditRange(document, "missing")).toBeUndefined();
  });

  it("takes the first selected object", () => {
    const element = document.elements[0]!;
    const relation = document.relationships[0]!;
    expect(usecaseAiSelectionRange({})).toBeUndefined();
    expect(usecaseAiSelectionRange({ relationship: relation })).toEqual(relation.sourceRange);
    expect(usecaseAiSelectionRange({ element, relationship: relation })).toEqual(element.sourceRange);
  });
});
