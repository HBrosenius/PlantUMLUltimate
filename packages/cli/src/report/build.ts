import type { ChangeStatus, FileReview, Finding, Severity } from "../model";
import { kindLabel } from "../model";
import { OPEN_LINK_LABEL } from "../open-link";
import type { DiagramKind } from "@plantuml-studio/review-core";
import { embedSvg, svgProblem } from "./svg";

/**
 * The offline report page (B6 R3): before and after pictures, review groups and check findings for each changed
 * diagram. A single self-contained HTML file with inline CSS, no script, no external font, image or link, and a
 * strict Content-Security-Policy. Pure: the same input gives the same bytes (no clock, no random ids, sorted input).
 */

/** What one side of a changed diagram shows. */
export type SideInput =
  /** There is no such version: the file was added (no before) or deleted (no after). */
  | { state: "absent" }
  /** A rendered picture, as produced by the render harness (already through the app's sanitiser). */
  | { state: "svg"; svg: string }
  /** Not drawn, and why. */
  | { state: "placeholder"; reason: string };

export interface ReportFileInput {
  path: string;
  oldPath?: string;
  status: ChangeStatus;
  kind: DiagramKind | null;
  review: FileReview;
  findings: readonly Finding[];
  before: SideInput;
  after: SideInput;
  /** The "Open in PlantUML Ultimate" link for this file (the app address and a fragment; no token). */
  openLink?: string;
  /** Messages from the include expander (a blocked remote include, a missing file). */
  notes?: readonly string[];
}

export interface ReportInput {
  /** The refs as the user gave them (`--base`, `--head`); `working tree` when there is no `--head`. */
  base: string;
  head: string;
  files: readonly ReportFileInput[];
  /** Findings about files that are not changed diagrams (project manifests, ignore file). */
  otherFindings: readonly Finding[];
  /** One line about the renderer when the whole run could not draw (browser missing), else undefined. */
  rendererNote?: string;
}

export interface BuildOptions {
  /**
   * The app's SVG sanitiser. Every picture goes through it here, whatever produced it. The CLI passes the
   * browser-side function of the render harness (the same `sanitizeSvg` the app uses); tests pass the app's module.
   */
  sanitize(svg: string): string | Promise<string>;
  /** Pictures larger than this many characters are not embedded. Default 5 MiB. */
  maxSvgChars?: number;
}

/** The policy in the page: nothing loads, nothing runs. Inline styles and `data:` images only. */
export const REPORT_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";

const DEFAULT_MAX_SVG_CHARS = 5 * 1024 * 1024;

export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Control characters out of text taken from a diagram or a path; the rest is escaped by `escapeHtml`. */
function plain(text: string): string {
  let result = "";
  for (const character of text) {
    const code = character.codePointAt(0)!;
    result += code < 32 && character !== "\n" && character !== "\t" ? "�" : character;
  }
  return result;
}

const text = (value: string) => escapeHtml(plain(value));

const STATUS_LABEL: Record<ChangeStatus, string> = {
  added: "Added",
  deleted: "Deleted",
  modified: "Modified",
  renamed: "Renamed",
};

const SEVERITY_LABEL: Record<Severity, string> = { error: "Error", warning: "Warning", note: "Note" };

const STYLES = `
:root{color-scheme:light dark;--bg:#f7f8fa;--panel:#fff;--line:#d9dde4;--text:#1b1f27;--muted:#5b6472;--accent:#1d4ed8;--error:#b42318;--warning:#b54708;--note:#475467;--ok:#067647}
@media (prefers-color-scheme:dark){:root{--bg:#111318;--panel:#1a1d24;--line:#323744;--text:#e8eaf0;--muted:#a3abba;--accent:#8ab4ff;--error:#ff8a80;--warning:#ffb86b;--note:#b4bccb;--ok:#6ee7a0}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:1400px;margin:0 auto;padding:24px 16px 48px}
h1{font-size:1.5rem;margin:0 0 4px}
h2{font-size:1.15rem;margin:0}
h3{font-size:.8rem;text-transform:uppercase;letter-spacing:.04em;color:var(--muted);margin:16px 0 6px}
code{font:.9em ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;overflow-wrap:anywhere}
.muted{color:var(--muted)}
.summary{display:flex;flex-wrap:wrap;gap:8px 24px;margin:12px 0 20px}
.summary b{font-size:1.2rem}
nav ul{list-style:none;margin:0 0 24px;padding:0;display:grid;gap:4px}
nav a,a.open-link{color:var(--accent)}
a.open-link{font-size:.85rem;margin-left:auto}
section.file{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:16px;margin:0 0 20px}
section.file header{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:baseline}
.badge{display:inline-block;border:1px solid var(--line);border-radius:999px;padding:0 8px;font-size:.78rem;color:var(--muted)}
.badge.error{color:var(--error);border-color:var(--error)}
.badge.warning{color:var(--warning);border-color:var(--warning)}
.badge.ok{color:var(--ok);border-color:var(--ok)}
.sides{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:16px;margin-top:12px}
figure{margin:0;border:1px solid var(--line);border-radius:6px;overflow:auto;background:#fff;color:#000}
figcaption{padding:6px 10px;font-size:.8rem;font-weight:600;background:var(--bg);color:var(--muted);border-bottom:1px solid var(--line);position:sticky;left:0}
figure .picture{padding:8px}
figure svg{max-width:100%;height:auto;display:block;margin:0 auto}
.placeholder{padding:24px 16px;text-align:center;color:#475467;background:repeating-linear-gradient(45deg,#f2f4f7,#f2f4f7 10px,#fff 10px,#fff 20px)}
.placeholder strong{display:block;margin-bottom:4px;color:#1b1f27}
ul.list{margin:0;padding-left:20px}
ul.list li{margin:2px 0}
.sev{font-weight:600}
.sev.error{color:var(--error)}.sev.warning{color:var(--warning)}.sev.note{color:var(--note)}
.empty{color:var(--muted);margin:0}
footer{margin-top:32px;color:var(--muted);font-size:.85rem}
@media print{body{background:#fff}section.file{break-inside:avoid}}
`;

function statusBadge(status: ChangeStatus): string {
  return `<span class="badge">${STATUS_LABEL[status]}</span>`;
}

async function renderSide(
  label: string,
  side: SideInput,
  prefix: string,
  options: BuildOptions,
  absentText: string,
): Promise<string> {
  if (side.state === "absent") {
    return `<figure><figcaption>${label}</figcaption><div class="placeholder"><strong>No ${label.toLowerCase()} version</strong>${text(absentText)}</div></figure>`;
  }
  if (side.state === "placeholder") {
    return `<figure><figcaption>${label}</figcaption>${placeholder(side.reason)}</figure>`;
  }
  const limit = options.maxSvgChars ?? DEFAULT_MAX_SVG_CHARS;
  let picture: string;
  try {
    picture = embedSvg(await options.sanitize(side.svg), prefix);
  } catch {
    return `<figure><figcaption>${label}</figcaption>${placeholder("The picture could not be made safe to embed.")}</figure>`;
  }
  const problem = svgProblem(picture);
  if (problem) {
    return `<figure><figcaption>${label}</figcaption>${placeholder(`The picture was left out: it ${problem}.`)}</figure>`;
  }
  if (picture.length > limit) {
    return `<figure><figcaption>${label}</figcaption>${placeholder(
      `The picture was left out: it is larger than ${Math.round(limit / 1024 / 1024)} MiB.`,
    )}</figure>`;
  }
  return `<figure><figcaption>${label}</figcaption><div class="picture">${picture}</div></figure>`;
}

function placeholder(reason: string): string {
  return `<div class="placeholder" role="note"><strong>Not rendered</strong>${text(reason)}</div>`;
}

function renderFindings(findings: readonly Finding[]): string {
  if (findings.length === 0) return `<p class="empty">No findings.</p>`;
  const items = findings.map((finding) => {
    const place =
      finding.line === undefined ? "" : `line ${finding.line}${finding.column ? `:${finding.column}` : ""}: `;
    return `<li><span class="sev ${finding.severity}">${SEVERITY_LABEL[finding.severity]}</span> ${text(place)}${text(finding.message)} <code>${text(finding.code)}</code></li>`;
  });
  return `<ul class="list">${items.join("")}</ul>`;
}

function renderReview(review: FileReview): string {
  if (review.status === "reviewed") {
    if (review.groups.length === 0) return `<p class="empty">No semantic changes found.</p>`;
    const items = review.groups.map(
      (group) =>
        `<li><strong>${text(group.title)}</strong> <span class="badge">${text(group.confidence)}</span><br><span class="muted">${text(group.detail)}</span></li>`,
    );
    return `<ul class="list">${items.join("")}</ul>`;
  }
  if (review.status === "not-reviewed") return `<p class="empty">Not reviewed: ${text(review.message)}.</p>`;
  return `<p class="empty">${review.reason === "added" ? "New diagram: nothing to compare." : "Deleted diagram: nothing to compare."}</p>`;
}

function worst(findings: readonly Finding[]): Severity | undefined {
  if (findings.some((finding) => finding.severity === "error")) return "error";
  if (findings.some((finding) => finding.severity === "warning")) return "warning";
  return findings.length > 0 ? "note" : undefined;
}

async function renderFile(file: ReportFileInput, index: number, options: BuildOptions): Promise<string> {
  const id = `file-${index + 1}`;
  const title =
    file.oldPath === undefined
      ? `<code>${text(file.path)}</code>`
      : `<code>${text(file.oldPath)}</code> &rarr; <code>${text(file.path)}</code>`;
  const severity = worst(file.findings);
  const state =
    severity === undefined
      ? `<span class="badge ok">No findings</span>`
      : `<span class="badge ${severity === "note" ? "" : severity}">${file.findings.length} finding${file.findings.length === 1 ? "" : "s"}</span>`;
  const openLink =
    file.openLink === undefined
      ? ""
      : `<a class="open-link" href="${escapeHtml(file.openLink)}" rel="noopener noreferrer">${OPEN_LINK_LABEL}</a>`;
  const before = await renderSide(
    "Before",
    file.before,
    `r${index + 1}b-`,
    options,
    file.status === "added" ? "This file is new in this change." : "",
  );
  const after = await renderSide(
    "After",
    file.after,
    `r${index + 1}a-`,
    options,
    file.status === "deleted" ? "This file is deleted in this change." : "",
  );
  const notes =
    file.notes && file.notes.length > 0
      ? `<h3>Rendering notes</h3><ul class="list">${file.notes.map((note) => `<li>${text(note)}</li>`).join("")}</ul>`
      : "";
  return `<section class="file" id="${id}" aria-labelledby="${id}-title">
<header><h2 id="${id}-title">${title}</h2>${statusBadge(file.status)}<span class="badge">${text(kindLabel(file.kind))}</span>${state}${openLink}</header>
<div class="sides">${before}${after}</div>
<h3>Review</h3>${renderReview(file.review)}
<h3>Checks</h3>${renderFindings(file.findings)}${notes}
</section>`;
}

export async function buildReportHtml(input: ReportInput, options: BuildOptions): Promise<string> {
  const findings = [...input.files.flatMap((file) => file.findings), ...input.otherFindings];
  const errors = findings.filter((finding) => finding.severity === "error").length;
  const warnings = findings.filter((finding) => finding.severity === "warning").length;
  const drawn = input.files.reduce(
    (total, file) => total + [file.before, file.after].filter((side) => side.state === "svg").length,
    0,
  );
  const toc =
    input.files.length === 0
      ? ""
      : `<nav aria-label="Changed diagrams"><ul>${input.files
          .map(
            (file, index) =>
              `<li><a href="#file-${index + 1}">${text(file.path)}</a> <span class="muted">${STATUS_LABEL[file.status].toLowerCase()}</span></li>`,
          )
          .join("")}</ul></nav>`;
  const body =
    input.files.length === 0
      ? `<p class="empty">No PlantUML diagram changed between these two versions.</p>`
      : (await Promise.all(input.files.map((file, index) => renderFile(file, index, options)))).join("\n");
  const other =
    input.otherFindings.length === 0
      ? ""
      : `<section class="file" aria-labelledby="other-title"><h2 id="other-title">Other findings</h2>${renderFindings(input.otherFindings)}</section>`;
  const renderer = input.rendererNote
    ? `<p role="alert"><span class="badge warning">Renderer unavailable</span> ${text(input.rendererNote)}</p>`
    : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${escapeHtml(REPORT_CSP)}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>PlantUML Ultimate diagram review</title>
<style>${STYLES}</style>
</head>
<body>
<main>
<h1>Diagram review</h1>
<p class="muted">Base <code>${text(input.base)}</code> &rarr; head <code>${text(input.head)}</code></p>
${renderer}<div class="summary">
<span><b>${input.files.length}</b> diagram${input.files.length === 1 ? "" : "s"} changed</span>
<span><b>${drawn}</b> picture${drawn === 1 ? "" : "s"} rendered</span>
<span><b>${errors}</b> error${errors === 1 ? "" : "s"}</span>
<span><b>${warnings}</b> warning${warnings === 1 ? "" : "s"}</span>
</div>
${toc}
${body}
${other}
<footer>Generated by <code>plantuml-ultimate report</code>. The pictures come from the same PlantUML renderer as the app, drawn offline in a headless browser; this file loads nothing and runs no script.</footer>
</main>
</body>
</html>
`;
}
