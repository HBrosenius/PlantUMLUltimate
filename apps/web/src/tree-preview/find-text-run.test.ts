// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { findTextRun } from "./find-text-run";

const word = (text: string, y: number) => `<text y="${y}">${text}</text>`;
const draw = (body: string) =>
  new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg"><g>${body}</g></svg>`, "image/svg+xml")
    .documentElement;
const box = "<rect/>";
const root = draw(
  [
    box,
    word("Build", 10),
    word("&#160;", 10),
    word("the", 10),
    word("&#160;", 10),
    word("page", 10),
    word("second", 20),
    box,
    word("Test", 10),
    box,
    word("Test", 30),
  ].join(""),
);

describe("findTextRun", () => {
  it("finds a line written word by word", () => {
    expect(findTextRun(root, "Build the page").map((element) => element.textContent?.trim())).toEqual([
      "Build",
      "",
      "the",
      "",
      "page",
    ]);
    expect(findTextRun(root, "second")).toHaveLength(1);
  });

  it("finds nothing for a part of a line, a repeated line or an empty label", () => {
    expect(findTextRun(root, "Build the")).toEqual([]);
    expect(findTextRun(root, "Test")).toEqual([]);
    expect(findTextRun(root, "")).toEqual([]);
  });
});
