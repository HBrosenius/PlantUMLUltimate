// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { parseWbs } from "@plantuml-studio/diagram-wbs";
import { treeAiEditRange } from "../mindmap/mindmap-ai";
import { checkProposal, reviewProposal } from "./proposal-checks";

const DIAGRAM = [
  "@startwbs",
  "* Project",
  "**(plan) Plan",
  "*** Scope",
  "**(build) Build",
  "*** Backend",
  "*** Frontend",
  "plan -> build #Blue",
  "@endwbs",
].join("\n");
const REVISED = DIAGRAM.replace("*** Scope", "*** Scope and goals");
const WITH_LAUNCH = DIAGRAM.replace("plan -> build", "** Launch\nplan -> build");
const selection = { startLine: 3, endLine: 4 };
const check = (proposal: string, original = DIAGRAM) =>
  checkProposal({ kind: "wbs", original, current: original, proposal, selection });

describe("WBS proposals", () => {
  it("accepts a valid change and reviews it per node", () => {
    expect(check(REVISED)).toMatchObject({ ok: true, source: REVISED });
    expect(check(DIAGRAM)).toMatchObject({ ok: false, reason: "unchanged" });
    const review = reviewProposal("wbs", DIAGRAM, REVISED, selection);
    expect(review.groups.length).toBeGreaterThan(0);
    expect(review.outsideGroupIds.size).toBe(0);
  });

  it("flags additions outside the selected branch", () => {
    expect(check(WITH_LAUNCH)).toMatchObject({ ok: true });
    const review = reviewProposal("wbs", DIAGRAM, WITH_LAUNCH, selection);
    expect(review.outsideGroupIds.size).toBeGreaterThan(0);
  });

  it("refuses a second root, a skipped level and a mixed marker", () => {
    const second = REVISED.replace("@endwbs", "* Another root\n@endwbs");
    expect(check(second)).toMatchObject({ ok: false, reason: "invalid" });
    const jump = REVISED.replace("*** Scope and goals", "***** Scope and goals");
    expect(check(jump)).toMatchObject({ ok: false, reason: "invalid" });
    const mixed = REVISED.replace("*** Scope and goals", "*+* Scope and goals");
    expect(check(mixed)).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("refuses a multi-line node that is never closed", () => {
    const open = REVISED.replace("*** Scope and goals", "***:Scope\nand goals");
    expect(check(open)).toMatchObject({ ok: false, reason: "invalid" });
    const closed = REVISED.replace("*** Scope and goals", "***:Scope\nand goals;");
    expect(check(closed)).toMatchObject({ ok: true });
  });

  it("refuses a proposal that drops every node", () => {
    expect(check("@startwbs\n@endwbs")).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("refuses an arrow that points at an alias that no longer exists", () => {
    const renamed = DIAGRAM.replace("**(build) Build", "** Build");
    const result = check(renamed);
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    expect(JSON.stringify(result)).toMatch(/alias/);
    // Dropping the arrow together with the alias is fine, and so is an arrow that was already dangling.
    expect(check(renamed.replace("plan -> build #Blue\n", ""))).toMatchObject({ ok: true });
    const dangling = DIAGRAM.replace("**(build) Build", "** Build");
    expect(check(dangling.replace("*** Scope", "*** Scope and goals"), dangling)).toMatchObject({ ok: true });
  });

  it("refuses edits inside a preprocessor block and to include lines", () => {
    const withIf = [
      "@startwbs",
      "!include common.puml",
      "* Root",
      "!if %true()",
      "** Conditional",
      "!endif",
      "** Plain",
      "@endwbs",
    ].join("\n");
    expect(check(withIf.replace("** Conditional", "** Changed"), withIf)).toMatchObject({ ok: false });
    expect(check(withIf.replace("common.puml", "other.puml"), withIf)).toMatchObject({ ok: false });
    expect(check(withIf.replace("** Plain", "** Plain text"), withIf)).toMatchObject({ ok: true });
  });
});

describe("WBS AI edit range", () => {
  const document = parseWbs(DIAGRAM);
  const lines = (range: { from: number; to: number } | undefined) =>
    range ? DIAGRAM.slice(range.from, range.to).split("\n") : undefined;

  it("sends a node's whole subtree", () => {
    const build = document.nodes.find((node) => node.alias === "build")!;
    expect(lines(treeAiEditRange(document, build.id))).toEqual(["**(build) Build", "*** Backend", "*** Frontend"]);
    expect(treeAiEditRange(document, undefined)).toBeUndefined();
    expect(treeAiEditRange(document, "wbs-99")).toBeUndefined();
  });
});
