// Decides how the "Diagram review" workflow posts the CLI's Markdown report as ONE pull request comment
// (B6 slice R4). The workflow keeps only glue; the logic lives here so it can be tested without GitHub.
//
// It handles text only: it never runs the CLI, never touches the network on its own, and reads nothing but
// the two report files it is given. All API access goes through the `github` object that
// actions/github-script passes in (tests pass a mock).

import { readFile } from "node:fs/promises";

/** First line of every report the CLI prints with `--format markdown` (packages/cli/src/format.ts). */
export const COMMENT_MARKER = "<!-- plantuml-ultimate:review -->";

/** GitHub rejects comment bodies over 65,536 characters. Stay well below it. */
export const MAX_COMMENT_LENGTH = 60000;

/** The only author whose comment is updated: the one the workflow itself posts with GITHUB_TOKEN. */
export const COMMENT_AUTHOR = "github-actions[bot]";

const TRUNCATION_NOTE =
  "_The report was too long for a comment and is cut here. The full report is in the `diagram-review` artifact of this workflow run._";

/**
 * Cuts `markdown` to at most `limit` characters at a line boundary and appends a note. Text that already fits is
 * returned unchanged. The first line (the marker) is always kept, and a code fence left open by the cut is closed.
 */
export function truncateComment(markdown, limit = MAX_COMMENT_LENGTH) {
  if (markdown.length <= limit) return markdown;
  const footer = `\n\n${TRUNCATION_NOTE}\n`;
  const room = Math.max(0, limit - footer.length - 4); // 4 for a possible closing fence
  let cut = markdown.lastIndexOf("\n", room);
  if (cut < 0) cut = 0; // one enormous first line: keep nothing of it
  let kept = markdown.slice(0, cut);
  if (!kept.startsWith(COMMENT_MARKER)) kept = COMMENT_MARKER;
  const fences = kept.split("\n").filter((line) => line.trimStart().startsWith("```")).length;
  if (fences % 2 === 1) kept += "\n```";
  return `${kept}${footer}`;
}

/** The comment this workflow owns: written by the Actions bot and starting with the marker. */
export function findReviewComment(comments) {
  return comments.find(
    (comment) =>
      typeof comment.body === "string" &&
      comment.body.trimStart().startsWith(COMMENT_MARKER) &&
      comment.user?.login === COMMENT_AUTHOR,
  );
}

/** True when the JSON report has no changed PlantUML file and no finding (the Markdown then says so). */
export function hasNothingToReport(report) {
  return (
    Array.isArray(report?.files) &&
    report.files.length === 0 &&
    Array.isArray(report?.findings) &&
    report.findings.length === 0
  );
}

/**
 * @param {{ markdown: string, report: unknown, comments: Array<{id: number, body?: string, user?: {login?: string}}> }} input
 * @returns {{ action: "skip", reason: string } | { action: "create", body: string } | { action: "update", id: number, body: string }}
 */
export function decide({ markdown, report, comments }) {
  if (markdown.trim() === "") return { action: "skip", reason: "the CLI produced no report (usage error?)" };
  if (!markdown.trimStart().startsWith(COMMENT_MARKER))
    return { action: "skip", reason: "the report does not start with the review marker" };
  const existing = findReviewComment(comments);
  if (existing === undefined && hasNothingToReport(report))
    return { action: "skip", reason: "no PlantUML file changed and there is no earlier comment" };
  const body = truncateComment(markdown.trimStart());
  return existing === undefined ? { action: "create", body } : { action: "update", id: existing.id, body };
}

async function readText(path, read) {
  try {
    return await read(path, "utf8");
  } catch {
    return "";
  }
}

/**
 * Posts, updates or skips the comment. `github` and `context` come from actions/github-script.
 * Returns the decision (without the body) so the caller can log it.
 */
export async function postReviewComment({ github, context, core, markdownPath, jsonPath, read = readFile }) {
  const pullRequest = context.payload.pull_request;
  if (pullRequest === undefined) throw new Error("This script only handles pull_request events.");
  const { owner, repo } = context.repo;
  const issue_number = pullRequest.number;

  const markdown = await readText(markdownPath, read);
  let report;
  try {
    report = JSON.parse(await readText(jsonPath, read));
  } catch {
    report = undefined;
  }

  const comments = await github.paginate(github.rest.issues.listComments, { owner, repo, issue_number, per_page: 100 });
  const decision = decide({ markdown, report, comments });

  if (decision.action === "create") {
    await github.rest.issues.createComment({ owner, repo, issue_number, body: decision.body });
  } else if (decision.action === "update") {
    await github.rest.issues.updateComment({ owner, repo, comment_id: decision.id, body: decision.body });
  }
  const summary = decision.action === "skip" ? `skip: ${decision.reason}` : decision.action;
  core?.info?.(`Diagram review comment: ${summary}`);
  return decision.action === "skip" ? decision : { action: decision.action };
}
