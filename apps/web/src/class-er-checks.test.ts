import { CompletionContext } from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { parseClassDiagram } from "@plantuml-studio/diagram-class";
import { detectDiagramKind } from "@plantuml-studio/review-core";
import { classCompletions } from "./class-language";
import { analyzeDiagram } from "./diagram-diagnostics";
import { formatRulesFor, formatSource } from "./source-format";

const uml = (...lines: string[]) => ["@startuml", ...lines, "@enduml", ""].join("\n");

export const ER_SOURCES = {
  shop: uml(
    "hide circle",
    "skinparam linetype ortho",
    'entity "User" as users {',
    "  * id : int <<PK>>",
    "  --",
    "  * email : VARCHAR(255)",
    "  name : text",
    "}",
    'entity "Order line" as lines {',
    "  *order_id : int <<FK>>",
    "  ..",
    "  quantity : int",
    "  ==",
    "  __ audit __",
    "  {field} created : timestamp(3)",
    "}",
    "users ||--o{ lines : places",
  ),
  crows: uml(
    "entity Titles {",
    "  * id",
    "}",
    "entity Packages {",
    "  * id : int",
    "}",
    "entity Records",
    "Titles ||--o{ Packages",
    "Packages }o..|| Records : has",
    'Records "1" |o--o| "many" Titles',
    "Titles }|--|{ Records",
  ),
  keywordNames: uml(
    "entity record {",
    "  * id : int",
    "}",
    "entity entity {",
    "  * id : int",
    "}",
    "record ||--o{ entity",
    "entity }o--|| record",
    "record : note : text",
  ),
  aliasFirst: uml('entity cust as "Customer account" {', "  * id : int", "}", 'cust ||..o{ "Invoice"'),
  newKeywords: uml(
    "struct Point {",
    "  x : int",
    "}",
    "record Range<T>",
    "exception Failure extends Base",
    "protocol Drawable",
    "dataclass Item",
    "metaclass Meta",
    "stereotype Tag",
    "static class Util",
  ),
};

describe("entity-relationship sources in the Class editor", () => {
  for (const [name, source] of Object.entries(ER_SOURCES)) {
    it(`opens ${name} as Class without warnings`, () => {
      expect(detectDiagramKind(source)).toBe("class");
      expect(parseClassDiagram(source).diagnostics).toEqual([]);
      expect(analyzeDiagram("class", source).diagnostics).toEqual([]);
    });
  }

  it("formats bodies with `*`, separators, {field} and crow's feet", async () => {
    await formatRulesFor("class");
    for (const source of [ER_SOURCES.shop, ER_SOURCES.crows]) {
      const result = formatSource("class", source);
      expect(result.reason).toBe("No supported whitespace changes are needed.");
      expect(result.source).toBe(source);
    }
  });
});

describe("class keywords as names in the source checks", () => {
  it("does not take a crow's-foot relationship for a block or a misspelled keyword", () => {
    const source = uml("record ||--o{ entity", "Titles : id", "Notes }o--|| record", "clas Order");
    const issues = analyzeDiagram("class", source).diagnostics.map((item) => item.from);
    // The checks still reach the lines after a relationship: the misspelled one is reported.
    expect(issues).toEqual([source.indexOf("clas Order")]);
  });

  it("completes, and offers to complete, the new keywords", () => {
    const source = uml("struct Point {", "}", "static class Util");
    const state = EditorState.create({ doc: source });
    const result = classCompletions(new CompletionContext(state, source.indexOf("@enduml"), true))!;
    expect(result.options.map((item) => item.label)).toEqual(
      expect.arrayContaining(["entity", "struct", "record", "static class"]),
    );
  });
});
