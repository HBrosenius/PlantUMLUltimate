import { describe, expect, it } from "vitest";
import { CLASS_KINDS } from "./keywords";
import {
  classMemberInput,
  deleteClassEntity,
  deleteClassMember,
  deleteClassRelationship,
  insertClassEntity,
  insertClassMember,
  insertClassRelationship,
  moveClassEntityToPackage,
  reorderClassEntity,
  reorderClassMember,
  updateClassEntity,
  updateClassMember,
  updateClassRelationship,
  type ClassEntityInput,
} from "./operations";
import { parseClassDiagram } from "./parser";
import { collectClassSymbolOccurrences } from "./symbols";

const uml = (...lines: string[]) => ["@startuml", ...lines, "@enduml", ""].join("\n");
const keyword = (kind: string) => (kind === "static" ? "static class" : kind === "abstract" ? "abstract class" : kind);
const input = (source: string, index = 0): ClassEntityInput => {
  const entity = parseClassDiagram(source).entities[index]!;
  return {
    kind: entity.kind,
    label: entity.label,
    ...(entity.alias ? { alias: entity.alias } : {}),
    ...(entity.generic ? { generic: entity.generic } : {}),
    ...(entity.stereotype ? { stereotype: entity.stereotype } : {}),
    ...(entity.color ? { color: entity.color } : {}),
    members: entity.members.map((member) => member.text),
  };
};
const update = (source: string, value: Partial<ClassEntityInput>, index = 0) => {
  const document = parseClassDiagram(source);
  return updateClassEntity(source, document, document.entities[index]!, { ...input(source, index), ...value });
};
/** The lines of `after` that differ from `before`, when both have the same number of lines. */
const changed = (before: string, after: string) => {
  const left = before.split("\n");
  const right = after.split("\n");
  expect(right).toHaveLength(left.length);
  return right.filter((line, index) => line !== left[index]);
};

describe("declaration keywords", () => {
  for (const kind of CLASS_KINDS) {
    const word = keyword(kind);
    const source = uml(
      "' keep",
      `+${word.toUpperCase()} "Long name" as Foo<T> <<S>> #pink {`,
      "  ' comment",
      "  bar : int",
      "",
      "  baz()",
      "}",
      "class Other",
      "  Foo --> Other : uses",
      "note left of Foo : hi",
    );

    it(`reads ${word} with every decoration`, () => {
      const document = parseClassDiagram(source);
      expect(document.diagnostics).toEqual([]);
      expect(document.unknown).toEqual([]);
      expect(document.entities[0]).toMatchObject({
        kind,
        label: "Long name",
        alias: "Foo",
        generic: "T",
        stereotype: "S",
        color: "#pink",
      });
      expect(document.entities[0]!.members.map((member) => member.kind)).toEqual(["field", "method"]);
    });

    it(`keeps every other line when ${word} is edited`, () => {
      const document = parseClassDiagram(source);
      const [entity, other] = document.entities;
      expect(update(source, {})).toBe(source);
      expect(changed(source, update(source, { label: "New name" }))).toEqual([
        `+${word.toUpperCase()} "New name" as Foo<T> <<S>> #pink {`,
      ]);
      expect(changed(source, update(source, { alias: "Bar" }))).toEqual([
        `+${word.toUpperCase()} "Long name" as Bar<T> <<S>> #pink {`,
        "  Bar --> Other : uses",
        "note left of Bar : hi",
      ]);
      expect(changed(source, update(source, { color: "red", stereotype: "R", generic: "U" }))).toEqual([
        `+${word.toUpperCase()} "Long name" as Foo<U> <<R>> #red {`,
      ]);
      expect(changed(source, update(source, { color: "", stereotype: "", generic: "" }))).toEqual([
        `+${word.toUpperCase()} "Long name" as Foo {`,
      ]);
      const [bar, baz] = entity!.members;
      expect(changed(source, updateClassMember(source, bar!, { ...classMemberInput(bar!), name: "qux" }))).toEqual([
        "  qux: int",
      ]);
      expect(updateClassMember(source, bar!, classMemberInput(bar!))).toBe(source);
      expect(insertClassMember(source, entity!, { kind: "field", name: "z" })).toBe(
        source.replace("  baz()\n", "  baz()\n  z\n"),
      );
      expect(deleteClassMember(source, entity!, bar!)).toBe(source.replace("  bar : int\n", ""));
      expect(changed(source, reorderClassMember(source, bar!, baz!))).toEqual(["  baz()", "  bar : int"]);
      expect(deleteClassEntity(source, document, entity!)).toBe(uml("' keep", "class Other"));
      expect(insertClassRelationship(source, document, { from: other!.id, to: entity!.id, kind: "association" })).toBe(
        source.replace("@enduml", "Other --> Foo\n@enduml"),
      );
      const moved = reorderClassEntity(source, entity!, other!, "after");
      expect(moved.split("\n").sort()).toEqual(source.split("\n").sort());
    });

    it(`writes a new ${word}`, () => {
      const next = insertClassEntity(uml(), { kind, label: "A", members: [] });
      expect(next).toContain(`${word} "A"`);
      expect(parseClassDiagram(next).entities[0]!.kind).toBe(kind);
    });

    it(`does not read a relationship or member of a class called ${word} as a declaration`, () => {
      if (word.includes(" ")) return;
      for (const line of [
        `${word} --> A`,
        `${word} <|-- A`,
        `${word} ||--o{ A`,
        `${word} }o..|| A : x`,
        `${word} "1" --> "2" A`,
        `${word} --> A : uses`,
        `${word} : id int`,
      ]) {
        const document = parseClassDiagram(uml("class A", line));
        expect(
          document.entities.map((item) => item.label),
          line,
        ).toEqual(["A"]);
        expect(document.relationships, line).toHaveLength(line.includes(": id") ? 0 : 1);
        expect(document.diagnostics, line).toEqual([]);
      }
    });
  }

  it("changes only the keyword when the type changes", () => {
    const source = uml("struct A extends B {", "}");
    expect(update(source, { kind: "static" })).toBe(source.replace("struct", "static class"));
  });

  it("leaves circle, diamond, json, object and map unread", () => {
    const document = parseClassDiagram(uml("circle a", "diamond b", "object c"));
    expect(document.entities).toEqual([]);
  });

  it("reads a stereotype without taking it for a generic, and ignores its spot colour", () => {
    const entity = parseClassDiagram(uml("class A <<(T,#FF0000) tbl>>")).entities[0]!;
    expect(entity).toMatchObject({ stereotype: "(T,#FF0000) tbl" });
    expect(entity.generic).toBeUndefined();
    expect(entity.color).toBeUndefined();
  });

  it("does not take a member of a one-line body for a colour", () => {
    const source = uml("class A { #id }");
    expect(parseClassDiagram(source).entities[0]!.color).toBeUndefined();
    expect(update(source, { color: "red" })).toBe(uml("class A #red { #id }"));
  });

  it("reads and renames the alias-first form", () => {
    const source = uml('entity cust as "Customer account"', "cust ||--o{ Order");
    expect(parseClassDiagram(source).entities[0]).toMatchObject({ label: "Customer account", alias: "cust" });
    expect(changed(source, update(source, { label: "Client" }))).toEqual(['entity cust as "Client"']);
    const symbols = collectClassSymbolOccurrences(source, parseClassDiagram(source));
    expect(symbols.map((item) => source.slice(item.range.from, item.range.to))).toEqual([
      "cust",
      "Customer account",
      "cust",
    ]);
  });

  it("finds a name that is part of its keyword", () => {
    const source = uml("record rec");
    const [symbol] = collectClassSymbolOccurrences(source, parseClassDiagram(source));
    expect(symbol!.range.from).toBe(source.indexOf("rec\n"));
  });

  it("parses hostile lines in linear time", () => {
    const started = performance.now();
    parseClassDiagram(
      uml(
        `record ${" ".repeat(20_000)}`,
        `record a ${"<<".repeat(10_000)}`,
        "class A {",
        `${"*".repeat(30_000)}`,
        `-- ${" ".repeat(20_000)}x`,
        "}",
      ),
    );
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});

describe("{field} and {method}", () => {
  const member = (line: string) => parseClassDiagram(uml("class A {", line, "}")).entities[0]!.members[0]!;

  it("decides the kind and is not part of the name", () => {
    expect(member("{field} t : VARCHAR(255)")).toMatchObject({ kind: "field", name: "t", type: "VARCHAR(255)" });
    expect(member("{static} {field} x : f(1)")).toMatchObject({ kind: "field", name: "x", isStatic: true });
    expect(member("+{field} y : g(2)")).toMatchObject({ kind: "field", name: "y", visibility: "+" });
    expect(member("{FIELD} f(1)")).toMatchObject({ kind: "field", name: "f(1)" });
    expect(member("{method} m")).toMatchObject({ kind: "method", name: "m", bare: true });
    expect(member("{method} n : int")).toMatchObject({ kind: "method", name: "n", type: "int" });
    expect(member("u : VARCHAR(255)")).toMatchObject({ kind: "field", name: "u" });
  });

  it("survives edits", () => {
    for (const [line, expected] of [
      ["{field} t : int", "{field} u: int"],
      ["+{field} t : g(2)", "{field} +u: g(2)"],
      ["{method} t", "{method} u"],
      ["{method} t()", "{method} u()"],
      ["t : VARCHAR(255)", "{field} u: VARCHAR(255)"],
    ]) {
      const source = uml("class A {", `  ${line}`, "}");
      const found = parseClassDiagram(source).entities[0]!.members[0]!;
      expect(updateClassMember(source, found, { ...classMemberInput(found), name: "u" })).toBe(
        source.replace(line!, expected!),
      );
      expect(updateClassMember(source, found, classMemberInput(found))).toBe(source);
    }
  });

  it("is added to a new field whose text has parentheses", () => {
    const source = uml("class A {", "}");
    const entity = parseClassDiagram(source).entities[0]!;
    expect(insertClassMember(source, entity, { kind: "field", name: "t", type: "VARCHAR(255)" })).toContain(
      "  {field} t: VARCHAR(255)\n",
    );
    expect(insertClassMember(source, entity, { kind: "method", name: "t", type: "int" })).toContain("  t(): int\n");
    expect(
      insertClassEntity(uml(), { kind: "entity", label: "B", members: ["id : DECIMAL(10,2)", "f(a: int): int"] }),
    ).toContain("  {field} id : DECIMAL(10,2)\n  f(a: int): int\n");
  });
});

describe("entity-relationship bodies", () => {
  const source = uml(
    "entity a {",
    "  * id : int <<PK>>",
    "  --",
    "  *ref: int",
    "  ..",
    "  * flag",
    "  ==",
    "  __ audit __",
    "  -- more : (x) --",
    "  name : text",
    "  +*odd : int",
    "}",
  );
  const members = () => parseClassDiagram(source).entities[0]!.members;

  it("keeps `*` out of the name and separators raw", () => {
    expect(members().map((item) => [item.kind, item.name ?? item.text, item.required ?? false])).toEqual([
      ["field", "id", true],
      ["raw", "--", false],
      ["field", "ref", true],
      ["raw", "..", false],
      ["field", "flag", true],
      ["raw", "==", false],
      ["raw", "__ audit __", false],
      ["raw", "-- more : (x) --", false],
      ["field", "name", false],
      ["raw", "+*odd : int", false],
    ]);
    expect(parseClassDiagram(uml("class A {", "**bold**", "}")).entities[0]!.members[0]!.required).toBeUndefined();
  });

  it("survives every edit and reorder", () => {
    for (const item of members()) expect(updateClassMember(source, item, classMemberInput(item))).toBe(source);
    const [id, , ref, , flag] = members();
    const rename = (item: typeof id) => updateClassMember(source, item!, { ...classMemberInput(item!), name: "n" });
    expect(changed(source, rename(id))).toEqual(["  * n : int <<PK>>"]);
    expect(changed(source, rename(ref))).toEqual(["  *n: int"]);
    expect(changed(source, rename(flag))).toEqual(["  * n"]);
    expect(changed(source, updateClassMember(source, id!, { ...classMemberInput(id!), required: false }))).toEqual([
      "  id: int <<PK>>",
    ]);
    const entity = parseClassDiagram(source).entities[0]!;
    for (const item of members()) {
      const next = deleteClassMember(source, entity, item);
      expect(next.split("\n")).toHaveLength(source.split("\n").length - 1);
    }
    for (let index = 1; index < members().length; index += 1) {
      const next = reorderClassMember(source, members()[index]!, members()[index - 1]!);
      expect(next.split("\n").sort()).toEqual(source.split("\n").sort());
    }
    expect(update(source, { label: "b" })).toBe(source.replace("entity a", "entity b"));
    expect(insertClassMember(source, entity, { kind: "field", name: "z", required: true })).toBe(
      source.replace("\n}", "\n  * z\n}"),
    );
  });

  it("moves an entity into a package without touching its body", () => {
    const text = uml("package p {", "}", "entity a {", "  * id", "  --", "}");
    const document = parseClassDiagram(text);
    expect(moveClassEntityToPackage(text, document, document.entities[0]!, "p")).toBe(
      uml("package p {", "entity a {", "  * id", "  --", "}", "}"),
    );
  });
});

describe("crow's-foot relationships", () => {
  const arrows = ["||--o{", "}o..||", "|o--o|", "}|--|{", "||-up-o{", "||..||", "}o--o{"];

  for (const arrow of arrows) {
    it(`keeps the ends of ${arrow}`, () => {
      const source = uml("entity A", "entity B", "package p {", `  A ${arrow} B : has`, "}");
      const document = parseClassDiagram(source);
      const relation = document.relationships[0]!;
      expect(relation.kind).toBe("association");
      const value = {
        from: relation.from,
        to: relation.to,
        kind: relation.kind,
        label: "has",
        arrow: relation.arrow,
      };
      const apply = (next: Partial<Parameters<typeof updateClassRelationship>[3]>) =>
        updateClassRelationship(source, document, relation, { ...value, ...next });
      expect(apply({})).toBe(source);
      expect(apply({ arrow: undefined })).toBe(source);
      expect(changed(source, apply({ label: "owns", fromMultiplicity: "1" }))).toEqual([`  A "1" ${arrow} B : owns`]);
      const styled = apply({ arrow: undefined, color: "red", lineStyle: "dashed" });
      const drawn = arrow.replace(/[-.]/, "$&[#red,dashed]");
      expect(changed(source, styled)).toEqual([`  A ${drawn} B : has`]);
      const again = parseClassDiagram(styled);
      expect(updateClassRelationship(styled, again, again.relationships[0]!, { ...value, arrow: undefined })).toBe(
        source,
      );
      expect(changed(source, apply({ arrow: undefined, kind: "composition" }))).toEqual(["  A *--> B : has"]);
    });
  }

  it("keeps the authored spelling of endpoints that no line declares", () => {
    const source = uml("User ||--o{ Order");
    const document = parseClassDiagram(source);
    const relation = document.relationships[0]!;
    expect(
      updateClassRelationship(source, document, relation, {
        from: relation.from,
        to: relation.to,
        kind: relation.kind,
        label: "places",
        arrow: relation.arrow,
      }),
    ).toBe(uml("User ||--o{ Order : places"));
    expect(deleteClassRelationship(source, relation, document)).toBe(uml());
  });
});
