/**
 * Fails when a source file grows past its line budget. Part of `npm run validate`.
 * Files under apps/web/src and packages/<name>/src may have DEFAULT_MAX_LINES lines. A bigger file needs an
 * entry in FILE_BUDGETS, set to its current size; the budget only goes down (extract a block, then lower it).
 * An entry that is no longer needed (file under the default, or gone) also fails, so the list stays honest.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_MAX_LINES = 1000;

/** Line budgets (newline count, like `wc -l`) for the files that are over the default today. Lower them, do not raise them. */
export const FILE_BUDGETS = {
  "apps/web/src/App.tsx": 3478,
  "apps/web/src/DiagramPreview.tsx": 2618,
  "apps/web/src/CodeEditor.tsx": 1534,
  "apps/web/src/SequenceDiagramPreview.tsx": 1456,
  "apps/web/src/ClassEditors.tsx": 1414,
  "apps/web/src/workspace-storage.ts": 1380,
  "packages/review-core/src/class-review.ts": 1331,
  "packages/diagram-sequence/src/index.ts": 1212,
  "apps/web/src/features/git/gitlab-client.test.ts": 1158,
  "apps/web/src/DeliveryScenarioDialog.tsx": 1107,
  "packages/diagram-gantt/src/operations.ts": 1095,
};

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE_EXTENSIONS = [".ts", ".tsx"];

export function countLines(text) {
  let count = 0;
  for (const char of text) if (char === "\n") count += 1;
  return count;
}

function walk(dir, found) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, found);
    else if (SOURCE_EXTENSIONS.some((extension) => entry.name.endsWith(extension))) found.push(full);
  }
}

/** Source files as repo-relative paths with forward slashes. */
export function listSourceFiles(repoRoot) {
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
    .sort();
}

/** Returns one message per problem; empty when everything is within budget. `lineCounts` maps path to lines. */
export function findViolations(lineCounts, budgets = FILE_BUDGETS, defaultMax = DEFAULT_MAX_LINES) {
  const problems = [];
  for (const [file, lines] of Object.entries(lineCounts)) {
    const budget = Object.hasOwn(budgets, file) ? budgets[file] : undefined;
    if (budget === undefined) {
      if (lines > defaultMax) {
        problems.push(
          `${file}: ${lines} lines, over the default ceiling of ${defaultMax}. Split it, or (last resort) add it to FILE_BUDGETS in scripts/check-file-size.mjs.`,
        );
      }
    } else if (lines > budget) {
      problems.push(
        `${file}: ${lines} lines, over its budget of ${budget}. Extract a block instead of raising the budget.`,
      );
    } else if (lines <= defaultMax) {
      problems.push(
        `${file}: ${lines} lines is within the default ceiling of ${defaultMax}; remove its FILE_BUDGETS entry.`,
      );
    } else if (lines < budget) {
      problems.push(
        `${file}: ${lines} lines, under its budget of ${budget}; lower the FILE_BUDGETS entry to ${lines}.`,
      );
    }
  }
  for (const file of Object.keys(budgets)) {
    if (!Object.hasOwn(lineCounts, file))
      problems.push(`${file}: listed in FILE_BUDGETS but not found; remove the entry.`);
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const lineCounts = {};
  for (const file of listSourceFiles(root)) lineCounts[file] = countLines(readFileSync(join(root, file), "utf8"));
  const problems = findViolations(lineCounts);
  if (problems.length > 0) {
    console.error(`File size check failed:\n${problems.map((problem) => `  ${problem}`).join("\n")}`);
    process.exit(1);
  }
  console.log(
    `File sizes within budget: ${Object.keys(lineCounts).length} files, default ceiling ${DEFAULT_MAX_LINES}, ${Object.keys(FILE_BUDGETS).length} budgeted.`,
  );
}
