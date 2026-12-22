import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createFixtureRepo, type FixtureRepo } from "./fixture-repo";
import { REPORT_NEEDS_BUILD_MESSAGE, run } from "./run";

vi.setConfig({ testTimeout: 30_000 });

let repo: FixtureRepo;
beforeAll(() => {
  repo = createFixtureRepo();
});
afterAll(() => repo.dispose());

async function report(cwd: string, harnessDirectory: () => string | undefined) {
  let stdout = "";
  let stderr = "";
  const code = await run(["report", "--base", "base", "--out", "r.html"], {
    cwd,
    stdout: (text) => (stdout += text),
    stderr: (text) => (stderr += text),
    harnessDirectory,
  });
  return { code, stdout, stderr };
}

describe("report from the installed package (no dist/render)", () => {
  it("exits 2 with the build command, and writes nothing", async () => {
    const result = await report(repo.root, () => undefined);
    expect(result.code).toBe(2);
    expect(result.stdout).toBe("");
    expect(result.stderr).toBe(REPORT_NEEDS_BUILD_MESSAGE);
    expect(result.stderr).toContain("npm run build -w plantuml-studio");
    expect(existsSync(join(repo.root, "r.html"))).toBe(false);
  });

  // The repository-build path (harness present) is covered by report/run.test.ts, which runs `runReport` with a renderer,
  // and by CI's diagram-review workflow, which runs `report` after the build.
});
