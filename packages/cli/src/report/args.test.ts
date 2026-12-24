import { describe, expect, it } from "vitest";
import { parseArgs, UsageError } from "../args";

describe("report arguments", () => {
  it("takes the same refs as review, plus --out", () => {
    expect(parseArgs(["report", "--base", "main", "--head", "feature", "--out", "report.html"])).toEqual({
      command: "report",
      base: "main",
      head: "feature",
      out: "report.html",
      ignore: true,
      allowOutside: false,
      timeoutMs: 30_000,
      boardDetails: false,
    });
    expect(
      parseArgs(["report", "--base=main", "--out=r.html", "--no-ignore", "--render-timeout=5", "--allow-outside-repo"]),
    ).toMatchObject({ ignore: false, allowOutside: true, timeoutMs: 5000 });
  });

  it("reads --board-details for report only, and only as a switch", () => {
    const base = ["report", "--base", "main", "--out", "r.html"];
    expect(parseArgs(base)).toMatchObject({ boardDetails: false });
    expect(parseArgs([...base, "--board-details"])).toMatchObject({ boardDetails: true });
    expect(() => parseArgs([...base, "--board-details=yes"])).toThrow(UsageError);
    expect(() => parseArgs(["check", "a.puml", "--board-details"])).toThrow(UsageError);
    expect(() => parseArgs(["review", "--base", "main", "--board-details"])).toThrow(UsageError);
    expect(() => parseArgs(["--board-details", ...base])).toThrow(UsageError);
  });

  it("reads the open-link options, all or none", () => {
    const base = ["report", "--base", "main", "--out", "r.html"];
    expect(parseArgs(base)).not.toHaveProperty("openInApp");
    expect(
      parseArgs([
        ...base,
        "--open-in-app=https://app.example.com/",
        "--open-repo=g/sub/p",
        "--open-ref=feat",
        "--open-provider=gitlab",
        "--open-host=https://gitlab.example.com",
      ]),
    ).toMatchObject({
      openInApp: {
        appUrl: "https://app.example.com/",
        provider: "gitlab",
        repo: "g/sub/p",
        ref: "feat",
        host: "https://gitlab.example.com",
      },
    });
    expect(() => parseArgs([...base, "--open-in-app", "https://app.example.com/"])).toThrow(UsageError);
    expect(() =>
      parseArgs([...base, "--open-in-app", "javascript:alert(1)", "--open-repo", "a/b", "--open-ref", "m"]),
    ).toThrow(UsageError);
    expect(() =>
      parseArgs([...base, "--open-in-app", "https://x.example/", "--open-repo", "a/b", "--open-ref", "a..b"]),
    ).toThrow(UsageError);
  });

  it.each([
    ["no --base", ["report", "--out", "r.html"]],
    ["no --out", ["report", "--base", "main"]],
    ["a ref that starts with a dash", ["report", "--base", "-x", "--out", "r.html"]],
    ["a ref range", ["report", "--base", "a..b", "--out", "r.html"]],
    ["a file argument", ["report", "--base", "main", "--out", "r.html", "x.puml"]],
    ["--format (not for report)", ["report", "--base", "main", "--out", "r.html", "--format", "json"]],
    ["the jar renderer, not built yet", ["report", "--base", "main", "--out", "r.html", "--renderer", "jar"]],
    ["an unknown renderer", ["report", "--base", "main", "--out", "r.html", "--renderer", "x"]],
    ["a zero timeout", ["report", "--base", "main", "--out", "r.html", "--render-timeout", "0"]],
    ["a fractional timeout", ["report", "--base", "main", "--out", "r.html", "--render-timeout", "1.5"]],
    ["a huge timeout", ["report", "--base", "main", "--out", "r.html", "--render-timeout", "9999"]],
  ])("rejects %s", (_name, argv) => {
    expect(() => parseArgs(argv)).toThrow(UsageError);
  });
});
