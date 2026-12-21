import { describeKindsWith, escapeMarkdown, sanitizeDisplayText } from "@plantuml-studio/review-core";
import type { OpenInApp } from "./args";
import { OPEN_LINK_LABEL, openLinkFor } from "./open-link";
import { formatSarif } from "./sarif";
import {
  compareStrings,
  kindLabel,
  type CheckedDiagram,
  type CheckFormat,
  type CheckResult,
  type Finding,
  type OutputFormat,
  type ReviewedFile,
  type RulesInfo,
  type ReviewResult,
} from "./model";

/** Marker the R4 action will use to find and update its one comment. */
export const COMMENT_MARKER = "<!-- plantuml-ultimate:review -->";

export function formatCheck(result: CheckResult, format: CheckFormat, version = "0.0.0"): string {
  if (format === "sarif") return formatSarif(result, version);
  if (format === "json") return json(result);
  return format === "markdown" ? checkMarkdown(result) : checkText(result);
}

export function formatReview(result: ReviewResult, format: OutputFormat, openInApp?: OpenInApp): string {
  if (format === "json") return json(result);
  return format === "markdown" ? reviewMarkdown(result, openInApp) : reviewText(result);
}

function json(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** Text from a diagram or a path must not carry terminal escape sequences, line breaks or bidi controls into the output. */
const clean = (text: string): string => sanitizeDisplayText(text);

function location(finding: Finding): string {
  if (finding.line === undefined) return finding.file;
  return `${finding.file}:${finding.line}:${finding.column ?? 1}`;
}

function findingLine(finding: Finding): string {
  return clean(`${location(finding)}: ${finding.severity} [${finding.code}] ${finding.message}`);
}

function totals(summary: { errors: number; warnings: number; notes: number }): string {
  return `${plural(summary.errors, "error")}, ${plural(summary.warnings, "warning")}, ${plural(summary.notes, "note")}`;
}

/** "3 files ignored (stdlib, .plantuml-ultimate-ignore)", or undefined when nothing was ignored. */
function ignoredLine(ignored: number, sources: readonly string[], what = "file"): string | undefined {
  if (ignored === 0) return undefined;
  return `${plural(ignored, what)} ignored (${sources.join(", ")})`;
}

/** "Unknown diagram kind (2)": the files with no syntax diagnostics for their kind, so their syntax was not checked. */
function uncheckedKinds(files: readonly CheckedDiagram[]): string | undefined {
  const counts = new Map<string, number>();
  for (const file of files) {
    if (file.syntax === "checked") continue;
    const label = kindLabel(file.kind);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  if (counts.size === 0) return undefined;
  return [...counts.entries()]
    .sort((a, b) => compareStrings(a[0], b[0]))
    .map(([label, count]) => `${label} (${count})`)
    .join(", ");
}

/** "Team rules: .plantuml-ultimate.json (3 rules)", or undefined when there is no configuration file. */
function rulesLine(info: RulesInfo | undefined): string | undefined {
  return info === undefined ? undefined : `Team rules: ${info.file} (${plural(info.rules, "rule")})`;
}

function checkText(result: CheckResult): string {
  const lines = [`plantuml-studio check: ${plural(result.summary.files, "diagram")} checked`, ""];
  if (result.findings.length === 0) lines.push("No problems found.");
  else lines.push(...result.findings.map(findingLine));
  const unchecked = uncheckedKinds(result.files);
  if (unchecked) lines.push("", `Syntax diagnostics are not available for: ${unchecked}.`);
  const ignored = ignoredLine(result.summary.ignored, result.ignoredBy);
  if (ignored) lines.push("", ignored);
  const rules = rulesLine(result.teamRules);
  if (rules) lines.push("", rules);
  lines.push("", totals(result.summary));
  return `${lines.join("\n")}\n`;
}

const STATUS_LETTER = { added: "A", deleted: "D", modified: "M", renamed: "R" } as const;

function fileHeading(file: ReviewedFile): string {
  const path = file.oldPath === undefined ? file.path : `${file.oldPath} -> ${file.path}`;
  return clean(`${STATUS_LETTER[file.status]} ${path} (${kindLabel(file.kind)})`);
}

function reviewText(result: ReviewResult): string {
  const head = result.head.type === "ref" ? result.head.ref : "working tree";
  const lines = [`plantuml-studio review: ${clean(result.base.ref)} -> ${clean(head)}`, ""];
  if (result.files.length === 0) lines.push("No PlantUML files changed.");
  else lines.push(`${plural(result.summary.files, "PlantUML file")} changed`, "");
  for (const file of result.files) {
    lines.push(fileHeading(file));
    const review = file.review;
    if (review.status === "reviewed") {
      if (review.groups.length === 0) lines.push("  no semantic changes found");
      for (const group of review.groups) {
        lines.push(clean(`  - [${group.confidence}] ${group.title}${group.detail ? ` - ${group.detail}` : ""}`));
      }
    } else if (review.status === "not-reviewed") lines.push(clean(`  not reviewed: ${review.message}`));
    lines.push("");
  }
  lines.push("Checks");
  if (result.findings.length === 0) lines.push("No problems found.");
  else lines.push(...result.findings.map(findingLine));
  const unchecked = uncheckedKinds(result.checkedFiles);
  if (unchecked) lines.push("", `Syntax diagnostics are not available for: ${unchecked}.`);
  const ignored = ignoredLine(result.summary.ignored, result.ignoredBy, "changed file");
  if (ignored) lines.push("", `${ignored}: reviewed, but not checked.`);
  const rules = rulesLine(result.teamRules);
  if (rules) lines.push("", rules);
  lines.push("", totals(result.summary));
  return `${lines.join("\n")}\n`;
}

/** A path inside inline code: a backtick would end the span, so it becomes an apostrophe. */
function code(text: string): string {
  return `\`${clean(text).replace(/`/g, "'")}\``;
}

function markdownFinding(finding: Finding, withFile: boolean): string {
  const where = finding.line === undefined ? "" : `line ${finding.line}: `;
  const prefix = withFile ? `${code(finding.file)} ` : "";
  return `- ${prefix}**${finding.severity}** ${where}${escapeMarkdown(clean(finding.message))} _(${code(finding.code)})_`;
}

function problemSummary(findings: readonly Finding[]): string {
  if (findings.length === 0) return "no problems";
  const errors = findings.filter((finding) => finding.severity === "error").length;
  const warnings = findings.filter((finding) => finding.severity === "warning").length;
  const notes = findings.length - errors - warnings;
  return [
    errors ? plural(errors, "error") : undefined,
    warnings ? plural(warnings, "warning") : undefined,
    notes ? plural(notes, "note") : undefined,
  ]
    .filter((part): part is string => part !== undefined)
    .join(", ");
}

const SCOPE_NOTE =
  "Checks cover syntax diagnostics (the parsers' own, plus source checks for Sequence and C4 diagrams), unmatched `@start` and `@end` lines, " +
  "remote `!include` lines and `project.pumlproject` manifests. Includes are never fetched or followed.";

function checkMarkdown(result: CheckResult): string {
  const lines = [`### PlantUML Ultimate check — ${plural(result.summary.files, "diagram")} checked`, ""];
  if (result.findings.length === 0) lines.push("No problems found.");
  else lines.push(...result.findings.map((finding) => markdownFinding(finding, true)));
  const unchecked = uncheckedKinds(result.files);
  if (unchecked) lines.push("", `Syntax diagnostics are not available for: ${escapeMarkdown(unchecked)}.`);
  const ignored = ignoredLine(result.summary.ignored, result.ignoredBy);
  if (ignored) lines.push("", `${escapeMarkdown(ignored)}.`);
  const rules = rulesLine(result.teamRules);
  if (rules) lines.push("", `${escapeMarkdown(rules)}.`);
  lines.push("", SCOPE_NOTE, "", `${totals(result.summary)}.`);
  return `${lines.join("\n")}\n`;
}

const REVIEW_SCOPE_NOTE =
  `The semantic review compares ${describeKindsWith("semanticReview", kindLabel)} diagrams. Files whose kind cannot be detected are listed as not ` +
  "reviewed. It does not render diagrams. " +
  SCOPE_NOTE;

function reviewMarkdown(result: ReviewResult, openInApp?: OpenInApp): string {
  const head = result.head.type === "ref" ? result.head.ref : "the working tree";
  const lines = [
    COMMENT_MARKER,
    `### PlantUML Ultimate review — ${plural(result.summary.files, "diagram")} changed`,
    "",
    `Compared ${code(result.base.ref)} with ${result.head.type === "ref" ? code(head) : head}.`,
    "",
  ];
  const forFile = (path: string) => result.findings.filter((finding) => finding.file === path);
  const listed = new Set<string>();
  for (const file of result.files) {
    listed.add(file.path);
    const path = file.oldPath === undefined ? code(file.path) : `${code(file.oldPath)} → ${code(file.path)}`;
    const findings = file.status === "deleted" ? [] : forFile(file.path);
    const problems = file.status === "deleted" ? "" : ` · ${problemSummary(findings)}`;
    lines.push(`**${path}** (${kindLabel(file.kind)}) · ${file.status}${problems}`);
    const body: string[] = [];
    const link = openLinkFor(openInApp, file);
    if (link !== undefined) body.push(`[${OPEN_LINK_LABEL}](${link})`, "");
    const review = file.review;
    if (review.status === "reviewed") {
      if (review.groups.length === 0) body.push("- No semantic changes found.");
      for (const group of review.groups) {
        const detail = group.detail ? ` — ${escapeMarkdown(clean(group.detail))}` : "";
        body.push(`- **${escapeMarkdown(clean(group.title))}**${detail} _(${group.confidence})_`);
      }
    } else if (review.status === "not-reviewed") body.push(`- Not reviewed: ${escapeMarkdown(clean(review.message))}`);
    for (const finding of findings) body.push(markdownFinding(finding, false));
    lines.push(...(body.length > 0 ? ["", ...body] : []), "");
  }
  const other = result.findings.filter((finding) => !listed.has(finding.file));
  if (other.length > 0)
    lines.push("**Other checks**", "", ...other.map((finding) => markdownFinding(finding, true)), "");
  if (result.files.length === 0 && other.length === 0) lines.push("No PlantUML files changed.", "");
  const unchecked = uncheckedKinds(result.checkedFiles);
  if (unchecked) lines.push(`Syntax diagnostics are not available for: ${escapeMarkdown(unchecked)}.`, "");
  const ignored = ignoredLine(result.summary.ignored, result.ignoredBy, "changed file");
  if (ignored) lines.push(`${escapeMarkdown(ignored)}: reviewed, but not checked.`, "");
  const rules = rulesLine(result.teamRules);
  if (rules) lines.push(`${escapeMarkdown(rules)}.`, "");
  lines.push(REVIEW_SCOPE_NOTE, "", `${totals(result.summary)}.`);
  return `${lines.join("\n")}\n`;
}
