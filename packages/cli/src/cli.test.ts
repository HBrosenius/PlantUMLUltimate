import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createFixtureRepo, type FixtureRepo } from "./fixture-repo";
import type { CheckResult, ReviewResult } from "./model";
import { run } from "./run";

// Each run starts several Git processes, which is slow on Windows.
vi.setConfig({ testTimeout: 30_000 });

interface Outcome {
  code: number;
  stdout: string;
  stderr: string;
}

async function cli(cwd: string, ...argv: string[]): Promise<Outcome> {
  let stdout = "";
  let stderr = "";
  const code = await run(argv, {
    cwd,
    stdout: (text) => (stdout += text),
    stderr: (text) => (stderr += text),
  });
  return { code, stdout, stderr };
}

let repo: FixtureRepo;
beforeAll(() => {
  repo = createFixtureRepo();
});
afterAll(() => repo.dispose());

describe("review", () => {
  it("reports the known fixture changes as JSON (version 1)", async () => {
    const outcome = await cli(repo.root, "review", "--base", "base", "--format", "json");
    const result = JSON.parse(outcome.stdout) as ReviewResult;
    expect(outcome.code).toBe(1);
    expect(result.version).toBe(1);
    expect(result.command).toBe("review");
    expect(result.base).toEqual({ ref: "base" });
    expect(result.head).toEqual({ type: "working-tree" });
    expect(result.files.map((file) => [file.path, file.oldPath, file.status, file.kind, file.review.status])).toEqual([
      ["docs/activity.puml", undefined, "modified", "activity", "reviewed"],
      ["docs/bad-class.puml", undefined, "added", "class", "not-applicable"],
      ["docs/classes.puml", undefined, "modified", "class", "reviewed"],
      ["docs/containers.puml", undefined, "modified", "c4", "reviewed"],
      ["docs/guides/new-name.puml", "docs/old-name.puml", "renamed", "sequence", "reviewed"],
      ["docs/mindmap.puml", undefined, "modified", "mindmap", "reviewed"],
      ["docs/my diagram.puml", undefined, "added", "sequence", "not-applicable"],
      ["docs/plan.puml", undefined, "modified", "gantt", "reviewed"],
      ["docs/removed.puml", undefined, "deleted", "sequence", "not-applicable"],
      ["docs/sequence.puml", undefined, "modified", "sequence", "reviewed"],
      ["docs/states.puml", undefined, "modified", "state", "reviewed"],
      ["docs/usecase.puml", undefined, "modified", "usecase", "reviewed"],
      ["docs/wbs-b.puml", undefined, "deleted", "wbs", "not-applicable"],
      ["docs/work.puml", undefined, "modified", "wbs", "reviewed"],
    ]);
    const titles = (path: string) => {
      const file = result.files.find((item) => item.path === path)!;
      return file.review.status === "reviewed" ? file.review.groups.map((group) => group.title) : [];
    };
    expect(titles("docs/sequence.puml")).toEqual(["Add message Alice → Backend"]);
    expect(titles("docs/plan.puml")).toEqual(["Change Design duration from 3 to 5 days"]);
    expect(titles("docs/containers.puml")).toEqual([
      "Change container `db`: label",
      "Change relationship `web → api`: label",
    ]);
    expect(titles("docs/states.puml")).toEqual(["Add 1 state and 1 transition"]);
    expect(titles("docs/classes.puml")).toEqual([
      "Add field `+email: String` to `User`",
      "Change composition `User → Order`: type",
    ]);
    expect(titles("docs/mindmap.puml")).toEqual(['Add "Survey"', 'Possible rename: "Backend" → "API"']);
    expect(titles("docs/work.puml")).toEqual(['Add "Mockups"']);
    expect(titles("docs/guides/new-name.puml")).toEqual(["Add message Bob → Carol"]);
    expect(titles("docs/usecase.puml")).toEqual(["Add use case `Log out`", "Add relationship `User → Log out`"]);
    expect(titles("docs/activity.puml")).toEqual(["Add 1 branch and 1 action"]);
    expect(result.summary).toMatchObject({
      files: 14,
      added: 2,
      deleted: 2,
      modified: 9,
      renamed: 1,
      reviewed: 10,
      notReviewed: 0,
      groups: 14,
    });
  });

  it("reports the check findings of the changed files and of a manifest the change breaks", async () => {
    const result = JSON.parse(
      (await cli(repo.root, "review", "--base", "base", "--format", "json")).stdout,
    ) as ReviewResult;
    expect(result.findings.map((finding) => [finding.file, finding.line, finding.severity, finding.code])).toEqual([
      ["docs/bad-class.puml", 2, "error", "unterminated-class"],
      ["project.pumlproject", undefined, "error", "project-document-missing"],
    ]);
    expect(result.findings[1]!.message).toBe('Project document "docs/wbs-b.puml" does not exist (1 link points at it)');
    expect(result.ok).toBe(false);
  });

  it("is the same for --head HEAD as for the working tree, apart from the head label", async () => {
    const tree = JSON.parse(
      (await cli(repo.root, "review", "--base", "base", "--format", "json")).stdout,
    ) as ReviewResult;
    const commit = JSON.parse(
      (await cli(repo.root, "review", "--base", "base", "--head", "HEAD", "--format", "json")).stdout,
    ) as ReviewResult;
    expect(commit.head).toEqual({ type: "ref", ref: "HEAD" });
    expect({ ...commit, head: tree.head }).toEqual(tree);
  });

  it.each(["text", "markdown", "json"] as const)("gives byte-identical %s output on a second run", async (format) => {
    const first = await cli(repo.root, "review", "--base", "base", "--format", format);
    const second = await cli(repo.root, "review", "--base", "base", "--format", format);
    expect(second.stdout).toBe(first.stdout);
    expect(second.code).toBe(first.code);
    expect(first.stdout).not.toContain(basename(repo.root));
  });

  it("prints the text form", async () => {
    expect((await cli(repo.root, "review", "--base", "base")).stdout).toMatchSnapshot();
  });

  it("prints the Markdown form", async () => {
    expect((await cli(repo.root, "review", "--base", "base", "--format", "markdown")).stdout).toMatchSnapshot();
  });

  it("neutralises mentions in diagram labels so a comment cannot notify a person or team", async () => {
    repo.write(
      "docs/sequence.puml",
      '@startuml\nparticipant "@org/security-team" as T\nAlice -> Backend: login(user, pass)\nBackend --> Alice: token\n@enduml\n',
    );
    try {
      const markdown = (await cli(repo.root, "review", "--base", "HEAD", "--format", "markdown")).stdout;
      const groups = markdown
        .split("\n")
        .filter((line) => line.startsWith("- **"))
        .join("\n");
      expect(groups).toContain("@\u2060org/security");
      expect(groups).not.toMatch(/@org/u);
    } finally {
      repo.git("checkout", "--", "docs/sequence.puml");
    }
  });

  it("includes uncommitted changes and new files when the head is the working tree", async () => {
    repo.write(
      "docs/plan.puml",
      "@startgantt\nProject starts 2026-03-02\n[Design] lasts 5 days\n[Build] lasts 9 days\n@endgantt\n",
    );
    repo.write("docs/untracked.puml", "@startuml\nAlice -> Bob: hi\n@enduml\n");
    try {
      const tree = JSON.parse(
        (await cli(repo.root, "review", "--base", "HEAD", "--format", "json")).stdout,
      ) as ReviewResult;
      expect(tree.files.map((file) => [file.path, file.status])).toEqual([
        ["docs/plan.puml", "modified"],
        ["docs/untracked.puml", "added"],
      ]);
      const plan = tree.files[0]!.review;
      expect(plan.status === "reviewed" && plan.groups.map((group) => group.title)).toEqual([
        "Change Build duration from 5 to 9 days",
      ]);
      expect(tree.ok).toBe(true);
    } finally {
      repo.git("checkout", "--", "docs/plan.puml");
      rmSyncQuiet(join(repo.root, "docs", "untracked.puml"));
    }
  });

  it("exits 0 and says so when nothing changed", async () => {
    const outcome = await cli(repo.root, "review", "--base", "HEAD", "--head", "HEAD");
    expect(outcome.code).toBe(0);
    expect(outcome.stdout).toContain("No PlantUML files changed.");
    const markdown = await cli(repo.root, "review", "--base", "HEAD", "--head", "HEAD", "--format", "markdown");
    expect(markdown.stdout).toContain("No PlantUML files changed.");
  });

  it("is not affected by a change to a file that is not PlantUML", async () => {
    const result = JSON.parse(
      (await cli(repo.root, "review", "--base", "base", "--format", "json")).stdout,
    ) as ReviewResult;
    expect(result.files.some((file) => file.path === "README.md")).toBe(false);
  });

  it("does not claim more than it detects", async () => {
    const markdown = (await cli(repo.root, "review", "--base", "base", "--format", "markdown")).stdout;
    expect(markdown).not.toContain("Not reviewed:");
    expect(markdown).toContain("does not render diagrams");
    expect(markdown).toContain("Includes are never fetched or followed.");
  });

  describe("open links", () => {
    const open = [
      "--open-in-app",
      "https://app.example.com/",
      "--open-repo",
      "octo/diagrams",
      "--open-ref",
      "feature/x",
    ];

    it("adds one link per changed diagram that still exists, with only provider, repo, ref and path", async () => {
      const outcome = await cli(repo.root, "review", "--base", "base", "--format", "markdown", ...open);
      const links = [...outcome.stdout.matchAll(/\[Open in PlantUML Ultimate\]\(([^)]*)\)/g)].map((match) => match[1]!);
      const result = JSON.parse(
        (await cli(repo.root, "review", "--base", "base", "--format", "json")).stdout,
      ) as ReviewResult;
      const alive = result.files.filter((file) => file.status !== "deleted").map((file) => file.path);
      expect(links).toHaveLength(alive.length);
      const paths: string[] = [];
      for (const link of links) {
        const url = new URL(link);
        expect(url.origin + url.pathname).toBe("https://app.example.com/");
        const fragment = new URLSearchParams(url.hash.slice(1));
        expect([...fragment.keys()]).toEqual(["open", "repo", "ref", "path"]);
        expect(fragment.get("open")).toBe("github");
        expect(fragment.get("repo")).toBe("octo/diagrams");
        expect(fragment.get("ref")).toBe("feature/x");
        paths.push(fragment.get("path")!);
      }
      expect(paths.sort()).toEqual([...alive].sort());
      // A renamed file links to its new path; a path with a space is encoded.
      expect(paths).toContain("docs/guides/new-name.puml");
      expect(paths).toContain("docs/my diagram.puml");
      expect(outcome.stdout).not.toContain("docs/removed.puml](");
    });

    it("adds no link without the options, and changes nothing else", async () => {
      const plain = (await cli(repo.root, "review", "--base", "base", "--format", "markdown")).stdout;
      const linked = (await cli(repo.root, "review", "--base", "base", "--format", "markdown", ...open)).stdout;
      expect(plain).not.toContain("Open in PlantUML Ultimate");
      const lines = (text: string) => text.split("\n").filter((line) => line !== "");
      expect(lines(linked).filter((line) => !line.includes("Open in PlantUML Ultimate"))).toEqual(lines(plain));
    });

    it("leaves JSON and text output unchanged", async () => {
      for (const format of ["json", "text"]) {
        const plain = (await cli(repo.root, "review", "--base", "base", "--format", format)).stdout;
        const linked = (await cli(repo.root, "review", "--base", "base", "--format", format, ...open)).stdout;
        expect(linked).toBe(plain);
      }
    });

    it("exits 2 with a message for a bad app address or repo", async () => {
      const bad = await cli(
        repo.root,
        "review",
        "--base",
        "base",
        ...open.slice(2),
        "--open-in-app",
        "http://example.com/",
      );
      expect(bad.code).toBe(2);
      expect(bad.stderr).toContain("--open-in-app");
      const partial = await cli(repo.root, "review", "--base", "base", "--open-in-app", "https://app.example.com/");
      expect(partial.code).toBe(2);
      expect(partial.stderr).toContain("must be given together");
      const repoBad = await cli(
        repo.root,
        "review",
        "--base",
        "base",
        ...open.slice(0, 2),
        "--open-repo",
        "a",
        "--open-ref",
        "m",
      );
      expect(repoBad.code).toBe(2);
    });
  });
});

describe("check", () => {
  it("scans the working tree, respects .gitignore and reports the known findings", async () => {
    const outcome = await cli(repo.root, "check", "--format", "json");
    const result = JSON.parse(outcome.stdout) as CheckResult;
    expect(outcome.code).toBe(1);
    expect(result.files.map((file) => file.path)).not.toContain("ignored/skip.puml");
    expect(result.files.map((file) => file.path)).toContain("docs/my diagram.puml");
    expect(result.findings.map((finding) => [finding.file, finding.line, finding.severity, finding.code])).toEqual([
      ["docs/bad-class.puml", 2, "error", "unterminated-class"],
      ["docs/remote.puml", 2, "warning", "remote-include"],
      ["project.pumlproject", undefined, "error", "project-document-missing"],
    ]);
    expect(result.files.find((file) => file.path === "docs/plan.puml")).toEqual({
      path: "docs/plan.puml",
      kind: "gantt",
      syntax: "checked",
    });
    expect(result.files.find((file) => file.path === "docs/sequence.puml")?.syntax).toBe("checked");
    expect(result.files.find((file) => file.path === "docs/containers.puml")?.syntax).toBe("checked");
    expect(result.summary).toEqual({ files: 14, ignored: 0, errors: 2, warnings: 1, notes: 0 });
    expect(result.ignoredBy).toEqual([]);
  });

  it.each(["text", "markdown", "json"] as const)("gives byte-identical %s output on a second run", async (format) => {
    const first = await cli(repo.root, "check", "--format", format);
    const second = await cli(repo.root, "check", "--format", format);
    expect(second.stdout).toBe(first.stdout);
  });

  it("prints the text and Markdown forms", async () => {
    expect((await cli(repo.root, "check")).stdout).toMatchSnapshot("text");
    expect((await cli(repo.root, "check", "--format", "markdown")).stdout).toMatchSnapshot("markdown");
  });

  it("checks only the named files and exits 0 when they are clean", async () => {
    const outcome = await cli(repo.root, "check", "docs/sequence.puml", "docs/plan.puml");
    expect(outcome.code).toBe(0);
    expect(outcome.stdout).toContain("2 diagrams checked");
    expect(outcome.stdout).toContain("No problems found.");
  });

  it("resolves file names against the current directory and accepts a directory", async () => {
    const outcome = await cli(join(repo.root, "docs"), "check", "guides", "sequence.puml", "--format", "json");
    const result = JSON.parse(outcome.stdout) as CheckResult;
    expect(result.files.map((file) => file.path)).toEqual(["docs/guides/new-name.puml", "docs/sequence.puml"]);
  });

  it("does not fail on warnings unless --strict", async () => {
    expect((await cli(repo.root, "check", "docs/remote.puml")).code).toBe(0);
    const strict = await cli(repo.root, "check", "docs/remote.puml", "--strict");
    expect(strict.code).toBe(1);
    expect(strict.stdout).toContain("remote-include");
  });

  it("reports unmatched @start and @end lines", async () => {
    repo.write("docs/unterminated.puml", "@startuml\nAlice -> Bob: hi\n");
    try {
      const outcome = await cli(repo.root, "check", "docs/unterminated.puml");
      expect(outcome.code).toBe(1);
      expect(outcome.stdout).toContain("docs/unterminated.puml:1:1: error [missing-end]");
    } finally {
      rmSyncQuiet(join(repo.root, "docs", "unterminated.puml"));
    }
  });
});

describe("review of two files", () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "plantuml-studio-two-"));
    const write = (name: string, text: string) => writeFileSync(join(dir, name), text);
    write("before.puml", "@startuml\nAlice -> Bob: hello\n@enduml\n");
    write("after.puml", "@startuml\nAlice -> Bob: hello\nBob -> Alice: hi\n@enduml\n");
    write("gantt.puml", "@startgantt\n[Task] lasts 3 days\n@endgantt\n");
    write("notes.txt", "hello\n");
    write("broken.puml", "@startuml\nAlice -> Bob: hello\n");
  });
  afterAll(() => rmSyncQuiet(dir));

  it("prints the text form outside a Git repository", async () => {
    const outcome = await cli(dir, "review", "--base-file", "before.puml", "--head-file", "after.puml");
    expect(outcome.code).toBe(0);
    expect(outcome.stdout).toContain("plantuml-studio review: before.puml -> after.puml");
    expect(outcome.stdout).toContain("R before.puml -> after.puml (Sequence)");
    expect(outcome.stdout).toContain("- [confirmed]");
    expect(outcome.stdout).toContain("No problems found.");
  });

  it("prints JSON in the existing review shape, with stable names for both sides", async () => {
    const outcome = await cli(
      dir,
      "review",
      "--base-file",
      "before.puml",
      "--head-file",
      join(dir, "after.puml"),
      "--format=json",
    );
    const result = JSON.parse(outcome.stdout) as ReviewResult;
    expect(outcome.code).toBe(0);
    expect(result.version).toBe(1);
    expect(result.base).toEqual({ ref: "before.puml" });
    expect(result.head).toEqual({ type: "ref", ref: join(dir, "after.puml").replace(/\\/g, "/") });
    expect(result.files).toHaveLength(1);
    expect(result.files[0]).toMatchObject({ status: "renamed", oldPath: "before.puml", kind: "sequence" });
    expect(result.files[0]!.review.status).toBe("reviewed");
    expect(result.summary).toMatchObject({ files: 1, renamed: 1, reviewed: 1, errors: 0 });
  });

  it("prints Markdown with the comment marker", async () => {
    const outcome = await cli(
      dir,
      "review",
      "--base-file",
      "before.puml",
      "--head-file",
      "after.puml",
      "--format",
      "markdown",
    );
    expect(outcome.code).toBe(0);
    expect(outcome.stdout.startsWith("<!-- plantuml-ultimate:review -->")).toBe(true);
  });

  it("lists a file against itself as unchanged", async () => {
    const same = await cli(dir, "review", "--base-file", "before.puml", "--head-file", "before.puml");
    expect(same.code).toBe(0);
    expect(same.stdout).toContain("No PlantUML files changed.");
  });

  it("exits 1 when the head file has check errors", async () => {
    const outcome = await cli(
      dir,
      "review",
      "--base-file",
      "before.puml",
      "--head-file",
      "broken.puml",
      "--format",
      "json",
    );
    expect(outcome.code).toBe(1);
    expect((JSON.parse(outcome.stdout) as ReviewResult).findings.map((finding) => finding.code)).toContain(
      "missing-end",
    );
  });

  const errors: [string, string[], string][] = [
    ["a missing file", ["--base-file", "nope.puml", "--head-file", "after.puml"], "no such file"],
    ["a file that is not PlantUML", ["--base-file", "notes.txt", "--head-file", "after.puml"], "not a PlantUML file"],
    [
      "different diagram kinds",
      ["--base-file", "before.puml", "--head-file", "gantt.puml"],
      "different kinds of diagram",
    ],
    ["standard input as base", ["--base-file", "-", "--head-file", "after.puml"], "standard input is not supported"],
    ["standard input as head", ["--base-file", "before.puml", "--head-file", "-"], "standard input is not supported"],
    ["only one file", ["--base-file", "before.puml"], "needs both"],
    [
      "a positional file",
      ["--base-file", "before.puml", "--head-file", "after.puml", "extra.puml"],
      "no file arguments",
    ],
    [
      "mixing with --base",
      ["--base-file", "before.puml", "--head-file", "after.puml", "--base", "main"],
      "cannot be combined",
    ],
  ];
  it.each(errors)("rejects %s", async (_name, args, message) => {
    const outcome = await cli(dir, "review", ...args);
    expect(outcome.code).toBe(2);
    expect(outcome.stdout).toBe("");
    expect(outcome.stderr).toContain(message);
  });

  it("works from inside a repository and leaves Git-mode output unchanged", async () => {
    const files = await cli(
      repo.root,
      "review",
      "--base-file",
      join(dir, "before.puml"),
      "--head-file",
      join(dir, "after.puml"),
    );
    expect(files.code).toBe(0);
    // The existing Git-mode snapshots above (text and Markdown) are the proof that its output is unchanged.
    const git = await cli(repo.root, "review", "--base", "base");
    expect(git.code).toBe(1);
    expect(git.stdout).toContain("plantuml-studio review: base -> working tree");
  });
});

describe("check: Sequence and C4 syntax", () => {
  const SEQUENCE_ERROR = "@startuml\nAlice -> Bob: hi\nalt Ready\nBob --> Alice: ok\n@enduml\n";
  const C4_ERROR = [
    "@startuml",
    "!include <C4/C4_Container>",
    'Person(user, "User")',
    'System_Boundary(b, "B") {',
    'Container(api, "API", "Node")',
    'Rel(user, ghost, "Uses")',
    "@enduml",
    "",
  ].join("\n");

  it("reports the problems the editor shows, with lines, columns and codes", async () => {
    repo.write("docs/bad-sequence.puml", SEQUENCE_ERROR);
    repo.write("docs/bad-c4.puml", C4_ERROR);
    try {
      const outcome = await cli(repo.root, "check", "docs/bad-sequence.puml", "docs/bad-c4.puml", "--format", "json");
      const result = JSON.parse(outcome.stdout) as CheckResult;
      expect(outcome.code).toBe(1);
      expect(result.files).toEqual([
        { path: "docs/bad-c4.puml", kind: "c4", syntax: "checked" },
        { path: "docs/bad-sequence.puml", kind: "sequence", syntax: "checked" },
      ]);
      expect(
        result.findings.map((finding) => [finding.file, finding.line, finding.column, finding.severity, finding.code]),
      ).toEqual([
        ["docs/bad-c4.puml", 4, 1, "error", "c4-unclosed-block"],
        ["docs/bad-c4.puml", 6, 1, "warning", "c4-undeclared-alias"],
        ["docs/bad-sequence.puml", 3, 1, "error", "sequence-unclosed-block"],
      ]);
      expect(result.findings[2]?.message).toBe("Unclosed alt block");
      expect(outcome.stdout).not.toContain("not available");
    } finally {
      rmSyncQuiet(join(repo.root, "docs", "bad-sequence.puml"));
      rmSyncQuiet(join(repo.root, "docs", "bad-c4.puml"));
    }
  });

  it("still says so for a file whose kind is unknown", async () => {
    repo.write("docs/data.puml", "not a diagram\n");
    try {
      const outcome = await cli(repo.root, "check", "docs/data.puml");
      expect(outcome.stdout).toContain("Syntax diagnostics are not available for: unknown diagram kind (1).");
    } finally {
      rmSyncQuiet(join(repo.root, "docs", "data.puml"));
    }
  });
});

describe("usage errors (exit 2)", () => {
  const cases: [string, string[]][] = [
    ["an unknown command", ["frobnicate"]],
    ["review without --base", ["review"]],
    ["--base given no value", ["review", "--base"]],
    ["a ref that starts with a dash", ["review", "--base", "-x"]],
    ["an option smuggled in with =", ["review", "--base=--output=x"]],
    ["--head that starts with a dash", ["review", "--base", "base", "--head=-x"]],
    ["a ref with a shell metacharacter", ["review", "--base", "main;touch pwned"]],
    ["a ref range", ["review", "--base", "base..HEAD"]],
    ["a ref with a space", ["review", "--base", "base HEAD"]],
    ["an unknown option", ["review", "--base", "base", "--output", "x"]],
    ["an unknown option on check", ["check", "--output=x"]],
    ["a file name that looks like an option", ["check", "-x"]],
    ["a bad format", ["check", "--format", "xml"]],
    ["a repeated option", ["review", "--base", "base", "--base", "base"]],
    ["a file argument on review", ["review", "--base", "base", "docs/plan.puml"]],
    ["a value on a flag", ["check", "--strict=yes"]],
    ["a revision that does not exist", ["review", "--base", "no-such-branch"]],
    ["a file that does not exist", ["check", "docs/missing.puml"]],
    ["a file that is not PlantUML", ["check", "README.md"]],
    ["a file outside the repository", ["check", "../outside.puml"]],
  ];
  it.each(cases)("rejects %s", async (_name, argv) => {
    const outcome = await cli(repo.root, ...argv);
    expect(outcome.code).toBe(2);
    expect(outcome.stdout).toBe("");
    expect(outcome.stderr).toContain("plantuml-studio:");
  });

  it("never lets a ref act as a git option", async () => {
    await cli(repo.root, "review", "--base=--output=injected.txt");
    await cli(repo.root, "review", "--base", "base", "--head", "--output=injected.txt");
    expect(existsSync(join(repo.root, "injected.txt"))).toBe(false);
    expect(existsSync(join(repo.root, "x"))).toBe(false);
  });

  it("refuses to run outside a Git working tree", async () => {
    const empty = mkdtempSync(join(tmpdir(), "plantuml-ultimate-empty-"));
    try {
      const outcome = await cli(empty, "check");
      expect(outcome.code).toBe(2);
      expect(outcome.stderr).toContain("not inside a Git working tree");
    } finally {
      rmSyncQuiet(empty);
    }
  });

  it("prints usage for --help with exit 0", async () => {
    const outcome = await cli(repo.root, "--help");
    expect(outcome.code).toBe(0);
    expect(outcome.stdout).toContain("plantuml-studio review --base <ref>");
  });
});

describe("the built bundle", () => {
  let dir: string;
  let bundle: string;
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "plantuml-ultimate-bundle-"));
    bundle = join(dir, "cli.mjs");
    await build({
      entryPoints: [fileURLToPath(new URL("./cli.ts", import.meta.url))],
      outfile: bundle,
      bundle: true,
      platform: "node",
      target: "node20",
      format: "esm",
      logLevel: "silent",
      external: ["playwright-core"],
    });
  }, 60_000);
  afterAll(() => rmSyncQuiet(dir));

  const node = (...argv: string[]) =>
    spawnSync(process.execPath, [bundle, ...argv], { cwd: repo.root, encoding: "utf8" });

  it("runs as plain Node with no DOM and matches the in-process output and exit codes", async () => {
    for (const argv of [
      ["review", "--base", "base", "--format", "markdown"],
      ["review", "--base", "base", "--format", "json"],
      ["check"],
      ["check", "docs/sequence.puml"],
      ["review", "--base=--output=x"],
    ]) {
      const direct = await cli(repo.root, ...argv);
      const child = node(...argv);
      expect(child.status).toBe(direct.code);
      expect(child.stdout).toBe(direct.stdout);
      expect(child.stderr).toBe(direct.stderr);
    }
  });

  it("is deterministic across processes", () => {
    const first = node("review", "--base", "base", "--format", "json");
    const second = node("review", "--base", "base", "--format", "json");
    expect(second.stdout).toBe(first.stdout);
  });
});

describe("no network, no shell", () => {
  const sourceDir = fileURLToPath(new URL(".", import.meta.url));
  const sources = readdirSync(sourceDir)
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts") && name !== "fixture-repo.ts")
    .map((name) => [name, readFileSync(join(sourceDir, name), "utf8")] as const);

  it("imports no network module and calls fetch nowhere", () => {
    for (const [name, text] of sources) {
      expect(text, name).not.toMatch(/node:(?:https?|http2|net|tls|dgram|dns)\b|\bfetch\(|XMLHttpRequest|WebSocket/);
    }
  });

  it("starts Git only with execFile and an argument array", () => {
    for (const [name, text] of sources) {
      expect(text, name).not.toMatch(/\bexecSync\(|\bexec\(|\bspawnSync\(|shell:\s*true/);
    }
    expect(sources.some(([, text]) => text.includes("execFile("))).toBe(true);
  });
});

function rmSyncQuiet(path: string): void {
  rmSync(path, { recursive: true, force: true });
}
