import { kindCliLabel, kindsWith, type DiagramKind } from "@plantuml-studio/review-core";

/** Version of the JSON output shape. Bump it when a field is removed or changes meaning. */
export const JSON_VERSION = 1;

export type Severity = "error" | "warning" | "note";
export type OutputFormat = "text" | "json" | "markdown";
/** `check` also writes SARIF; `review` does not (plan section 4). */
export type CheckFormat = OutputFormat | "sarif";

export interface Finding {
  /** Repository-relative POSIX path. */
  file: string;
  line?: number;
  column?: number;
  severity: Severity;
  code: string;
  message: string;
}

/** `checked`: syntax diagnostics exist for this kind. `not-available`: they do not (a file whose kind is unknown). */
export type SyntaxCoverage = "checked" | "not-available";

export interface CheckedDiagram {
  path: string;
  kind: DiagramKind | null;
  syntax: SyntaxCoverage;
}

export interface Summary {
  errors: number;
  warnings: number;
  notes: number;
}

export type ChangeStatus = "added" | "deleted" | "modified" | "renamed";

export interface GroupSummary {
  title: string;
  detail: string;
  changeKind: "added" | "removed" | "modified";
  confidence: "confirmed" | "probable" | "unclassified";
}

export type FileReview =
  | { status: "reviewed"; groups: GroupSummary[] }
  | { status: "not-reviewed"; reason: "unsupported-kind" | "kind-changed" | "skipped" | "failed"; message: string }
  | { status: "not-applicable"; reason: "added" | "deleted" };

export interface ReviewedFile {
  path: string;
  oldPath?: string;
  status: ChangeStatus;
  kind: DiagramKind | null;
  review: FileReview;
}

/** Present when `.plantuml-ultimate.json` was read (additive in version 1): the file and how many rules it turns on. */
export interface RulesInfo {
  file: string;
  rules: number;
}

export interface CheckResult {
  version: typeof JSON_VERSION;
  command: "check";
  strict: boolean;
  ok: boolean;
  files: CheckedDiagram[];
  findings: Finding[];
  /** Additive in version 1: the sources that ignored at least one file ("stdlib", ".plantuml-ultimate-ignore"). */
  ignoredBy: string[];
  teamRules?: RulesInfo;
  /** `ignored` is additive in version 1: PlantUML files and manifests left out by the ignore rules. */
  summary: Summary & { files: number; ignored: number };
}

export interface ReviewResult {
  version: typeof JSON_VERSION;
  command: "review";
  strict: boolean;
  ok: boolean;
  base: { ref: string };
  head: { type: "ref"; ref: string } | { type: "working-tree" };
  files: ReviewedFile[];
  checkedFiles: CheckedDiagram[];
  findings: Finding[];
  /** Additive in version 1, as in the check result. Ignored files are still reviewed; only their checks are dropped. */
  ignoredBy: string[];
  /** The team rules applied to the changed files (read from the head version of the file). */
  teamRules?: RulesInfo;
  summary: Summary & {
    ignored: number;
    files: number;
    added: number;
    deleted: number;
    modified: number;
    renamed: number;
    reviewed: number;
    notReviewed: number;
    groups: number;
  };
}

export const KIND_LABEL: Record<DiagramKind, string> = {
  gantt: kindCliLabel("gantt"),
  sequence: kindCliLabel("sequence"),
  usecase: kindCliLabel("usecase"),
  class: kindCliLabel("class"),
  component: kindCliLabel("component"),
  activity: kindCliLabel("activity"),
  wbs: kindCliLabel("wbs"),
  kanban: kindCliLabel("kanban"),
  mindmap: kindCliLabel("mindmap"),
  c4: kindCliLabel("c4"),
  state: kindCliLabel("state"),
  plantuml: kindCliLabel("plantuml"),
};

export function kindLabel(kind: DiagramKind | null | undefined): string {
  return kind ? KIND_LABEL[kind] : "unknown diagram kind";
}

/** The kinds the semantic review compares in depth (the `semanticReview` column of the capability table). */
export const REVIEWED_KINDS: ReadonlySet<DiagramKind> = new Set<DiagramKind>(kindsWith("semanticReview"));

/** Same list as the web app's `PLANTUML_EXTENSIONS` (features/git/git-provider.ts). */
export const PLANTUML_EXTENSIONS: readonly string[] = [".puml", ".plantuml", ".pu", ".iuml", ".wsd"];

export const PROJECT_MANIFEST_NAME = "project.pumlproject";

/** Files larger than this are skipped, not parsed (plan section 6: a size limit per file). */
export const MAX_FILE_BYTES = 1024 * 1024;

/**
 * A review reads and compares each changed diagram (about 10 ms each, measured: 1000 files took 11 s). Files beyond
 * this many, in path order, are listed as not reviewed instead of letting one huge change run for minutes.
 */
export const MAX_REVIEWED_FILES = 200;

export function isPlantUmlPath(path: string): boolean {
  const lower = path.toLowerCase();
  return PLANTUML_EXTENSIONS.some((extension) => lower.endsWith(extension));
}

export function isManifestPath(path: string): boolean {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return name === PROJECT_MANIFEST_NAME;
}

export function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

const SEVERITY_RANK: Record<Severity, number> = { error: 0, warning: 1, note: 2 };

export function compareFindings(a: Finding, b: Finding): number {
  return (
    compareStrings(a.file, b.file) ||
    (a.line ?? 0) - (b.line ?? 0) ||
    (a.column ?? 0) - (b.column ?? 0) ||
    SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
    compareStrings(a.code, b.code) ||
    compareStrings(a.message, b.message)
  );
}

export function summarize(findings: readonly Finding[]): Summary {
  return {
    errors: findings.filter((finding) => finding.severity === "error").length,
    warnings: findings.filter((finding) => finding.severity === "warning").length,
    notes: findings.filter((finding) => finding.severity === "note").length,
  };
}

/** Exit status 1 when there are errors, or warnings under `--strict`. */
export function isOk(summary: Summary, strict: boolean): boolean {
  return summary.errors === 0 && (!strict || summary.warnings === 0);
}
