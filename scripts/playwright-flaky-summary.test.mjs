import { describe, expect, it } from "vitest";
import { collectTests, formatSummary, summarize } from "./playwright-flaky-summary.mjs";

const result = (status, retry) => ({ status, retry });
const spec = (title, file, tests) => ({ title, file, tests });

// Shaped like `playwright test --reporter=json`: file suite > describe suite > specs > tests > results.
const REPORT = {
  suites: [
    {
      title: "editor-wbs.spec.ts",
      file: "editor-wbs.spec.ts",
      specs: [
        spec("reorders a WBS branch", "editor-wbs.spec.ts", [
          { projectName: "firefox", status: "flaky", results: [result("failed", 0), result("passed", 1)] },
          { projectName: "chromium", status: "expected", results: [result("passed", 0)] },
        ]),
        spec("skipped on webkit", "editor-wbs.spec.ts", [{ projectName: "webkit", status: "skipped", results: [] }]),
      ],
      suites: [
        {
          title: "drag | pipes",
          file: "editor-wbs.spec.ts",
          specs: [
            spec("breaks for good", "editor-wbs.spec.ts", [
              { projectName: "firefox", status: "unexpected", results: [result("failed", 0), result("failed", 1)] },
            ]),
          ],
        },
      ],
    },
  ],
};

describe("collectTests", () => {
  it("walks nested suites and drops the file-name suite title from the path", () => {
    const titles = collectTests(REPORT.suites).map((test) => test.title);
    expect(titles).toEqual([
      "reorders a WBS branch",
      "reorders a WBS branch",
      "skipped on webkit",
      "drag | pipes > breaks for good",
    ]);
  });

  it("tolerates a report without suites", () => {
    expect(collectTests(undefined)).toEqual([]);
    expect(summarize({})).toEqual({ total: 0, flaky: [], failed: [], skipped: 0 });
  });
});

describe("summarize", () => {
  it("separates flaky, failed and skipped tests by Playwright's verdict", () => {
    const { total, flaky, failed, skipped } = summarize(REPORT);
    expect(total).toBe(4);
    expect(flaky.map((test) => [test.project, test.attempts])).toEqual([["firefox", 2]]);
    expect(failed.map((test) => test.title)).toEqual(["drag | pipes > breaks for good"]);
    expect(skipped).toBe(1);
  });
});

describe("formatSummary", () => {
  it("lists failures and flaky tests under the title, escaping table pipes", () => {
    const text = formatSummary(REPORT, "firefox · shard 2/4");
    expect(text).toContain("### firefox · shard 2/4");
    expect(text).toContain("4 tests, 1 failed, 1 flaky (passed on retry), 1 skipped.");
    expect(text).toContain("**Failed (1)**");
    expect(text).toContain("**Flaky: passed only on retry (1)**");
    expect(text).toContain("| firefox | `editor-wbs.spec.ts` | reorders a WBS branch | 2 |");
    expect(text).toContain("drag \\| pipes > breaks for good");
  });

  it("says so when nothing failed or flaked", () => {
    const clean = {
      suites: [
        {
          title: "a",
          specs: [spec("ok", "a", [{ projectName: "chromium", status: "expected", results: [result("passed", 0)] }])],
        },
      ],
    };
    const text = formatSummary(clean);
    expect(text).toContain("1 tests, 0 failed, 0 flaky");
    expect(text).toContain("No failures and no flaky tests.");
    expect(text).not.toContain("**Failed");
  });
});
