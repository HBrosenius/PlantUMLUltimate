import { describe, expect, it, vi } from "vitest";
import {
  COMMENT_AUTHOR,
  COMMENT_MARKER,
  MAX_COMMENT_LENGTH,
  decide,
  findReviewComment,
  hasNothingToReport,
  postReviewComment,
  truncateComment,
} from "./diagram-review-comment.mjs";

const REPORT = `${COMMENT_MARKER}\n### PlantUML Ultimate review\n\n**a.puml**\n\n- change\n`;
const EMPTY_REPORT = `${COMMENT_MARKER}\n### PlantUML Ultimate review\n\nNo PlantUML files changed.\n`;
const botComment = (id, body = REPORT) => ({ id, body, user: { login: COMMENT_AUTHOR } });
const changed = { files: [{ path: "a.puml" }], findings: [] };
const unchanged = { files: [], findings: [] };

describe("truncateComment", () => {
  it("returns short text unchanged", () => {
    expect(truncateComment(REPORT)).toBe(REPORT);
  });

  it("cuts at a line boundary, keeps the marker and points at the artifact", () => {
    const lines = Array.from({ length: 5000 }, (_, index) => `- line ${index} ${"x".repeat(40)}`);
    const text = `${COMMENT_MARKER}\n${lines.join("\n")}\n`;
    const out = truncateComment(text);
    expect(out.length).toBeLessThanOrEqual(MAX_COMMENT_LENGTH);
    expect(out.startsWith(COMMENT_MARKER)).toBe(true);
    expect(out).toContain("`diagram-review` artifact");
    const body = out.slice(0, out.indexOf("\n\n_The report"));
    for (const line of body.split("\n").slice(1)) expect(lines).toContain(line);
  });

  it("closes a code fence the cut leaves open", () => {
    const text = `${COMMENT_MARKER}\n\`\`\`\n${"code line\n".repeat(100)}\`\`\`\n`;
    const out = truncateComment(text, 300);
    const fences = out.split("\n").filter((line) => line.startsWith("```"));
    expect(fences.length % 2).toBe(0);
    expect(out.length).toBeLessThanOrEqual(300);
  });

  it("keeps only the marker when the first line alone is too long", () => {
    const out = truncateComment(`${COMMENT_MARKER}${"y".repeat(500)}`, 300);
    expect(out.startsWith(COMMENT_MARKER)).toBe(true);
    expect(out).not.toContain("yyy");
    expect(out.length).toBeLessThanOrEqual(300);
  });
});

describe("findReviewComment", () => {
  it("finds the bot comment that starts with the marker", () => {
    const comments = [{ id: 1, body: "hello", user: { login: COMMENT_AUTHOR } }, botComment(2)];
    expect(findReviewComment(comments)?.id).toBe(2);
  });

  it("ignores the marker in other people's comments or in the middle of a comment", () => {
    const comments = [
      { id: 1, body: REPORT, user: { login: "someone" } },
      botComment(2, `quoting\n${REPORT}`),
      { id: 3, body: null, user: { login: COMMENT_AUTHOR } },
    ];
    expect(findReviewComment(comments)).toBeUndefined();
  });
});

describe("hasNothingToReport", () => {
  it("is true only for an empty file list and no findings", () => {
    expect(hasNothingToReport(unchanged)).toBe(true);
    expect(hasNothingToReport(changed)).toBe(false);
    expect(hasNothingToReport({ files: [], findings: [{}] })).toBe(false);
    expect(hasNothingToReport(undefined)).toBe(false);
  });
});

describe("decide", () => {
  it("skips an empty report", () => {
    expect(decide({ markdown: "", report: undefined, comments: [] }).action).toBe("skip");
  });

  it("skips text that does not start with the marker", () => {
    expect(decide({ markdown: "oops", report: changed, comments: [] }).action).toBe("skip");
  });

  it("skips when nothing changed and no comment exists", () => {
    expect(decide({ markdown: EMPTY_REPORT, report: unchanged, comments: [] }).action).toBe("skip");
  });

  it("creates a comment when diagrams changed", () => {
    expect(decide({ markdown: REPORT, report: changed, comments: [] })).toEqual({ action: "create", body: REPORT });
  });

  it("updates the existing comment, even to say nothing changed any more", () => {
    expect(decide({ markdown: EMPTY_REPORT, report: unchanged, comments: [botComment(7)] })).toEqual({
      action: "update",
      id: 7,
      body: EMPTY_REPORT,
    });
  });

  it("creates when the report JSON is unreadable but the Markdown has content", () => {
    expect(decide({ markdown: REPORT, report: undefined, comments: [] }).action).toBe("create");
  });
});

describe("postReviewComment", () => {
  const context = (pullRequest = { number: 12 }) => ({
    repo: { owner: "o", repo: "r" },
    payload: { pull_request: pullRequest },
  });
  const files = (markdown, json) => async (path) => {
    const content = path.endsWith(".md") ? markdown : json;
    if (content === undefined) throw new Error("ENOENT");
    return content;
  };
  const mockGithub = (comments) => ({
    paginate: vi.fn(async () => comments),
    rest: {
      issues: { listComments: Symbol("list"), createComment: vi.fn(), updateComment: vi.fn() },
    },
  });

  it("creates one comment on the pull request", async () => {
    const github = mockGithub([]);
    const out = await postReviewComment({
      github,
      context: context(),
      markdownPath: "review.md",
      jsonPath: "review.json",
      read: files(REPORT, JSON.stringify(changed)),
    });
    expect(out).toEqual({ action: "create" });
    expect(github.rest.issues.createComment).toHaveBeenCalledWith({
      owner: "o",
      repo: "r",
      issue_number: 12,
      body: REPORT,
    });
    expect(github.rest.issues.updateComment).not.toHaveBeenCalled();
  });

  it("updates the existing comment instead of adding a second one", async () => {
    const github = mockGithub([botComment(99)]);
    await postReviewComment({
      github,
      context: context(),
      markdownPath: "review.md",
      jsonPath: "review.json",
      read: files(REPORT, JSON.stringify(changed)),
    });
    expect(github.rest.issues.updateComment).toHaveBeenCalledWith({
      owner: "o",
      repo: "r",
      comment_id: 99,
      body: REPORT,
    });
    expect(github.rest.issues.createComment).not.toHaveBeenCalled();
  });

  it("posts nothing when nothing changed and when files are missing", async () => {
    for (const read of [files(EMPTY_REPORT, JSON.stringify(unchanged)), files(undefined, undefined)]) {
      const github = mockGithub([]);
      const out = await postReviewComment({
        github,
        context: context(),
        markdownPath: "review.md",
        jsonPath: "review.json",
        read,
      });
      expect(out.action).toBe("skip");
      expect(github.rest.issues.createComment).not.toHaveBeenCalled();
      expect(github.rest.issues.updateComment).not.toHaveBeenCalled();
    }
  });

  it("rejects events that are not pull requests", async () => {
    await expect(
      postReviewComment({
        github: mockGithub([]),
        context: { repo: { owner: "o", repo: "r" }, payload: {} },
        markdownPath: "review.md",
        jsonPath: "review.json",
        read: files(REPORT, "{}"),
      }),
    ).rejects.toThrow("pull_request");
  });
});
