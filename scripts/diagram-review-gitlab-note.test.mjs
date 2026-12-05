// No network: every HTTP call goes to a mocked `fetch`. The token below is a made-up value.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { MAX_COMMENT_LENGTH } from "./diagram-review-comment.mjs";
import {
  COMMENT_MARKER,
  NoteError,
  apiBase,
  chooseToken,
  decideNote,
  postReviewNote,
  reportLinkLine,
} from "./diagram-review-gitlab-note.mjs";
import { DEFAULT_APP_URL, OUTPUT_DIR, SECRET_VARIABLES, openArgs, runGitLabReview } from "./diagram-review-gitlab.mjs";

const TOKEN = "glpat-unit-test-fake-token";
const REPORT = `${COMMENT_MARKER}\n### PlantUML Ultimate review\n\n**a.puml**\n\n- change\n`;
const changed = { files: [{ path: "a.puml" }], findings: [] };
const unchanged = { files: [], findings: [] };

const ENV = {
  CI_API_V4_URL: "https://gitlab.example.com/api/v4",
  CI_SERVER_URL: "https://gitlab.example.com",
  CI_PROJECT_ID: "7",
  CI_PROJECT_PATH: "team/app",
  CI_MERGE_REQUEST_PROJECT_ID: "7",
  CI_MERGE_REQUEST_SOURCE_PROJECT_ID: "7",
  CI_MERGE_REQUEST_IID: "12",
  PLANTUML_ULTIMATE_GITLAB_TOKEN: TOKEN,
};

const headers = (entries = {}) => ({ get: (name) => entries[name.toLowerCase()] ?? null });
const reply = (body, status = 200, extra = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: headers(extra),
  json: async () => body,
});

/** A fake GitLab: `notes` is what the merge request already has. Records every request. */
function fakeGitLab({ notes = [], user = { id: 99 }, putStatus = 200 } = {}) {
  const calls = [];
  const fetchImpl = vi.fn(async (url, init = {}) => {
    const { pathname, searchParams } = new URL(url);
    calls.push({
      method: init.method,
      url,
      headers: init.headers,
      body: init.body === undefined ? undefined : JSON.parse(init.body),
    });
    if (pathname === "/api/v4/user") return user ? reply(user) : reply({}, 401);
    if (pathname === "/api/v4/projects/7/merge_requests/12/notes" && init.method === "GET") {
      const page = Number(searchParams.get("page"));
      const slice = notes.slice((page - 1) * 2, page * 2);
      return reply(slice, 200, page * 2 < notes.length ? { "x-next-page": String(page + 1) } : {});
    }
    if (pathname === "/api/v4/projects/7/merge_requests/12/notes" && init.method === "POST")
      return reply({ id: 500 }, 201);
    if (pathname.startsWith("/api/v4/projects/7/merge_requests/12/notes/") && init.method === "PUT")
      return reply({ id: 1 }, putStatus);
    return reply({ message: "404" }, 404);
  });
  return { fetchImpl, calls };
}

const note = (id, body = REPORT, authorId = 99, extra = {}) => ({ id, body, author: { id: authorId }, ...extra });

describe("decideNote", () => {
  it("creates a note when there is none, and updates the one it owns", () => {
    expect(decideNote({ markdown: REPORT, report: changed, notes: [] })).toEqual({ action: "create", body: REPORT });
    expect(decideNote({ markdown: REPORT, report: changed, notes: [note(3)], authorId: 99 })).toEqual({
      action: "update",
      id: 3,
      body: REPORT,
    });
  });

  it("leaves another person's note that starts with the marker alone when the author is known", () => {
    const decision = decideNote({ markdown: REPORT, report: changed, notes: [note(3, REPORT, 5)], authorId: 99 });
    expect(decision.action).toBe("create");
  });

  it("ignores system notes, and notes without the marker", () => {
    const notes = [note(1, "looks good"), note(2, REPORT, 99, { system: true })];
    expect(decideNote({ markdown: REPORT, report: changed, notes, authorId: 99 }).action).toBe("create");
  });

  it("skips an empty or foreign report, and a clean merge request with no earlier note", () => {
    expect(decideNote({ markdown: "  ", report: changed, notes: [] }).action).toBe("skip");
    expect(decideNote({ markdown: "hello", report: changed, notes: [] }).action).toBe("skip");
    expect(decideNote({ markdown: REPORT, report: unchanged, notes: [] }).action).toBe("skip");
    expect(decideNote({ markdown: REPORT, report: unchanged, notes: [note(3)], authorId: 99 }).action).toBe("update");
  });

  it("cuts a long report, keeps the marker and puts the report link after the cut", () => {
    const long = `${COMMENT_MARKER}\n${"- line\n".repeat(20000)}`;
    const line = "\n\n[Offline HTML report](https://x)\n";
    const decision = decideNote({ markdown: long, report: changed, notes: [], reportLine: line });
    expect(decision.body.length).toBeLessThanOrEqual(MAX_COMMENT_LENGTH + line.length);
    expect(decision.body.startsWith(COMMENT_MARKER)).toBe(true);
    expect(decision.body.trimEnd().endsWith("[Offline HTML report](https://x)")).toBe(true);
  });
});

describe("tokens and addresses", () => {
  it("prefers the project token and sends it as PRIVATE-TOKEN; falls back to the job token as JOB-TOKEN", () => {
    expect(chooseToken({ PLANTUML_ULTIMATE_GITLAB_TOKEN: "a", CI_JOB_TOKEN: "b" })).toMatchObject({
      header: "PRIVATE-TOKEN",
      value: "a",
      kind: "project",
    });
    expect(chooseToken({ CI_JOB_TOKEN: "b" })).toMatchObject({ header: "JOB-TOKEN", value: "b", kind: "job" });
    expect(() => chooseToken({})).toThrow(NoteError);
  });

  it("accepts only a plain https API address", () => {
    expect(apiBase("https://gitlab.example.com/api/v4")).toBe("https://gitlab.example.com/api/v4");
    expect(apiBase("https://gitlab.example.com/api/v4/")).toBe("https://gitlab.example.com/api/v4");
    for (const bad of [
      undefined,
      "",
      "gitlab",
      "http://gitlab.example.com/api/v4",
      "https://u:p@x.example/api/v4",
      "https://x.example/api/v4?a=1",
      "https://x.example/api/v4#a",
    ])
      expect(() => apiBase(bad)).toThrow(NoteError);
  });
});

describe("reportLinkLine", () => {
  const good = "https://gitlab.example.com/team/app/-/jobs/123/artifacts/browse/review-output/";
  it("prints a link to the artifact browser of a job of this project on this server", () => {
    expect(reportLinkLine(good, "https://gitlab.example.com", "team/app")).toContain(`](${good})`);
  });

  it.each([
    ["another server", "https://evil.example/team/app/-/jobs/123/artifacts/browse/review-output/"],
    ["another project", "https://gitlab.example.com/team/other/-/jobs/123/artifacts/browse/review-output/"],
    ["a non-numeric job", "https://gitlab.example.com/team/app/-/jobs/abc/artifacts/browse/review-output/"],
    [
      "a file instead of the folder",
      "https://gitlab.example.com/team/app/-/jobs/123/artifacts/file/review-output/report.html",
    ],
    ["a query", `${good}?x=1`],
    ["a fragment", `${good}#x`],
    ["credentials", "https://u:p@gitlab.example.com/team/app/-/jobs/123/artifacts/browse/review-output/"],
    ["http", "http://gitlab.example.com/team/app/-/jobs/123/artifacts/browse/review-output/"],
    ["a longer path", "https://gitlab.example.com/team/app/-/jobs/123/artifacts/browse/review-output/x/"],
    ["javascript", "javascript:alert(1)"],
    ["nothing", ""],
  ])("prints nothing for %s", (_name, url) => {
    expect(reportLinkLine(url, "https://gitlab.example.com", "team/app")).toBe("");
  });
});

describe("postReviewNote against a mocked GitLab", () => {
  it("creates one note, with the project token in PRIVATE-TOKEN and only to the API address", async () => {
    const { fetchImpl, calls } = fakeGitLab();
    const log = vi.fn();
    const result = await postReviewNote({ fetch: fetchImpl, env: ENV, markdown: REPORT, report: changed, log });
    expect(result).toEqual({ action: "create" });
    const post = calls.filter((call) => call.method === "POST");
    expect(post).toHaveLength(1);
    expect(post[0].url).toBe("https://gitlab.example.com/api/v4/projects/7/merge_requests/12/notes");
    expect(post[0].body).toEqual({ body: REPORT });
    for (const call of calls) {
      expect(call.url.startsWith("https://gitlab.example.com/api/v4/")).toBe(true);
      expect(call.headers["PRIVATE-TOKEN"]).toBe(TOKEN);
      expect(call.headers["JOB-TOKEN"]).toBeUndefined();
      expect(call.url).not.toContain(TOKEN);
      expect(JSON.stringify(call.body ?? "")).not.toContain(TOKEN);
    }
    expect(JSON.stringify(log.mock.calls)).not.toContain(TOKEN);
  });

  it("updates its own earlier note instead of adding another, reading every page of notes", async () => {
    const notes = [note(1, "hi", 5), note(2, "ho", 5), note(3, REPORT, 5), note(4, REPORT, 99)];
    const { fetchImpl, calls } = fakeGitLab({ notes });
    const result = await postReviewNote({ fetch: fetchImpl, env: ENV, markdown: REPORT, report: changed });
    expect(result).toEqual({ action: "update" });
    const put = calls.filter((call) => call.method === "PUT");
    expect(put).toHaveLength(1);
    expect(put[0].url).toBe("https://gitlab.example.com/api/v4/projects/7/merge_requests/12/notes/4");
    expect(calls.filter((call) => call.method === "POST")).toHaveLength(0);
    expect(calls.filter((call) => call.method === "GET" && call.url.includes("/notes?")).length).toBe(2);
  });

  it("uses the job token as JOB-TOKEN when there is no project token, and never asks who it is", async () => {
    const { fetchImpl, calls } = fakeGitLab();
    const env = { ...ENV, PLANTUML_ULTIMATE_GITLAB_TOKEN: undefined, CI_JOB_TOKEN: "job-token-fake" };
    await postReviewNote({ fetch: fetchImpl, env, markdown: REPORT, report: changed });
    expect(calls.some((call) => call.url.endsWith("/api/v4/user"))).toBe(false);
    expect(calls.every((call) => call.headers["JOB-TOKEN"] === "job-token-fake")).toBe(true);
  });

  it("writes a new note when an earlier one cannot be edited", async () => {
    const { fetchImpl, calls } = fakeGitLab({ notes: [note(4)], putStatus: 403 });
    const log = vi.fn();
    const result = await postReviewNote({ fetch: fetchImpl, env: ENV, markdown: REPORT, report: changed, log });
    expect(result).toEqual({ action: "update" });
    expect(calls.filter((call) => call.method === "POST")).toHaveLength(1);
  });

  it("posts nothing for a clean merge request, and nothing for a merge request from a fork", async () => {
    const clean = fakeGitLab();
    expect(
      (await postReviewNote({ fetch: clean.fetchImpl, env: ENV, markdown: REPORT, report: unchanged })).action,
    ).toBe("skip");
    expect(clean.calls.filter((call) => call.method !== "GET")).toEqual([]);
    const fork = fakeGitLab();
    const env = { ...ENV, CI_MERGE_REQUEST_SOURCE_PROJECT_ID: "99" };
    const result = await postReviewNote({ fetch: fork.fetchImpl, env, markdown: REPORT, report: changed });
    expect(result.action).toBe("skip");
    expect(fork.calls).toEqual([]);
  });

  it("adds the checked report link to the note", async () => {
    const { fetchImpl, calls } = fakeGitLab();
    const url = "https://gitlab.example.com/team/app/-/jobs/55/artifacts/browse/review-output/";
    await postReviewNote({ fetch: fetchImpl, env: ENV, markdown: REPORT, report: changed, reportUrl: url });
    expect(calls.find((call) => call.method === "POST").body.body).toContain(`](${url})`);
    const other = fakeGitLab();
    await postReviewNote({
      fetch: other.fetchImpl,
      env: ENV,
      markdown: REPORT,
      report: changed,
      reportUrl: "https://evil.example/x",
    });
    expect(other.calls.find((call) => call.method === "POST").body.body).not.toContain("evil.example");
  });

  it("fails with a clear message that does not contain the token", async () => {
    const forbidden = vi.fn(async () => reply({}, 401));
    await expect(postReviewNote({ fetch: forbidden, env: ENV, markdown: REPORT, report: changed })).rejects.toThrow(
      /HTTP 401/,
    );
    const broken = vi.fn(async () => {
      throw new Error(`socket closed for ${TOKEN}`);
    });
    const error = await postReviewNote({ fetch: broken, env: ENV, markdown: REPORT, report: changed }).catch((e) => e);
    expect(error).toBeInstanceOf(NoteError);
    expect(error.message).not.toContain(TOKEN);
    await expect(
      postReviewNote({
        fetch: vi.fn(),
        env: { ...ENV, CI_MERGE_REQUEST_IID: undefined },
        markdown: REPORT,
        report: changed,
      }),
    ).rejects.toThrow(/merge request pipelines/);
    await expect(
      postReviewNote({
        fetch: vi.fn(),
        env: { ...ENV, CI_API_V4_URL: "http://gitlab.example.com/api/v4" },
        markdown: REPORT,
        report: changed,
      }),
    ).rejects.toThrow(/https/);
  });
});

describe("the job script with a fake CLI and a fake GitLab", () => {
  const jobEnv = {
    ...ENV,
    CI_PROJECT_DIR: "", // set per test
    CI_COMMIT_SHA: "b".repeat(40),
    CI_MERGE_REQUEST_DIFF_BASE_SHA: "a".repeat(40),
    CI_MERGE_REQUEST_SOURCE_PROJECT_PATH: "team/app",
    CI_MERGE_REQUEST_SOURCE_BRANCH_NAME: "feature/x",
    CI_JOB_URL: "https://gitlab.example.com/team/app/-/jobs/55",
    PLANTUML_ULTIMATE_CLI: "/tool/cli.mjs",
    CI_JOB_TOKEN: "job-token-fake",
  };

  async function directory() {
    const { mkdtemp } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    return mkdtemp(join(tmpdir(), "gitlab-review-"));
  }

  function fakeCli(options = {}) {
    const runs = [];
    const exec = vi.fn(async (_node, args, spawnOptions) => {
      runs.push({ args, env: spawnOptions.env, cwd: spawnOptions.cwd });
      const command = args[1];
      const format = args[args.indexOf("--format") + 1];
      const withLinks = args.includes("--open-in-app");
      if (withLinks && options.refuseLinks) return { code: 2, stdout: "", stderr: "link options refused" };
      if (command === "report") return { code: options.reportCode ?? 0, stdout: "", stderr: "" };
      if (format === "json") return { code: options.code ?? 0, stdout: JSON.stringify(changed), stderr: "" };
      return { code: options.code ?? 0, stdout: REPORT, stderr: "" };
    });
    return { exec, runs };
  }

  it("runs review from the merge base to the head, with link options, and posts the note", async () => {
    const dir = await directory();
    const { fetchImpl, calls } = fakeGitLab();
    const { exec, runs } = fakeCli();
    const code = await runGitLabReview({
      env: { ...jobEnv, CI_PROJECT_DIR: dir },
      exec,
      fetch: fetchImpl,
      log: () => {},
      warn: () => {},
    });
    expect(code).toBe(0);
    const markdown = runs.find((run) => run.args.includes("markdown"));
    expect(markdown.args).toEqual([
      "/tool/cli.mjs",
      "review",
      "--base",
      "a".repeat(40),
      "--head",
      "b".repeat(40),
      "--format",
      "markdown",
      "--open-in-app",
      DEFAULT_APP_URL,
      "--open-provider",
      "gitlab",
      "--open-repo",
      "team/app",
      "--open-ref",
      "feature/x",
      "--open-host",
      "https://gitlab.example.com",
    ]);
    expect(markdown.cwd).toBe(dir);
    expect(calls.filter((call) => call.method === "POST")).toHaveLength(1);
    const { readFile } = await import("node:fs/promises");
    expect(await readFile(`${dir}/${OUTPUT_DIR}/review.md`, "utf8")).toBe(REPORT);
  });

  it("does not hand any credential to the CLI", async () => {
    const dir = await directory();
    const { fetchImpl } = fakeGitLab();
    const { exec, runs } = fakeCli();
    await runGitLabReview({
      env: { ...jobEnv, CI_PROJECT_DIR: dir },
      exec,
      fetch: fetchImpl,
      log: () => {},
      warn: () => {},
    });
    for (const run of runs) for (const name of SECRET_VARIABLES) expect(run.env[name]).toBeUndefined();
    expect(JSON.stringify(runs)).not.toContain(TOKEN);
    expect(JSON.stringify(runs)).not.toContain("job-token-fake");
  });

  it("runs again without links when the CLI refuses the link options", async () => {
    const dir = await directory();
    const { fetchImpl } = fakeGitLab();
    const { exec, runs } = fakeCli({ refuseLinks: true });
    const warn = vi.fn();
    const code = await runGitLabReview({
      env: { ...jobEnv, CI_PROJECT_DIR: dir },
      exec,
      fetch: fetchImpl,
      log: () => {},
      warn,
    });
    expect(code).toBe(0);
    expect(runs.filter((run) => run.args.includes("markdown"))).toHaveLength(2);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("links were left out"));
  });

  it("returns the CLI's status (1 for errors) and still posts the note", async () => {
    const dir = await directory();
    const { fetchImpl, calls } = fakeGitLab();
    const { exec } = fakeCli({ code: 1 });
    const code = await runGitLabReview({
      env: { ...jobEnv, CI_PROJECT_DIR: dir },
      exec,
      fetch: fetchImpl,
      log: () => {},
      warn: () => {},
    });
    expect(code).toBe(1);
    expect(calls.filter((call) => call.method === "POST")).toHaveLength(1);
  });

  it("posts nothing when the CLI failed with a usage error, and returns 2", async () => {
    const dir = await directory();
    const { fetchImpl, calls } = fakeGitLab();
    const { exec } = fakeCli({ code: 2 });
    const code = await runGitLabReview({
      env: { ...jobEnv, CI_PROJECT_DIR: dir, PLANTUML_ULTIMATE_APP_URL: "" },
      exec,
      fetch: fetchImpl,
      log: () => {},
      warn: () => {},
    });
    expect(code).toBe(2);
    expect(calls).toEqual([]);
  });

  it("makes the report only when asked, and links it", async () => {
    const dir = await directory();
    const first = fakeGitLab();
    const off = fakeCli();
    await runGitLabReview({
      env: { ...jobEnv, CI_PROJECT_DIR: dir },
      exec: off.exec,
      fetch: first.fetchImpl,
      log: () => {},
      warn: () => {},
    });
    expect(off.runs.some((run) => run.args[1] === "report")).toBe(false);
    const second = fakeGitLab();
    const on = fakeCli();
    await runGitLabReview({
      env: { ...jobEnv, CI_PROJECT_DIR: dir, PLANTUML_ULTIMATE_REPORT: "true" },
      exec: on.exec,
      fetch: second.fetchImpl,
      log: () => {},
      warn: () => {},
    });
    expect(on.runs.some((run) => run.args[1] === "report")).toBe(true);
    expect(second.calls.find((call) => call.method === "POST").body.body).toContain("/artifacts/browse/review-output/");
  });

  it("only warns when the note cannot be posted, and keeps the review's status", async () => {
    const dir = await directory();
    const warn = vi.fn();
    const { exec } = fakeCli({ code: 1 });
    const failing = vi.fn(async () => reply({}, 500));
    const code = await runGitLabReview({
      env: { ...jobEnv, CI_PROJECT_DIR: dir },
      exec,
      fetch: failing,
      log: () => {},
      warn,
    });
    expect(code).toBe(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("note was not posted"));
  });

  it("posts nothing when PLANTUML_ULTIMATE_POST_NOTE is false, and fails clearly outside a merge request pipeline", async () => {
    const dir = await directory();
    const quiet = fakeGitLab();
    const { exec } = fakeCli();
    await runGitLabReview({
      env: { ...jobEnv, CI_PROJECT_DIR: dir, PLANTUML_ULTIMATE_POST_NOTE: "false" },
      exec,
      fetch: quiet.fetchImpl,
      log: () => {},
      warn: () => {},
    });
    expect(quiet.calls).toEqual([]);
    const warn = vi.fn();
    expect(
      await runGitLabReview({ env: { CI_PROJECT_DIR: dir }, exec, fetch: quiet.fetchImpl, log: () => {}, warn }),
    ).toBe(2);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("is not set"));
  });

  it("builds link options only when there is enough to build them", () => {
    expect(openArgs({ ...jobEnv, PLANTUML_ULTIMATE_APP_URL: "" })).toEqual([]);
    expect(openArgs({ CI_MERGE_REQUEST_SOURCE_PROJECT_PATH: "a/b" })).toEqual([]);
    expect(openArgs(jobEnv)).toContain("--open-host");
  });
});

describe("the template", () => {
  // Parsed as YAML once by hand with js-yaml (one job, a script list, the keys below); the repository has no YAML
  // dependency, so these checks read the text.
  const text = readFileSync(new URL("../templates/gitlab/diagram-review.gitlab-ci.yml", import.meta.url), "utf8");
  const lines = text.split("\n");
  const code = lines.filter((line) => !line.trimStart().startsWith("#")).join("\n");

  it("has one job that runs only in merge request pipelines with the whole history", () => {
    expect(lines.filter((line) => line !== "" && !line.startsWith(" ") && !line.startsWith("#"))).toEqual([
      "plantuml-ultimate-review:",
    ]);
    expect(code).toContain('    - if: $CI_PIPELINE_SOURCE == "merge_request_event"');
    expect(code).toContain('GIT_DEPTH: "0"');
    expect(code).toContain("allow_failure:\n    exit_codes: 1");
    expect(code).toContain("      - review-output/");
    expect(code).not.toContain("\t");
  });

  it("requires a pinned commit, builds the CLI from it and runs the job script", () => {
    expect(code).toContain('if [ -z "$PLANTUML_ULTIMATE_REF" ]');
    expect(code).toContain('fetch --quiet --depth 1 "$PLANTUML_ULTIMATE_REPO" "$PLANTUML_ULTIMATE_REF"');
    expect(code).toContain("npm run build -w @plantuml-ultimate/cli");
    expect(code).toContain('node "$PLANTUML_ULTIMATE_DIR/scripts/diagram-review-gitlab.mjs"');
  });

  it("never prints or embeds a token, and sets none itself", () => {
    expect(code).not.toContain("glpat-");
    expect(code).not.toContain("CI_JOB_TOKEN");
    expect(code).not.toContain('echo "$PLANTUML_ULTIMATE_GITLAB_TOKEN');
    expect(code).not.toContain("PLANTUML_ULTIMATE_GITLAB_TOKEN:");
  });

  it("says plainly that it has not been run on a real GitLab server", () => {
    expect(text).toContain("NOT RUN ON A REAL GITLAB SERVER");
  });
});
