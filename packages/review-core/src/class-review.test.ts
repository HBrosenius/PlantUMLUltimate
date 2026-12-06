import { describe, expect, it } from "vitest";
import { applyReviewGroups, buildReviewGroups, type ReviewGroup } from "./semantic-review";

const wrap = (body: string) => `@startuml\n${body}\n@enduml`;

const BASE = [
  "class User {",
  "  +id: Long",
  "  +name: String",
  "  +login(password: String): Boolean",
  "}",
  "class Order {",
  "  +total: Money",
  "}",
  "interface Payable",
  "User --> Order : places",
  "Order ..> Payable",
].join("\n");

const run = (before: string, after: string): ReviewGroup[] => buildReviewGroups(wrap(before), wrap(after), "class");
const titles = (groups: ReviewGroup[]) => groups.map((group) => group.title);
const applyAll = (before: string, groups: ReviewGroup[]) =>
  applyReviewGroups(wrap(before), groups, new Set(groups.map((group) => group.id)));

describe("class review", () => {
  it("adds and removes an entity with its body", () => {
    const added = run(BASE, `${BASE}\nclass Invoice {\n  +number: String\n}`);
    expect(titles(added)).toEqual(["Add class `Invoice`"]);
    expect(added[0]!.confidence).toBe("confirmed");
    expect(added[0]!.rightTargets).toEqual([expect.objectContaining({ kind: "class-entity", label: "Invoice" })]);
    expect(added[0]!.detail).toContain("1 member");
    expect(applyAll(BASE, added)).toBe(wrap(`${BASE}\nclass Invoice {\n  +number: String\n}`));
    const removed = run(
      BASE,
      BASE.replace("class Order {\n  +total: Money\n}\n", "").replace(
        "User --> Order : places\nOrder ..> Payable",
        "Payable",
      ),
    );
    expect(titles(removed)).toContain("Remove class `Order`");
  });

  it("describes a changed kind, stereotype and generic", () => {
    expect(titles(run(BASE, BASE.replace("interface Payable", "abstract class Payable")))).toEqual([
      "Change `Payable` from interface to abstract class",
    ]);
    const stereotype = run(BASE, BASE.replace("class Order {", "class Order <<Entity>> {"));
    expect(titles(stereotype)).toEqual(["Change class `Order`: stereotype"]);
    expect(stereotype[0]!.detail).toContain('stereotype set to "Entity"');
    expect(titles(run(BASE, BASE.replace("class Order {", "class Order<T> {")))).toEqual([
      "Change class `Order`: generic",
    ]);
  });

  it("reports siblings that only change order as a reorder", () => {
    const reordered = wrap(
      [
        "class Order {",
        "  +total: Money",
        "}",
        "class User {",
        "  +id: Long",
        "  +name: String",
        "  +login(password: String): Boolean",
        "}",
        "interface Payable",
        "User --> Order : places",
        "Order ..> Payable",
      ].join("\n"),
    );
    const groups = buildReviewGroups(wrap(BASE), reordered, "class");
    expect(groups.length).toBeGreaterThan(0);
    for (const group of groups) {
      expect(group.title).toBe("Reorder or reformat class declarations");
      expect(group.leftTargets).toEqual([]);
    }
  });

  it("reports reordered members as a reorder, not an add and a remove", () => {
    const after = BASE.replace("  +id: Long\n  +name: String", "  +name: String\n  +id: Long");
    const groups = run(BASE, after);
    expect(titles(groups).every((title) => title === "Reorder or reformat class declarations")).toBe(true);
    expect(groups.some((group) => group.confidence === "confirmed" || group.confidence === "probable")).toBe(true);
    expect(groups.every((group) => group.rightTargets.length === 0)).toBe(true);
    expect(applyAll(BASE, groups)).toBe(wrap(after));
  });

  it("describes added, removed and changed members per entity", () => {
    const added = run(BASE, BASE.replace("  +name: String", "  +name: String\n  +email: String"));
    expect(titles(added)).toEqual(["Add field `+email: String` to `User`"]);
    expect(added[0]!.rightTargets).toEqual([expect.objectContaining({ kind: "class-entity", label: "User" })]);
    const removed = run(BASE, BASE.replace("  +name: String\n", ""));
    expect(titles(removed)).toEqual(["Remove field `+name: String` from `User`"]);
    const method = run(
      BASE,
      BASE.replace("  +login(password: String): Boolean", "  +login(password: String): Boolean\n  +logout()"),
    );
    expect(titles(method)).toEqual(["Add method `+logout()` to `User`"]);
  });

  it("describes a member signature change", () => {
    const type = run(BASE, BASE.replace("+id: Long", "+id: UUID"));
    expect(titles(type)).toEqual(["Change field `id` of `User`: type"]);
    expect(type[0]!.detail).toBe('type "Long" → "UUID".');
    const visibility = run(BASE, BASE.replace("+name: String", "-name: String"));
    expect(titles(visibility)).toEqual(["Change field `name` of `User`: visibility"]);
    const params = run(BASE, BASE.replace("login(password: String)", "login(password: String, otp: String)"));
    expect(titles(params)).toEqual(["Change method `login` of `User`: parameters"]);
    const modifier = run(BASE, BASE.replace("+id: Long", "{static} +id: Long"));
    expect(titles(modifier)).toEqual(["Change field `id` of `User`: static"]);
  });

  it("recognises a renamed member", () => {
    const groups = run(BASE, BASE.replace("+name: String", "+fullName: String"));
    expect(titles(groups)).toEqual(["Rename field `name` → `fullName` in `User`"]);
  });

  it("renames an entity with its members and updates the relations that mention it", () => {
    const after = BASE.replaceAll("Order", "Purchase");
    const groups = run(BASE, after);
    expect(titles(groups).every((title) => title.startsWith("Rename class `Order` → `Purchase`"))).toBe(true);
    expect(groups.every((group) => group.confidence !== "unclassified")).toBe(true);
    const rename = groups.find((group) => group.title.startsWith("Rename"))!;
    expect(rename.leftTargets).toEqual([expect.objectContaining({ label: "Order" })]);
    expect(rename.rightTargets).toEqual([expect.objectContaining({ label: "Purchase" })]);
    expect(applyAll(BASE, groups)).toBe(wrap(after));
  });

  it("does not guess a rename when two entities could match", () => {
    const before = "class A {\n  +x: int\n}\nclass B {\n  +x: int\n}";
    const after = "class C {\n  +x: int\n}\nclass D {\n  +x: int\n}";
    const groups = run(before, after);
    expect(groups.flatMap((group) => group.title)).not.toContain("Rename class `A` → `C`");
    expect(titles(groups).join(" ")).toMatch(/Remove|Add/);
  });

  it("describes relation changes: type, label, multiplicity, direction", () => {
    const type = run(BASE, BASE.replace("User --> Order : places", "User *-- Order : places"));
    expect(titles(type)).toEqual(["Change composition `User → Order`: type"]);
    expect(type[0]!.detail).toBe("type association → composition.");
    const label = run(BASE, BASE.replace(": places", ": owns"));
    expect(titles(label)).toEqual(["Change association `User → Order`: label"]);
    const multiplicity = run(BASE, BASE.replace("User --> Order : places", 'User "1" --> "*" Order : places'));
    expect(titles(multiplicity)[0]).toContain("multiplicity");
    const reversed = run(BASE, BASE.replace("User --> Order : places", "Order --> User : places"));
    expect(titles(reversed)).toEqual(["Reverse association `Order → User`"]);
  });

  it("treats the two spellings of one inheritance as the same relation", () => {
    const before = BASE.replace("User --> Order : places", "User --> Order : places\nAdmin --|> User");
    const after = BASE.replace("User --> Order : places", "User --> Order : places\nUser <|-- Admin");
    const groups = run(before, after);
    expect(groups.every((group) => group.title === "Reorder or reformat class declarations")).toBe(true);
  });

  it("adds and removes relations", () => {
    expect(titles(run(BASE, `${BASE}\nUser <|-- Admin`))).toEqual(["Add inheritance `Admin → User`"]);
    expect(titles(run(BASE, BASE.replace("Order ..> Payable", "")))).toEqual(["Remove dependency `Order → Payable`"]);
  });

  it("reconnects a labelled relation", () => {
    const groups = run(BASE, BASE.replace("User --> Order : places", "Payable --> Order : places"));
    expect(titles(groups)).toEqual(["Reconnect association `User → Order` to `Payable → Order`"]);
  });

  it("describes a package that wraps an entity and the move into it", () => {
    const after = BASE.replace(
      "class Order {\n  +total: Money\n}",
      "package shop {\n  class Order {\n    +total: Money\n  }\n}",
    );
    const groups = run(BASE, after);
    expect(groups.map((group) => group.detail).join(" ")).toContain("Move `Order` into `shop`");
    expect(groups.every((group) => group.confidence !== "unclassified")).toBe(true);
    expect(applyAll(BASE, groups)).toBe(wrap(after));
  });

  it("moves an entity from one package to another", () => {
    const before = "package a {\n  class X\n}\npackage b {\n  class Y\n}";
    const after = "package a {\n}\npackage b {\n  class Y\n  class X\n}";
    const groups = run(before, after);
    expect(titles(groups).join(" | ")).toContain("Move `X` from `a` into `b`");
  });

  it("adds, removes and renames packages", () => {
    const before = "package core {\n  class A\n}";
    expect(titles(run(before, `${before}\npackage extra {\n  class B\n}`))).toEqual(["Add 1 class and 1 package"]);
    expect(titles(run(`${before}\npackage extra {\n  class B\n}`, before))).toEqual(["Remove 1 class and 1 package"]);
    const renamed = run(before, before.replace("package core", "package kernel"));
    expect(titles(renamed)).toEqual(["Rename package `core` → `kernel`"]);
    const kind = run(before, before.replace("package core", "namespace core"));
    expect(titles(kind)).toEqual(["Change namespace `core`: kind"]);
  });

  it("describes a note added, removed and edited", () => {
    const withNote = `${BASE}\nnote right of User : first`;
    expect(titles(run(BASE, withNote))).toEqual(["Add note on `User`"]);
    expect(titles(run(withNote, BASE))).toEqual(["Remove note on `User`"]);
    const edited = run(withNote, withNote.replace("first", "second"));
    expect(titles(edited)).toEqual(["Edit note on `User`"]);
    expect(edited[0]!.detail).toContain('text "first" → "second"');
    const multiline = `${BASE}\nnote left of Order\n  line one\nend note`;
    expect(titles(run(multiline, multiline.replace("line one", "line two")))).toEqual(["Edit note on `Order`"]);
  });

  it("treats whitespace-only edits and comments as no semantic change", () => {
    const groups = run(BASE, BASE.replace("+id: Long", "  +id:   Long"));
    expect(titles(groups)).toEqual(["Reorder or reformat class declarations"]);
    expect(groups[0]!.confidence).toBe("confirmed");
    expect(titles(run(`' old\n${BASE}`, `' new\n${BASE}`))).toEqual(["Edit comments or blank lines"]);
    expect(titles(run(BASE, `${BASE}\n\n`))).toEqual(["Edit comments or blank lines"]);
  });

  it("keeps title, skinparam and hide lines as an unclassified change", () => {
    const groups = run(BASE, `title Shop\n${BASE}`);
    expect(titles(groups)).toEqual(["Unclassified source change"]);
    expect(groups[0]!.confidence).toBe("unclassified");
    expect(titles(run(BASE, `skinparam classAttributeIconSize 0\n${BASE}`))).toEqual(["Unclassified source change"]);
    expect(titles(run(BASE, `${BASE}\nhide empty members`))).toEqual(["Unclassified source change"]);
  });

  it("combines changes in one hunk under a summary title", () => {
    const after = BASE.replace("  +name: String", "  +name: String\n  +email: String\n  +phone: String").replace(
      "+total: Money",
      "+total: Money",
    );
    const groups = run(BASE, after);
    expect(titles(groups)).toEqual(["Add 2 fields"]);
    expect(groups[0]!.detail).toContain("Add field `+email: String` to `User`");
  });

  it("falls back to line review when a side does not parse", () => {
    const groups = buildReviewGroups(wrap("class A {\n  +x: int"), wrap("class A {\n  +x: int\n  +y: int"), "class");
    expect(titles(groups)).toEqual(["Unclassified source change"]);
    const include = buildReviewGroups(
      wrap(`!include other.puml\n${BASE}`),
      wrap(`!include other.puml\n${BASE}\nclass Z`),
      "class",
    );
    expect(titles(include)).toEqual(["Unclassified source change"]);
    const empty = buildReviewGroups(wrap(""), wrap("class Z"), "class");
    expect(titles(empty)).toEqual(["Unclassified source change"]);
  });

  it("marks changes inside !if blocks as probable", () => {
    const before = `${BASE}\n!if %true()\nclass Debug\n!endif`;
    const after = `${BASE}\n!if %true()\nclass Debug {\n  +level: int\n}\n!endif`;
    const groups = run(before, after);
    expect(groups.length).toBe(1);
    expect(groups[0]!.confidence).toBe("probable");
    expect(groups[0]!.detail).toContain("!if");
  });

  it("applies each group on its own", () => {
    const after = BASE.replace("+id: Long", "+id: UUID").replace(
      "Order ..> Payable",
      "Order ..> Payable\nUser ..> Payable",
    );
    const groups = run(BASE, after);
    expect(groups).toHaveLength(2);
    expect(applyReviewGroups(wrap(BASE), groups, new Set([groups[0]!.id]))).toBe(
      wrap(BASE.replace("+id: Long", "+id: UUID")),
    );
    expect(applyAll(BASE, groups)).toBe(wrap(after));
  });
});
