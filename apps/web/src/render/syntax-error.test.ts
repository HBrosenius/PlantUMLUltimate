// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { describeSyntaxError } from "./syntax-error";

const RED = "#FF0000";
const GREEN = "#33FF02";
const svg = (...texts: Array<string | [string, string]>) =>
  `<svg xmlns="http://www.w3.org/2000/svg">${texts
    .map((t, i) => {
      const [text, fill] = typeof t === "string" ? [t, "#000000"] : t;
      return `<text y="${i * 14}" fill="${fill}">${text}</text>`;
    })
    .join("")}</svg>`;
const parser = new DOMParser();

/** The engine's error picture: banner, "[From …]", source up to the failing line, red marker last. */
const errorPicture = (from: string, ...source: string[]) =>
  svg(
    ["PlantUML version $version$ [Unknown compile time]", GREEN],
    from,
    ...source.map((line): [string, string] => [line, GREEN]),
    ["Syntax Error? (Assumed diagram type: gantt)", RED],
  );

describe("describeSyntaxError", () => {
  it("names the failing line and quotes it", () => {
    const result = describeSyntaxError(
      errorPicture("[From textarea (line 3) ]", "@startgantt", "[A] starts garbage"),
      parser,
    );
    expect(result).toBe("Syntax Error? (Assumed diagram type: gantt) — line 3: [A] starts garbage");
  });

  it("quotes a failing line that itself contains the phrase", () => {
    const result = describeSyntaxError(
      errorPicture("[From textarea (line 2) ]", "@startgantt", "Syntax Error? is my own text"),
      parser,
    );
    expect(result).toBe("Syntax Error? (Assumed diagram type: gantt) — line 2: Syntax Error? is my own text");
  });

  it("keeps the line number of an error in an included file", () => {
    const result = describeSyntaxError(errorPicture("[From textarea (line 7) ]", "broken"), parser);
    expect(result).toBe("Syntax Error? (Assumed diagram type: gantt) — line 7: broken");
  });

  it("draws a card, a note and a title that quote the phrase", () => {
    expect(describeSyntaxError(svg("Syntax Error?", "Card: Syntax Error? seen"), parser)).toBeUndefined();
    expect(describeSyntaxError(svg("note: Syntax Error?", "Other"), parser)).toBeUndefined();
    expect(describeSyntaxError(svg(["Title: Syntax Error?", "#000000"]), parser)).toBeUndefined();
    expect(describeSyntaxError(svg(["Syntax Error?", RED]), parser)).toBeUndefined();
  });

  it("returns undefined when there is no syntax error", () => {
    expect(describeSyntaxError(svg("Hello"), parser)).toBeUndefined();
  });
});
