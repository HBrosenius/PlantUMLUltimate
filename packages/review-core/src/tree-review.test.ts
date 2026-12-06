import { describe, expect, it } from "vitest";
import { applyReviewGroups, buildReviewGroups, type ReviewGroup } from "./semantic-review";
import type { DiagramKind } from "./diagram-kind";

const wrap = (kind: "mindmap" | "wbs", body: string) => `@start${kind}\n${body}\n@end${kind}`;

const BASE = ["* Product", "** Backend", "*** API", "*** Database", "** Frontend", "*** Web"].join("\n");

function review(kind: "mindmap" | "wbs", before: string, after: string): ReviewGroup[] {
  return buildReviewGroups(wrap(kind, before), wrap(kind, after), kind as DiagramKind);
}

const titles = (groups: ReviewGroup[]) => groups.map((group) => group.title);

describe.each(["mindmap", "wbs"] as const)("tree review (%s)", (kind) => {
  const run = (before: string, after: string) => review(kind, before, after);

  it("reports a no-op whitespace diff without a node change", () => {
    const groups = run(BASE, BASE.replace("*** API", "*** API   "));
    expect(titles(groups)).toEqual(["Reorder or reformat node lines"]);
    expect(groups[0]!.confidence).toBe("confirmed");
  });

  it("reports a comment edit", () => {
    const groups = run(`' old\n${BASE}`, `' new\n${BASE}`);
    expect(titles(groups)).toEqual(["Edit comments or blank lines"]);
  });

  it("reports a leaf added in the middle", () => {
    const after = BASE.replace("*** Database", "*** Cache\n*** Database");
    const groups = run(BASE, after);
    expect(titles(groups)).toEqual(['Add "Cache"']);
    expect(groups[0]!.changeKind).toBe("added");
    expect(groups[0]!.confidence).toBe("confirmed");
    expect(groups[0]!.rightTargets).toEqual([expect.objectContaining({ kind: "tree-node", label: "Cache" })]);
  });

  it("reports an added subtree and a removed subtree", () => {
    const added = BASE.replace("** Frontend", "** Ops\n*** CI\n*** CD\n** Frontend");
    expect(titles(run(BASE, added))).toEqual(['Add "Ops" with 2 descendants']);
    expect(titles(run(added, BASE))).toEqual(['Remove "Ops" and its 2 descendants']);
    expect(run(added, BASE)[0]!.leftTargets).toEqual([expect.objectContaining({ label: "Ops" })]);
  });

  it("reports a rename of a node whose subtree is unchanged", () => {
    const groups = run(BASE, BASE.replace("** Backend", "** Server"));
    expect(titles(groups)).toEqual(['Rename "Backend" to "Server"']);
    expect(groups[0]!.changeKind).toBe("modified");
    expect(groups[0]!.deleteCount).toBe(1);
    expect(groups[0]!.replacement).toEqual(["** Server"]);
  });

  it("reports a rename of a leaf", () => {
    expect(titles(run(BASE, BASE.replace("*** Web", "*** Browser")))).toEqual(['Rename "Web" to "Browser"']);
  });

  it("reports a rename of one node and an edit below it as separate changes", () => {
    const after = BASE.replace("** Backend", "** Server").replace("*** API", "*** REST");
    expect(titles(run(BASE, after))).toEqual(["Rename 2 nodes"]);
    const apart = BASE.replace("** Backend", "** Server").replace("*** Web", "*** Browser");
    expect(titles(run(BASE, apart))).toEqual(['Rename "Backend" to "Server"', 'Rename "Web" to "Browser"']);
  });

  it("reports a node removed under a renamed parent", () => {
    const after = BASE.replace("** Backend", "** Server").replace("*** Database\n", "");
    expect(titles(run(BASE, after))).toEqual(['Rename "Backend" to "Server"', 'Remove "Database"']);
  });

  it("reports a restyled node", () => {
    const body = kind === "mindmap" ? "** [#lightblue] Backend" : "** [#lightblue] Backend";
    const groups = run(BASE, BASE.replace("** Backend", body));
    expect(titles(groups)).toEqual(['Restyle "Backend"']);
    expect(groups[0]!.detail).toContain("colour");
  });

  it("reports a stereotype and a boxless change", () => {
    expect(titles(run(BASE, BASE.replace("*** Web", "*** Web <<new>>")))).toEqual(['Restyle "Web"']);
    expect(titles(run(BASE, BASE.replace("*** Web", "**** Web")))).not.toContain('Restyle "Web"');
    expect(titles(run(BASE, BASE.replace("*** Web", "***_ Web")))).toEqual(['Restyle "Web"']);
  });

  it("reports an edit of a multiline node", () => {
    const before = BASE.replace("*** Web", "***: First line\nSecond line;");
    const after = BASE.replace("*** Web", "***: First line\nThird line;");
    const groups = run(before, after);
    expect(titles(groups)).toEqual(['Edit the text of "First line / Third line"']);
    expect(groups[0]!.deleteCount).toBe(1);
    expect(groups[0]!.replacement).toEqual(["Third line;"]);
    expect(groups[0]!.confidence).toBe("confirmed");
  });

  it("treats a node reordered among its siblings as a reorder, not as add and remove", () => {
    const after = BASE.replace("*** API\n*** Database", "*** Database\n*** API");
    const groups = run(BASE, after);
    expect(groups.length).toBeGreaterThan(0);
    for (const group of groups) {
      expect(group.title.startsWith("Reorder")).toBe(true);
      expect(group.title).toContain('under "Backend"');
    }
    expect(applyReviewGroups(wrap(kind, BASE), groups, new Set(groups.map((group) => group.id)))).toBe(
      wrap(kind, after),
    );
  });

  it("reports a moved subtree with its new parent", () => {
    const after = ["* Product", "** Backend", "*** Database", "** Frontend", "*** Web", "*** API"].join("\n");
    const groups = run(BASE, after);
    expect(groups.map((group) => group.title.replace(/ \(part \d\)$/, ""))).toEqual([
      'Move "API" under "Frontend"',
      'Move "API" under "Frontend"',
    ]);
    expect(groups.every((group) => group.confidence === "probable")).toBe(true);
    expect(groups[0]!.detail).toContain("apply them together");
    expect(applyReviewGroups(wrap(kind, BASE), groups, new Set(groups.map((group) => group.id)))).toBe(
      wrap(kind, after),
    );
  });

  it("reports a moved subtree that has children", () => {
    const before = ["* Product", "** Backend", "*** Core", "**** Auth", "**** Billing", "** Frontend"].join("\n");
    const after = ["* Product", "** Backend", "** Core", "*** Auth", "*** Billing", "** Frontend"].join("\n");
    const groups = run(before, after);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.title).toBe('Move "Core" under "Product"');
    expect(groups[0]!.deleteCount).toBe(3);
    expect(groups[0]!.confidence).toBe("confirmed");
  });

  it("reports a node moved to the top level", () => {
    const after = ["* Product", "** Backend", "*** API", "** Frontend", "*** Web", "* Database"].join("\n");
    const groups = run(BASE, after);
    expect(groups.map((group) => group.title.replace(/ \(part \d\)$/, ""))).toEqual([
      'Move "Database" as a top-level node',
      'Move "Database" as a top-level node',
    ]);
  });

  it("falls back to the unclassified change for lines that are not nodes", () => {
    const groups = review(
      kind,
      `skinparam backgroundColor white\n${BASE}`,
      `skinparam backgroundColor yellow\n${BASE}`,
    );
    expect(titles(groups)).toEqual(["Unclassified source change"]);
    expect(groups[0]!.confidence).toBe("unclassified");
  });

  it("keeps a node change and an unclassified line apart", () => {
    const groups = review(
      kind,
      `skinparam backgroundColor white\n${BASE}`,
      `skinparam backgroundColor yellow\n${BASE.replace("*** Web", "*** Browser")}`,
    );
    expect(titles(groups)).toEqual(["Unclassified source change", 'Rename "Web" to "Browser"']);
  });

  it("gives one group per node so each can be applied alone", () => {
    const after = BASE.replace("** Backend", "** Server").replace("*** Web", "*** Web\n*** Mobile");
    const groups = run(BASE, after);
    expect(titles(groups)).toEqual(['Rename "Backend" to "Server"', 'Add "Mobile"']);
    expect(applyReviewGroups(wrap(kind, BASE), groups, new Set([groups[1]!.id]))).toBe(
      wrap(kind, BASE.replace("*** Web", "*** Web\n*** Mobile")),
    );
  });

  it("describes adjacent changes in one hunk together", () => {
    const after = BASE.replace("** Backend\n*** API\n*** Database", "** Server\n*** API\n*** Cache");
    const groups = run(BASE, after);
    expect(groups).toHaveLength(2);
    expect(titles(groups)).toEqual(['Rename "Backend" to "Server"', 'Rename "Database" to "Cache"']);
    const adjacent = run("* R\n** A\n** B", "* R\n** C\n** D");
    expect(adjacent).toHaveLength(1);
    expect(adjacent[0]!.title).toBe("Rename 2 nodes");
  });

  it("gives the line review when a side has no nodes", () => {
    const groups = buildReviewGroups(wrap(kind, ""), wrap(kind, BASE), kind);
    expect(titles(groups)).toEqual(["Unclassified source change"]);
  });

  it("stays on the line review for mostly preprocessor sources", () => {
    const body = (leaf: string) => `!if (1 == 1)\n* Root\n** ${leaf}\n!endif`;
    expect(titles(review(kind, body("A"), body("B")))).toEqual(["Unclassified source change"]);
  });

  it("flags a change inside a preprocessor block as probable", () => {
    const before = `${BASE}\n!if (1 == 1)\n** Extra\n!endif\n${BASE.split("\n").slice(0, 2).join("\n")}\n${BASE}\n${BASE}`;
    const after = before.replace("** Extra", "** More");
    const groups = review(kind, before, after);
    expect(groups.find((group) => group.title.startsWith("Rename"))?.confidence).toBe("probable");
  });
});

describe("mindmap specific forms", () => {
  const run = (before: string, after: string) => review("mindmap", before, after);

  it("reports a move to the other side with the - marker", () => {
    const before = "* Root\n** Alpha\n** Beta";
    const after = "* Root\n** Alpha\n-- Beta";
    const groups = run(before, after);
    expect(titles(groups)).toEqual(['Move "Beta" to the left side']);
  });

  it("reports a side switch and a node on the new side separately", () => {
    const before = "* Root\n++ Alpha\n-- Beta";
    const after = "* Root\n-- Alpha\n-- Beta";
    expect(titles(run(before, after))).toEqual(['Move "Alpha" to the left side']);
  });

  it("reports the children of a moved side as unchanged", () => {
    const before = "* Root\n++ Alpha\n+++ One\n-- Beta";
    const after = "* Root\n-- Alpha\n--- One\n-- Beta";
    expect(titles(run(before, after))).toEqual(['Move "Alpha" to the left side']);
  });

  it("reads the Markdown header form", () => {
    const before = "# Root\n## Alpha\n### One\n## Beta";
    expect(titles(run(before, before.replace("### One", "### One\n### Two")))).toEqual(['Add "Two"']);
    expect(titles(run(before, before.replace("## Alpha", "## Gamma")))).toEqual(['Rename "Alpha" to "Gamma"']);
  });

  it("reads the Markdown list form", () => {
    const before = "* Root\n  * Alpha\n    * One\n  * Beta";
    expect(titles(run(before, before.replace("    * One", "    * One\n    * Two")))).toEqual(['Add "Two"']);
    expect(titles(run(before, before.replace("  * Beta", "  * Gamma")))).toEqual(['Rename "Beta" to "Gamma"']);
  });

  it("reports a switch from the marker form to the Markdown header form", () => {
    const groups = run("* Root\n** Alpha", "# Root\n## Alpha");
    expect(groups).toHaveLength(1);
    expect(groups[0]!.title).toBe("Change 2 nodes");
    expect(groups[0]!.confidence).toBe("confirmed");
  });

  it("reports an icon, a link and a text colour as a restyle", () => {
    const base = "* Root\n** Alpha";
    expect(titles(run(base, "* Root\n** <&star> Alpha"))).toEqual(['Restyle "Alpha"']);
    expect(titles(run(base, "* Root\n** [[https://example.com Alpha]]"))).toEqual(['Restyle "Alpha"']);
    expect(titles(run(base, "* Root\n** <color:red>Alpha</color>"))).toEqual(['Restyle "Alpha"']);
  });

  it("reports an OrgMode-style indented list with a node moved", () => {
    const before = "* Root\n  * A\n    * A1\n  * B";
    const after = "* Root\n  * A\n  * B\n      * A1";
    const groups = run(before, after);
    expect(groups.map((group) => group.title.replace(/ \(part \d\)$/, ""))).toEqual([
      'Move "A1" under "B"',
      'Move "A1" under "B"',
    ]);
  });
});

describe("wbs specific forms", () => {
  const run = (before: string, after: string) => review("wbs", before, after);

  it("reports an alias change as a restyle", () => {
    const arrows = "\na -> b\nb -> a";
    expect(
      titles(run(`* Root\n** (a) Work\n** (b) Other${arrows}`, `* Root\n** (b) Work\n** (a) Other${arrows}`)),
    ).toEqual(["Restyle 2 nodes"]);
  });

  it("reports a node moved between the + and - sides", () => {
    expect(titles(run("* Root\n+ A\n+ B", "* Root\n+ A\n- B"))).toEqual(['Move "B" to the left side']);
  });

  it("reports relationships added, removed and recoloured", () => {
    const base = "* Root\n** (a) A\n** (b) B";
    const withArrow = `${base}\na -> b`;
    expect(titles(run(base, withArrow))).toEqual(["Add relationship a -> b"]);
    expect(titles(run(withArrow, base))).toEqual(["Remove relationship a -> b"]);
    expect(titles(run(withArrow, `${base}\na -> b #red`))).toEqual(["Change relationship a -> b"]);
  });
});

describe.each(["mindmap", "wbs"] as const)("tree review settings (%s)", (kind) => {
  const run = (before: string, after: string) => review(kind, before, after);

  it("reports a title and a caption being added, changed and removed", () => {
    const groups = run(
      BASE,
      `title Launch
caption Figure 1
${BASE}`,
    );
    expect(titles(groups)).toEqual(["Add 2 settings"]);
    expect(groups.every((group) => group.confidence === "confirmed")).toBe(true);
    const titled = `title Launch
${BASE}`;
    expect(titles(run(titled, titled.replace("Launch", "Release")))).toEqual(['Change title "Launch" → "Release"']);
    expect(titles(run(titled, BASE))).toEqual(['Remove title "Launch"']);
  });

  it("reports a header and a footer change", () => {
    expect(
      titles(
        run(
          `footer A
${BASE}`,
          `footer B
${BASE}`,
        ),
      ),
    ).toEqual(['Change footer "A" → "B"']);
  });

  it("keeps a settings change apart from a node change", () => {
    const groups = run(
      `title A
${BASE}`,
      `title B
${BASE.replace("*** Web", "*** Browser")}`,
    );
    expect(titles(groups)).toEqual(['Change title "A" → "B"', 'Rename "Web" to "Browser"']);
  });
});

describe("wbs direction lines", () => {
  const run = (before: string, after: string) => review("wbs", before, after);

  it("reports a direction change, set and remove", () => {
    const ltr = `left to right direction
${BASE}`;
    const ttb = `top to bottom direction
${BASE}`;
    expect(titles(run(ltr, ttb))).toEqual(['Change direction "left-to-right" → "top-to-bottom"']);
    expect(titles(run(BASE, ttb))).toEqual(['Set direction "top-to-bottom"']);
    expect(titles(run(ltr, BASE))).toEqual(['Remove direction "left-to-right"']);
  });
});

describe("mindmap settings", () => {
  const run = (before: string, after: string) => review("mindmap", before, after);

  it("reports a direction change", () => {
    expect(
      titles(
        run(
          `left to right direction
${BASE}`,
          `top to bottom direction
${BASE}`,
        ),
      ),
    ).toEqual(['Change direction "left-to-right" → "top-to-bottom"']);
    expect(
      titles(
        run(
          BASE,
          `top to bottom direction
${BASE}`,
        ),
      ),
    ).toEqual(['Set direction "top-to-bottom"']);
  });

  it("reports a side switch being added or changed", () => {
    expect(
      titles(
        run(
          BASE,
          `left side
${BASE}`,
        ),
      ),
    ).toEqual(['Set side switches "left"']);
    expect(
      titles(
        run(
          `left side
${BASE}`,
          `right side
${BASE}`,
        ),
      ),
    ).toEqual(['Change side switches "left" → "right"']);
  });
});
