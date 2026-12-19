import { buildReviewGroups, detectDiagramKind, type DiagramKind } from "@plantuml-studio/review-core";
import { UsageError } from "./args";
import { checkManifest, checkSource } from "./checks";
import { diffChanges, listUntracked, resolveCommit, type RawChange } from "./git";
import {
  compareFindings,
  compareStrings,
  isManifestPath,
  isOk,
  isPlantUmlPath,
  JSON_VERSION,
  kindLabel,
  MAX_REVIEWED_FILES,
  REVIEWED_KINDS,
  summarize,
  type ChangeStatus,
  type CheckedDiagram,
  type FileReview,
  type Finding,
  type ReviewedFile,
  type ReviewResult,
} from "./model";
import { ignoredBy, loadIgnore, NO_IGNORE } from "./ignore";
import { CONFIG_FILE_NAME, loadRules } from "./rules";
import { commitSource, workingTreeSource, type ReadResult, type TreeSource } from "./source";

interface Change {
  status: ChangeStatus;
  path: string;
  oldPath?: string;
}

function toChanges(raw: readonly RawChange[]): Change[] {
  const changes: Change[] = [];
  for (const item of raw) {
    if (item.status === "R" && item.oldPath !== undefined) {
      // A rename across the PlantUML boundary (foo.txt to foo.puml) is an addition or a deletion for the review.
      if (!isPlantUmlPath(item.oldPath)) changes.push({ status: "added", path: item.path });
      else if (!isPlantUmlPath(item.path)) changes.push({ status: "deleted", path: item.oldPath });
      else changes.push({ status: "renamed", path: item.path, oldPath: item.oldPath });
    } else if (item.status === "A") changes.push({ status: "added", path: item.path });
    else if (item.status === "D") changes.push({ status: "deleted", path: item.path });
    else changes.push({ status: "modified", path: item.path });
  }
  return changes;
}

/** A diagram that moves between `class` and `component` is still the same kind of diagram for the comparison. */
function reviewKind(kind: DiagramKind | undefined): DiagramKind | undefined {
  return kind === "class" ? "component" : kind;
}

function skipped(read: Extract<ReadResult, { state: "skipped" }>): FileReview {
  return { status: "not-reviewed", reason: "skipped", message: read.reason };
}

/** The review of one file whose before and after sources are both known. Exported for the unit tests. */
export function compare(
  before: string,
  after: string,
  beforeKind: DiagramKind | undefined,
  afterKind: DiagramKind | undefined,
): FileReview {
  if (reviewKind(beforeKind) !== reviewKind(afterKind)) {
    return {
      status: "not-reviewed",
      reason: "kind-changed",
      message: `kind changed from ${kindLabel(beforeKind)} to ${kindLabel(afterKind)}`,
    };
  }
  if (!afterKind || !REVIEWED_KINDS.has(afterKind)) {
    return { status: "not-reviewed", reason: "unsupported-kind", message: kindLabel(afterKind) };
  }
  try {
    const groups = buildReviewGroups(before, after, afterKind).map((group) => ({
      title: group.title,
      detail: group.detail,
      changeKind: group.changeKind,
      confidence: group.confidence,
    }));
    return { status: "reviewed", groups };
  } catch (error) {
    return {
      status: "not-reviewed",
      reason: "failed",
      message: `review failed: ${error instanceof Error ? error.message : "unknown error"}`,
    };
  }
}

export interface ReviewOptions {
  root: string;
  base: string;
  head?: string;
  strict: boolean;
  /** False for `--no-ignore`. */
  ignore: boolean;
}

export async function runReview(options: ReviewOptions): Promise<ReviewResult> {
  const { root } = options;
  const baseCommit = await resolveCommit(root, options.base);
  if (!baseCommit) throw new UsageError(`--base: unknown revision "${options.base}" (is the history fetched?)`);
  let headSource: TreeSource;
  let headCommit: string | undefined;
  if (options.head === undefined) headSource = workingTreeSource(root);
  else {
    headCommit = await resolveCommit(root, options.head);
    if (!headCommit) throw new UsageError(`--head: unknown revision "${options.head}" (is the history fetched?)`);
    headSource = commitSource(root, headCommit);
  }
  const baseSource = commitSource(root, baseCommit);

  const raw = await diffChanges(root, baseCommit, headCommit);
  if (!headCommit) {
    // The working-tree diff lists tracked files only; new files that are not yet added count as additions.
    const known = new Set(raw.map((item) => item.path));
    for (const path of await listUntracked(root)) if (!known.has(path)) raw.push({ status: "A", path });
  }
  const everyChange = toChanges(raw);
  const changedPaths = new Set(
    raw.flatMap((item) => (item.oldPath === undefined ? [item.path] : [item.path, item.oldPath])),
  );
  const removedPaths = new Set(
    raw.flatMap((item) =>
      item.status === "D" ? [item.path] : item.status === "R" && item.oldPath !== undefined ? [item.oldPath] : [],
    ),
  );

  const files: ReviewedFile[] = [];
  const checkedFiles: CheckedDiagram[] = [];
  const ignore = options.ignore ? await loadIgnore(headSource) : NO_IGNORE;
  // The rules of the version being reviewed. A bad file stops the command (exit status 2).
  const team = await loadRules(headSource);
  const ignoredReasons: string[] = [];
  const findings: Finding[] = [...ignore.findings];

  const diagrams = everyChange
    .filter((change) => isPlantUmlPath(change.path))
    .sort((a, b) => compareStrings(a.path, b.path));
  for (const [index, change] of diagrams.entries()) {
    const entry = {
      path: change.path,
      ...(change.oldPath === undefined ? {} : { oldPath: change.oldPath }),
      status: change.status,
    };
    if (index >= MAX_REVIEWED_FILES) {
      const reason = `more than ${MAX_REVIEWED_FILES} diagram files changed; this one was not reviewed`;
      findings.push({ file: change.path, severity: "warning", code: "file-skipped", message: `Skipped: ${reason}` });
      files.push({ ...entry, kind: null, review: { status: "not-reviewed", reason: "skipped", message: reason } });
      continue;
    }
    if (change.status === "deleted") {
      const before = await baseSource.read(change.path);
      const kind = before.state === "ok" ? detectDiagramKind(before.text) : undefined;
      files.push({ ...entry, kind: kind ?? null, review: { status: "not-applicable", reason: "deleted" } });
      continue;
    }
    const after = await headSource.read(change.path);
    if (after.state === "missing") continue;
    if (after.state === "skipped") {
      findings.push({
        file: change.path,
        severity: "warning",
        code: "file-skipped",
        message: `Skipped: ${after.reason}`,
      });
      files.push({ ...entry, kind: null, review: skipped(after) });
      continue;
    }
    const afterKind = detectDiagramKind(after.text);
    // An ignored file is still reviewed below; only its check findings are dropped.
    const ignoredReason = ignore.reason(change.path);
    if (ignoredReason === undefined) {
      const checked = checkSource(change.path, after.text, team?.rules);
      checkedFiles.push(checked.diagram);
      findings.push(...checked.findings);
    } else ignoredReasons.push(ignoredReason);

    if (change.status === "added") {
      files.push({ ...entry, kind: afterKind ?? null, review: { status: "not-applicable", reason: "added" } });
      continue;
    }
    const before = await baseSource.read(change.oldPath ?? change.path);
    if (before.state === "missing") {
      files.push({ ...entry, kind: afterKind ?? null, review: { status: "not-applicable", reason: "added" } });
      continue;
    }
    if (before.state === "skipped") {
      files.push({ ...entry, kind: afterKind ?? null, review: skipped(before) });
      continue;
    }
    // A file whose text is unchanged and whose path is unchanged (a mode change) has nothing to review.
    if (change.status === "modified" && before.text === after.text) continue;
    files.push({
      ...entry,
      kind: afterKind ?? null,
      review: compare(before.text, after.text, detectDiagramKind(before.text), afterKind),
    });
  }

  // Project manifests: only those that changed, or that list a document this change removes or renames.
  for (const path of (await headSource.list()).filter(isManifestPath)) {
    const manifestChanged = changedPaths.has(path);
    const ignoredReason = ignore.reason(path);
    if (ignoredReason !== undefined) {
      if (manifestChanged) ignoredReasons.push(ignoredReason);
      continue;
    }
    const read = await headSource.read(path);
    if (read.state !== "ok") continue;
    for (const { document, ...finding } of await checkManifest(path, read.text, (item) => headSource.exists(item))) {
      if (manifestChanged || (document !== undefined && removedPaths.has(document))) findings.push(finding);
    }
  }

  findings.sort(compareFindings);
  files.sort((a, b) => compareStrings(a.path, b.path));
  checkedFiles.sort((a, b) => compareStrings(a.path, b.path));
  const summary = summarize(findings);
  const count = (status: ChangeStatus) => files.filter((file) => file.status === status).length;
  return {
    version: JSON_VERSION,
    command: "review",
    strict: options.strict,
    ok: isOk(summary, options.strict),
    base: { ref: options.base },
    head: options.head === undefined ? { type: "working-tree" } : { type: "ref", ref: options.head },
    files,
    checkedFiles,
    findings,
    ignoredBy: ignoredBy(ignoredReasons),
    ...(team === undefined ? {} : { teamRules: { file: CONFIG_FILE_NAME, rules: team.count } }),
    summary: {
      ignored: ignoredReasons.length,
      files: files.length,
      added: count("added"),
      deleted: count("deleted"),
      modified: count("modified"),
      renamed: count("renamed"),
      reviewed: files.filter((file) => file.review.status === "reviewed").length,
      notReviewed: files.filter((file) => file.review.status === "not-reviewed").length,
      groups: files.reduce((sum, file) => sum + (file.review.status === "reviewed" ? file.review.groups.length : 0), 0),
      ...summary,
    },
  };
}
