import { describe, expect, it } from "vitest";
import { LONG_NODE_LINE, splitLongNodes } from "./long-nodes";
import { planForPlantUmlRenderer, sourceForPlantUmlRenderer } from "./plantuml-source";

const long = "lorem ipsum ".repeat(40).trim();
const wbs = (...body: string[]) => ["@startwbs", "* Root", ...body, "@endwbs"];
const mindmap = (...body: string[]) => ["@startmindmap", "* Root", ...body, "@endmindmap"];
const split = (lines: string[]) => splitLongNodes(lines, undefined).lines;
/** What one node line becomes under a root. */
const node = (line: string, document = wbs) => split(document(line)).slice(2, -1);

describe("splitLongNodes", () => {
  it("gives a long one-line node the `:...;` form, closed by a line that adds no text", () => {
    expect(node(`*** ${long}`)).toEqual([`***:${long}`, "%newline();"]);
    expect(node(`++ ${long}`)).toEqual([`++:${long}`, "%newline();"]);
    expect(node(`--_< ${long}`)).toEqual([`--_<:${long}`, "%newline();"]);
    expect(node(`**[#red](id) ${long} <<blocked>>`)).toEqual([`**[#red](id):${long}`, "%newline();<<blocked>>"]);
    expect(node(`**${long}`, mindmap)).toEqual([`**:${long}`, "%newline();"]);
    expect(node(`##_ ${long}`, mindmap)).toEqual([`##_:${long}`, "%newline();"]);
  });

  it("leaves lines up to the limit, and documents without a long node, exactly as they are", () => {
    const short = wbs(`** ${"a".repeat(LONG_NODE_LINE - 3)}`);
    expect(split(short)).toBe(short);
    expect(split(wbs(`** ${"a".repeat(LONG_NODE_LINE - 2)}`))).toHaveLength(5);
    const other = ["@startuml", `** ${long}`, "@enduml"];
    expect(split(other)).toBe(other);
  });

  it("makes the `\\n` of the text real lines and closes on the last one", () => {
    expect(node(`** Card\\n${long}\\n* one <<high>>`)).toEqual(["**:Card", long, "* one;<<high>>"]);
    expect(node(`** a\\\\nb ${long}\\n[[http://example.com{x\\ny} z]]`)).toEqual([
      `**:a\\nb ${long}`,
      "[[http://example.com{x\\ny} z]];",
    ]);
    // Lines that would be a comment or a directive, or would close the text early, are not put on their own.
    expect(node(`** ${long}\\n'quoted\\n!if\\nsemi;\\nlast`)).toEqual([
      `**:${long}%newline()'quoted%newline()!if`,
      "semi;%newline()last;",
    ]);
  });

  it("counts a WBS indent as depth, from the indent of the root", () => {
    const indented = split(["@startwbs", "  * Root", `  ** ${long}`, "@endwbs"]);
    expect(indented[2]).toBe(`**:${long}`);
    const root = ["@startwbs", `  * ${long}`, "@endwbs"];
    expect(split(root)).toBe(root);
  });

  it("leaves comments, styles, open texts and forms of their own alone", () => {
    for (const lines of [
      wbs(`' ** ${long}`),
      wbs("/'", `** ${long}`, "'/"),
      wbs("<style>", `** ${long}`, "</style>"),
      wbs("legend", `** ${long}`, "end legend"),
      wbs("**:First", `** ${long}`, "last;"),
      wbs(`**:${long}`, "last;"),
      wbs(`**${long}`),
      wbs(`** "${long}" as name`),
      wbs(`** a <<x>> ${long} <<y>>`),
      mindmap(`++ ${long}`),
      mindmap(`** ${long}`, "  * indented"),
    ])
      expect(split(lines)).toBe(lines);
  });

  it("splits the long closing line of a MindMap text", () => {
    expect(split(mindmap("**:First", `${long};<<x>>`)).slice(2, -1)).toEqual(["**:First", long, "%newline();<<x>>"]);
  });

  it("maps added lines to the node's line", () => {
    const { lines, map } = splitLongNodes(wbs(`** ${long}`, "** next"), undefined);
    expect(lines).toHaveLength(6);
    expect(map?.line).toEqual([1, 2, 3, 3, 4, 5]);
  });
});

describe("long nodes in the render plan", () => {
  it("rewrites a Kanban card after adding the board look, keeping the line numbers", () => {
    const source = ["@startkanban", "* Board", "** Todo", `*** ${long}`, "@endkanban"].join("\n");
    const plan = planForPlantUmlRenderer(source);
    const lines = plan.text.split("\n");
    const at = lines.indexOf(`***:${long}`);
    expect(lines[at + 1]).toBe("%newline();");
    expect([plan.map?.line[at], plan.map?.line[at + 1], plan.map?.line[at + 2]]).toEqual([4, 4, 5]);
    expect(source).toContain(`*** ${long}`);
  });

  it("does not change a short diagram", () => {
    const source = "@startmindmap\n* Root\n** lorem\\nipsum\n@endmindmap";
    expect(sourceForPlantUmlRenderer(source)).toBe(source);
  });
});
