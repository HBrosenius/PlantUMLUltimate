import { describe, expect, it } from "vitest";
import stateExamples from "../../../tests/fixtures/official-plantuml/state.json";
import { parseState } from "./parser";

// Review snapshot changes as compatibility changes, not automatic baseline updates.
describe("official PlantUML state example audit", () => {
  it("parses every example without errors and snapshots what is preserved as written", () => {
    expect(stateExamples.examples.length).toBe(45);
    const results = stateExamples.examples.map((source, index) => {
      const parsed = parseState(source);
      const line = (offset: number) => source.slice(0, offset).split("\n").length;
      return {
        example: index + 1,
        errors: parsed.diagnostics.filter((item) => item.severity === "error").map((item) => item.message),
        preserved: parsed.unknown.map((item) => ({ line: line(item.range.from), text: item.text })),
      };
    });
    for (const result of results) expect(result.errors, `state example ${result.example}`).toEqual([]);
    expect(results).toMatchSnapshot();
  });

  it("keeps the source byte for byte through a CRLF round trip of the parser ranges", () => {
    for (const source of stateExamples.examples) {
      const crlf = source.replaceAll("\n", "\r\n");
      const parsed = parseState(crlf);
      for (const item of parsed.unknown)
        expect(crlf.slice(item.range.from, item.range.to).replaceAll("\r\n", "\n")).toBe(item.text);
      for (const transition of parsed.transitions)
        expect(crlf.slice(transition.arrowRange.from, transition.arrowRange.to)).toBe(transition.arrow);
    }
  });
});
