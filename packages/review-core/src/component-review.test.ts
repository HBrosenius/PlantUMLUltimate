import { describe, expect, it } from "vitest";
import { normalizeComponentSource } from "./component-review";
import { applyReviewGroups, buildReviewGroups, type ReviewGroup } from "./semantic-review";

/** The Web app architecture starter. */
const STARTER = `@startuml
left to right direction

component "Single-page app" as SPA

node "Cloud platform" {
  component "API gateway" as Gateway
  package "Services" {
    component "Auth service" as Auth
    component "Catalogue service" as Catalogue
    component "Order service" as Orders
  }
  database "Orders database" as OrdersDb
  database "Catalogue database" as CatalogueDb
  queue "Event bus" as Events
}

SPA --> Gateway : HTTPS
Gateway --> Auth : validate token
Gateway --> Catalogue : REST
Gateway --> Orders : REST
Catalogue --> CatalogueDb : reads
Orders --> OrdersDb : reads and writes
Orders ..> Events : publishes
Catalogue ..> Events : subscribes
@enduml`;

const review = (before: string, after: string): ReviewGroup[] => buildReviewGroups(before, after, "component");
const titles = (groups: ReviewGroup[]) => groups.map((group) => group.title);
const withLine = (line: string) => STARTER.replace("@enduml", `${line}\n@enduml`);
const applyAll = (before: string, groups: ReviewGroup[]) =>
  applyReviewGroups(before, groups, new Set(groups.map((group) => group.id)));

/**
 * Every form is valid PlantUML: each was rendered with the bundled @plantuml/core when this table was written.
 * Before this review had its own front end, the shorthands, grouping, notes, titles and skinparams were all
 * "Unclassified source change".
 */
const ADDED: Array<[form: string, line: string, title: string]> = [
  ["[Name]", "[Zed]", "Add component `Zed`"],
  ["[Name] as N", "[Zed] as Z", "Add component `Zed`"],
  ["[Long name] as N", "[Long name] as Z", "Add component `Long name`"],
  ["[Name] with stereotype and colour", "[Zed] <<svc>> #pink", "Add component `Zed`"],
  ["component Name", "component Zed", "Add component `Zed`"],
  ['component "Long" as L', 'component "Long" as L', "Add component `Long`"],
  ["component with stereotype", 'component "Zed" as Z <<svc>>', "Add component `Zed`"],
  ["component with colour", 'component "Zed" as Z #pink', "Add component `Zed`"],
  ["() Name", "() Zed", "Add interface `Zed`"],
  ['() "Name"', '() "Iface"', "Add interface `Iface`"],
  ['() "Name" as N', '() "Iface" as X', "Add interface `Iface`"],
  ["interface Name", "interface Iface", "Add interface `Iface`"],
  ["node", 'node "N" as N1', "Add node `N`"],
  ["database", 'database "D" as D1', "Add database `D`"],
  ["queue", 'queue "Q" as Q1', "Add queue `Q`"],
  ["cloud", 'cloud "C" as C1', "Add cloud `C`"],
  ["artifact", 'artifact "A" as A1', "Add artifact `A`"],
  ["folder", 'folder "F" as F1', "Add folder `F`"],
  ["rectangle", 'rectangle "R" as R1', "Add rectangle `R`"],
  ["package with a component", 'package "P" {\n  component "In" as In\n}', "Add 1 component and 1 package"],
  ["note", "note right of Gateway : hello", "Add note on `API gateway`"],
  ["-->", "Gateway --> Auth : x", "Add connection `API gateway → Auth service`"],
  ["..>", "Gateway ..> Orders", "Add dependency `API gateway → Order service`"],
  ["-(0-", "Gateway -(0- Orders", "Add connection `API gateway → Order service`"],
  ["--(", "Gateway --( Orders", "Add connection `API gateway → Order service`"],
  ["[A] --> [B]", "[Gateway] --> [Orders]", "Add connection `API gateway → Order service`"],
  ["name --> [B]", "Gateway --> [Orders]", "Add connection `API gateway → Order service`"],
  ["() I -- [A]", "() Ia -- [Gateway]", "Add connection `Ia → API gateway`"],
  ["title", "title Hi", 'Add title "Hi"'],
  ["skinparam", "skinparam componentStyle rectangle", "Add skinparam componentStyle rectangle"],
  ["hide", "hide stereotype", "Add `hide stereotype`"],
];

describe("component review", () => {
  it.each(ADDED)("names an added %s", (_form, line, title) => {
    const groups = review(STARTER, withLine(line));
    expect(titles(groups)).toEqual([title]);
    expect(groups[0]!.confidence).toBe("confirmed");
    // Apply selected writes exactly this addition.
    expect(applyAll(STARTER, groups)).toBe(withLine(line));
  });

  it("names a component with ports as one component", () => {
    const groups = review(STARTER, withLine("component C2 {\n  portin p1\n  portout p2\n}"));
    expect(titles(groups)).toEqual(["Add component `C2`"]);
    expect(groups[0]!.confidence).toBe("confirmed");
  });

  it("names removals, renames and edits", () => {
    const without = (find: string) =>
      STARTER.split("\n")
        .filter((line) => !line.includes(find))
        .join("\n");
    expect(titles(review(STARTER, without('"Auth service"')))).toEqual([
      "Remove component `Auth service` from `Services`",
    ]);
    expect(titles(review(STARTER, without("Gateway --> Auth")))).toEqual([
      "Remove connection `API gateway → Auth service`",
    ]);
    expect(titles(review(STARTER, without("CatalogueDb")))).toEqual([
      "Remove database `Catalogue database` from `Cloud platform`",
      "Remove connection `Catalogue service → Catalogue database`",
    ]);
    const renamed = STARTER.replace('"Order service"', '"Order svc"');
    expect(titles(review(STARTER, renamed))).toEqual(["Rename component `Order service` → `Order svc`"]);
    expect(
      titles(review(STARTER, STARTER.replace("Gateway --> Auth : validate token", "Gateway --> Auth : verify"))),
    ).toEqual(["Change connection `API gateway → Auth service`: label"]);
    expect(titles(review(STARTER, STARTER.replace("left to right", "top to bottom")))).toEqual([
      "Change layout direction top to bottom",
    ]);
  });

  it("describes the shorthand forms when they change", () => {
    const before = withLine("[Zed]\n() Iface\n[Zed] --> Iface");
    const renamed = before.replace("[Zed]\n", "[Zeta]\n").replace("[Zed] -->", "[Zeta] -->");
    const groups = review(before, renamed);
    expect(groups.every((group) => group.confidence !== "unclassified")).toBe(true);
    expect(applyAll(before, groups)).toBe(renamed);
  });

  it("applies only the selected groups", () => {
    const edited = STARTER.replace('"Order service"', '"Order svc"').replace(
      "Gateway --> Catalogue : REST",
      "Gateway --> Catalogue : gRPC",
    );
    const groups = review(STARTER, edited);
    expect(groups).toHaveLength(2);
    expect(groups.every((group) => group.confidence === "confirmed")).toBe(true);
    const only = (index: number) => applyReviewGroups(STARTER, groups, new Set([groups[index]!.id]));
    expect(only(0)).toBe(STARTER.replace('"Order service"', '"Order svc"'));
    expect(only(1)).toBe(STARTER.replace("Gateway --> Catalogue : REST", "Gateway --> Catalogue : gRPC"));
    expect(applyAll(STARTER, groups)).toBe(edited);
  });

  it("keeps a block title, a legend and unknown lines unclassified", () => {
    expect(titles(review(STARTER, withLine("title\nMy diagram\nend title")))).toEqual(["Unclassified source change"]);
    expect(titles(review(STARTER, withLine("legend\n[x] done\nendlegend")))).toEqual(["Unclassified source change"]);
    expect(titles(review(STARTER, withLine("this is not a component")))).toEqual(["Unclassified source change"]);
  });
});

describe("normalizeComponentSource", () => {
  it("rewrites the shorthands one line to one line", () => {
    const source = '[A]\n[Long name] as L <<x>>\n() "I" as X\n() J\n[A] --> [Long name] : go\nB -(0- () J';
    const lines = normalizeComponentSource(source).split("\n");
    expect(lines).toEqual([
      'component "A"',
      'component "Long name" as L <<x>>',
      'interface "I" as X',
      'interface "J"',
      '"A" --> "Long name" : go',
      'B -(0- "J"',
    ]);
  });

  it("leaves notes, legends and text lines alone", () => {
    const source = "note right of A\n[inside] note\nend note\ntitle Foo-bar [x]\nlegend\n[a] -- [b]\nendlegend";
    expect(normalizeComponentSource(source)).toBe(source);
  });
});
