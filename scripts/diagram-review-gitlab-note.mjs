// Posts the CLI's Markdown report as ONE merge request note on GitLab (B6 slice R5). The GitLab CI template
// (templates/gitlab/diagram-review.gitlab-ci.yml) keeps only glue; the logic lives here so it can be tested without
// a GitLab server. THIS HAS NOT BEEN RUN AGAINST A REAL GITLAB SERVER (GitLab L0 is still open): the tests use a
// mocked `fetch`, and the endpoints and headers follow GitLab's documented REST API (v4).
//
// It handles text only: it never runs the CLI and reads no file itself. All HTTP goes through the `fetch` it is
// given, to the API address GitLab puts in CI_API_V4_URL, over https only. The token is sent in one header, never
// written to a file, a log or an error message.

import { COMMENT_MARKER, hasNothingToReport, truncateComment } from "./diagram-review-comment.mjs";

export { COMMENT_MARKER };

/** Pages of notes read when looking for the earlier note (100 per page). A longer discussion is not searched further. */
const MAX_PAGES = 10;
const REQUEST_TIMEOUT_MS = 30_000;

/** Raised for a missing variable or a refused request; the message never contains the token. */
export class NoteError extends Error {
  constructor(message) {
    super(message);
    this.name = "NoteError";
  }
}

const isDigits = (text) => {
  if (typeof text !== "string" || text.length === 0 || text.length > 20) return false;
  for (const character of text) if (character < "0" || character > "9") return false;
  return true;
};

/**
 * Which token to use and how to send it. A project (or group) access token in the masked CI variable
 * PLANTUML_ULTIMATE_GITLAB_TOKEN goes in `PRIVATE-TOKEN`. Without it, the job's own `CI_JOB_TOKEN` is sent as
 * `JOB-TOKEN`; GitLab limits what a job token may call, so that may be refused (see the template's README).
 */
export function chooseToken(env) {
  const project = env.PLANTUML_ULTIMATE_GITLAB_TOKEN;
  if (typeof project === "string" && project !== "")
    return { value: project, header: "PRIVATE-TOKEN", kind: "project" };
  const job = env.CI_JOB_TOKEN;
  if (typeof job === "string" && job !== "") return { value: job, header: "JOB-TOKEN", kind: "job" };
  throw new NoteError(
    "No token: set the masked CI/CD variable PLANTUML_ULTIMATE_GITLAB_TOKEN (a project access token with the api scope).",
  );
}

/**
 * The API base from CI_API_V4_URL, checked: https, no credentials, no query or fragment. The token is sent here and
 * nowhere else.
 */
export function apiBase(value) {
  let url;
  try {
    url = new URL(value ?? "");
  } catch {
    throw new NoteError("CI_API_V4_URL is missing or not a URL.");
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || url.search !== "" || url.hash !== "")
    throw new NoteError("CI_API_V4_URL must be a plain https address (the token is never sent over http).");
  return url.href.endsWith("/") ? url.href.slice(0, -1) : url.href;
}

/**
 * The one line that points at the job artifacts holding report.html, or "" when there is no usable link. The link
 * comes from CI variables the template sets, so it is checked: an https link to the artifact browser of a job of THIS
 * project on THIS server, and nothing else (no query, no fragment, no credentials).
 */
export function reportLinkLine(reportUrl, serverUrl, projectPath) {
  if (typeof reportUrl !== "string" || reportUrl === "" || typeof serverUrl !== "string" || !projectPath) return "";
  let url;
  let server;
  try {
    url = new URL(reportUrl);
    server = new URL(serverUrl);
  } catch {
    return "";
  }
  const expected = `/${projectPath}/-/jobs/`.split("/");
  const parts = url.pathname.split("/");
  const valid =
    url.protocol === "https:" &&
    url.origin === server.origin &&
    url.username === "" &&
    url.password === "" &&
    url.search === "" &&
    url.hash === "" &&
    parts.length === expected.length + 4 &&
    expected.slice(0, -1).every((part, index) => parts[index] === part) &&
    isDigits(parts[expected.length - 1]) &&
    parts[expected.length] === "artifacts" &&
    parts[expected.length + 1] === "browse" &&
    parts[expected.length + 2] === "review-output" &&
    parts[expected.length + 3] === "";
  return valid
    ? `\n\n[Offline HTML report with the before and after pictures](${url.href}) (open report.html in this folder).\n`
    : "";
}

/**
 * @param {{ markdown: string, report: unknown, notes: Array<{id: number, body?: string, system?: boolean, author?: {id?: number}}>, authorId?: number, reportLine?: string }} input
 * @returns {{ action: "skip", reason: string } | { action: "create", body: string } | { action: "update", id: number, body: string }}
 */
export function decideNote({ markdown, report, notes, authorId, reportLine = "" }) {
  if (markdown.trim() === "") return { action: "skip", reason: "the CLI produced no report (usage error?)" };
  if (!markdown.trimStart().startsWith(COMMENT_MARKER))
    return { action: "skip", reason: "the report does not start with the review marker" };
  const existing = notes.find(
    (note) =>
      note.system !== true &&
      typeof note.body === "string" &&
      note.body.trimStart().startsWith(COMMENT_MARKER) &&
      // With a project token the author is known, so another person's note that starts with the marker is left alone.
      (authorId === undefined || note.author?.id === authorId),
  );
  if (existing === undefined && hasNothingToReport(report))
    return { action: "skip", reason: "no PlantUML file changed and there is no earlier note" };
  const cut = truncateComment(markdown.trimStart());
  const body = reportLine === "" ? cut : `${cut.trimEnd()}${reportLine}`;
  return existing === undefined ? { action: "create", body } : { action: "update", id: existing.id, body };
}

async function call(fetchImpl, token, method, url, body) {
  let response;
  try {
    response = await fetchImpl(url, {
      method,
      headers: {
        [token.header]: token.value,
        accept: "application/json",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new NoteError(`${method} ${new URL(url).pathname}: the request failed (network error or timeout).`);
  }
  return response;
}

async function readJson(response, what) {
  if (!response.ok) throw new NoteError(`${what}: GitLab answered HTTP ${response.status}.`);
  try {
    return await response.json();
  } catch {
    throw new NoteError(`${what}: GitLab's answer was not JSON.`);
  }
}

/** The numeric id of the project token's own user, or undefined (a job token cannot ask, and any failure is fine). */
async function currentUserId(fetchImpl, token, base) {
  if (token.kind !== "project") return undefined;
  try {
    const response = await call(fetchImpl, token, "GET", `${base}/user`);
    if (!response.ok) return undefined;
    const user = await response.json();
    return Number.isInteger(user?.id) ? user.id : undefined;
  } catch {
    return undefined;
  }
}

async function listNotes(fetchImpl, token, notesUrl) {
  const notes = [];
  let page = "1";
  for (let count = 0; count < MAX_PAGES && page; count += 1) {
    const response = await call(
      fetchImpl,
      token,
      "GET",
      `${notesUrl}?per_page=100&order_by=created_at&sort=asc&page=${page}`,
    );
    const items = await readJson(response, "Listing the merge request notes");
    if (!Array.isArray(items)) throw new NoteError("Listing the merge request notes: unexpected answer.");
    notes.push(...items);
    const next = response.headers?.get?.("x-next-page") ?? "";
    page = isDigits(next) ? next : "";
  }
  return notes;
}

/**
 * Posts, updates or skips the one note. `env` is the job's environment (a plain object). Returns the decision
 * (without the body) so the caller can log it.
 *
 * Nothing is posted for a merge request from a fork (its source project is not this project): the token of this
 * project must not be offered to a pipeline that runs a fork's code, and the report is in the job log and artifacts.
 */
export async function postReviewNote({ fetch: fetchImpl, env, markdown, report, reportUrl = "", log = () => {} }) {
  const projectId = env.CI_MERGE_REQUEST_PROJECT_ID ?? env.CI_PROJECT_ID;
  const iid = env.CI_MERGE_REQUEST_IID;
  if (!isDigits(projectId) || !isDigits(iid)) throw new NoteError("This script only handles merge request pipelines.");
  if (env.CI_MERGE_REQUEST_SOURCE_PROJECT_ID !== undefined && env.CI_MERGE_REQUEST_SOURCE_PROJECT_ID !== projectId) {
    const reason = "skip: this merge request comes from a fork, so nothing is posted";
    log(`Diagram review note: ${reason}`);
    return { action: "skip", reason };
  }
  const base = apiBase(env.CI_API_V4_URL);
  const token = chooseToken(env);
  const notesUrl = `${base}/projects/${projectId}/merge_requests/${iid}/notes`;

  const authorId = await currentUserId(fetchImpl, token, base);
  const notes = await listNotes(fetchImpl, token, notesUrl);
  const decision = decideNote({
    markdown,
    report,
    notes,
    ...(authorId === undefined ? {} : { authorId }),
    reportLine: reportLinkLine(reportUrl, env.CI_SERVER_URL, env.CI_PROJECT_PATH),
  });

  if (decision.action === "create") {
    await readJson(await call(fetchImpl, token, "POST", notesUrl, { body: decision.body }), "Creating the note");
  } else if (decision.action === "update") {
    const response = await call(fetchImpl, token, "PUT", `${notesUrl}/${decision.id}`, { body: decision.body });
    if (response.status === 403 || response.status === 404) {
      // A job token acts as the user who started the pipeline and may not edit another person's note: write a new one.
      await readJson(await call(fetchImpl, token, "POST", notesUrl, { body: decision.body }), "Creating the note");
      log("Diagram review note: the earlier note could not be edited, so a new one was created");
    } else await readJson(response, "Updating the note");
  }
  const summary = decision.action === "skip" ? `skip: ${decision.reason}` : decision.action;
  log(`Diagram review note: ${summary}`);
  return decision.action === "skip" ? decision : { action: decision.action };
}
