/**
 * Count ratchet for diagram-kind switches outside the kind registry. Part of `npm run validate`.
 *
 * C1 (docs/c1-diagram-kind-registry-plan.md) moved per-kind behaviour into one descriptor per kind. This guard keeps it
 * there: it counts comparisons of a diagram kind with a kind id (`diagramKind === "gantt"`, `"gantt" !== kind`,
 * `case "gantt":` inside a `switch (diagramKind)`) in each source file and compares the count with KIND_SWITCH_BUDGETS.
 * A count may only go down. A file that is not listed has a budget of zero, so a new switch (or a new file) fails.
 * Like scripts/check-file-size.mjs, a count below its budget also fails until the entry is lowered.
 *
 * What counts as a diagram kind: the last segment of the compared expression is `diagramKind`, `activeKind` or
 * `detectedKind`, or it is a bare `kind` in a file that mentions `DiagramKind` (so element kinds such as a Gantt
 * item's `item.kind` or a file about class members are not counted). Comments and strings are ignored. Tests, the
 * per-kind packages (packages/diagram-<kind>, where `kind` is an element kind) and the registry itself are exempt.
 * The kind ids are read from packages/document-format/src/diagram-kinds.ts, never copied here.
 *
 * To add a diagram kind or per-kind behaviour, add a slot to the descriptors instead: docs/adding-a-diagram-kind.md.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const KIND_LIST_FILE = "packages/document-format/src/diagram-kinds.ts";
const SOURCE_EXTENSIONS = [".ts", ".tsx"];
/** Last segments of an expression that always hold a diagram kind. */
const KIND_NAMES = ["diagramKind", "activeKind", "detectedKind"];
/** Packages where `kind` is an element kind, not a diagram kind. */
const PER_KIND_PACKAGE = /^packages\/diagram-(sequence|gantt|c4|state|mindmap|wbs|class|usecase|activity)\//;

/**
 * Allowed counts per file. Lower them, never raise them. A file that is not listed may have none.
 * Each group has a comment saying why its switches are still here.
 */
export const KIND_SWITCH_BUDGETS = {
  // Kanban (a new kind) added one comparison to each of these lists, as docs/adding-a-diagram-kind.md step 5 asks:
  // the preview case (WorkspaceDiagramPane), the starter source (use-workspace-documents), the New document card's
  // blank source and two card pictures (NewDocumentDialog, three), the CLI syntax check (checks) and the reviewer case.
  // App shell, previews and chrome: per-kind props and conditions built from App-level state. They go with the ctx-based handlers (C2 steps 5 and later), plan rows 27-35.
  "apps/web/src/App.tsx": 15,
  "apps/web/src/ClassDiagramPreview.tsx": 5,
  "apps/web/src/app/AppOverlays.tsx": 3,
  "apps/web/src/app/DiagramDialogs.tsx": 7,
  "apps/web/src/app/DiagramInspectors.tsx": 8,
  "apps/web/src/app/DocumentDialogs.tsx": 3,
  "apps/web/src/app/NavigationChrome.tsx": 2,
  "apps/web/src/app/RibbonChrome.tsx": 6,
  "apps/web/src/app/StatusBar.tsx": 1,
  "apps/web/src/app/WorkspaceDiagramPane.tsx": 12,
  "apps/web/src/app/use-active-document-model.ts": 9,
  "apps/web/src/app/use-global-shortcuts.ts": 5,
  "apps/web/src/stage/StageView.tsx": 1,
  // Kind controllers and editors: each guards on its own kind ("only act when the document is a <kind>"). Needs a kind-agnostic active-document hook; plan C2.
  "apps/web/src/features/activity/use-activity-controller.ts": 1,
  "apps/web/src/features/c4/use-c4-controller.ts": 1,
  "apps/web/src/features/c4/use-c4-editor.ts": 1,
  "apps/web/src/features/class/use-class-controller.ts": 2,
  "apps/web/src/features/class/use-class-workspace.ts": 1,
  "apps/web/src/features/gantt/use-gantt-controller.ts": 1,
  "apps/web/src/features/gantt/use-gantt-task-actions.ts": 1,
  "apps/web/src/features/gantt/use-gantt-task-selection.ts": 1,
  "apps/web/src/features/gantt/use-gantt-workspace-model.ts": 2,
  "apps/web/src/features/mindmap/use-mindmap-controller.ts": 1,
  "apps/web/src/features/mindmap/use-mindmap-editor.ts": 1,
  "apps/web/src/features/rename/use-inline-rename.ts": 1,
  "apps/web/src/features/sequence/use-sequence-controller.ts": 1,
  "apps/web/src/features/state/use-state-controller.ts": 1,
  "apps/web/src/features/state/use-state-editor.ts": 1,
  "apps/web/src/features/usecase/use-usecase-controller.ts": 1,
  "apps/web/src/features/wbs/use-wbs-controller.ts": 1,
  "apps/web/src/features/wbs/use-wbs-gantt-link-actions.ts": 1,
  "apps/web/src/features/wbs/use-wbs-gantt-sync.ts": 4,
  // Documents, projects, starters, history and export: kind-specific choices in the document and project layer (new document dialog, personal starters, project index, backup, storage), plan rows 21-26, 53-54.
  "apps/web/src/FormatSourceDialog.tsx": 1,
  "apps/web/src/NewDocumentDialog.tsx": 33,
  "apps/web/src/PersonalStarters.tsx": 2,
  "apps/web/src/ReviewPanel.tsx": 1,
  "apps/web/src/VersionHistoryDialog.tsx": 1,
  "apps/web/src/app/use-app-commands.ts": 1,
  "apps/web/src/app/use-export-actions.ts": 1,
  "apps/web/src/app/use-linked-diagram-summary.ts": 2,
  "apps/web/src/app/use-project-state.ts": 4,
  "apps/web/src/app/use-view-mode-state.ts": 1,
  "apps/web/src/personal-starters.ts": 4,
  "apps/web/src/projects/project-index.ts": 5,
  "apps/web/src/use-collaboration-lifecycle.ts": 1,
  "apps/web/src/use-side-panel-state.ts": 1,
  "apps/web/src/use-workspace-documents.ts": 12,
  "apps/web/src/workspace-storage.ts": 4,
  // Repair, diagnostic and validation engines: interleaved `kind ===` conditions inside shared regex engines (plan row 47, PR 8 "Not moved"), plus AI proposal checks and eval scoring.
  "apps/web/src/diagram-brace-issues.ts": 6,
  "apps/web/src/diagram-diagnostics.ts": 1,
  "apps/web/src/diagram-keyword-repairs.ts": 1,
  "apps/web/src/diagram-outline.ts": 1,
  "apps/web/src/diagram-quote-issues.ts": 7,
  "apps/web/src/diagram-statement-issues.ts": 11,
  "apps/web/src/diagram-syntax-repairs.ts": 5,
  "apps/web/src/diagram-terminator-repairs.ts": 11,
  "apps/web/src/features/ai-edits/eval-scoring.ts": 4,
  "apps/web/src/features/ai-edits/proposal-checks.ts": 12,
  "apps/web/src/generated-source-validation.ts": 8,
  "apps/web/src/inline-label-rename.ts": 7,
  "apps/web/src/manual-error-guidance.ts": 3,
  // review-core and document-format: the reviewer factory (one exhaustive switch by design, plan section 2) and portable-file validation.
  "packages/document-format/src/validate.ts": 1,
  "packages/review-core/src/semantic-review.ts": 12,
  // CLI review and check: which kinds a file may be reviewed as (plan K6).
  "packages/cli/src/checks.ts": 13,
};

/** The kind ids, read from the document-format kind list (the one bare list). */
export function readKindIds(text) {
  const match = /DIAGRAM_KIND_ORDER\s*=\s*\[([\s\S]*?)\]/.exec(text);
  if (!match) throw new Error(`DIAGRAM_KIND_ORDER not found in ${KIND_LIST_FILE}`);
  const ids = [...match[1].matchAll(/"([^"]+)"/g)].map((entry) => entry[1]);
  if (ids.length === 0) throw new Error(`DIAGRAM_KIND_ORDER in ${KIND_LIST_FILE} has no ids`);
  return ids;
}

/**
 * Blanks comments and the contents of strings and template literals (keeping length and newlines), except a string
 * whose whole content is one of `ids`, which stays readable. What is left can be searched with plain patterns.
 */
export function maskSource(text, ids) {
  let out = "";
  let i = 0;
  const blank = (chunk) => chunk.replace(/[^\n]/g, " ");
  while (i < text.length) {
    const char = text[i];
    const next = text[i + 1];
    if (char === "/" && next === "/") {
      const end = text.indexOf("\n", i);
      const stop = end === -1 ? text.length : end;
      out += blank(text.slice(i, stop));
      i = stop;
    } else if (char === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      const stop = end === -1 ? text.length : end + 2;
      out += blank(text.slice(i, stop));
      i = stop;
    } else if (char === '"' || char === "'" || char === "`") {
      let j = i + 1;
      while (j < text.length && text[j] !== char) {
        if (text[j] === "\\") j += 1;
        else if (char !== "`" && text[j] === "\n") break;
        j += 1;
      }
      const body = text.slice(i + 1, j);
      const closed = text[j] === char;
      if (char !== "`" && closed && ids.includes(body)) out += `"${body}"`;
      else out += char + body.replace(/[^\n]/g, "_") + (closed ? char : "");
      i = closed ? j + 1 : j;
    } else {
      out += char;
      i += 1;
    }
  }
  return out;
}

function isKindExpression(expression, mentionsDiagramKind) {
  const last = expression.split(/\??\./).pop();
  if (KIND_NAMES.includes(last)) return true;
  return expression === "kind" && mentionsDiagramKind;
}

const EXPRESSION = String.raw`[\w$]+(?:\??\.[\w$]+)*`;
const COMPARE = String.raw`(?:===|!==|==|!=)`;

/** Number of kind-literal comparisons and `case` labels in one source file. */
export function countKindSwitches(source, ids) {
  const text = maskSource(source, ids);
  const mentionsDiagramKind = source.includes("DiagramKind");
  const literal = `"(?:${ids.map((id) => id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})"`;
  let count = 0;
  const left = new RegExp(String.raw`(?<![\w$.])(${EXPRESSION})\s*${COMPARE}\s*${literal}`, "g");
  for (const match of text.matchAll(left)) if (isKindExpression(match[1], mentionsDiagramKind)) count += 1;
  const right = new RegExp(String.raw`${literal}\s*${COMPARE}\s*(${EXPRESSION})(?![\w$(])`, "g");
  for (const match of text.matchAll(right)) if (isKindExpression(match[1], mentionsDiagramKind)) count += 1;

  const switchStart = new RegExp(String.raw`\bswitch\s*\(\s*(${EXPRESSION})\s*\)\s*\{`, "g");
  const caseLabel = new RegExp(String.raw`\bcase\s+${literal}\s*:`, "g");
  for (const match of text.matchAll(switchStart)) {
    if (!isKindExpression(match[1], mentionsDiagramKind)) continue;
    const open = match.index + match[0].length - 1;
    let depth = 0;
    let close = text.length;
    const labels = [];
    for (let i = open; i < text.length; i += 1) {
      if (text[i] === "{") depth += 1;
      else if (text[i] === "}") {
        depth -= 1;
        if (depth === 0) {
          close = i;
          break;
        }
      } else if (depth === 1 && text[i] === "c" && (i === 0 || !/[\w$]/.test(text[i - 1]))) labels.push(i);
    }
    const body = text.slice(open, close);
    for (const label of body.matchAll(caseLabel)) if (labels.includes(open + label.index)) count += 1;
  }
  return count;
}

/** True for files that are the registry or supply it, which may name kinds freely. */
export function isRegistryFile(file) {
  return (
    /(^|\/)diagram-kinds?\.ts$/.test(file) ||
    /(^|\/)kind-[\w-]*types\.ts$/.test(file) ||
    /^apps\/web\/src\/features\/[^/]+\/descriptor\.ts$/.test(file) ||
    /^apps\/web\/src\/features\/[^/]+\/kind-[\w-]+\.ts$/.test(file) ||
    file === "packages/review-core/src/kind-review.ts"
  );
}

export function isCountedFile(file) {
  return (
    SOURCE_EXTENSIONS.some((extension) => file.endsWith(extension)) &&
    !/\.test\.tsx?$/.test(file) &&
    !PER_KIND_PACKAGE.test(file) &&
    !isRegistryFile(file)
  );
}

function walk(dir, found) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, found);
    else if (SOURCE_EXTENSIONS.some((extension) => entry.name.endsWith(extension))) found.push(full);
  }
}

/** Counted source files as repo-relative paths with forward slashes. */
export function listCountedFiles(repoRoot) {
  const roots = [join(repoRoot, "apps", "web", "src")];
  const packagesDir = join(repoRoot, "packages");
  if (existsSync(packagesDir)) {
    for (const name of readdirSync(packagesDir)) {
      const src = join(packagesDir, name, "src");
      if (existsSync(src) && statSync(src).isDirectory()) roots.push(src);
    }
  }
  const found = [];
  for (const dir of roots) if (existsSync(dir)) walk(dir, found);
  return found
    .map((file) =>
      file
        .slice(repoRoot.length + 1)
        .split("\\")
        .join("/"),
    )
    .filter(isCountedFile)
    .sort();
}

const HINT =
  "Put per-kind behaviour in the kind's descriptor slot (apps/web/src/features/<kind>/) or KindMeta " +
  "(packages/review-core/src/diagram-kinds.ts) instead; see docs/adding-a-diagram-kind.md and docs/c1-diagram-kind-registry-plan.md.";

/** One message per problem; empty when every count is within its budget. `counts` maps path to count (zeros allowed). */
export function findViolations(counts, budgets = KIND_SWITCH_BUDGETS) {
  const problems = [];
  for (const [file, count] of Object.entries(counts)) {
    const budget = Object.hasOwn(budgets, file) ? budgets[file] : 0;
    if (count > budget) {
      problems.push(
        budget === 0 && !Object.hasOwn(budgets, file)
          ? `${file}: ${count} diagram-kind switch(es) in a file with none allowed. ${HINT}`
          : `${file}: ${count} diagram-kind switches, over its budget of ${budget}. ${HINT}`,
      );
    } else if (count < budget) {
      problems.push(
        count === 0
          ? `${file}: no diagram-kind switches left; remove its KIND_SWITCH_BUDGETS entry.`
          : `${file}: ${count} diagram-kind switches, under its budget of ${budget}; lower the KIND_SWITCH_BUDGETS entry to ${count}.`,
      );
    }
  }
  for (const file of Object.keys(budgets)) {
    if (!Object.hasOwn(counts, file))
      problems.push(`${file}: listed in KIND_SWITCH_BUDGETS but not found; remove the entry.`);
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ids = readKindIds(readFileSync(join(root, KIND_LIST_FILE), "utf8"));
  const counts = {};
  for (const file of listCountedFiles(root)) {
    counts[file] = countKindSwitches(readFileSync(join(root, file), "utf8"), ids);
  }
  if (process.argv.includes("--print")) {
    for (const [file, count] of Object.entries(counts)) if (count > 0) console.log(`  "${file}": ${count},`);
    process.exit(0);
  }
  const problems = findViolations(counts);
  if (problems.length > 0) {
    console.error(`Kind switch check failed:\n${problems.map((problem) => `  ${problem}`).join("\n")}`);
    process.exit(1);
  }
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  console.log(
    `Kind switches within budget: ${total} across ${Object.keys(KIND_SWITCH_BUDGETS).length} files (${ids.length} kinds).`,
  );
}
