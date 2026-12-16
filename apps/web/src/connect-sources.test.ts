import { afterEach, describe, expect, it, vi } from "vitest";
import {
  blockedHostMessage,
  buildConnectSources,
  connectBlockedMessage,
  connectSrcDirective,
  DEFAULT_CONNECT_SOURCES,
  isConnectAllowed,
  parseConnectSource,
  parseExtraConnectSources,
} from "./connect-sources";

describe("parseExtraConnectSources", () => {
  it("accepts https and wss hosts with an optional port or wildcard, and allows both schemes for each", () => {
    expect(parseExtraConnectSources("https://gitlab.example.com wss://collab.example.com:8443")).toEqual([
      "https://gitlab.example.com",
      "wss://gitlab.example.com",
      "https://collab.example.com:8443",
      "wss://collab.example.com:8443",
    ]);
    expect(parseExtraConnectSources("  https://*.example.com\n https://localhost:3000 ")).toEqual([
      "https://*.example.com",
      "wss://*.example.com",
      "https://localhost:3000",
      "wss://localhost:3000",
    ]);
    expect(parseExtraConnectSources(undefined)).toEqual([]);
    expect(parseExtraConnectSources("")).toEqual([]);
  });

  it.each([
    "https:",
    "*",
    "'self'",
    "'unsafe-inline'",
    "http://gitlab.example.com",
    "ws://gitlab.example.com",
    "data:",
    "gitlab.example.com",
    "https://gitlab.example.com/path",
    "https://gitlab.example.com;script-src",
    "https://a.example.com;",
    "https://user@gitlab.example.com",
    "https://*.com",
    "https://*",
    "https://*.*.example.com",
    "https://gitlab.example.com:*",
    "https://gitlab.example.com:99999",
    "https://gitlab.example.com:0",
    "https://-bad.example.com",
    "https://exa_mple.com",
    "https://",
  ])("rejects %s with a build error that names it", (entry) => {
    expect(() => parseExtraConnectSources(`https://ok.example.com ${entry}`)).toThrow(
      /PLANTUML_ULTIMATE_EXTRA_CONNECT_SRC/,
    );
  });

  it("cannot smuggle another directive through one entry", () => {
    expect(() => parseExtraConnectSources("https://a.example.com;script-src")).toThrow();
    expect(() => parseExtraConnectSources("https://a.example.com,https://b.example.com")).toThrow();
  });
});

describe("parseConnectSource", () => {
  it("normalises case and reports the parts", () => {
    expect(parseConnectSource("HTTPS://GitLab.Example.com:8443")).toEqual({
      scheme: "https",
      host: "gitlab.example.com",
      wildcard: false,
      port: "8443",
    });
    expect(parseConnectSource("wss://*.example.com")).toEqual({ scheme: "wss", host: "example.com", wildcard: true });
  });
});

describe("buildConnectSources", () => {
  it("starts from the known hosts and adds deployer endpoints and extras once", () => {
    const list = buildConnectSources({
      extra: "https://gitlab.example.com https://gitlab.example.com",
      endpoints: ["https://collab.example.workers.dev/path", undefined, "https://collaboration.plantuml.brosenius.se"],
    });
    expect(list).toEqual(expect.arrayContaining(DEFAULT_CONNECT_SOURCES as string[]));
    expect(list).toContain("wss://collab.example.workers.dev");
    expect(list.filter((item) => item === "https://gitlab.example.com")).toHaveLength(1);
    expect(new Set(list).size).toBe(list.length);
  });

  it("fails the build on a bad endpoint or extra source", () => {
    expect(() => buildConnectSources({ endpoints: ["http://collab.example.com"] })).toThrow(/https/);
    expect(() => buildConnectSources({ endpoints: ["not a url"] })).toThrow();
    expect(() => buildConnectSources({ extra: "https:" })).toThrow();
  });

  it("covers every host the app connects to by default", () => {
    for (const host of ["api.anthropic.com", "api.openai.com", "api.x.ai", "api.github.com", "gitlab.com"])
      expect(DEFAULT_CONNECT_SOURCES).toContain(`https://${host}`);
    expect(DEFAULT_CONNECT_SOURCES).toContain("https://jira.plantuml.brosenius.se");
    expect(DEFAULT_CONNECT_SOURCES).toContain("wss://collaboration.plantuml.brosenius.se");
    expect(connectSrcDirective(["https://a.example"])).toBe("'self' https://a.example");
  });
});

describe("isConnectAllowed", () => {
  const sources = buildConnectSources({ extra: "https://gitlab.example.com:8443 https://*.corp.example" });
  const allowed = (url: string) => isConnectAllowed(url, sources, "https://plantuml.brosenius.se");

  it("allows listed hosts and the page's own origin", () => {
    expect(allowed("https://gitlab.com")).toBe(true);
    expect(allowed("https://api.github.com/user")).toBe(true);
    expect(allowed("wss://collaboration.plantuml.brosenius.se/rooms/x")).toBe(true);
    expect(allowed("https://plantuml.brosenius.se/x")).toBe(true);
    expect(allowed("https://gitlab.example.com:8443")).toBe(true);
    expect(allowed("https://git.corp.example")).toBe(true);
  });

  it("blocks everything else, including look-alikes, other ports and plain http", () => {
    expect(allowed("https://gitlab.example.com")).toBe(false);
    expect(allowed("https://gitlab.com.evil.test")).toBe(false);
    expect(allowed("https://evilgitlab.com")).toBe(false);
    expect(allowed("https://corp.example")).toBe(false);
    expect(allowed("https://x.evilcorp.example")).toBe(false);
    expect(allowed("http://gitlab.com")).toBe(false);
    expect(allowed("ws://collaboration.plantuml.brosenius.se")).toBe(false);
    expect(allowed("not a url")).toBe(false);
  });

  it("does not restrict builds without a list (dev server, tests)", () => {
    expect(isConnectAllowed("https://anything.example", undefined)).toBe(true);
  });
});

describe("blocked host message", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("names the host and the build setting", () => {
    expect(blockedHostMessage("https://gitlab.example.com/x")).toBe(
      "This build of PlantUML Ultimate can't connect to gitlab.example.com. Ask whoever deploys it to add the host to PLANTUML_ULTIMATE_EXTRA_CONNECT_SRC.",
    );
  });

  it("reads the list the build defined", () => {
    expect(connectBlockedMessage("https://gitlab.example.com")).toBeUndefined();
    vi.stubGlobal("__CONNECT_SRC__", ["https://gitlab.com"]);
    expect(connectBlockedMessage("https://gitlab.example.com")).toContain("gitlab.example.com");
    expect(connectBlockedMessage("https://gitlab.com")).toBeUndefined();
  });
});
