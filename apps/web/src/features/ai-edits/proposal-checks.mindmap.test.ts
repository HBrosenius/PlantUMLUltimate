// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { parseMindmap } from "@plantuml-studio/diagram-mindmap";
import { mindmapAiEditRange } from "../mindmap/mindmap-ai";
import { systemPromptFor } from "./prompt";
import { checkProposal, reviewProposal } from "./proposal-checks";
import { aiEditSupports } from "./use-ai-edit-launcher";

const DIAGRAM = [
  "@startmindmap",
  "* Product",
  "** Research",
  "*** Interviews",
  "** Build",
  "*** Backend",
  "*** Frontend",
  "@endmindmap",
].join("\n");
const REVISED = DIAGRAM.replace("*** Interviews", "*** Customer interviews");
const WITH_LAUNCH = DIAGRAM.replace("@endmindmap", "** Launch\n*** Announce\n@endmindmap");
const selection = { startLine: 3, endLine: 4 };
const check = (proposal: string, original = DIAGRAM) =>
  checkProposal({ kind: "mindmap", original, current: original, proposal, selection });

describe("Mindmap proposals", () => {
  it("is an AI edit kind with its own prompt rules", () => {
    expect(aiEditSupports("mindmap")).toBe(true);
    const prompt = systemPromptFor("mindmap");
    expect(prompt).toContain("Mindmap diagram rules");
    expect(prompt).toContain("Never skip a level");
    expect(systemPromptFor("sequence")).not.toContain("Mindmap diagram rules");
  });

  it("accepts a valid change and reviews it", () => {
    expect(check(REVISED)).toMatchObject({ ok: true, source: REVISED });
    expect(check("  ")).toMatchObject({ ok: false, reason: "empty" });
    expect(check(DIAGRAM)).toMatchObject({ ok: false, reason: "unchanged" });
    const review = reviewProposal("mindmap", DIAGRAM, REVISED, selection);
    expect(review.groups.length).toBeGreaterThan(0);
    expect(review.outsideGroupIds.size).toBe(0);
  });

  it("flags additions outside the selected branch", () => {
    expect(check(WITH_LAUNCH)).toMatchObject({ ok: true });
    const review = reviewProposal("mindmap", DIAGRAM, WITH_LAUNCH, selection);
    expect(review.outsideGroupIds.size).toBeGreaterThan(0);
  });

  it("refuses a second root", () => {
    const second = REVISED.replace("@endmindmap", "* Another root\n@endmindmap");
    expect(check(second)).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("refuses a node that skips a level", () => {
    const jump = REVISED.replace("*** Customer interviews", "***** Customer interviews");
    expect(check(jump)).toMatchObject({ ok: false, reason: "invalid" });
    const jumpOnly = DIAGRAM.replace("*** Backend", "***** Backend");
    expect(check(jumpOnly)).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("refuses a multi-line node that is never closed", () => {
    const open = REVISED.replace("*** Customer interviews", "***:Customer\ninterviews");
    expect(check(open)).toMatchObject({ ok: false, reason: "invalid" });
    const closed = REVISED.replace("*** Customer interviews", "***:Customer\ninterviews;");
    expect(check(closed)).toMatchObject({ ok: true });
  });

  it("refuses a proposal that drops every node", () => {
    expect(check("@startmindmap\n@endmindmap")).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("refuses edits inside a preprocessor block and to include lines", () => {
    const withIf = [
      "@startmindmap",
      "!include common.puml",
      "* Root",
      "!if %true()",
      "** Conditional",
      "!endif",
      "** Plain",
      "@endmindmap",
    ].join("\n");
    expect(check(withIf.replace("** Conditional", "** Changed"), withIf)).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(check(withIf.replace("common.puml", "other.puml"), withIf)).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(check(withIf.replace("** Plain", "** Plain text"), withIf)).toMatchObject({ ok: true });
  });

  it("refuses edits inside a procedure block", () => {
    const withProcedure = [
      "@startmindmap",
      "!procedure $leaf()",
      "*** Leaf",
      "!endprocedure",
      "* Root",
      "** Child",
      "@endmindmap",
    ].join("\n");
    expect(check(withProcedure.replace("*** Leaf", "*** Other"), withProcedure)).toMatchObject({ ok: false });
    expect(check(withProcedure.replace("** Child", "** Kid"), withProcedure)).toMatchObject({ ok: true });
  });
});

describe("Mindmap AI edit range", () => {
  const document = parseMindmap(DIAGRAM);
  const lines = (range: { from: number; to: number } | undefined) =>
    range ? DIAGRAM.slice(range.from, range.to).split("\n") : undefined;

  it("sends a node's whole subtree", () => {
    const build = document.nodes.find((node) => node.label === "Build")!;
    expect(lines(mindmapAiEditRange(document, build.id))).toEqual(["** Build", "*** Backend", "*** Frontend"]);
    const leaf = document.nodes.find((node) => node.label === "Interviews")!;
    expect(lines(mindmapAiEditRange(document, leaf.id))).toEqual(["*** Interviews"]);
    expect(lines(mindmapAiEditRange(document, document.roots[0]!.id))).toHaveLength(6);
  });

  it("gives nothing for no id or an unknown one", () => {
    expect(mindmapAiEditRange(document, undefined)).toBeUndefined();
    expect(mindmapAiEditRange(document, "mindmap-99")).toBeUndefined();
  });
});
