import { describe, expect, it } from "vitest";
import { parseKanban } from "@plantuml-studio/diagram-kanban";
import { mindmapQuickFixes } from "./mindmap-language";
import { wbsQuickFixes } from "./wbs-language";

const board = (line: string) => `@startkanban\n* T\n** C\n${line}\n@endkanban\n`;
const apply = (source: string, fix: { from: number; to: number; replacement: string }) =>
  source.slice(0, fix.from) + fix.replacement + source.slice(fix.to);
const codes = (source: string) => parseKanban(source).diagnostics.map((item) => item.code);

describe("a space before the colon of a text over several lines", () => {
  it.each([
    [
      "title",
      "@startkanban\n* :Title\nline two;\n** C\n@endkanban\n",
      "@startkanban\n*:Title\nline two;\n** C\n@endkanban\n",
    ],
    ["column", "@startkanban\n* T\n** :Col\ntwo;\n@endkanban\n", "@startkanban\n* T\n**:Col\ntwo;\n@endkanban\n"],
    ["card", board("*** :One\ntwo;"), board("***:One\ntwo;")],
    ["sub-item", board("*** a\n**** :One\ntwo;"), board("*** a\n****:One\ntwo;")],
  ])("on a %s is an error on its first line, and the fix removes it", (_name, source, expected) => {
    const found = parseKanban(source).diagnostics.filter((item) => item.code === "space-before-colon");
    expect(found).toHaveLength(1);
    expect(found[0]!.severity).toBe("error");
    expect(source.slice(found[0]!.range.from, found[0]!.range.to)).toMatch(/^\*+ :/);
    const [fix] = wbsQuickFixes(source, "kanban");
    expect(fix?.message).toBe("Remove the space before the colon");
    const fixed = apply(source, fix!);
    expect(fixed).toBe(expected);
    expect(codes(fixed)).not.toContain("space-before-colon");
  });

  it("is found with a color or a boxless mark in front, and after tabs or several spaces", () => {
    for (const line of ["***[#red] :a\nb;", "***_ :a\nb;", "***  :a\nb;", "***\t:a\nb;"])
      expect(codes(board(line))).toContain("space-before-colon");
  });

  it("is not reported for ***: , a one-line card or a card that is not a text", () => {
    for (const line of ["***:a\nb;", "*** :a;", "*** :a; <<done>>", "*** a : b", "*** a"])
      expect(codes(board(line))).not.toContain("space-before-colon");
  });

  it("is fixed in an ordinary WBS and a mind map too", () => {
    const wbs = "@startwbs\n* R\n** :a\nb;\n@endwbs\n";
    expect(apply(wbs, wbsQuickFixes(wbs)[0]!)).toBe("@startwbs\n* R\n**:a\nb;\n@endwbs\n");
    const mind = "@startmindmap\n* R\n** :a\nb;\n@endmindmap\n";
    expect(apply(mind, mindmapQuickFixes(mind)[0]!)).toBe("@startmindmap\n* R\n**:a\nb;\n@endmindmap\n");
  });
});
