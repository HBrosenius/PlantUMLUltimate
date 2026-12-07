// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { parseClassDiagram } from "@plantuml-studio/diagram-class";
import { classAiEditRange } from "../class/class-ai";
import { checkProposal, reviewProposal } from "./proposal-checks";

const DIAGRAM = [
  "@startuml",
  'node "Cloud" {',
  '  component "API gateway" as Gateway',
  '  component "Order service" as Orders',
  '  database "Orders database" as Db',
  "}",
  'component "Web app" as Web',
  'queue "Events" as Events',
  "Web --> Gateway : HTTPS",
  "Gateway --> Orders : REST",
  "Orders --> Db",
  "Orders ..> Events : publishes",
  "@enduml",
].join("\n");
const RENAMED = DIAGRAM.replace('"Order service"', '"Order svc"');
const WITH_CACHE = DIAGRAM.replace("}\n", '  database "Cache" as Cache\n}\n');
const selection = { startLine: 3, endLine: 4 };
const check = (proposal: string, original = DIAGRAM) =>
  checkProposal({ kind: "component", original, current: original, proposal, selection });

describe("Component proposals", () => {
  it("accepts a valid change and reviews it per change", () => {
    expect(check(RENAMED)).toMatchObject({ ok: true, source: RENAMED });
    expect(check(DIAGRAM)).toMatchObject({ ok: false, reason: "unchanged" });
    const review = reviewProposal("component", DIAGRAM, RENAMED, selection);
    expect(review.groups.length).toBeGreaterThan(0);
    expect(review.groups.every((group) => group.confidence !== "unclassified")).toBe(true);
    expect(review.outsideGroupIds.size).toBe(0);
  });

  it("flags additions outside the selected component", () => {
    expect(check(WITH_CACHE)).toMatchObject({ ok: true });
    expect(reviewProposal("component", DIAGRAM, WITH_CACHE, selection).outsideGroupIds.size).toBeGreaterThan(0);
  });

  it("refuses a proposal without the @startuml / @enduml frame", () => {
    expect(check(RENAMED.replace("@enduml", ""))).toMatchObject({ ok: false, reason: "invalid" });
    expect(check(RENAMED.replace("@startuml\n", ""))).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("refuses a container or note that is never closed", () => {
    expect(
      check(RENAMED.replace('  database "Orders database" as Db\n}\n', '  database "Orders database" as Db\n')),
    ).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    const note = DIAGRAM.replace(
      'component "Web app" as Web',
      'note right of Gateway\nlong text\ncomponent "Web app" as Web',
    );
    expect(check(note)).toMatchObject({ ok: false, reason: "invalid" });
    const closed = DIAGRAM.replace('component "Web app" as Web', 'package "Edge" {\ncomponent "Web app" as Web\n}');
    expect(check(closed)).toMatchObject({ ok: true });
  });

  it("refuses a proposal that drops every component and connection", () => {
    expect(check("@startuml\n@enduml")).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("refuses removing a component that a connection or note still uses, in Component words", () => {
    const dropped = DIAGRAM.replace('queue "Events" as Events\n', "");
    const result = check(dropped);
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    expect(JSON.stringify(result)).toMatch(/component|Events/);
    expect(JSON.stringify(result)).toMatch(/connection still uses it/);
    // Removing the component together with its connection is fine.
    expect(check(dropped.replace("Orders ..> Events : publishes\n", ""))).toMatchObject({ ok: true });
    const noted = DIAGRAM.replace("@enduml", "note right of Events : durable\n@enduml");
    expect(
      check(noted.replace('queue "Events" as Events\n', "").replace("Orders ..> Events : publishes\n", ""), noted),
    ).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("refuses a new alias clash", () => {
    const clash = DIAGRAM.replace('queue "Events" as Events', 'queue "Events" as Events\ncomponent "Other" as Events');
    expect(check(clash)).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("refuses edits inside a preprocessor block and to include lines", () => {
    const withIf = [
      "@startuml",
      "!include common.puml",
      "component A",
      "!if %true()",
      "component Conditional",
      "!endif",
      "component B",
      "@enduml",
    ].join("\n");
    expect(check(withIf.replace("component Conditional", "component Changed"), withIf)).toMatchObject({ ok: false });
    expect(check(withIf.replace("common.puml", "other.puml"), withIf)).toMatchObject({ ok: false });
    expect(check(withIf.replace("component B", "component B <<service>>"), withIf)).toMatchObject({ ok: true });
  });
});

describe("Component AI edit range", () => {
  it("sends a container with its components and a component on its own lines", () => {
    const document = parseClassDiagram(DIAGRAM);
    const lines = (range: { from: number; to: number } | undefined) =>
      range ? DIAGRAM.slice(range.from, range.to).split("\n") : undefined;
    expect(lines(classAiEditRange(document, "cloud"))).toHaveLength(5);
    expect(lines(classAiEditRange(document, "orders"))).toEqual(['  component "Order service" as Orders']);
  });
});
