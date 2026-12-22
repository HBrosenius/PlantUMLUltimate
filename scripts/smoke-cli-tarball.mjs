/**
 * Packs the plantuml-studio CLI, installs the tarball into a throwaway project outside the repository and runs
 * the installed binaries. Proves the published file set works on its own (no workspace package leaked) and that
 * both bin names resolve. Needs the CLI built first (`npm run build`); run in CI after the build.
 * Plan: docs/k6-cli-mcp-plan.md section 7. Offline-friendly: the package has no runtime dependencies.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const cliDir = join(dirname(fileURLToPath(import.meta.url)), "..", "packages", "cli");
const win = process.platform === "win32";

/** `out` is both streams, for messages; parse `stdout` only, since Node prints warnings on stderr (`fs.glob` on early 22.x). */
function run(command, args, cwd, input) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", shell: win, input });
  const stdout = result.stdout ?? "";
  return { status: result.status, stdout, out: `${stdout}${result.stderr ?? ""}` };
}

/** Throws when `condition` is false, with the command output so a CI failure is readable. */
function expect(condition, what, result) {
  if (!condition) throw new Error(`${what}\n--- exit ${result.status}\n${result.out}`);
}

// tmpdir goes through /private on macOS; realpath it so paths compare equal (learning 2026-12-19).
const base = mkdtempSync(join(realpathSync(tmpdir()), "plantuml-studio-smoke-"));
const started = Date.now();
const step = (name) => console.log(`[smoke] ${name} (${((Date.now() - started) / 1000).toFixed(1)}s)`);

try {
  const packDir = join(base, "pack");
  const project = join(base, "project");
  mkdirSync(packDir);
  mkdirSync(project);

  step("npm pack");
  const pack = run("npm", ["pack", "--pack-destination", packDir, "--json"], cliDir);
  expect(pack.status === 0, "npm pack failed", pack);
  const tarball = join(packDir, JSON.parse(pack.out.slice(pack.out.indexOf("[")))[0].filename);

  step("npm install <tarball>");
  writeFileSync(join(project, "package.json"), '{"name":"smoke-project","private":true,"version":"0.0.0"}\n');
  // No `git init`: `check` with named files, globs and stdin works outside a Git repository (K6 PR 4).
  const install = run(
    "npm",
    ["install", tarball, "--no-audit", "--no-fund", "--no-update-notifier", "--offline"],
    project,
  );
  expect(install.status === 0, "npm install of the tarball failed (a dependency may not be published)", install);

  writeFileSync(join(project, "good.puml"), "@startuml\nAlice -> Bob: hello\n@enduml\n");
  const bad = join(project, "bad.puml");

  step("plantuml-studio --help");
  const help = run("npx", ["--no-install", "plantuml-studio", "--help"], project);
  expect(
    help.status === 0 && help.out.includes("Usage:") && help.out.includes("plantuml-studio check"),
    "--help should exit 0 and print usage",
    help,
  );

  step("plantuml-studio check (valid file)");
  const good = run("npx", ["--no-install", "plantuml-studio", "check", "good.puml"], project);
  expect(good.status === 0, "check of a valid diagram should exit 0", good);

  step("plantuml-studio check (invalid file)");
  writeFileSync(bad, "@startuml\nAlice -> Bob: hello\n");
  const broken = run("npx", ["--no-install", "plantuml-studio", "check", "*.puml", "--format", "json"], project);
  expect(broken.status === 1, "check of an unclosed @startuml (by glob) should exit 1", broken);
  expect(
    broken.out.includes("bad.puml") && broken.out.includes("missing-end"),
    "check should report missing-end for bad.puml",
    broken,
  );

  step("plantuml-studio check - (stdin)");
  const piped = run(
    "npx",
    ["--no-install", "plantuml-studio", "check", "-", "--format", "json"],
    project,
    "@startuml\nAlice -> Bob: hi\n",
  );
  expect(
    piped.status === 1 && piped.out.includes("<stdin>") && piped.out.includes("missing-end"),
    "check - should report the stdin diagram as <stdin>",
    piped,
  );

  step("plantuml-studio check --format sarif");
  const sarif = run("npx", ["--no-install", "plantuml-studio", "check", "*.puml", "--format", "sarif"], project);
  expect(sarif.status === 1, "check --format sarif of an unclosed @startuml should exit 1", sarif);
  const log = JSON.parse(sarif.stdout);
  expect(
    log.version === "2.1.0" &&
      log.runs?.[0]?.tool?.driver?.name === "plantuml-studio" &&
      /^\d+\.\d+\.\d+/.test(log.runs[0].tool.driver.version) &&
      log.runs[0].results?.[0]?.ruleId === "missing-end" &&
      log.runs[0].results[0].locations?.[0]?.physicalLocation?.artifactLocation?.uri === "bad.puml",
    "check --format sarif should print a SARIF 2.1.0 log with the missing-end result for bad.puml",
    sarif,
  );

  step("plantuml-studio review --base-file --head-file (two files, no Git)");
  writeFileSync(join(project, "after.puml"), "@startuml\nAlice -> Bob: hello\nBob -> Alice: hi\n@enduml\n");
  const twoFiles = run(
    "npx",
    [
      "--no-install",
      "plantuml-studio",
      "review",
      "--base-file",
      "good.puml",
      "--head-file",
      "after.puml",
      "--format",
      "json",
    ],
    project,
  );
  expect(
    twoFiles.status === 0 && twoFiles.out.includes('"command": "review"') && twoFiles.out.includes('"after.puml"'),
    "review of two files should exit 0 and report after.puml",
    twoFiles,
  );

  step("plantuml-studio report (not in the package: exit 2 with the build command)");
  const report = run(
    "npx",
    ["--no-install", "plantuml-studio", "report", "--base", "main", "--out", "r.html"],
    project,
  );
  expect(
    report.status === 2 && report.out.includes("npm run build -w plantuml-studio"),
    "report from the installed package should exit 2 and name the repository build command",
    report,
  );

  step("plantuml-studio mcp (initialize, tools/list, tools/call over stdio)");
  const rpc = (id, method, params) => JSON.stringify({ jsonrpc: "2.0", id, method, params });
  const mcp = run(
    "npx",
    ["--no-install", "plantuml-studio", "mcp"],
    project,
    [
      rpc(1, "initialize", {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "smoke", version: "0" },
      }),
      rpc(2, "tools/list"),
      rpc(3, "tools/call", { name: "check", arguments: { source: "@startuml\nAlice -> Bob\n" } }),
      rpc(4, "tools/call", { name: "list_kinds", arguments: {} }),
    ].join("\n") + "\n",
  );
  expect(mcp.status === 0, "mcp should exit 0 when stdin closes", mcp);
  const replies = mcp.stdout
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line));
  expect(
    replies.length === 4 && replies.every((reply) => reply.jsonrpc === "2.0"),
    "mcp should print only JSON-RPC messages",
    mcp,
  );
  const byId = (id) => replies.find((reply) => reply.id === id);
  expect(byId(1)?.result?.serverInfo?.name === "plantuml-studio", "mcp initialize should name the server", mcp);
  expect(
    byId(2)
      ?.result?.tools?.map((tool) => tool.name)
      .join() === "check,review,list_kinds",
    "mcp tools/list should list check, review and list_kinds",
    mcp,
  );
  expect(
    byId(3)?.result?.structuredContent?.findings?.[0]?.code === "missing-end",
    "mcp check should report missing-end",
    mcp,
  );

  expect(
    byId(4)?.result?.structuredContent?.kinds?.some((kind) => kind.id === "sequence"),
    "mcp list_kinds should list the sequence kind",
    mcp,
  );

  step("plantuml-ultimate --help (alias)");
  const alias = run("npx", ["--no-install", "plantuml-ultimate", "--help"], project);
  expect(
    alias.status === 0 && alias.out.includes("Usage:"),
    "the plantuml-ultimate alias should print usage and exit 0",
    alias,
  );

  step("ok");
} finally {
  rmSync(base, { recursive: true, force: true });
}
