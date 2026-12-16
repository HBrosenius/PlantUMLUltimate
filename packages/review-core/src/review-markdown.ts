import { sanitizeDisplayText } from "./display-text";
import { createUnifiedPatch, type ReviewGroup } from "./semantic-review";

/** GitHub refuses pull request bodies over 65,536 characters (GitLab allows more); stay well below. */
const MAX_BODY = 60_000;

const CONFIDENCE: Record<ReviewGroup["confidence"], string> = {
  confirmed: "confirmed",
  probable: "probable",
  unclassified: "unclassified",
};

/** U+2060 WORD JOINER: invisible, and enough to stop a host from recognising what follows as a reference. */
const WORD_JOINER = "⁠";

/**
 * Text that GitHub or GitLab would turn into a notification or a link: `@user` and `@org/team` mentions,
 * GitLab's `%milestone` and `$snippet` references. A word joiner after the sigil keeps the text readable and
 * copyable but no longer matches. An `@` that follows a letter or digit (an email address) is not a mention
 * on either host, so it is left alone.
 */
function neutraliseReferences(value: string): string {
  return value
    .replace(/(^|[^A-Za-z0-9])@(?=\S)/g, (_match, before: string) => `${before}@${WORD_JOINER}`)
    .replace(/%(?=[\w"'])/g, () => `%${WORD_JOINER}`)
    .replace(/[$](?=\d)/g, () => `$${WORD_JOINER}`);
}

/**
 * Text from the diagram goes into Markdown that GitHub and GitLab render, so it is kept literal: HTML-significant
 * characters become entities, Markdown punctuation is backslash-escaped, and mentions and references cannot
 * notify anyone. Line breaks become spaces.
 */
export function escapeMarkdown(value: string): string {
  // Clean first: sanitizeDisplayText makes U+2060 visible, and neutraliseReferences adds U+2060 on purpose.
  return neutraliseReferences(sanitizeDisplayText(value.replace(/[\r\n]+/g, " ")))
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/([\\`*_{}[\]()#+\-.!|~])/g, "\\$1");
}

/** A code fence longer than any run of backticks in the text, so the text cannot close it. */
export function fenceFor(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  return "`".repeat(Math.max(3, longest + 1));
}

/**
 * The pull request description: the semantic review (change groups with confidence), then the unified patch in
 * a collapsed block. A patch too long for GitHub's limit is cut, and the description says so.
 */
export function createReviewMarkdown(
  path: string,
  leftSource: string,
  rightSource: string,
  groups: readonly ReviewGroup[],
): string {
  const count = `${groups.length} change group${groups.length === 1 ? "" : "s"}`;
  const items = groups.length
    ? groups.map((group) => {
        const detail = group.detail ? ` — ${escapeMarkdown(group.detail)}` : "";
        return `- **${escapeMarkdown(group.title)}**${detail} _(${CONFIDENCE[group.confidence]})_`;
      })
    : ["- No changes found."];
  const head = [
    "## Diagram changes",
    "",
    `${count} in \`${sanitizeDisplayText(path).replace(/`/g, "'")}\`.`,
    "",
    ...items,
    "",
  ].join("\n");
  const footer = "\n---\n_Proposed with PlantUML Ultimate._\n";

  let patch = createUnifiedPatch(path, leftSource, rightSource);
  let cut = "";
  const room = MAX_BODY - head.length - footer.length - 200;
  if (patch.length > room) {
    patch = patch.slice(0, Math.max(0, room));
    cut = "\n_The patch was cut to fit the description limit; see the request's changes for the whole change._\n";
  }
  const fence = fenceFor(patch);
  return (
    [
      head,
      "<details><summary>Source patch</summary>",
      "",
      `${fence}diff`,
      patch.replace(/\n$/, ""),
      fence,
      "",
      "</details>",
      cut,
    ].join("\n") + footer
  );
}
