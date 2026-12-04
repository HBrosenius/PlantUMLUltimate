import { describe, expect, it } from "vitest";
import {
  buildOpenLink,
  checkAppUrl,
  parseOpenLinkFragment,
  validateOpenLinkTarget,
  withoutOpenLink,
} from "./open-link";

const good = { provider: "github", repo: "octo/diagrams", ref: "feature/x", path: "docs/flow.puml" };
const APP = "https://app.example.com/";
const fragmentOf = (link: string) => link.slice(link.indexOf("#"));

describe("building an open link", () => {
  it("carries only provider, repo, ref and path in the fragment", () => {
    const link = buildOpenLink(APP, good)!;
    expect(link.startsWith("https://app.example.com/#open=github&repo=octo%2Fdiagrams&ref=feature%2Fx&path=")).toBe(
      true,
    );
    expect(link).not.toContain("?");
    expect(
      fragmentOf(link)
        .split("&")
        .map((part) => part.split("=")[0]),
    ).toEqual(["#open", "repo", "ref", "path"]);
    expect(parseOpenLinkFragment(fragmentOf(link))).toEqual({ ok: true, target: good });
  });

  it("round-trips awkward but valid names", () => {
    const fields = { ...good, ref: "fix/a&b=c#1+2", path: "my docs/ü é & x.puml" };
    const parsed = parseOpenLinkFragment(fragmentOf(buildOpenLink(APP, fields)!));
    expect(parsed).toEqual({ ok: true, target: fields });
  });

  it("round-trips a GitLab project with subgroups and a self-managed host", () => {
    const fields = {
      provider: "gitlab",
      repo: "g/sub/p",
      ref: "main",
      path: "a.puml",
      host: "https://gitlab.example.com",
    };
    const link = buildOpenLink(APP, fields)!;
    expect(parseOpenLinkFragment(fragmentOf(link))).toEqual({ ok: true, target: fields });
  });

  it("makes no link from a bad field or a bad app address", () => {
    expect(buildOpenLink(APP, { ...good, path: "../x.puml" })).toBeUndefined();
    expect(buildOpenLink("http://example.com/", good)).toBeUndefined();
    expect(buildOpenLink("https://user:pw@example.com/", good)).toBeUndefined();
    expect(buildOpenLink("https://example.com/a(b)", good)).toBeUndefined();
    expect(buildOpenLink("not a url", good)).toBeUndefined();
  });

  it("allows http only on localhost, and drops an existing fragment", () => {
    expect(checkAppUrl("http://localhost:5173/#old")).toEqual({ ok: true, url: "http://localhost:5173/" });
    expect(checkAppUrl("http://127.0.0.1:5173/").ok).toBe(true);
    expect(checkAppUrl("http://localhost.evil.com/").ok).toBe(false);
  });

  it("never puts a token-like field into a link (only the known keys exist)", () => {
    const link = buildOpenLink(APP, { ...good, token: "secret" } as never)!;
    expect(link).not.toContain("secret");
    expect(link).not.toContain("token");
  });
});

describe("reading an open link", () => {
  it("ignores fragments that are not open links", () => {
    expect(parseOpenLinkFragment("")).toBeUndefined();
    expect(parseOpenLinkFragment("#collaboration=abc&server=wss%3A%2F%2Fx")).toBeUndefined();
  });

  it("refuses an unknown provider", () => {
    expect(parseOpenLinkFragment("#open=bitbucket&repo=a/b&ref=main&path=x.puml")).toMatchObject({ ok: false });
  });

  it.each([
    ["a missing repo", "#open=github&ref=main&path=x.puml"],
    ["a missing ref", "#open=github&repo=a/b&path=x.puml"],
    ["a missing path", "#open=github&repo=a/b&ref=main"],
    ["a repeated key", "#open=github&repo=a/b&repo=c/d&ref=main&path=x.puml"],
    ["a GitHub repo with three parts", "#open=github&repo=a/b/c&ref=main&path=x.puml"],
    ["a GitHub repo with one part", "#open=github&repo=a&ref=main&path=x.puml"],
    ["a repo with a bad character", "#open=github&repo=a/b%20c&ref=main&path=x.puml"],
    ["a dot-dot repo", "#open=github&repo=a/..&ref=main&path=x.puml"],
    ["a ref starting with a dash", "#open=github&repo=a/b&ref=-x&path=x.puml"],
    ["a ref with dot-dot", "#open=github&repo=a/b&ref=a..b&path=x.puml"],
    ["a ref with a space", "#open=github&repo=a/b&ref=a%20b&path=x.puml"],
    ["a ref with a control character", "#open=github&repo=a/b&ref=a%00b&path=x.puml"],
    ["a ref that is too long", `#open=github&repo=a/b&ref=${"a".repeat(300)}&path=x.puml`],
    ["an absolute path", "#open=github&repo=a/b&ref=main&path=%2Fetc%2Fx.puml"],
    ["a path that climbs out", "#open=github&repo=a/b&ref=main&path=a%2F..%2F..%2Fx.puml"],
    ["a path with a backslash", "#open=github&repo=a/b&ref=main&path=a%5Cb.puml"],
    ["a path that is not PlantUML", "#open=github&repo=a/b&ref=main&path=README.md"],
    ["a host on a GitHub link", "#open=github&repo=a/b&ref=main&path=x.puml&host=https%3A%2F%2Fgitlab.com"],
    ["an http GitLab host", "#open=gitlab&repo=a/b&ref=main&path=x.puml&host=http%3A%2F%2Fgitlab.com"],
    [
      "a GitLab host with credentials",
      "#open=gitlab&repo=a/b&ref=main&path=x.puml&host=https%3A%2F%2Fu%3Ap%40gitlab.com",
    ],
    ["a GitLab host with a path", "#open=gitlab&repo=a/b&ref=main&path=x.puml&host=https%3A%2F%2Fgitlab.com%2Fx"],
  ])("refuses %s with a message", (_name, fragment) => {
    const result = parseOpenLinkFragment(fragment);
    expect(result).toBeDefined();
    expect(result).toMatchObject({ ok: false });
    expect((result as { message: string }).message.length).toBeGreaterThan(10);
  });

  it("accepts a commit ID or a tag as the ref", () => {
    const sha = "a".repeat(40);
    expect(parseOpenLinkFragment(`#open=github&repo=a/b&ref=${sha}&path=x.puml`)).toMatchObject({ ok: true });
    expect(parseOpenLinkFragment("#open=github&repo=a/b&ref=v1.2.3&path=x.PUML")).toMatchObject({ ok: true });
  });

  it("validates the fields directly", () => {
    expect(validateOpenLinkTarget(good)).toMatchObject({ ok: true });
    expect(validateOpenLinkTarget({ ...good, provider: "" })).toMatchObject({ ok: false });
  });

  it("removes the link from the address and keeps the rest of the fragment", () => {
    expect(withoutOpenLink("https://a.example/#open=github&repo=a%2Fb&ref=m&path=x.puml&collaboration=r")).toBe(
      "https://a.example/#collaboration=r",
    );
  });
});
