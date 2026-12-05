import { describe, expect, it } from "vitest";
import { problemCountLabel } from "./problem-count-label";

describe("problemCountLabel", () => {
  it("counts errors and warnings as issues, and only them", () => {
    expect(problemCountLabel(2, 3)).toBe("2 issues");
  });

  it("uses the singular for one issue", () => {
    expect(problemCountLabel(1, 0)).toBe("1 issue");
    expect(problemCountLabel(1, 2)).toBe("1 issue");
  });

  it("names lines kept as written as preserved, not as issues", () => {
    expect(problemCountLabel(0, 3)).toBe("3 preserved lines");
    expect(problemCountLabel(0, 1)).toBe("1 preserved line");
  });

  it("says there are no issues when there is nothing to show", () => {
    expect(problemCountLabel(0, 0)).toBe("No issues");
  });
});
