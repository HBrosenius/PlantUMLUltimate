import { detectDiagramKind } from "@plantuml-studio/review-core";
import { UsageError } from "./args";
import { checkSource } from "./checks";
import { compareFindings, isOk, isPlantUmlPath, JSON_VERSION, kindLabel, summarize, type ReviewResult } from "./model";
import { compare } from "./review";
import { directorySource } from "./source";
import { isAbsolute, resolve } from "node:path";

export interface ReviewFilesOptions {
  cwd: string;
  baseFile: string;
  headFile: string;
  strict: boolean;
}

/** The name a side is reported under: the path as the user typed it, with `/` as the separator on every platform. */
const displayName = (argument: string): string => argument.replace(/\\/g, "/");

async function readSide(option: string, argument: string, cwd: string) {
  if (!isPlantUmlPath(argument)) throw new UsageError(`${option}: ${argument} is not a PlantUML file`);
  const absolute = isAbsolute(argument) ? argument : resolve(cwd, argument);
  const read = await directorySource(cwd).read(absolute);
  if (read.state === "missing") throw new UsageError(`${option}: no such file: ${argument}`);
  if (read.state === "skipped") throw new UsageError(`${option}: ${argument} was not read (${read.reason})`);
  return read.text;
}

/**
 * `review --base-file a.puml --head-file b.puml`: the same review as a Git change, for two files on disk (a
 * repository is not needed). The result has one entry; the ignore rules and team rules, which belong to a
 * repository, are not applied.
 */
export async function runReviewFiles(options: ReviewFilesOptions): Promise<ReviewResult> {
  const before = await readSide("--base-file", options.baseFile, options.cwd);
  const after = await readSide("--head-file", options.headFile, options.cwd);
  return reviewTexts({
    before,
    after,
    baseName: displayName(options.baseFile),
    headName: displayName(options.headFile),
    strict: options.strict,
  });
}

export interface ReviewTextsOptions {
  before: string;
  after: string;
  /** The names the two sides are reported under; different names show as a rename. */
  baseName: string;
  headName: string;
  strict: boolean;
}

/** The review of two documents held in memory (the two-file mode after reading, and the MCP `review` tool). */
export function reviewTexts(options: ReviewTextsOptions): ReviewResult {
  const { before, after, baseName, headName } = options;
  const beforeKind = detectDiagramKind(before);
  const afterKind = detectDiagramKind(after);
  const same = (kind: typeof beforeKind) => (kind === "class" ? "component" : kind);
  if (same(beforeKind) !== same(afterKind))
    throw new UsageError(
      `the files are different kinds of diagram (${baseName}: ${kindLabel(beforeKind)}, ${headName}: ${kindLabel(afterKind)}); cannot compare them`,
    );
  const checked = checkSource(headName, after);
  const findings = [...checked.findings].sort(compareFindings);
  const summary = summarize(findings);
  const renamed = baseName !== headName;
  const files: ReviewResult["files"] =
    before === after && !renamed
      ? []
      : [
          {
            path: headName,
            ...(renamed ? { oldPath: baseName } : {}),
            status: renamed ? "renamed" : "modified",
            kind: afterKind ?? null,
            review: compare(before, after, beforeKind, afterKind),
          },
        ];
  return {
    version: JSON_VERSION,
    command: "review",
    strict: options.strict,
    ok: isOk(summary, options.strict),
    base: { ref: baseName },
    head: { type: "ref", ref: headName },
    files,
    checkedFiles: [checked.diagram],
    findings,
    ignoredBy: [],
    summary: {
      ignored: 0,
      files: files.length,
      added: 0,
      deleted: 0,
      modified: files.filter((file) => file.status === "modified").length,
      renamed: files.filter((file) => file.status === "renamed").length,
      reviewed: files.filter((file) => file.review.status === "reviewed").length,
      notReviewed: files.filter((file) => file.review.status === "not-reviewed").length,
      groups: files.reduce((sum, file) => sum + (file.review.status === "reviewed" ? file.review.groups.length : 0), 0),
      ...summary,
    },
  };
}
