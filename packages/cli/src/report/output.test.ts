import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { UsageError } from "../args";
import { harnessFile } from "../render/browser";
import { resolveOutputPath } from "./output";

let base: string;
let repo: string;
let outside: string;

beforeAll(() => {
  base = mkdtempSync(join(realpathSync(tmpdir()), "pu-out-"));
  repo = join(base, "repo");
  outside = join(base, "elsewhere");
  mkdirSync(join(repo, "docs"), { recursive: true });
  mkdirSync(join(repo, ".git"), { recursive: true });
  mkdirSync(outside);
});
afterAll(() => rmSync(base, { recursive: true, force: true }));

const refused = (promise: Promise<unknown>, message: RegExp) =>
  promise.then(
    () => {
      throw new Error("expected a refusal");
    },
    (error: unknown) => {
      expect(error).toBeInstanceOf(UsageError);
      expect((error as Error).message).toMatch(message);
    },
  );

describe("report --out", () => {
  it("accepts a new .html file in the repository, relative or absolute", async () => {
    expect(await resolveOutputPath(repo, repo, "report.html", false)).toBe(join(repo, "report.html"));
    expect(await resolveOutputPath(repo, repo, "docs/r.htm", false)).toBe(join(repo, "docs", "r.htm"));
    expect(await resolveOutputPath(repo, repo, join(repo, "docs", "r.html"), false)).toBe(join(repo, "docs", "r.html"));
  });

  it("replaces an existing regular file", async () => {
    writeFileSync(join(repo, "old.html"), "x");
    expect(await resolveOutputPath(repo, repo, "old.html", false)).toBe(join(repo, "old.html"));
  });

  it("refuses names that are not html", async () => {
    await refused(resolveOutputPath(repo, repo, "report.txt", false), /must end in \.html/);
    await refused(resolveOutputPath(repo, repo, "package.json", false), /must end in \.html/);
    await refused(resolveOutputPath(repo, repo, "", false), /needs a file name/);
    await refused(resolveOutputPath(repo, repo, "a\0.html", false), /needs a file name/);
  });

  it("refuses a directory that does not exist, and creates nothing", async () => {
    await refused(resolveOutputPath(repo, repo, "nope/report.html", false), /does not exist/);
  });

  it("refuses paths outside the repository and the current directory", async () => {
    await refused(resolveOutputPath(repo, repo, "../elsewhere/report.html", false), /outside the repository/);
    await refused(resolveOutputPath(repo, repo, join(outside, "report.html"), false), /outside the repository/);
  });

  it("allows them only with the explicit flag", async () => {
    expect(await resolveOutputPath(repo, repo, join(outside, "report.html"), true)).toBe(join(outside, "report.html"));
  });

  it("refuses .git and anything that is not a regular file", async () => {
    await refused(resolveOutputPath(repo, repo, ".git/report.html", false), /\.git/);
    mkdirSync(join(repo, "dir.html"));
    await refused(resolveOutputPath(repo, repo, "dir.html", false), /not a regular file/);
  });

  it("refuses a symbolic link, and a directory reached through one", async () => {
    writeFileSync(join(outside, "target.html"), "x");
    try {
      symlinkSync(join(outside, "target.html"), join(repo, "link.html"));
      symlinkSync(outside, join(repo, "linkdir"), "dir");
    } catch {
      return; // Creating links needs privileges on some systems.
    }
    await refused(resolveOutputPath(repo, repo, "link.html", false), /not a regular file/);
    await refused(resolveOutputPath(repo, repo, "linkdir/report.html", false), /outside the repository/);
  });
});

describe("harness file server", () => {
  const directory = join(tmpdir(), "harness");
  it("serves plain relative files below the directory only", () => {
    expect(harnessFile(directory, "/")).toBe(join(directory, "headless.html"));
    expect(harnessFile(directory, "/assets/a-1.js")).toBe(join(directory, "assets", "a-1.js"));
  });
  it.each([
    "/../secret",
    "/assets/../../secret",
    "/%2e%2e/secret",
    "/assets/%2e%2e/%2e%2e/secret",
    "/a\\b",
    "/C:/Windows/win.ini",
    "//assets/a.js",
    "/a%00.js",
    "/assets//a.js",
    "/%zz",
  ])("refuses %s", (path) => {
    expect(harnessFile(directory, path)).toBeUndefined();
  });
});
