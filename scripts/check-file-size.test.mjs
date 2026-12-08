import { describe, expect, it } from "vitest";
import { countLines, findViolations } from "./check-file-size.mjs";

describe("check-file-size", () => {
  it("counts newlines like wc -l", () => {
    expect(countLines("a\nb\nc\n")).toBe(3);
    expect(countLines("")).toBe(0);
  });

  it("passes files under the ceiling and listed files at their budget", () => {
    expect(findViolations({ "a.ts": 999, "b.ts": 1500 }, { "b.ts": 1500 }, 1000)).toEqual([]);
  });

  it("fails an unlisted file over the ceiling and names it", () => {
    const [message] = findViolations({ "a.ts": 1001 }, {}, 1000);
    expect(message).toContain("a.ts");
    expect(message).toContain("1001");
    expect(message).toContain("1000");
  });

  it("fails a listed file over its budget", () => {
    const [message] = findViolations({ "b.ts": 1501 }, { "b.ts": 1500 }, 1000);
    expect(message).toContain("b.ts: 1501 lines, over its budget of 1500");
  });

  it("asks to lower stale budgets and drop unneeded or missing entries", () => {
    expect(findViolations({ "b.ts": 1400 }, { "b.ts": 1500 }, 1000)[0]).toContain("lower");
    expect(findViolations({ "b.ts": 900 }, { "b.ts": 1500 }, 1000)[0]).toContain("remove");
    expect(findViolations({}, { "gone.ts": 1500 }, 1000)[0]).toContain("not found");
  });
});
