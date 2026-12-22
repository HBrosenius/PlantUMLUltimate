import { parseMindmap } from "@plantuml-studio/diagram-mindmap";
import { describe, expect, it } from "vitest";
import { detectMermaid } from "./detect";
import { convertMermaid } from "./mermaid-converter";
import { MINDMAP_MAX_DEPTH } from "./mindmap";

function convertText(text: string) {
  const result = convertMermaid(text);
  if (!("source" in result) || result.kind !== "mindmap") throw new Error(`not converted: ${JSON.stringify(result)}`);
  const document = parseMindmap(result.source);
  expect(document.diagnostics.filter((item) => item.severity === "error")).toEqual([]);
  expect(document.unknown).toEqual([]);
  const lines = result.source.trimEnd().split("\n");
  expect([lines[0], lines.at(-1)]).toEqual(["@startmindmap", "@endmindmap"]);
  const index = new Map(document.nodes.map((node, at) => [node.id, at]));
  /** Every node as the app reads it: its text and which node (by position) is its parent. */
  const tree = document.nodes.map((node) => [node.label, node.parentId ? index.get(node.parentId)! : -1] as const);
  return { ...result, document, tree, body: lines.slice(1, -1).join("\n") };
}

const convert = (body: string) => convertText(`mindmap\n${body}`);

const SHAPES_NOTE = "circle, bang, cloud and hexagon shapes are drawn as boxes";

describe("mindmap hierarchy", () => {
  it("builds the levels from the indentation", () => {
    const { body, tree, dropped } = convert("    Root\n        A\n            B\n            C\n        D");
    expect(body).toBe("* Root\n** A\n*** B\n*** C\n** D");
    expect(tree).toEqual([
      ["Root", -1],
      ["A", 0],
      ["B", 1],
      ["C", 1],
      ["D", 0],
    ]);
    expect(dropped).toEqual([]);
  });

  it("takes the nearest shallower row as the parent when the indentation is unclear", () => {
    const { body } = convert("Root\n    A\n        B\n      C\n   D");
    expect(body).toBe("* Root\n** A\n*** B\n*** C\n** D");
  });

  it("counts a tab as one character, as Mermaid does", () => {
    expect(convert("Root\n\tA\n  B\n\tC").body).toBe("* Root\n** A\n*** B\n** C");
  });

  it.each([
    ["Windows line endings", "mindmap\r\n  root\r\n    a\r\n"],
    ["a code fence", "```mermaid\nmindmap\n  root\n    a\n```\nmore text"],
    ["a uniform indent", "    mindmap\n      root\n        a"],
    ["a byte order mark", "\ufeffmindmap\n  root\n    a"],
  ])("reads %s", (_, text) => {
    expect(convertText(text).body).toBe("* root\n** a");
  });

  it("writes the front matter title, also from an indented paste, and reports the other keys", () => {
    for (const margin of ["", "    "]) {
      const text = ["---", "title: My map", "config:", "  layout: tidy-tree", "---", "mindmap", "  root"];
      const { body, document, dropped } = convertText(text.map((line) => margin + line).join("\n"));
      expect(body).toBe("title My map\n* root");
      expect(document.title?.text).toBe("My map");
      expect(dropped).toEqual(["Front matter or directives left out: config."]);
    }
  });

  it("keeps every root and reports the ones after the first", () => {
    const { body, document, dropped } = convert("  a\n    b\n  c\n    d\ne");
    expect(body).toBe("* a\n** b\n* c\n** d\n* e");
    expect(document.roots).toHaveLength(3);
    expect(dropped).toEqual(["Lines 4, 6: starts another tree: Mermaid allows one root, PlantUML draws each of them"]);
  });

  it("keeps nodes nested deeper than the limit at that level", () => {
    const rows = Array.from({ length: MINDMAP_MAX_DEPTH + 2 }, (_, at) => `${" ".repeat(at)}n${at}`);
    const { document, dropped } = convert(rows.join("\n"));
    expect(document.nodes).toHaveLength(rows.length);
    expect(Math.max(...document.nodes.map((node) => node.depth))).toBe(MINDMAP_MAX_DEPTH);
    expect(dropped).toEqual([
      `Lines ${MINDMAP_MAX_DEPTH + 2}, ${MINDMAP_MAX_DEPTH + 3}: is nested more than 100 levels deep and was kept at level 100`,
    ]);
  });

  it("holds the children of a line that is too long under a placeholder", () => {
    const long = "x".repeat(2001);
    const { body, dropped } = convert(`root\n  ${long}\n    kid\n  ${long}\n  next`);
    expect(body).toBe("* root\n** (line too long)\n*** kid\n** next");
    expect(dropped).toEqual([
      expect.stringContaining('Line 3: "xxx'),
      expect.stringContaining('Line 5: "xxx'),
      "Line 3: a node reading (line too long) stands in, to hold what hangs below",
    ]);
  });

  it("stops at the size the app can read and says how much is missing", () => {
    const rows = Array.from({ length: 200 }, (_, at) => `  ${at} ${"word ".repeat(190)}`);
    const { document, dropped } = convert(`root\n${rows.join("\n")}`);
    const kept = document.nodes.length - 1;
    expect(kept).toBeGreaterThan(90);
    expect(dropped).toEqual([
      `Line ${kept + 3}: the result reached the size the app's Mindmap editor can read, so this node and ${200 - kept - 1} after it were left out.`,
    ]);
  });

  it("adds a placeholder to a mindmap without nodes, which the engine cannot draw", () => {
    const { body, dropped } = convert("");
    expect(body).toBe("* (empty)");
    expect(dropped).toEqual(["The mindmap has no nodes; one reading (empty) was added so that it can be drawn."]);
  });
});

describe("mindmap nodes", () => {
  it.each([
    ["id[I am a square]", "I am a square"],
    ["id(I am a rounded square)", "I am a rounded square"],
    ["[no id]", "no id"],
    ["(no id)", "no id"],
    ['id["a ] quoted ( label"]', "a ] quoted ( label"],
    ["id[a [nested] one]", "a [nested] one"],
    ["I am the default shape", "I am the default shape"],
  ])("draws %s as a box without a note", (line, label) => {
    const { body, dropped } = convert(`  ${line}`);
    expect(body).toBe(`* ${label}`);
    expect(dropped).toEqual([]);
  });

  it("reports the shapes PlantUML does not have, once", () => {
    const { body, dropped } = convert(
      "r((circle))\n a))bang((\n b)cloud(\n c{{hexagon}}\n ((d))\n ))e((\n )f(\n {{g}}",
    );
    expect(body).toBe("* circle\n** bang\n** cloud\n** hexagon\n** d\n** e\n** f\n** g");
    expect(dropped).toEqual([`Lines 2, 3, 4, 5, 6, 7, 8, 9: ${SHAPES_NOTE}`]);
  });

  it.each([
    "f(x) = y",
    "see [1] here",
    "a[b] c",
    "main()",
    "a(x)(y)",
    "id((a) and (b))",
    "id[not closed",
    "1) first",
    "say [so] (twice)",
    "trailing %% words",
    "an open ( bracket",
    "keep (a (nested) one)",
    "set {of things}",
  ])("keeps %s as text", (line) => {
    const { tree, dropped } = convert(`  ${line}`);
    expect(tree).toEqual([[line, -1]]);
    expect(dropped).toEqual([]);
  });

  it("reports, once, the lines Mermaid would show only the bracketed part of, and keeps them whole", () => {
    const lines = [
      "Uses (advanced)",
      "plain",
      "The root[label]",
      'The root["a (quoted) label"]',
      "Big idea((core)) :::urgent",
      "An icon{{here}} ::icon(fa fa-x)",
      "main()",
      "a[b] c",
      "not closed [here",
      '"quoted words" (aside)',
    ];
    const { tree, dropped } = convert(`root\n${lines.map((line) => `  ${line}`).join("\n")}`);
    expect(tree.slice(1).map(([label]) => label)).toEqual(lines.map((line) => line.replace("{{", "<U+007B><U+007B>")));
    expect(dropped).toEqual([
      "Lines 3, 5, 6, 7, 8, 12: Mermaid shows only the text in the brackets; the whole line was kept",
    ]);
  });

  it("leaves out icons and classes without touching the hierarchy", () => {
    const { body, dropped } = convert(
      "Root\n    A[A]\n:::urgent large\n::icon(fa fa-book)\n      B(B) :::big\n      C[C] ::icon(mdi mdi-x)",
    );
    expect(body).toBe("* Root\n** A\n*** B\n*** C");
    expect(dropped).toEqual(["Lines 4, 6: styles and colours were left out", "Lines 5, 7: icons were left out"]);
  });

  it("keeps comments where they are and reports directives and accessibility lines", () => {
    const { body, dropped } = convert(
      "%% before\nroot\n  %% @startgantt /' %date()\n  %%{init: {}}%%\n  accTitle: T\n  accDescr {\n  words\n  }\n  a[x] %% after",
    );
    expect(body).toBe("' before\n* root\n' @startgantt /' %date()\n' after\n** x");
    expect(dropped).toEqual([
      'Line 5: "%%{init: {}}%%" is a Mermaid directive (configuration) and was left out',
      'Line 6: "accTitle: T" is an accessibility description, which PlantUML has no equivalent for',
      'Line 7: "accDescr {" is an accessibility description, which PlantUML has no equivalent for',
    ]);
  });

  it("does not let an unclosed directive or description take the nodes with it", () => {
    expect(convert("root\n  %%{init\n  accDescr {\n  a\n  b{{c}}").body).toBe("* root\n** a\n** c");
  });

  it("writes line breaks as a multi-line label", () => {
    const { body, tree } = convert("root\n  On effectiveness<br/>and features;<br>end\n    child");
    expect(body).toBe("* root\n**:On effectiveness\nand features<U+003B>\nend;\n*** child");
    expect(tree[1]).toEqual(["On effectiveness\nand features<U+003B>\nend", 0]);
  });

  it("converts markdown strings, over several lines, with bold and italics", () => {
    const { body, tree, dropped } = convert(
      'id1["`**Root** with\na second line\nUnicode works too: 🤓`"]\n  id2["`The *dog* in __the__ ***hog*** snake_case 2 * 3`"]\n  id3["`**bold\nover** two`"]\n  id4[Regular labels still work]',
    );
    expect(body).toBe(
      "*:**Root** with\na second line\nUnicode works too: 🤓;\n** The //dog// in **the** **//hog//** snake_case 2 * 3\n**:**bold**\n**over** two;\n** Regular labels still work",
    );
    expect(tree.map(([, parent]) => parent)).toEqual([-1, 0, 0, 0]);
    expect(dropped).toEqual([]);
  });

  it("does not let an unclosed markdown string take in the nodes after it", () => {
    const { tree } = convert('root\n  a["`open\n  b\n  c["`closed`"]');
    expect(tree.map(([label]) => label)).toEqual(["root", 'a["`open', "b", "closed"]);
  });

  it("resolves entities and reports removed HTML, but keeps <<x>>", () => {
    const { body, dropped } = convert("r\n  &#65; #66; #quot;c#quot;\n  <b>bold</b>\n  x <<a>>");
    expect(body).toBe('* r\n** A B "c"\n** bold\n** x <U+003C><U+003C>a>>');
    expect(dropped).toEqual(["Line 4: HTML formatting was removed"]);
  });

  it("shows the id of a node without text", () => {
    const { body, dropped } = convert('r\n  empty[""]');
    expect(body).toBe("* r\n** empty");
    expect(dropped).toEqual(['Line 3: "empty[""]" has no text; its id or a placeholder is shown']);
  });
});

/** Text that PlantUML or the app would read as something else, and how it is written. */
const HOSTILE: Array<[string, string]> = [
  ["* star", "<U+002A> star"],
  ["# hash", "<U+0023> hash"],
  [": colon", "<U+003A> colon"],
  ["+ plus", "+ plus"],
  ["- minus", "- minus"],
  ["_ under", "_ under"],
  ["__init__", "<U+005F><U+005F>init<U+005F><U+005F>"],
  ["< lt", "< lt"],
  ["<b", "<U+003C>b"],
  ["<&flag>", "<U+003C>&flag>"],
  ["<:smile:>", "<U+003C>:smile:>"],
  ["[#red] col", "<U+005B>#red] col"],
  ["[[x]]", "<U+005B>[x]]"],
  ["text <<x>>", "text <U+003C><U+003C>x>>"],
  ["semi;", "semi<U+003B>"],
  ["a; #red", "a<U+003B> #red"],
  ["!include x", "<U+0021>include x"],
  ["%date()", "<U+0025>date()"],
  ["100% sure", "100% sure"],
  ["**x**", "<U+002A><U+002A>x<U+002A><U+002A>"],
  ["a // b", "a // b"],
  ["//a//", "<U+002F><U+002F>a<U+002F><U+002F>"],
  ["~x", "<U+007E>x"],
  ["a \\n b", "a <U+005C>n b"],
  ["= head", "<U+003D> head"],
  ["|t|", "<U+007C>t|"],
  [".. dots", "<U+002E>. dots"],
  ["----", "<U+002D><U+002D><U+002D><U+002D>"],
  ['""m""', "<U+0022><U+0022>m<U+0022><U+0022>"],
  ["a {{ b", "a <U+007B><U+007B> b"],
  ["end", "end"],
  ["left side", "left side"],
  ["title T", "title T"],
  ["@endmindmap", "@endmindmap"],
  ["'quote", "'quote"],
];

describe("mindmap text", () => {
  it.each(HOSTILE)("keeps %s as text", (text, written) => {
    const { tree, dropped } = convert(`root\n  ${text}`);
    expect(tree[1]).toEqual([written, 0]);
    expect(dropped).toEqual([]);
  });

  it("guards the start of every line of a multi-line label", () => {
    const { tree } = convert("root\n  a<br>'q<br>/' c<br>!define a b<br>@endmindmap<br>x;");
    expect(tree[1]).toEqual(["a\n<U+0027>q\n<U+002F>' c\n<U+0021>define a b\n<U+0040>endmindmap\nx<U+003B>", 0]);
  });

  it("escapes a title", () => {
    const { document } = convertText("---\ntitle: T %date() **b**\n---\nmindmap\n  root");
    expect(document.title?.text).toBe("T <U+0025>date() <U+002A><U+002A>b<U+002A><U+002A>");
  });

  it("is detected as a mindmap whatever the text says", () => {
    const source = detectMermaid("mindmap\n  root");
    expect(source?.kind).toBe("mindmap");
  });
});

describe("mindmap trees", () => {
  it("keeps the tree of random outlines", () => {
    let seed = 7;
    const random = (limit: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % limit;
    };
    const words = ["alpha", "beta", "[x]", "(y)", "((z))", "n{{h}}", "two words", "a<br>b"];
    for (let run = 0; run < 60; run++) {
      const rows = Array.from({ length: 1 + random(30) }, (_, at) => ({
        indent: random(9),
        text: `${words[random(words.length)]} ${at}`,
      }));
      // The outline's own rule, written the slow and obvious way.
      const expected = rows.map((row, at) => {
        let parent = at - 1;
        while (parent >= 0 && rows[parent]!.indent >= row.indent) parent--;
        return parent;
      });
      const plain = rows.map((row) => ({ ...row, text: row.text.replace(/^(?:\[x\]|\(y\)|\(\(z\)\)) /, "w ") }));
      const { tree } = convert(plain.map((row) => " ".repeat(row.indent) + row.text).join("\n"));
      expect(tree.map(([, parent]) => parent)).toEqual(expected);
      expect(tree.map(([label]) => label)).toEqual(
        plain.map((row) => row.text.replace("n{{h}}", "n<U+007B><U+007B>h}}").replace("<br>", "\n")),
      );
    }
  });

  it.each([
    ["brackets", `a${"(".repeat(1900)}`],
    ["shape tails", `a[x] ${":::[x] ".repeat(250)}`],
    ["delimiters", `a["\`${"*a _b ".repeat(300)}\`"]`],
    ["semicolons", "; ".repeat(999)],
    ["angle brackets", "<".repeat(1999)],
    ["unclosed markdown", 'a["`x'],
    ["unclosed description", "accDescr {"],
  ])("takes linear time with many %s", (_, line) => {
    const text = `mindmap\n${Array.from({ length: 400 }, () => `  ${line}`).join("\n")}`;
    const started = performance.now();
    expect(convertMermaid(text)).toHaveProperty("source");
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
