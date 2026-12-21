import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createFixtureRepo, type FixtureRepo } from "./fixture-repo";
import type { CheckResult, Finding } from "./model";
import { run } from "./run";
import { formatSarif } from "./sarif";

vi.setConfig({ testTimeout: 30_000 });

const BAD = "@startuml\nAlice -> Bob: hello\n";

interface Outcome {
  code: number;
  stdout: string;
  stderr: string;
}

async function cli(cwd: string, stdin: string | undefined, ...argv: string[]): Promise<Outcome> {
  let stdout = "";
  let stderr = "";
  const code = await run(argv, {
    cwd,
    version: "1.2.3",
    stdout: (text) => (stdout += text),
    stderr: (text) => (stderr += text),
    readStdin: async () => (stdin === undefined ? "tty" : new TextEncoder().encode(stdin)),
  });
  return { code, stdout, stderr };
}

type Json = Record<string, any>;

/**
 * A structural check of the SARIF 2.1.0 fields GitHub code scanning requires. The full JSON schema is not vendored:
 * fetching it needs the network (the tests must not), and vendoring the whole 3,000-line schema for one output is
 * more than this needs. This covers every field the output uses, with the schema's constraints for them.
 */
function expectValidSarif(text: string): Json {
  const log = JSON.parse(text) as Json;
  expect(log.$schema).toBe("https://json.schemastore.org/sarif-2.1.0.json");
  expect(log.version).toBe("2.1.0");
  expect(log.runs).toHaveLength(1);
  const run = log.runs[0];
  expect(run.tool.driver.name).toBe("plantuml-studio");
  expect(typeof run.tool.driver.version).toBe("string");
  expect(run.tool.driver.informationUri).toMatch(/^https:\/\//);
  const rules = run.tool.driver.rules as Json[];
  expect(new Set(rules.map((rule) => rule.id)).size).toBe(rules.length);
  for (const rule of rules) {
    expect(rule.id).toMatch(/\S/);
    expect(rule.shortDescription.text).toMatch(/\S/);
  }
  expect(Array.isArray(run.results)).toBe(true);
  for (const result of run.results as Json[]) {
    expect(["error", "warning", "note"]).toContain(result.level);
    expect(result.message.text).toMatch(/\S/);
    expect(rules[result.ruleIndex]?.id).toBe(result.ruleId);
    for (const value of Object.values(result.partialFingerprints)) expect(value).toMatch(/^[0-9a-f]{32}$/);
    for (const location of (result.locations ?? []) as Json[]) {
      const physical = location.physicalLocation;
      expect(physical.artifactLocation.uri).toMatch(/^[^\\\s]+$/);
      expect(physical.artifactLocation.uri.startsWith("/")).toBe(false);
      if (physical.region !== undefined) {
        expect(Number.isInteger(physical.region.startLine) && physical.region.startLine >= 1).toBe(true);
        expect(Number.isInteger(physical.region.startColumn) && physical.region.startColumn >= 1).toBe(true);
      }
    }
  }
  return log;
}

const finding = (over: Partial<Finding>): Finding => ({
  file: "a.puml",
  severity: "error",
  code: "x",
  message: "m",
  ...over,
});

function resultOf(findings: Finding[]): CheckResult {
  return {
    version: 1,
    command: "check",
    strict: false,
    ok: true,
    files: [],
    findings,
    ignoredBy: [],
    summary: { files: 0, ignored: 0, errors: 0, warnings: 0, notes: 0 },
  };
}

describe("formatSarif", () => {
  it("is a valid log with empty results for a clean check", () => {
    const log = expectValidSarif(formatSarif(resultOf([]), "0.2.0"));
    expect(log.runs[0].results).toEqual([]);
    expect(log.runs[0].tool.driver).toMatchObject({ name: "plantuml-studio", version: "0.2.0", rules: [] });
  });

  it("maps severity to level and keeps one rule per code, sorted", () => {
    const log = expectValidSarif(
      formatSarif(
        resultOf([
          finding({ code: "b-code", severity: "warning", line: 3, column: 5, message: "w" }),
          finding({ code: "a-code", severity: "error", line: 1, column: 1, message: "e" }),
          finding({ code: "a-code", severity: "note", line: 2, column: 2, message: "n" }),
        ]),
        "1.0.0",
      ),
    );
    expect(log.runs[0].tool.driver.rules.map((rule: Json) => [rule.id, rule.shortDescription.text])).toEqual([
      ["a-code", "A code"],
      ["b-code", "B code"],
    ]);
    expect(log.runs[0].results.map((r: Json) => [r.ruleId, r.ruleIndex, r.level])).toEqual([
      ["b-code", 1, "warning"],
      ["a-code", 0, "error"],
      ["a-code", 0, "note"],
    ]);
    expect(log.runs[0].results[0].locations[0].physicalLocation).toEqual({
      artifactLocation: { uri: "a.puml" },
      region: { startLine: 3, startColumn: 5 },
    });
  });

  it("normalises Windows paths and encodes the rest", () => {
    const log = expectValidSarif(
      formatSarif(
        resultOf([
          finding({ file: "docs\\sub dir\\my#file.puml", line: 2 }),
          finding({ file: ".\\x.puml", message: "no line" }),
        ]),
        "1.0.0",
      ),
    );
    const [first, second] = log.runs[0].results;
    expect(first.locations[0].physicalLocation.artifactLocation.uri).toBe("docs/sub%20dir/my%23file.puml");
    expect(first.locations[0].physicalLocation.region).toEqual({ startLine: 2, startColumn: 1 });
    expect(second.locations[0].physicalLocation).toEqual({ artifactLocation: { uri: "x.puml" } });
  });

  it("omits the location for the default standard input name", () => {
    const log = expectValidSarif(formatSarif(resultOf([finding({ file: "<stdin>", line: 1, column: 1 })]), "1.0.0"));
    expect(log.runs[0].results[0].locations).toBeUndefined();
  });

  it("gives fingerprints that ignore the line and tell repeated findings apart", () => {
    const at = (line: number) =>
      expectValidSarif(
        formatSarif(resultOf([finding({ line }), finding({ line: line + 5 })]), "1.0.0"),
      ).runs[0].results.map((r: Json) => r.partialFingerprints["plantumlStudioFinding/v1"]);
    const [one, two] = at(1);
    expect(one).not.toBe(two);
    expect(at(40)).toEqual([one, two]);
  });

  it("strips control characters from the message", () => {
    const log = expectValidSarif(
      formatSarif(resultOf([finding({ message: "bad \u001b[31mred\u001b[0m\nline" })]), "1"),
    );
    expect(log.runs[0].results[0].message.text).not.toContain("\u001b");
    expect(log.runs[0].results[0].message.text).not.toContain("\n");
  });
});

describe("check --format sarif", () => {
  let repo: FixtureRepo;
  beforeAll(() => {
    repo = createFixtureRepo();
  });
  afterAll(() => repo.dispose());

  it("matches the JSON findings and exit status, across files, with repository-relative uris", async () => {
    const sarif = await cli(repo.root, undefined, "check", "--format", "sarif");
    const asJson = await cli(repo.root, undefined, "check", "--format", "json");
    expect(sarif.code).toBe(asJson.code);
    expect(sarif.code).toBe(1);
    const log = expectValidSarif(sarif.stdout);
    expect(log.runs[0].tool.driver.version).toBe("1.2.3");
    const findings = (JSON.parse(asJson.stdout) as CheckResult).findings;
    expect(log.runs[0].results).toHaveLength(findings.length);
    expect(
      log.runs[0].results.map((r: Json) => [
        r.ruleId,
        r.level,
        r.locations[0].physicalLocation.artifactLocation.uri,
        r.locations[0].physicalLocation.region?.startLine,
      ]),
    ).toEqual([
      ["unterminated-class", "error", "docs/bad-class.puml", 2],
      ["remote-include", "warning", "docs/remote.puml", 2],
      ["project-document-missing", "error", "project.pumlproject", undefined],
    ]);
    expect((await cli(repo.root, undefined, "check", "--format", "sarif")).stdout).toBe(sarif.stdout);
  });

  it("is a valid empty log and exit 0 for a clean file; --strict still fails on warnings", async () => {
    const clean = await cli(repo.root, undefined, "check", "docs/sequence.puml", "--format", "sarif");
    expect(clean.code).toBe(0);
    expect(expectValidSarif(clean.stdout).runs[0].results).toEqual([]);
    const strict = await cli(repo.root, undefined, "check", "docs/remote.puml", "--format", "sarif", "--strict");
    expect(strict.code).toBe(1);
    expect(expectValidSarif(strict.stdout).runs[0].results[0].level).toBe("warning");
  });

  it("reports standard input without a location, or under --stdin-name with forward slashes", async () => {
    const plain = await cli(repo.root, BAD, "check", "-", "--format", "sarif");
    expect(plain.code).toBe(1);
    expect(expectValidSarif(plain.stdout).runs[0].results[0]).toMatchObject({ ruleId: "missing-end", level: "error" });
    expect(expectValidSarif(plain.stdout).runs[0].results[0].locations).toBeUndefined();
    const named = await cli(repo.root, BAD, "check", "-", "--stdin-name", "scratch\\new one.puml", "--format", "sarif");
    expect(expectValidSarif(named.stdout).runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri).toBe(
      "scratch/new%20one.puml",
    );
  });

  it("works outside a Git repository, relative to the current directory", async () => {
    const dir = mkdtempSync(join(realpathSync(tmpdir()), "plantuml-studio-sarif-"));
    try {
      writeFileSync(join(dir, "scratch.puml"), BAD);
      const outcome = await cli(dir, undefined, "check", "scratch.puml", "--format", "sarif");
      expect(outcome.code).toBe(1);
      expect(
        expectValidSarif(outcome.stdout).runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri,
      ).toBe("scratch.puml");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("is accepted by check only", async () => {
    const outcome = await cli(repo.root, undefined, "review", "--base", "base", "--format", "sarif");
    expect(outcome.code).toBe(2);
    expect(outcome.stdout).toBe("");
    expect(outcome.stderr).toContain("--format must be one of text, json, markdown");
  });
});
