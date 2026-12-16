import { describe, expect, it } from "vitest";
import { formatReview } from "./format";
import type { ReviewResult } from "./model";

function result(path: string, title: string): ReviewResult {
  return {
    version: 1,
    command: "review",
    strict: false,
    ok: true,
    base: { ref: "main" },
    head: { type: "working-tree" },
    files: [
      {
        path,
        status: "modified",
        kind: "sequence",
        review: { status: "reviewed", groups: [{ title, detail: "", changeKind: "added", confidence: "confirmed" }] },
      },
    ],
    checkedFiles: [],
    findings: [],
    ignoredBy: [],
    summary: { files: 1, ignored: 0 },
  } as unknown as ReviewResult;
}

describe("formatReview output hygiene", () => {
  it("shows a bidi override in a path and a C1 control in a label as visible markers (text and Markdown)", () => {
    for (const format of ["text", "markdown"] as const) {
      const out = formatReview(result("docs/\u202Egnp.puml", "Add \u009B31m"), format);
      expect(out).not.toMatch(/[\u202E\u009B]/);
      expect(out).toContain("\uFFFD31m");
    }
    expect(formatReview(result("docs/\u202Egnp.puml", "x"), "text")).toContain("docs/<U+202E>gnp.puml");
  });

  it("leaves Hebrew, Arabic and emoji labels unchanged", () => {
    const out = formatReview(result("docs/שלום.puml", "مرحبا 👨‍👩‍👧"), "text");
    expect(out).toContain("docs/שלום.puml");
    expect(out).toContain("مرحبا 👨‍👩‍👧");
  });
});
