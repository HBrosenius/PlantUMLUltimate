import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { braceIssues } from "./diagram-brace-issues";
import { quoteIssues } from "./diagram-quote-issues";
import { statementIssues } from "./diagram-statement-issues";

// Real state sources from the S0 spike: none of them has a problem, so none may be flagged.
const dir = join(process.cwd(), "tests/fixtures/state-svg");
const fixtures = readdirSync(dir).filter((name) => name.endsWith(".puml"));

const apply = (source: string, issue: { from: number; to: number; replacement?: string }) =>
  source.slice(0, issue.from) + (issue.replacement ?? "") + source.slice(issue.to);

describe("state quote, brace and statement checks", () => {
  it("finds the S0 fixtures", () => expect(fixtures.length).toBeGreaterThan(10));

  for (const name of fixtures)
    it(`raises nothing on ${name}`, () => {
      const source = readFileSync(join(dir, name), "utf8");
      expect(quoteIssues("state", source)).toEqual([]);
      expect(braceIssues("state", source)).toEqual([]);
      expect(statementIssues("state", source)).toEqual([]);
    });

  it("repairs a state name that is missing its closing quote", () => {
    const source = '@startuml\nstate "Long name as L\n[*] --> L\n@enduml';
    const [issue] = quoteIssues("state", source);
    expect(issue).toMatchObject({
      message: "Quoted state name has an unmatched quote",
      label: "Add missing closing quote",
    });
    expect(apply(source, issue!)).toBe('@startuml\nstate "Long name" as L\n[*] --> L\n@enduml');
  });

  it("reports an unmatched quote without a repair when the fix is unclear", () => {
    const source = '@startuml\nstate L as "Long name\n@enduml';
    const [issue] = quoteIssues("state", source);
    expect(issue).toBeDefined();
    expect(issue!.replacement).toBeUndefined();
  });

  it("leaves quotes in descriptions, transition labels, notes and comments alone", () => {
    const source = [
      "@startuml",
      'state A : the 5" pipe',
      'A --> B : say "hi',
      "note right of A",
      '  a "quote',
      "end note",
      "' state \"B",
      "@enduml",
    ].join("\n");
    expect(quoteIssues("state", source)).toEqual([]);
  });

  it("removes a duplicated opening brace, on the line and on the next one", () => {
    const doubled = "@startuml\nstate A {{\n  [*] --> B\n}\n@enduml";
    const [issue] = braceIssues("state", doubled);
    expect(apply(doubled, issue!)).toBe("@startuml\nstate A {\n  [*] --> B\n}\n@enduml");
    const next = "@startuml\nstate A {\n{\n  [*] --> B\n}\n@enduml";
    expect(apply(next, braceIssues("state", next)[0]!)).toBe("@startuml\nstate A {\n  [*] --> B\n}\n@enduml");
  });

  it("adds the opening brace of an indented block that is closed", () => {
    const source = "@startuml\nstate A\n  [*] --> B\n}\n@enduml";
    const [issue] = braceIssues("state", source);
    expect(issue?.label).toBe("Add missing opening brace");
    expect(apply(source, issue!)).toBe("@startuml\nstate A {\n  [*] --> B\n}\n@enduml");
  });

  it("does not take a state with a description for a composite", () => {
    const source = "@startuml\nstate A : text\n  B : more\n@enduml";
    expect(braceIssues("state", source)).toEqual([]);
  });

  it("reports a bare declaration, a transition with one end missing and a missing arrow", () => {
    const source = ["@startuml", "state", "state A", "state B", "A -->", "--> B", "A B : go", "@enduml"].join("\n");
    const issues = statementIssues("state", source);
    expect(issues.map((issue) => issue.message)).toEqual([
      "Incomplete declaration; specify a name",
      "Incomplete transition; specify both endpoints",
      "Incomplete transition; specify both endpoints",
      "Missing transition arrow between declared states",
    ]);
    expect(apply(source, issues[3]!)).toContain("A --> B : go");
  });

  it("leaves directives the parser keeps as written alone", () => {
    const source = "@startuml\nscale 1.5\nhide footbox\nskinparam state {\n  BackgroundColor red\n}\nstate A\n@enduml";
    expect(statementIssues("state", source)).toEqual([]);
  });

  it("does not look inside an !if or procedure", () => {
    const source = '@startuml\n!procedure Make()\nstate\nstate "x\n!endprocedure\nstate A\n@enduml';
    expect(statementIssues("state", source)).toEqual([]);
    expect(quoteIssues("state", source)).toEqual([]);
  });
});
