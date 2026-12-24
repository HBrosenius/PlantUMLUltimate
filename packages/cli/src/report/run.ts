import { detectDiagramKind } from "@plantuml-studio/review-core";
import { UsageError, type OpenInApp } from "../args";
import { openLinkFor } from "../open-link";
import { resolveCommit } from "../git";
import type { Finding } from "../model";
import { createRenderer, RendererUnavailableError, type Renderer, type RenderOutcome } from "../render/browser";
import { runReview } from "../review";
import { commitSource, workingTreeSource, type ReadResult, type TreeSource } from "../source";
import { buildReportHtml, type ReportFileInput, type ReportInput, type SideInput } from "./build";
import type { ReviewResult } from "../model";

export interface ReportOptions {
  root: string;
  base: string;
  head?: string;
  /** False for `--no-ignore`. */
  ignore: boolean;
  /** Per-diagram render limit in milliseconds. */
  timeoutMs?: number;
  /** Adds an "Open in PlantUML Ultimate" link to each changed diagram that still exists. */
  openInApp?: OpenInApp;
  /** True for `--board-details`: a Kanban card is drawn with all its lines and sub-items, not only its title. */
  boardDetails?: boolean;
  /** For tests: a renderer to use instead of starting Chromium. It is not closed by `runReport`. */
  renderer?: Renderer;
}

export interface ReportResult {
  html: string;
  review: ReviewResult;
  /** Pictures drawn, and sides left as a placeholder (not counting "no such version"). */
  rendered: number;
  notRendered: number;
  /** Set when the renderer could not start; every picture is then a placeholder. */
  rendererNote?: string;
}

/** The PlantUML files are the same ones `review` lists; this opens the two sides again to read their text. */
async function openSources(options: ReportOptions): Promise<{ base: TreeSource; head: TreeSource }> {
  const baseCommit = await resolveCommit(options.root, options.base);
  if (!baseCommit) throw new UsageError(`--base: unknown revision "${options.base}" (is the history fetched?)`);
  const base = commitSource(options.root, baseCommit);
  if (options.head === undefined) return { base, head: workingTreeSource(options.root) };
  const headCommit = await resolveCommit(options.root, options.head);
  if (!headCommit) throw new UsageError(`--head: unknown revision "${options.head}" (is the history fetched?)`);
  return { base, head: commitSource(options.root, headCommit) };
}

/** An include fragment has no `@start` of its own, so it is not a picture. */
const isFragment = (path: string) => path.toLowerCase().endsWith(".iuml");

function placeholderReason(outcome: Extract<RenderOutcome, { ok: false }>): string {
  switch (outcome.reason) {
    case "timeout":
      return outcome.error;
    case "limit":
      return `Over a rendering limit: ${outcome.error}`;
    case "syntax":
      return `The renderer reports an error: ${outcome.error}`;
    default:
      return `The renderer failed: ${outcome.error}`;
  }
}

interface Side {
  input: SideInput;
  notes: readonly string[];
}

export async function runReport(options: ReportOptions): Promise<ReportResult> {
  const review = await runReview({
    root: options.root,
    base: options.base,
    strict: false,
    ignore: options.ignore,
    ...(options.head === undefined ? {} : { head: options.head }),
  });
  const sources = await openSources(options);

  let renderer: Renderer | undefined = options.renderer;
  let rendererNote: string | undefined;
  let started = false;
  // The browser starts on the first picture that needs it, so a review without PlantUML changes costs nothing.
  const needRenderer = async (): Promise<Renderer | undefined> => {
    if (renderer || rendererNote !== undefined) return renderer;
    try {
      renderer = await createRenderer(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs });
      started = true;
    } catch (error) {
      rendererNote = error instanceof RendererUnavailableError ? error.message : "The renderer could not start.";
    }
    return renderer;
  };

  const cache = new Map<string, Side>();
  let rendered = 0;
  let notRendered = 0;
  const count = (side: Side): Side => {
    if (side.input.state === "svg") rendered += 1;
    else if (side.input.state === "placeholder") notRendered += 1;
    return side;
  };
  const absent: Side = { input: { state: "absent" }, notes: [] };

  const sideOf = async (path: string, read: ReadResult): Promise<Side> => {
    if (read.state === "missing") return absent;
    if (read.state === "skipped")
      return count({ input: { state: "placeholder", reason: `Skipped: ${read.reason}.` }, notes: [] });
    if (isFragment(path)) {
      return count({
        input: { state: "placeholder", reason: "An include fragment (.iuml) is not drawn on its own." },
        notes: [],
      });
    }
    const kind = detectDiagramKind(read.text) ?? null;
    const key = `${kind ?? ""}\0${read.text}`;
    const cached = cache.get(key);
    if (cached) return count(cached);
    const active = await needRenderer();
    let side: Side;
    if (!active) {
      side = { input: { state: "placeholder", reason: rendererNote ?? "The renderer is not available." }, notes: [] };
    } else {
      const outcome = await active.render({ source: read.text, kind, boardDetails: options.boardDetails === true });
      side = outcome.ok
        ? { input: { state: "svg", svg: outcome.svg }, notes: outcome.notes }
        : { input: { state: "placeholder", reason: placeholderReason(outcome) }, notes: outcome.notes };
    }
    cache.set(key, side);
    return count(side);
  };

  try {
    const files: ReportFileInput[] = [];
    for (const file of review.files) {
      const beforePath = file.oldPath ?? file.path;
      const before = file.status === "added" ? absent : await sideOf(beforePath, await sources.base.read(beforePath));
      const after = file.status === "deleted" ? absent : await sideOf(file.path, await sources.head.read(file.path));
      const openLink = openLinkFor(options.openInApp, file);
      files.push({
        path: file.path,
        ...(openLink === undefined ? {} : { openLink }),
        ...(file.oldPath === undefined ? {} : { oldPath: file.oldPath }),
        status: file.status,
        kind: file.kind,
        review: file.review,
        findings: review.findings.filter((finding) => finding.file === file.path),
        before: before.input,
        after: after.input,
        notes: [...new Set([...before.notes, ...after.notes])].sort(),
      });
    }
    const known = new Set(files.map((file) => file.path));
    const otherFindings: Finding[] = review.findings.filter((finding) => !known.has(finding.file));
    const input: ReportInput = {
      base: options.base,
      head: options.head ?? "working tree",
      files,
      otherFindings,
      ...(rendererNote === undefined ? {} : { rendererNote }),
    };
    const active = renderer;
    const html = await buildReportHtml(input, { sanitize: active ? (svg) => active.sanitize(svg) : (svg) => svg });
    return { html, review, rendered, notRendered, ...(rendererNote === undefined ? {} : { rendererNote }) };
  } finally {
    if (started && renderer) await renderer.close();
  }
}
