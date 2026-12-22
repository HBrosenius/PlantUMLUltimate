import { describe, expect, it } from "vitest";
import { updateClassRelationship } from "./operations";
import { CLASS_RELATIONSHIP_PATTERN, matchClassDeclaration, parseClassDiagram } from "./parser";

const many = 100_000;
const spaces = " ".repeat(many);
const brackets = "[".repeat(many);
/** A diagram just under the parser's 100,000 character limit. */
const long = (before: string, unit: string, after = "") => before + unit.repeat(99_000) + after;

/** Each of these took seconds or minutes when a regex backtracked; the limit is generous for slow machines. */
function quick(run: () => void) {
  const start = performance.now();
  run();
  expect(performance.now() - start).toBeLessThan(1000);
}

describe("line regexes take linear time", () => {
  it("reads a relationship with a long run of spaces", () => {
    quick(() => expect(CLASS_RELATIONSHIP_PATTERN.exec(`$ ! $:${spaces}x\ny`)).toBeNull());
    quick(() => expect(CLASS_RELATIONSHIP_PATTERN.exec(`A --> B${spaces}:${spaces}x`)?.[6]?.trim()).toBe("x"));
    quick(() => expect(parseClassDiagram(long("A --> B : x", " ", "y")).relationships).toHaveLength(1));
  });
  it("reads a declaration with a long run of spaces", () => {
    quick(() => expect(matchClassDeclaration(`class A${spaces}x`)?.[2]).toBe("A"));
    quick(() => expect(parseClassDiagram(long("class A", " ", "x {")).entities).toHaveLength(1));
    quick(() => expect(parseClassDiagram(long("class A {", " ", "x")).entities).toHaveLength(1));
    quick(() => expect(parseClassDiagram(long("", "\n", "class A")).entities).toHaveLength(1));
  });
  it("reads and restyles an arrow with a long run of brackets", () => {
    quick(() => expect(parseClassDiagram(long("A -", "[", "> B")).relationships).toHaveLength(1));
    const source = `A -${brackets}> B`;
    const range = { from: 0, to: source.length };
    const relationship = { id: "r", from: "a", to: "b", arrow: `-${brackets}>`, kind: "association" as const };
    quick(() =>
      updateClassRelationship(
        source,
        parseClassDiagram(""),
        { ...relationship, sourceRange: range },
        { from: "a", to: "b", kind: "association", color: "red" },
      ),
    );
  });
});
