import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createFixtureRepo, type FixtureRepo } from "./fixture-repo";
import type { CheckResult } from "./model";
import { run } from "./run";

vi.setConfig({ testTimeout: 30_000 });

const GOOD = "@startuml\nAlice -> Bob: hello\n@enduml\n";
const BAD = "@startuml\nAlice -> Bob: hello\n";

interface Outcome {
  code: number;
  stdout: string;
  stderr: string;
}

async function cli(cwd: string, stdin: string | Uint8Array | "tty" | undefined, ...argv: string[]): Promise<Outcome> {
  let stdout = "";
  let stderr = "";
  const code = await run(argv, {
    cwd,
    stdout: (text) => (stdout += text),
    stderr: (text) => (stderr += text),
    // A harness is "present", so these tests see the Git rule whether or not the CLI was built before the run.
    harnessDirectory: () => cwd,
    readStdin: async (maxBytes) => {
      if (stdin === "tty" || stdin === undefined) return stdin;
      const bytes = typeof stdin === "string" ? new TextEncoder().encode(stdin) : stdin;
      return bytes.length > maxBytes ? undefined : bytes;
    },
  });
  return { code, stdout, stderr };
}

const json = (outcome: Outcome) => JSON.parse(outcome.stdout) as CheckResult;

describe("check - (standard input)", () => {
  let repo: FixtureRepo;
  beforeAll(() => {
    repo = createFixtureRepo();
  });
  afterAll(() => repo.dispose());

  it("reports a stdin diagram under <stdin>", async () => {
    const outcome = await cli(repo.root, BAD, "check", "-", "--format", "json");
    const result = json(outcome);
    expect(outcome.code).toBe(1);
    expect(result.version).toBe(1);
    expect(result.files.map((file) => file.path)).toEqual(["<stdin>"]);
    expect(result.findings.map((finding) => [finding.file, finding.code])).toEqual([["<stdin>", "missing-end"]]);
  });

  it("checks only stdin, not the working tree, and exits 0 for a good diagram", async () => {
    const outcome = await cli(repo.root, GOOD, "check", "-", "--format", "json");
    expect(outcome.code).toBe(0);
    expect(json(outcome).summary.files).toBe(1);
  });

  it("uses --stdin-name for the reported name", async () => {
    const outcome = await cli(repo.root, BAD, "check", "-", "--stdin-name", "scratch/new.puml", "--format", "json");
    expect(json(outcome).findings[0]?.file).toBe("scratch/new.puml");
  });

  it("can be mixed with files", async () => {
    const outcome = await cli(repo.root, GOOD, "check", "docs/sequence.puml", "-", "--format", "json");
    expect(json(outcome).files.map((file) => file.path)).toEqual(["<stdin>", "docs/sequence.puml"]);
  });

  it("converts CRLF input like a file", async () => {
    const outcome = await cli(repo.root, GOOD.replaceAll("\n", "\r\n"), "check", "-");
    expect(outcome.code).toBe(0);
  });

  it("reports an oversized input as a skipped file", async () => {
    const outcome = await cli(repo.root, new Uint8Array(1024 * 1024 + 1), "check", "-", "--format", "json");
    expect(json(outcome).findings.map((finding) => finding.code)).toEqual(["file-skipped"]);
  });

  it("rejects a terminal, a repeated dash, a stray --stdin-name and a name that is also a file", async () => {
    for (const [stdin, argv, message] of [
      ["tty", ["check", "-"], "nothing is piped in"],
      [GOOD, ["check", "-", "-"], "only once"],
      [GOOD, ["check", "--stdin-name", "x.puml"], "needs"],
      [GOOD, ["check", "-", "--stdin-name", " "], "non-empty"],
      [GOOD, ["check", "docs/sequence.puml", "-", "--stdin-name", "docs/sequence.puml"], "also a file"],
    ] as const) {
      const outcome = await cli(repo.root, stdin, ...argv);
      expect(outcome.code, argv.join(" ")).toBe(2);
      expect(outcome.stderr).toContain(message);
      expect(outcome.stdout).toBe("");
    }
  });

  it("leaves the existing invocations alone", async () => {
    const outcome = await cli(repo.root, undefined, "check", "docs/sequence.puml", "--format", "json");
    expect(json(outcome).files.map((file) => file.path)).toEqual(["docs/sequence.puml"]);
  });
});

describe("check globs", () => {
  let repo: FixtureRepo;
  beforeAll(() => {
    repo = createFixtureRepo();
    repo.write("docs/deep/nested/more.puml", GOOD);
    repo.write("docs/notes.txt", "text");
  });
  afterAll(() => repo.dispose());

  const files = (outcome: Outcome) => json(outcome).files.map((file) => file.path);

  it("matches a pattern the shell did not expand", async () => {
    const outcome = await cli(repo.root, undefined, "check", "docs/*.puml", "--format", "json");
    expect(files(outcome)).toContain("docs/sequence.puml");
    expect(files(outcome)).toContain("docs/my diagram.puml");
    expect(files(outcome)).not.toContain("docs/deep/nested/more.puml");
  });

  it("supports ** across directories and is relative to the current directory", async () => {
    const all = await cli(repo.root, undefined, "check", "**/more.puml", "--format", "json");
    expect(files(all)).toEqual(["docs/deep/nested/more.puml"]);
    const inner = await cli(join(repo.root, "docs"), undefined, "check", "deep/**/*.puml", "--format", "json");
    expect(files(inner)).toEqual(["docs/deep/nested/more.puml"]);
  });

  it("mixes globs with plain files without duplicates", async () => {
    const outcome = await cli(
      repo.root,
      undefined,
      "check",
      "docs/sequence.puml",
      "docs/seq*.puml",
      "docs/deep",
      "--format",
      "json",
    );
    expect(files(outcome)).toEqual(["docs/deep/nested/more.puml", "docs/sequence.puml"]);
  });

  it("treats an existing file with glob characters as a plain path", async () => {
    repo.write("docs/[v1].puml", GOOD);
    const outcome = await cli(repo.root, undefined, "check", "docs/[v1].puml", "--format", "json");
    expect(files(outcome)).toEqual(["docs/[v1].puml"]);
  });

  it("leaves out matches that Git ignores", async () => {
    const outcome = await cli(repo.root, undefined, "check", "ignored/*.puml", "--format", "json");
    expect(outcome.code).toBe(0);
    expect(files(outcome)).toEqual([]);
  });

  it("is exit 2 when nothing matches, or only other file types match", async () => {
    const none = await cli(repo.root, undefined, "check", "docs/nothing-*.puml");
    expect(none.code).toBe(2);
    expect(none.stderr).toContain("no files match: docs/nothing-*.puml");
    const other = await cli(repo.root, undefined, "check", "docs/*.txt");
    expect(other.code).toBe(2);
    expect(other.stderr).toContain("no PlantUML files match");
  });

  it("refuses a pattern that reaches outside the repository", async () => {
    const outcome = await cli(repo.root, undefined, "check", "../*.puml");
    expect(outcome.code).toBe(2);
  });
});

describe("check outside a Git repository", () => {
  let dir: string;
  let outside: string;
  beforeAll(() => {
    dir = mkdtempSync(join(realpathSync(tmpdir()), "plantuml-studio-norepo-"));
    outside = mkdtempSync(join(realpathSync(tmpdir()), "plantuml-studio-scratch-"));
    for (const [path, content] of [
      ["good.puml", GOOD],
      ["sub/bad.puml", BAD],
      ["sub/deeper/also.puml", GOOD],
      ["node_modules/pkg/skip.puml", BAD],
    ] as const) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), content);
    }
    writeFileSync(join(outside, "scratch.puml"), BAD);
  });
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  });

  it("checks named files without Git, reporting cwd-relative names", async () => {
    const outcome = await cli(dir, undefined, "check", "good.puml", "sub/bad.puml", "--format", "json");
    expect(outcome.code).toBe(1);
    expect(json(outcome).files.map((file) => file.path)).toEqual(["good.puml", "sub/bad.puml"]);
    expect(json(outcome).findings[0]).toMatchObject({ file: "sub/bad.puml", code: "missing-end" });
  });

  it("checks a file outside the current directory by its absolute path", async () => {
    const outcome = await cli(dir, undefined, "check", join(outside, "scratch.puml"), "--format", "json");
    expect(outcome.code).toBe(1);
    expect(json(outcome).findings[0]?.file).toBe(join(outside, "scratch.puml").replaceAll("\\", "/"));
  });

  it("expands globs and directories, and skips node_modules", async () => {
    const glob = await cli(dir, undefined, "check", "**/*.puml", "--format", "json");
    expect(json(glob).files.map((file) => file.path)).toEqual(["good.puml", "sub/bad.puml", "sub/deeper/also.puml"]);
    const directory = await cli(dir, undefined, "check", "sub", "--format", "json");
    expect(json(directory).files.map((file) => file.path)).toEqual(["sub/bad.puml", "sub/deeper/also.puml"]);
  });

  it("reads standard input", async () => {
    const outcome = await cli(dir, BAD, "check", "-", "--format", "json");
    expect(outcome.code).toBe(1);
    expect(json(outcome).findings[0]?.file).toBe("<stdin>");
  });

  it("explains what to do when no input is named", async () => {
    const outcome = await cli(dir, undefined, "check");
    expect(outcome.code).toBe(2);
    expect(outcome.stderr).toContain("not inside a Git working tree");
    expect(outcome.stderr).toContain("standard input");
  });

  it("keeps review and report Git-only", async () => {
    for (const argv of [
      ["review", "--base", "main"],
      ["report", "--base", "main", "--out", "r.html"],
    ]) {
      const outcome = await cli(dir, undefined, ...argv);
      expect(outcome.code).toBe(2);
      expect(outcome.stderr).toContain("not inside a Git working tree");
    }
  });

  it("rejects a missing file and a non-PlantUML file", async () => {
    expect((await cli(dir, undefined, "check", "nope.puml")).code).toBe(2);
    writeFileSync(join(dir, "notes.txt"), "x");
    expect((await cli(dir, undefined, "check", "notes.txt")).code).toBe(2);
  });
});
