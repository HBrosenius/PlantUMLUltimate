// The job body of templates/gitlab/diagram-review.gitlab-ci.yml (B6 slice R5): runs the plantuml-ultimate CLI on a
// merge request and posts or updates ONE merge request note with its Markdown report. NOT RUN AGAINST A REAL GITLAB
// SERVER (GitLab L0 is still open); the tests mock the CLI and all HTTP.
//
// Everything comes from the job's environment (GitLab's predefined CI variables plus PLANTUML_ULTIMATE_*). Values are
// passed to the CLI as separate arguments (no shell), and the token is used only by diagram-review-gitlab-note.mjs.
//
// Exit status of the job: the CLI's own (0 clean, 1 errors found, 2 usage or git error). A note that cannot be posted
// is a warning, not a failure: the review itself is still in the job log and the artifacts.

import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { NoteError, postReviewNote } from "./diagram-review-gitlab-note.mjs";

const run = promisify(execFile);

/** The app the "Open in PlantUML Ultimate" links point to unless PLANTUML_ULTIMATE_APP_URL says otherwise. */
export const DEFAULT_APP_URL = "https://plantuml.brosenius.se/";
export const OUTPUT_DIR = "review-output";

/** Variables that hold credentials. They are removed from the environment the CLI is started with. */
export const SECRET_VARIABLES = [
  "PLANTUML_ULTIMATE_GITLAB_TOKEN",
  "CI_JOB_TOKEN",
  "CI_REGISTRY_PASSWORD",
  "CI_DEPLOY_PASSWORD",
];

/** Runs one program with an argument array and no shell. Never throws for a non-zero exit. */
export async function execProgram(file, args, options) {
  try {
    const { stdout, stderr } = await run(file, args, { ...options, maxBuffer: 64 * 1024 * 1024, windowsHide: true });
    return { code: 0, stdout, stderr };
  } catch (error) {
    return {
      code: typeof error.code === "number" ? error.code : 2,
      stdout: typeof error.stdout === "string" ? error.stdout : "",
      stderr: typeof error.stderr === "string" ? error.stderr : String(error.message ?? error),
    };
  }
}

/** The link options, or [] when this is not enough to build links (the CLI would refuse a partial set). */
export function openArgs(env) {
  const app = env.PLANTUML_ULTIMATE_APP_URL === undefined ? DEFAULT_APP_URL : env.PLANTUML_ULTIMATE_APP_URL;
  const repo = env.CI_MERGE_REQUEST_SOURCE_PROJECT_PATH;
  const ref = env.CI_MERGE_REQUEST_SOURCE_BRANCH_NAME;
  if (!app || !repo || !ref) return [];
  return [
    "--open-in-app",
    app,
    "--open-provider",
    "gitlab",
    "--open-repo",
    repo,
    "--open-ref",
    ref,
    ...(env.CI_SERVER_URL ? ["--open-host", env.CI_SERVER_URL] : []),
  ];
}

/**
 * @param {{
 *   env: Record<string, string | undefined>,
 *   exec?: typeof execProgram,
 *   fetch?: typeof fetch,
 *   log?: (line: string) => void,
 *   warn?: (line: string) => void,
 * }} options
 * @returns {Promise<number>} the exit status of the job
 */
export async function runGitLabReview({
  env,
  exec = execProgram,
  fetch: fetchImpl = globalThis.fetch,
  log = (line) => process.stdout.write(`${line}\n`),
  warn = (line) => process.stderr.write(`${line}\n`),
}) {
  const need = (name) => {
    const value = env[name];
    if (typeof value !== "string" || value === "")
      throw new NoteError(`${name} is not set (is this a merge request pipeline?)`);
    return value;
  };
  let projectDir;
  let cli;
  let base;
  let head;
  try {
    projectDir = need("CI_PROJECT_DIR");
    cli = need("PLANTUML_ULTIMATE_CLI");
    need("CI_MERGE_REQUEST_IID");
    base = need("CI_MERGE_REQUEST_DIFF_BASE_SHA");
    head = need("CI_COMMIT_SHA");
  } catch (error) {
    warn(`plantuml-ultimate: ${error.message}`);
    return 2;
  }
  const out = join(projectDir, OUTPUT_DIR);
  await mkdir(out, { recursive: true });
  // The CLI never needs a token, so it does not get one.
  const childEnv = { ...env };
  for (const name of SECRET_VARIABLES) delete childEnv[name];
  const options = { cwd: projectDir, env: childEnv };
  const cliArgs = (command, extra) => [cli, command, "--base", base, "--head", head, ...extra];

  let links = openArgs(env);
  let markdown = await exec(process.execPath, cliArgs("review", ["--format", "markdown", ...links]), options);
  if (markdown.code === 2 && links.length > 0) {
    // A link option the CLI refuses (an unusual branch name) must not cost the review: run again without links.
    warn("The Open in PlantUML Ultimate links were left out: the CLI refused the link options.");
    links = [];
    markdown = await exec(process.execPath, cliArgs("review", ["--format", "markdown"]), options);
  }
  const json = await exec(process.execPath, cliArgs("review", ["--format", "json"]), options);
  await writeFile(join(out, "review.md"), markdown.stdout, "utf8");
  await writeFile(join(out, "review.json"), json.stdout, "utf8");
  if (markdown.stderr) warn(markdown.stderr.trimEnd());
  if (markdown.stdout) log(markdown.stdout.trimEnd());
  const code = markdown.code !== 0 ? markdown.code : json.code;

  let reportUrl = "";
  if (env.PLANTUML_ULTIMATE_REPORT === "true" && code !== 2) {
    // Best effort, like the GitHub workflow: no report.html is a warning, never a failed review.
    const report = await exec(
      process.execPath,
      cliArgs("report", ["--out", join(out, "report.html"), ...links]),
      options,
    );
    if (report.code === 0 && env.CI_JOB_URL) reportUrl = `${env.CI_JOB_URL}/artifacts/browse/${OUTPUT_DIR}/`;
    else warn("The offline HTML report could not be made. The review and the note are not affected.");
  }

  if (env.PLANTUML_ULTIMATE_POST_NOTE !== "false" && code !== 2) {
    let report;
    try {
      report = JSON.parse(json.stdout);
    } catch {
      report = undefined;
    }
    try {
      await postReviewNote({ fetch: fetchImpl, env, markdown: markdown.stdout, report, reportUrl, log });
    } catch (error) {
      const message = error instanceof NoteError ? error.message : "the request could not be completed";
      warn(`plantuml-ultimate: the merge request note was not posted: ${message}`);
    }
  }
  return code;
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const code = await runGitLabReview({ env: process.env });
  process.exitCode = code;
}
