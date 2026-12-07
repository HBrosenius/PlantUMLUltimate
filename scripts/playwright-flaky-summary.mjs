// Turns a Playwright JSON report into a short Markdown summary for the GitHub job summary: which tests
// failed, and which passed only on a retry (flaky). CI sets `retries: 1`, so without this a flaky test
// shows up as a green run and nobody sees it.
//
// Usage: node scripts/playwright-flaky-summary.mjs <report.json> [title]
// It reads one file and prints Markdown to stdout. The workflow appends that to $GITHUB_STEP_SUMMARY.

import { readFile } from "node:fs/promises";

/** Collects every test of a (nested) suite as { title, file, project, outcome, attempts }. */
export function collectTests(suites, trail = [], found = []) {
  for (const suite of suites ?? []) {
    // The first level is the file; its title repeats the file name, so it is left out of the path.
    const next = suite.file && suite.title === suite.file ? trail : [...trail, suite.title];
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        found.push({
          title: [...next, spec.title].join(" > "),
          file: spec.file ?? suite.file ?? "",
          project: test.projectName ?? "",
          outcome: test.status,
          attempts: (test.results ?? []).length,
        });
      }
    }
    collectTests(suite.suites, next, found);
  }
  return found;
}

/** Playwright's own verdicts: "flaky" passed on a retry, "unexpected" failed on every attempt. */
export function summarize(report) {
  const tests = collectTests(report?.suites);
  return {
    total: tests.length,
    flaky: tests.filter((test) => test.outcome === "flaky"),
    failed: tests.filter((test) => test.outcome === "unexpected"),
    skipped: tests.filter((test) => test.outcome === "skipped").length,
  };
}

const escapeCell = (text) => text.split("|").join("\\|").split("\n").join(" ");

function section(heading, tests) {
  if (tests.length === 0) return [];
  const rows = tests.map(
    (test) =>
      `| ${escapeCell(test.project)} | \`${escapeCell(test.file)}\` | ${escapeCell(test.title)} | ${test.attempts} |`,
  );
  return [
    `**${heading} (${tests.length})**`,
    "",
    "| Project | File | Test | Attempts |",
    "| --- | --- | --- | --- |",
    ...rows,
    "",
  ];
}

export function formatSummary(report, title = "Playwright") {
  const { total, flaky, failed, skipped } = summarize(report);
  const lines = [`### ${title}`, ""];
  lines.push(
    `${total} tests, ${failed.length} failed, ${flaky.length} flaky (passed on retry), ${skipped} skipped.`,
    "",
  );
  lines.push(...section("Failed", failed), ...section("Flaky: passed only on retry", flaky));
  if (failed.length === 0 && flaky.length === 0) lines.push("No failures and no flaky tests.", "");
  return lines.join("\n");
}

async function main(argv) {
  const [file, title] = argv;
  if (!file) {
    console.error("Usage: node scripts/playwright-flaky-summary.mjs <report.json> [title]");
    return 2;
  }
  let report;
  try {
    report = JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    // A missing report (for example the run was cancelled) must not fail the job on its own.
    console.log(`### ${title ?? "Playwright"}\n\nNo readable Playwright report: ${error.message}\n`);
    return 0;
  }
  console.log(formatSummary(report, title));
  return 0;
}

if (process.argv[1]?.endsWith("playwright-flaky-summary.mjs")) {
  process.exitCode = await main(process.argv.slice(2));
}
