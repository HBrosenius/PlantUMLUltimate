import { describe, expect, it } from "vitest";
import { DIAGRAM_KIND_ORDER } from "@plantuml-studio/review-core";
import { diagramKeywords, keywordRepairs } from "./diagram-keyword-repairs";
import { manualErrorGuidance } from "./manual-error-guidance";
import { themePreviewSource } from "./theme-preview-sources";
import { responseFrame } from "./features/ai-edits/eval-scoring";

/**
 * Golden output of the per-kind text tables for every kind (C1, PR 3). The snapshots were written from the tables
 * before they moved into the kind registry; they must not change when a table's home does.
 */
describe("per-kind text tables (golden)", () => {
  it("keeps the theme preview source of every kind", () => {
    expect(Object.fromEntries(DIAGRAM_KIND_ORDER.map((kind) => [kind, themePreviewSource(kind)]))).toMatchSnapshot();
  });

  it("keeps the repair keywords of every kind", () => {
    expect(Object.fromEntries(DIAGRAM_KIND_ORDER.map((kind) => [kind, [...diagramKeywords(kind)]]))).toMatchSnapshot();
  });

  it("repairs a one-letter slip in each kind's keywords the same way", () => {
    const typo = (word: string) => word.slice(0, -1) + (word.endsWith("x") ? "y" : "x");
    const out = Object.fromEntries(
      DIAGRAM_KIND_ORDER.map((kind) => {
        const lines = [...diagramKeywords(kind), "skinparam", "title", "legend"].map((word) => `${typo(word)} Foo`);
        return [kind, keywordRepairs(kind, lines.join("\n")).map((fix) => [fix.from, fix.to, fix.message])];
      }),
    );
    expect(out).toMatchSnapshot();
  });

  it("keeps the example in the manual error guidance of every kind", () => {
    const out = Object.fromEntries(
      DIAGRAM_KIND_ORDER.map((kind) => [
        kind,
        ["unmatched quote in label", "opening and closing tags do not match"].map((message) =>
          manualErrorGuidance(kind, { from: 0, to: 1, severity: "error", message }, []),
        ),
      ]),
    );
    expect(out).toMatchSnapshot();
  });

  it("keeps the start and end lines an AI proposal needs for every kind", () => {
    expect(Object.fromEntries(DIAGRAM_KIND_ORDER.map((kind) => [kind, responseFrame(kind)]))).toMatchSnapshot();
  });
});
