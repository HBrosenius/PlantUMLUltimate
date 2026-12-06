// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { parseClassDiagram } from "@plantuml-studio/diagram-class";
import { classAiEditRange, classAiSelectionRange } from "../class/class-ai";
import { checkProposal, reviewProposal } from "./proposal-checks";

const DIAGRAM = [
  "@startuml",
  "class Order {",
  "  +id: int",
  "  +total(): Money",
  "}",
  "class Customer {",
  "  +name: string",
  "}",
  "class Invoice",
  'Customer "1" --> "many" Order : places',
  "Order --> Invoice",
  "@enduml",
].join("\n");
const REVISED = DIAGRAM.replace("  +total(): Money", "  +total(): Money\n  +status: string");
const WITH_PAYMENT = DIAGRAM.replace("class Invoice", "class Payment\nclass Invoice");
const selection = { startLine: 2, endLine: 5 };
const check = (proposal: string, original = DIAGRAM) =>
  checkProposal({ kind: "class", original, current: original, proposal, selection });

describe("Class proposals", () => {
  it("accepts a valid change and reviews it per change", () => {
    expect(check(REVISED)).toMatchObject({ ok: true, source: REVISED });
    expect(check(DIAGRAM)).toMatchObject({ ok: false, reason: "unchanged" });
    const review = reviewProposal("class", DIAGRAM, REVISED, selection);
    expect(review.groups.length).toBeGreaterThan(0);
    expect(review.outsideGroupIds.size).toBe(0);
  });

  it("flags additions outside the selected class", () => {
    expect(check(WITH_PAYMENT)).toMatchObject({ ok: true });
    expect(reviewProposal("class", DIAGRAM, WITH_PAYMENT, selection).outsideGroupIds.size).toBeGreaterThan(0);
  });

  it("refuses a proposal without the @startuml / @enduml frame", () => {
    expect(check(REVISED.replace("@enduml", ""))).toMatchObject({ ok: false, reason: "invalid" });
    expect(check(REVISED.replace("@startuml\n", ""))).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("refuses a body, package or note that is never closed", () => {
    expect(check(REVISED.replace("}\nclass Customer", "class Customer"))).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    const open = DIAGRAM.replace("class Invoice", "package Billing {\nclass Invoice");
    expect(check(open)).toMatchObject({ ok: false, reason: "invalid" });
    const note = DIAGRAM.replace("class Invoice", "note right of Order\nlong text\nclass Invoice");
    expect(check(note)).toMatchObject({ ok: false, reason: "invalid" });
    const closed = DIAGRAM.replace("class Invoice", "package Billing {\nclass Invoice\n}");
    expect(check(closed)).toMatchObject({ ok: true });
  });

  it("keeps an unclosed body that was already broken in the original", () => {
    const broken = DIAGRAM.replace("class Invoice", "class Broken {");
    expect(check(broken.replace("+id: int", "+id: long"), broken)).not.toMatchObject({ reason: "invalid" });
  });

  it("refuses a proposal that drops every class and relationship", () => {
    expect(check("@startuml\n@enduml")).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("refuses removing a class that a relationship or note still uses", () => {
    const dropped = DIAGRAM.replace("class Invoice\n", "");
    const result = check(dropped);
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    expect(JSON.stringify(result)).toMatch(/Invoice/);
    // Removing the class together with its relationship is fine.
    expect(check(dropped.replace("Order --> Invoice\n", ""))).toMatchObject({ ok: true });
    const noted = DIAGRAM.replace("@enduml", "note right of Invoice : paid\n@enduml");
    expect(check(noted.replace("class Invoice\n", "").replace("Order --> Invoice\n", ""), noted)).toMatchObject({
      ok: false,
      reason: "invalid",
    });
  });

  it("refuses a new alias clash", () => {
    const clash = DIAGRAM.replace("class Invoice", 'class Invoice\nclass "Bill" as Invoice');
    expect(check(clash)).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("refuses edits inside a preprocessor block and to include lines", () => {
    const withIf = [
      "@startuml",
      "!include common.puml",
      "class A",
      "!if %true()",
      "class Conditional",
      "!endif",
      "class B",
      "@enduml",
    ].join("\n");
    expect(check(withIf.replace("class Conditional", "class Changed"), withIf)).toMatchObject({ ok: false });
    expect(check(withIf.replace("common.puml", "other.puml"), withIf)).toMatchObject({ ok: false });
    expect(check(withIf.replace("class B", "class B {\n+x: int\n}"), withIf)).toMatchObject({ ok: true });
  });
});

describe("Class AI edit range", () => {
  const document = parseClassDiagram(DIAGRAM);
  const lines = (range: { from: number; to: number } | undefined) =>
    range ? DIAGRAM.slice(range.from, range.to).split("\n") : undefined;

  it("sends a class with its members", () => {
    expect(lines(classAiEditRange(document, "order"))).toEqual([
      "class Order {",
      "  +id: int",
      "  +total(): Money",
      "}",
    ]);
    expect(classAiEditRange(document, "missing")).toBeUndefined();
  });

  it("takes the first selected object", () => {
    const order = document.entities.find((item) => item.id === "order")!;
    const relation = document.relationships[0]!;
    expect(classAiSelectionRange({})).toBeUndefined();
    expect(classAiSelectionRange({ relationship: relation })).toEqual(relation.sourceRange);
    expect(classAiSelectionRange({ entity: order, relationship: relation })).toEqual(order.sourceRange);
  });
});
