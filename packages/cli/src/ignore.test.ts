import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createFixtureRepo, type FixtureRepo } from "./fixture-repo";
import { IGNORE_FILE_NAME, loadIgnore, parseIgnoreFile } from "./ignore";
import type { CheckResult, ReviewResult } from "./model";
import { run } from "./run";
import type { ReadResult, TreeSource } from "./source";

vi.setConfig({ testTimeout: 60_000 });

function source(text: string | undefined): TreeSource {
  const read = async (path: string): Promise<ReadResult> =>
    path === IGNORE_FILE_NAME && text !== undefined ? { state: "ok", text } : { state: "missing" };
  return { list: async () => [], read, exists: async () => false };
}

async function ignored(patterns: string, ...paths: string[]): Promise<boolean[]> {
  const ignore = await loadIgnore(source(patterns));
  return paths.map((path) => ignore.reason(path) !== undefined);
}

describe("ignore patterns", () => {
  it("skips any directory named stdlib by default, and nothing else", async () => {
    const ignore = await loadIgnore(source(undefined));
    expect(ignore.reason("stdlib/a.puml")).toBe("stdlib");
    expect(ignore.reason("apps/web/src/render/stdlib/C4/C4_Container.puml")).toBe("stdlib");
    expect(ignore.reason("docs/stdlib.puml")).toBeUndefined();
    expect(ignore.reason("docs/mystdlib/a.puml")).toBeUndefined();
    expect(ignore.reason("docs/a.puml")).toBeUndefined();
  });

  it("ignores comments and blank lines, tolerates CRLF and surrounding spaces", async () => {
    const text = "# a comment\r\n\r\n   \r\n  docs/gen/  \r\n#docs/other.puml\r\n";
    expect(parseIgnoreFile(text).rules).toHaveLength(1);
    expect(await ignored(text, "docs/gen/a.puml", "docs/other.puml")).toEqual([true, false]);
  });

  it("matches a trailing slash as a directory, at any depth when there is no other slash", async () => {
    expect(await ignored("gen/", "gen/a.puml", "docs/gen/a.puml", "docs/gen/deep/a.puml", "gen")).toEqual([
      true,
      true,
      true,
      false,
    ]);
    // Without the trailing slash the same name also matches a file.
    expect(await ignored("gen", "docs/gen", "docs/gen/a.puml")).toEqual([true, true]);
  });

  it("anchors a pattern with a leading slash or an inner slash to the repository root", async () => {
    expect(await ignored("/docs/gen/", "docs/gen/a.puml", "x/docs/gen/a.puml")).toEqual([true, false]);
    expect(await ignored("docs/gen/", "docs/gen/a.puml", "x/docs/gen/a.puml")).toEqual([true, false]);
    expect(await ignored("/a.puml", "a.puml", "docs/a.puml")).toEqual([true, false]);
  });

  it("supports * and ? inside one segment, never across a slash", async () => {
    expect(await ignored("docs/*.puml", "docs/a.puml", "docs/.puml", "docs/sub/a.puml", "docs/a.pu")).toEqual([
      true,
      true,
      false,
      false,
    ]);
    expect(await ignored("t-?.puml", "t-1.puml", "d/t-2.puml", "t-12.puml")).toEqual([true, true, false]);
    expect(await ignored("a*b*c.puml", "axxbyyc.puml", "abc.puml", "axxbyy.puml")).toEqual([true, true, false]);
  });

  it("supports ** as zero or more directories", async () => {
    const patterns = "docs/**/gen/*.puml";
    expect(await ignored(patterns, "docs/gen/a.puml", "docs/x/gen/a.puml", "docs/x/y/gen/a.puml")).toEqual([
      true,
      true,
      true,
    ]);
    expect(await ignored(patterns, "gen/a.puml", "docs/x/gen/y/a.puml")).toEqual([false, false]);
    // A trailing ** matches everything inside, but not the directory itself as a file.
    expect(await ignored("/out/**", "out/a.puml", "out/x/y.puml", "other/out/a.puml")).toEqual([true, true, false]);
    expect(await ignored("**/vendor/**", "vendor/a.puml", "a/b/vendor/c/d.puml", "a/vendors/d.puml")).toEqual([
      true,
      true,
      false,
    ]);
    expect(await ignored("**/*.iuml", "a.iuml", "x/y/b.iuml", "x/b.puml")).toEqual([true, true, false]);
  });

  it("stays fast on a pathological pattern", async () => {
    const pattern = `${"**/a*".repeat(40)}/z`;
    const started = Date.now();
    await ignored(pattern, `${"a/".repeat(60)}b.puml`);
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("rejects patterns that could leave the repository, and other unsupported forms", () => {
    const text = [
      "../outside/",
      "docs/../../x",
      "..",
      "/..",
      "!keep.puml",
      "C:/abs/",
      "a\\b",
      "ok/",
      "..hidden/", // a name that merely starts with dots is fine
    ].join("\n");
    const parsed = parseIgnoreFile(text);
    expect(parsed.rejected.map((item) => item.line)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(parsed.rules).toHaveLength(2);
  });

  it("reports a rejected pattern as a warning on the ignore file, and still uses the valid ones", async () => {
    const ignore = await loadIgnore(source("../*\ngen/\n"));
    expect(ignore.findings).toEqual([
      {
        file: IGNORE_FILE_NAME,
        line: 1,
        column: 1,
        severity: "warning",
        code: "ignore-pattern-rejected",
        message: 'Pattern ignored: ".." patterns cannot leave the repository',
      },
    ]);
    expect(ignore.reason("gen/a.puml")).toBe(IGNORE_FILE_NAME);
  });
});

const IGNORED_ERRORS = "@startuml\nclass Order {\n  +id: String\n@enduml\n";
const FRAGMENT = "@startuml\nA -> B\n";

interface Outcome {
  code: number;
  stdout: string;
}

async function cli(cwd: string, ...argv: string[]): Promise<Outcome> {
  let stdout = "";
  const code = await run(argv, { cwd, stdout: (text) => (stdout += text), stderr: () => undefined });
  return { code, stdout };
}

describe("ignore rules in a repository", () => {
  let repo: FixtureRepo;
  beforeAll(() => {
    repo = createFixtureRepo();
    repo.write("lib/stdlib/common.puml", FRAGMENT);
    repo.write("fixtures/broken/class.puml", IGNORED_ERRORS);
    repo.write("fixtures/broken/sub/other.puml", IGNORED_ERRORS);
    repo.write("includes/shared.iuml", FRAGMENT);
    repo.write(IGNORE_FILE_NAME, "# deliberate errors\n\n/fixtures/broken/\n../*\n");
  });
  afterAll(() => repo.dispose());

  const check = async (...args: string[]) =>
    JSON.parse((await cli(repo.root, "check", "--format", "json", ...args)).stdout) as CheckResult;

  it("skips a stdlib fragment and an ignore-file entry by default and says so", async () => {
    const result = await check();
    const paths = result.files.map((file) => file.path);
    expect(paths).not.toContain("lib/stdlib/common.puml");
    expect(paths.filter((path) => path.startsWith("fixtures/"))).toEqual([]);
    expect(result.summary.ignored).toBe(3);
    expect(result.ignoredBy).toEqual(["stdlib", IGNORE_FILE_NAME]);
    expect(result.findings.map((finding) => finding.file)).not.toContain("lib/stdlib/common.puml");
    // The rejected "../*" line is reported on the ignore file itself.
    expect(result.findings).toContainEqual(
      expect.objectContaining({ file: IGNORE_FILE_NAME, line: 4, code: "ignore-pattern-rejected" }),
    );
    const text = (await cli(repo.root, "check")).stdout;
    expect(text).toContain(`3 files ignored (stdlib, ${IGNORE_FILE_NAME})`);
    const markdown = (await cli(repo.root, "check", "--format", "markdown")).stdout;
    expect(markdown).toContain("3 files ignored");
  });

  it("brings both back with --no-ignore", async () => {
    const result = await check("--no-ignore");
    expect(result.summary.ignored).toBe(0);
    expect(result.ignoredBy).toEqual([]);
    const paths = result.files.map((file) => file.path);
    expect(paths).toContain("lib/stdlib/common.puml");
    expect(paths).toContain("fixtures/broken/class.puml");
    expect(result.findings).toContainEqual(
      expect.objectContaining({ file: "lib/stdlib/common.puml", code: "missing-end" }),
    );
    expect(result.findings.map((finding) => finding.code)).not.toContain("ignore-pattern-rejected");
  });

  it("always checks a file named on the command line, even when it is ignored", async () => {
    const result = await check("lib/stdlib/common.puml", "fixtures/broken/class.puml");
    expect(result.files.map((file) => file.path)).toEqual(["fixtures/broken/class.puml", "lib/stdlib/common.puml"]);
    expect(result.summary.ignored).toBe(0);
    expect(
      result.findings.filter((finding) => finding.file !== IGNORE_FILE_NAME).map((finding) => finding.code),
    ).toEqual(["unterminated-class", "missing-end"]);
  });

  it("applies the ignore rules to a directory argument", async () => {
    const result = await check("fixtures");
    expect(result.files).toEqual([]);
    expect(result.summary.ignored).toBe(2);
  });

  it("does not report @start without @end in an include fragment (.iuml), but still checks it", async () => {
    const result = await check("includes/shared.iuml");
    expect(result.files.map((file) => file.path)).toEqual(["includes/shared.iuml"]);
    expect(result.findings.filter((finding) => finding.file !== IGNORE_FILE_NAME)).toEqual([]);
  });

  it("does not let a .. pattern ignore files outside its own path", async () => {
    repo.write(IGNORE_FILE_NAME, "../*\n..\n/../\n");
    try {
      const result = await check();
      expect(result.files.map((file) => file.path)).toContain("docs/sequence.puml");
      expect(result.files.map((file) => file.path)).toContain("fixtures/broken/class.puml");
      expect(result.findings.filter((finding) => finding.code === "ignore-pattern-rejected")).toHaveLength(3);
    } finally {
      repo.write(IGNORE_FILE_NAME, "# deliberate errors\n\n/fixtures/broken/\n../*\n");
    }
  });

  it("keeps the semantic review of an ignored file but drops its check findings", async () => {
    repo.write(IGNORE_FILE_NAME, "docs/bad-class.puml\ndocs/sequence.puml\n");
    try {
      const review = async (...extra: string[]) =>
        JSON.parse(
          (await cli(repo.root, "review", "--base", "base", "--format", "json", ...extra)).stdout,
        ) as ReviewResult;
      const withIgnore = await review();
      const without = await review("--no-ignore");
      const file = (result: ReviewResult, path: string) => result.files.find((item) => item.path === path);
      expect(file(withIgnore, "docs/sequence.puml")?.review.status).toBe("reviewed");
      expect(file(withIgnore, "docs/sequence.puml")).toEqual(file(without, "docs/sequence.puml"));
      expect(file(withIgnore, "docs/bad-class.puml")).toEqual(file(without, "docs/bad-class.puml"));
      expect(withIgnore.findings.map((finding) => finding.file)).not.toContain("docs/bad-class.puml");
      expect(without.findings.map((finding) => finding.file)).toContain("docs/bad-class.puml");
      expect(withIgnore.summary.ignored).toBe(3);
      expect(withIgnore.ignoredBy).toEqual(["stdlib", IGNORE_FILE_NAME]);
      expect(without.summary.ignored).toBe(0);
      const markdown = (await cli(repo.root, "review", "--base", "base", "--format", "markdown")).stdout;
      expect(markdown).toContain("3 changed files ignored");
      expect(markdown).toContain("reviewed, but not checked");
    } finally {
      repo.write(IGNORE_FILE_NAME, "# deliberate errors\n\n/fixtures/broken/\n../*\n");
    }
  });
});

describe("this repository", () => {
  it("has no check errors with the default ignores and .plantuml-ultimate-ignore", async () => {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
    const outcome = await cli(root, "check", "--format", "json");
    const result = JSON.parse(outcome.stdout) as CheckResult;
    expect(result.findings.filter((finding) => finding.severity === "error")).toEqual([]);
    expect(result.summary.errors).toBe(0);
    expect(result.summary.ignored).toBeGreaterThan(0);
  });
});
