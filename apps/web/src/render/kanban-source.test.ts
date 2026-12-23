import { describe, expect, it } from "vitest";
import { DEFAULT_KANBAN_SOURCE } from "../model";
import { KANBAN_STYLE_LINES } from "./kanban-style";
import { prepareIncludes } from "./includes";
import { planForPlantUmlRenderer, sourceForPlantUmlRenderer } from "./plantuml-source";
import { mapErrorPictureToSource, mapSyntaxErrorToSource } from "./syntax-error";

const style = KANBAN_STYLE_LINES.join("\n");

describe("the board look", () => {
  it("is given to the engine as @startwbs with the look, and nothing else is", () => {
    const source = "@startkanban\n* B\n** To do\n@endkanban";
    expect(sourceForPlantUmlRenderer(source)).toBe(`@startwbs\n${style}\n* B\n** To do\n@endwbs`);
    for (const wbs of ["@startwbs\n* B <<kanban>>\n** To do\n@endwbs", "@startwbs\n* B\n@endwbs"])
      expect(sourceForPlantUmlRenderer(wbs)).toBe(wbs);
  });

  it("writes a title line with no title as the engine needs it, on the same line", () => {
    const source = "@startkanban\n*\n** To do\nbad line\n@endkanban";
    const plan = planForPlantUmlRenderer(source);
    expect(plan.text).toBe(`@startwbs\n${style}\n* <<kanban>>\n** To do\nbad line\n@endwbs`);
    const engineLine = plan.text.split("\n").indexOf("bad line") + 1;
    expect(mapSyntaxErrorToSource(`Syntax Error? — line ${engineLine}`, plan.map!)).toBe("Syntax Error? — line 4");
    expect(plan.map!.line[plan.map!.line.length - 1]).toBe(5);
  });

  it("comes before the person's own style, so theirs wins", () => {
    const own = "<style>\nwbsDiagram {\n  .high { BackGroundColor #00FF00 }\n}\n</style>";
    const text = sourceForPlantUmlRenderer(`@startkanban\n${own}\n* B\n@endkanban`);
    expect(text.indexOf(style)).toBeLessThan(text.indexOf("#00FF00"));
  });

  it("maps engine errors back to the person's own lines", () => {
    const source = "' note\r\n@startkanban\r\n* B\r\n** To do\r\nbad line\r\n@endkanban";
    const plan = planForPlantUmlRenderer(source);
    const engineLine = plan.text.split("\n").indexOf("bad line") + 1;
    expect(engineLine).toBe(5 + KANBAN_STYLE_LINES.length);
    expect(mapSyntaxErrorToSource(`Syntax Error? — line ${engineLine}: bad line`, plan.map!)).toBe(
      "Syntax Error? — line 5: bad line",
    );
    expect(mapErrorPictureToSource(`<text>[From textarea (line ${engineLine}) ]</text>`, plan.map!)).toBe(
      "<text>[From textarea (line 5) ]</text>",
    );
    // Every line of the person's source keeps its own number.
    const authored = source.split("\r\n");
    plan.text.split("\n").forEach((text, index) => {
      if (authored.includes(text) && !/@(?:start|end)/.test(text))
        expect(plan.map!.line[index]).toBe(authored.indexOf(text) + 1);
    });
  });

  it("keeps the line numbers right when a theme is expanded too", () => {
    const source = "@startkanban\n!theme nosuchtheme\n* B\nbad line\n@endkanban";
    const plan = planForPlantUmlRenderer(source);
    const engineLine = plan.text.split("\n").indexOf("bad line") + 1;
    expect(mapSyntaxErrorToSource(`Syntax Error? — line ${engineLine}`, plan.map!)).toBe("Syntax Error? — line 4");
  });

  const mine = "<style>\nwbsDiagram { .high { BackGroundColor #00FF00 } }\n</style>";
  const nodes = "* B\n** A\n*** c <<high>>\nbad line\n@endkanban";
  // What comes above the first node, and the expanded line the board look must follow.
  const HEADS: Record<string, { head: string; after: string }> = {
    "no theme": { head: "", after: "@startwbs" },
    "a theme": { head: "!theme hacker\n", after: "!theme" },
    "a theme after a comment": { head: "/'\n* note\n'/\n' more\n!theme hacker\n", after: "!theme" },
    "a theme after skinparam": { head: "skinparam {\n* shadowing false\n}\n!theme hacker\n", after: "!theme" },
    "two themes": { head: "!theme cerulean\n!theme hacker\n", after: "!theme hacker" },
    "a theme from an include": { head: "!include look\n", after: "!theme" },
    "a theme in a comment": { head: "/'\n!theme hacker\n'/\n", after: "@startwbs" },
  };
  const context = { documents: [{ name: "look", source: "!theme hacker" }] };

  it.each(Object.entries(HEADS))("follows %s and keeps the line numbers", async (_name, { head, after }) => {
    const source = `@startkanban\n${head}${nodes}`;
    await prepareIncludes(source, context);
    const plan = planForPlantUmlRenderer(source, context);
    const lines = plan.text.split("\n");
    // A theme has `<style>` lines of its own, so the whole look is searched for.
    const at = plan.text.slice(0, plan.text.indexOf(style)).split("\n").length - 1;
    const root = lines.indexOf("* B");
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(root);
    const above = lines.slice(0, at);
    if (after === "@startwbs") expect(at).toBe(1);
    else if (after === "!theme hacker") expect(above.at(-1)).toBe(after);
    else {
      // Nothing of the expanded theme follows the look.
      const themed = (index: number) => plan.map!.files[plan.map!.file[index]!]!.origin === "theme";
      expect(above.some((_, index) => themed(index))).toBe(true);
      expect(lines.some((_, index) => index >= at + KANBAN_STYLE_LINES.length && themed(index))).toBe(false);
    }
    const engineLine = lines.indexOf("bad line") + 1;
    const authored = source.split("\n").indexOf("bad line") + 1;
    const message = `Syntax Error? — line ${engineLine}`;
    expect(plan.map ? mapSyntaxErrorToSource(message, plan.map) : message).toBe(`Syntax Error? — line ${authored}`);
  });

  it("lets a style after a theme win, and takes over one written before it", async () => {
    const after = `@startkanban\n!theme hacker\n${mine}\n${nodes}`;
    const before = `@startkanban\n${mine}\n!theme hacker\n${nodes}`;
    await prepareIncludes(after, undefined);
    const afterText = sourceForPlantUmlRenderer(after);
    expect(afterText.indexOf(style)).toBeLessThan(afterText.indexOf("#00FF00"));
    const beforeText = sourceForPlantUmlRenderer(before);
    expect(beforeText.indexOf(style)).toBeGreaterThan(beforeText.indexOf("#00FF00"));
  });

  it("never changes the source itself", () => {
    expect(DEFAULT_KANBAN_SOURCE).not.toContain("<style>");
    expect(sourceForPlantUmlRenderer(DEFAULT_KANBAN_SOURCE)).toContain("<style>");
  });
});
