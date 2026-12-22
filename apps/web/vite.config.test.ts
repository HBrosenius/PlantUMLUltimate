import { expect, it } from "vitest";
import { jiraDevelopmentCookieToBrowser, jiraDevelopmentCookieToWorker, jiraDevelopmentOrigin } from "./vite.config";

it("emits a distinct local manifest while retaining stable app identity and file handling", async () => {
  const { localAppManifest } = await import("./vite.config");
  const { readFileSync } = await import("node:fs");
  const production = JSON.parse(readFileSync(new URL("./public/manifest.webmanifest", import.meta.url), "utf8"));
  let source = "";
  const generate = localAppManifest().generateBundle as (this: { emitFile(asset: { source: string }): void }) => void;
  generate.call({
    emitFile: (asset) => {
      source = asset.source;
    },
  });
  const local = JSON.parse(source);
  expect(local.name).toBe("PlantUML Ultimate — Local");
  expect(local.short_name).toBe("PlantUML Local");
  expect(local.icons[0].src).toBe("/icon-local.svg");
  expect(local.id).toBe(production.id);
  expect(local.file_handlers).toEqual(production.file_handlers);
  for (const manifest of [production, local])
    expect(manifest.file_handlers[0].accept["text/plain"]).toEqual([".puml", ".plantuml", ".mmd", ".mermaid"]);
  expect(production.name).toBe("PlantUML Ultimate");
});

it("declares install-surface metadata, with shortcuts only for URLs the app handles at start-up", async () => {
  const { readFileSync } = await import("node:fs");
  const production = JSON.parse(readFileSync(new URL("./public/manifest.webmanifest", import.meta.url), "utf8"));
  expect(production.categories).toEqual(["productivity", "developer", "utilities"]);
  expect(production.display_override).toEqual(["standalone"]);
  expect(production.launch_handler).toEqual({ client_mode: "focus-existing" });
  expect(production.shortcuts.map((shortcut: { url: string }) => shortcut.url)).toEqual([
    "/?new=gantt",
    "/?new=sequence",
  ]);
  const { NEW_DOCUMENT_SHORTCUT_KINDS } = await import("./src/features/git/open-link-startup");
  for (const shortcut of production.shortcuts) {
    expect(NEW_DOCUMENT_SHORTCUT_KINDS).toContain(new URL(shortcut.url, "https://x.test").searchParams.get("new"));
  }
});

it("supplies the accepted upstream origin for same-origin development requests on any local port", () => {
  expect(jiraDevelopmentOrigin(undefined, "localhost:5175", "GET")).toBe("https://plantuml.brosenius.se");
  expect(jiraDevelopmentOrigin("http://localhost:5175", "localhost:5175", "POST")).toBe(
    "https://plantuml.brosenius.se",
  );
  expect(jiraDevelopmentOrigin("http://127.0.0.1:5185", "127.0.0.1:5185", "POST")).toBe(
    "https://plantuml.brosenius.se",
  );
});

it("preserves foreign origins and does not authorize originless writes", () => {
  expect(jiraDevelopmentOrigin("https://evil.example", "localhost:5175", "POST")).toBe("https://evil.example");
  expect(jiraDevelopmentOrigin("http://localhost:9999", "localhost:5175", "POST")).toBe("http://localhost:9999");
  expect(jiraDevelopmentOrigin(undefined, "localhost:5175", "POST")).toBeUndefined();
});

it("maps the Worker's __Host- session cookies to the dev proxy path and back", () => {
  expect(
    jiraDevelopmentCookieToBrowser("__Host-jira_session=abc; Path=/; HttpOnly; SameSite=Lax; Max-Age=60; Secure"),
  ).toBe("jira_session=abc; Path=/__jira/; HttpOnly; SameSite=Lax; Max-Age=60");
  expect(jiraDevelopmentCookieToWorker("theme=dark; jira_session=abc; jira_oauth_session=xyz")).toBe(
    "theme=dark; __Host-jira_session=abc; __Host-jira_oauth_session=xyz",
  );
});

it("ships a page policy without inline scripts or dev-only connections, relaxed only by the dev server", async () => {
  const { readFileSync } = await import("node:fs");
  const { devContentSecurityPolicy } = await import("./vite.config");
  const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  const policy = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/)![1]!;
  const directive = (name: string, value: string) => value.split(";").find((item) => item.trim().startsWith(name))!;
  expect(directive("script-src", policy)).not.toContain("'unsafe-inline'");
  // The renderer frame loads its engine from blob: URLs, so the page allows no data: scripts or workers.
  expect(directive("script-src", policy)).not.toContain("data:");
  expect(directive("worker-src", policy)).not.toContain("data:");
  expect(directive("connect-src", policy)).not.toMatch(/ws:(?!s)|localhost|127\.0\.0\.1/);
  // The source page names no hosts; builds add the allowed list, and never a bare scheme.
  expect(directive("connect-src", policy).trim()).toBe("connect-src 'self'");
  expect(html).not.toMatch(/<script>(?!<\/script>)/);
  const transform = devContentSecurityPolicy().transformIndexHtml as (value: string) => string;
  const dev = transform(html).match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/)![1]!;
  expect(directive("script-src", dev)).toContain("'unsafe-inline'");
  expect(directive("connect-src", dev)).toContain("ws:");
  expect(directive("connect-src", dev)).toContain("https:");
});

it("puts the known hosts and the deployer's extra sources into the built connect-src, and nothing else", async () => {
  const { readFileSync } = await import("node:fs");
  const { connectSourcesFromEnv, connectSrcPolicy } = await import("./vite.config");
  const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  const sources = connectSourcesFromEnv({
    PLANTUML_ULTIMATE_EXTRA_CONNECT_SRC: "https://gitlab.example.com",
    VITE_COLLABORATION_URL: "https://collab.example.workers.dev",
  });
  const built = (connectSrcPolicy(sources).transformIndexHtml as (value: string) => string)(html);
  const policy = built.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/)![1]!;
  const connect = policy
    .split(";")
    .find((item) => item.trim().startsWith("connect-src"))!
    .trim()
    .split(/\s+/);
  expect(connect.slice(0, 2)).toEqual(["connect-src", "'self'"]);
  expect(connect).toEqual(
    expect.arrayContaining([
      "https://api.anthropic.com",
      "https://api.openai.com",
      "https://api.x.ai",
      "https://api.github.com",
      "https://gitlab.com",
      "https://gitlab.example.com",
      "wss://collab.example.workers.dev",
    ]),
  );
  expect(connect).not.toContain("https:");
  expect(connect).not.toContain("wss:");
  expect(
    connect.every(
      (item) => item === "connect-src" || item === "'self'" || /^(https|wss):\/\/[a-z0-9.*:-]+$/.test(item),
    ),
  ).toBe(true);
  expect(() => connectSourcesFromEnv({ PLANTUML_ULTIMATE_EXTRA_CONNECT_SRC: "https:" })).toThrow(/EXTRA_CONNECT_SRC/);
});

it("allows exactly the renderer frame's bootstrap by hash in built pages", async () => {
  const { createHash } = await import("node:crypto");
  const { readFileSync } = await import("node:fs");
  const { rendererBootstrapHash } = await import("./vite.config");
  const { rendererFrameBootstrap, rendererFrameDocument } = await import("./src/render/renderer-frame");
  const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  const transform = rendererBootstrapHash().transformIndexHtml as (value: string) => string;
  const hash = createHash("sha256").update(rendererFrameBootstrap).digest("base64");
  expect(transform(html)).toContain(`script-src 'self' 'sha256-${hash}'`);
  // The frame document must carry the bootstrap verbatim, or the hash will not match.
  expect(rendererFrameDocument("abc")).toContain(`<script type="module">${rendererFrameBootstrap}</script>`);
});

it("preloads the engine, worker and sprite assets the first preview fetches, and nothing else", async () => {
  const { rendererPreloadTags } = await import("./vite.config");
  const tags = rendererPreloadTags([
    "index.html",
    "assets/app-BnPOM0C2.js",
    "assets/viz-global-C_AyN6D9.js",
    "assets/plantuml-CFsHeI4p.js",
    "assets/canonical.worker-xFjzgWzh.js",
    "openiconic.js",
    "assets/puml-theme-aws-orange-DpbTvCcX.js",
  ]);
  expect(tags.map((tag) => tag.attrs.href)).toEqual([
    "/assets/canonical.worker-xFjzgWzh.js",
    "/assets/plantuml-CFsHeI4p.js",
    "/openiconic.js",
  ]);
  for (const tag of tags) {
    expect(tag.tag).toBe("link");
    expect(tag.injectTo).toBe("head");
    expect(tag.attrs).toMatchObject({ rel: "preload", as: "fetch", crossorigin: "anonymous" });
  }
});

it("refuses to build when another chunk is named like a preloaded one", async () => {
  const { rendererPreloadTags } = await import("./vite.config");
  expect(() =>
    rendererPreloadTags(["assets/plantuml-CFsHeI4p.js", "assets/plantuml-url-Dq3x9_ab.js", "openiconic.js"]),
  ).toThrow(/plantuml-url-Dq3x9_ab\.js: rename the chunk/);
});

const builtFiles = [
  "/index.html",
  "/openiconic.js",
  "/manifest-local.webmanifest",
  "/assets/app-BnPOM0C2.js",
  "/assets/index-DXrovz_A.css",
  "/assets/react-vendor-BuQOX7bh.js",
  "/assets/editor-vendor-BZQ8Wimo.js",
  "/assets/diagram-engines-bmLgL2eV.js",
  "/assets/plantuml-CFsHeI4p.js",
  "/assets/viz-global-C_AyN6D9.js",
  "/assets/canonical.worker-xFjzgWzh.js",
  "/assets/puml-theme-aws-orange-DpbTvCcX.js",
  "/assets/SettingsDialog-BlgTOKtg.js",
  "/assets/WbsDiagramPreview-CLYMPGvw.js",
];

it("precaches only the shell: the entry, its vendor chunks, styles, icons and the HTML", async () => {
  const { isShellAsset } = await import("./vite.config");
  for (const shell of [
    "/",
    "/index.html",
    "/manifest.webmanifest",
    "/theme-init.js",
    "/favicon.svg",
    "/icon-192.png",
    "/icon-maskable-512.png",
    "assets/app-BnPOM0C2.js",
    "/assets/index-DXrovz_A.css",
    "/assets/react-vendor-BuQOX7bh.js",
    "/assets/editor-vendor-BZQ8Wimo.js",
    "/assets/diagram-engines-bmLgL2eV.js",
  ])
    expect(isShellAsset(shell), shell).toBe(true);
  for (const runtime of [
    "/assets/plantuml-CFsHeI4p.js",
    "/assets/viz-global-C_AyN6D9.js",
    "/assets/canonical.worker-xFjzgWzh.js",
    "/assets/puml-theme-aws-orange-DpbTvCcX.js",
    "/assets/SettingsDialog-BlgTOKtg.js",
    "/assets/index-CqW5O0Yp.js",
    "/assets/collaboration-session-gCu5KRwx.js",
    "/openiconic.js",
    "/manifest-local.webmanifest",
    "/guide/index.html",
    "/service-worker.js",
  ])
    expect(isShellAsset(runtime), runtime).toBe(false);
});

it("generates a service worker that parses and names its cache from every built file", async () => {
  const { serviceWorkerSource } = await import("./vite.config");
  const source = serviceWorkerSource(builtFiles);
  expect(() => new Function(source)).not.toThrow();
  const name = (value: string) => value.match(/const CACHE = "(plantuml-ultimate-[0-9a-f]+)"/)![1];
  // A deploy that changes any file, even one that is not precached, must install a new cache.
  expect(name(serviceWorkerSource([...builtFiles, "/assets/ReportsDialog-Cplo3CPT.js"]))).not.toBe(name(source));
  expect(name(serviceWorkerSource([...builtFiles].reverse()))).toBe(name(source));
  expect(source).toContain('"/assets/app-BnPOM0C2.js"');
  expect(source.match(/const SHELL = (\[.*\]);/)![1]).not.toContain("plantuml-CFsHeI4p");
});

type FakeResponse = { status: number; redirected: boolean; type: string; clone(): FakeResponse };

function fakeResponse(overrides: Partial<FakeResponse> = {}): FakeResponse {
  return { status: 200, redirected: false, type: "basic", clone: () => fakeResponse(overrides), ...overrides };
}

async function installWorker(
  previous: Record<string, string[]>,
  respond: (path: string) => FakeResponse,
): Promise<{
  stored: string[];
  fetched: string[];
  installed: Promise<void>;
  message(data: unknown): Promise<unknown>;
}> {
  const { serviceWorkerSource } = await import("./vite.config");
  const stores = new Map<string, Map<string, FakeResponse>>();
  const store = (name: string) => stores.get(name) ?? stores.set(name, new Map()).get(name)!;
  for (const [name, paths] of Object.entries(previous)) for (const path of paths) store(name).set(path, fakeResponse());
  const caches = {
    keys: async () => [...stores.keys()],
    open: async (name: string) => ({
      match: async (path: string) => store(name).get(path),
      put: async (path: string, response: FakeResponse) => void store(name).set(path, response),
    }),
  };
  const fetched: string[] = [];
  const listeners: Record<string, (event: { waitUntil(work: Promise<unknown>): void }) => void> = {};
  const self = {
    addEventListener: (type: string, listener: (typeof listeners)[string]) => (listeners[type] = listener),
  };
  class FakeRequest {
    constructor(
      readonly url: string,
      readonly init: { cache: string },
    ) {}
  }
  const fetchFile = async (request: FakeRequest) => {
    fetched.push(request.url);
    return respond(request.url);
  };
  new Function("self", "caches", "fetch", "Request", serviceWorkerSource(builtFiles))(
    self,
    caches,
    fetchFile,
    FakeRequest,
  );
  let installed: Promise<void> = Promise.resolve();
  listeners.install!({ waitUntil: (work) => void (installed = work as Promise<void>) });
  const current = () => [...stores.entries()].find(([name]) => !(name in previous))?.[1] ?? new Map();
  const message = (data: unknown) => {
    let work: Promise<unknown> = Promise.resolve();
    (listeners.message as (event: { data: unknown; waitUntil(work: Promise<unknown>): void }) => void)({
      data,
      waitUntil: (pending) => void (work = pending),
    });
    return work;
  };
  return {
    fetched,
    installed,
    message,
    get stored() {
      return [...current().keys()].sort();
    },
  };
}

it("installs only the shell, storing the HTML for both / and /index.html", async () => {
  const { isShellAsset } = await import("./vite.config");
  const worker = await installWorker({}, () => fakeResponse());
  await worker.installed;
  expect(worker.fetched).not.toContain("/index.html");
  expect(worker.fetched).toContain("/");
  expect(worker.fetched.every((path) => isShellAsset(path))).toBe(true);
  expect(worker.stored).toEqual(
    expect.arrayContaining(["/", "/index.html", "/assets/app-BnPOM0C2.js", "/theme-init.js"]),
  );
  expect(worker.stored.some((path) => path.includes("plantuml-") || path.includes("Dialog"))).toBe(false);
});

it("copies hashed files from the previous cache instead of fetching them and always refetches unhashed ones", async () => {
  const worker = await installWorker(
    {
      "plantuml-ultimate-old": [
        "/assets/react-vendor-BuQOX7bh.js",
        "/assets/plantuml-CFsHeI4p.js",
        "/assets/Gone-AAAAAAAA.js",
        "/theme-init.js",
        "/openiconic.js",
      ],
    },
    () => fakeResponse(),
  );
  await worker.installed;
  expect(worker.fetched).not.toContain("/assets/react-vendor-BuQOX7bh.js");
  expect(worker.fetched).toContain("/theme-init.js");
  expect(worker.stored).toContain("/assets/react-vendor-BuQOX7bh.js");
  // A runtime asset the user already fetched survives a deploy that did not change it ...
  expect(worker.stored).toContain("/assets/plantuml-CFsHeI4p.js");
  // ... but files the new build no longer ships, and unhashed runtime files, are not carried over.
  expect(worker.stored).not.toContain("/assets/Gone-AAAAAAAA.js");
  expect(worker.stored).not.toContain("/openiconic.js");
});

it("survives a failed shell file but not a missing or redirected HTML document", async () => {
  const icon = await installWorker({}, (path) =>
    path === "/icon-192.png" ? fakeResponse({ status: 404 }) : fakeResponse(),
  );
  await expect(icon.installed).resolves.toBeUndefined();
  expect(icon.stored).not.toContain("/icon-192.png");
  expect(icon.stored).toContain("/index.html");
  const missing = await installWorker({}, (path) => (path === "/" ? fakeResponse({ status: 503 }) : fakeResponse()));
  await expect(missing.installed).rejects.toThrow();
  const redirected = await installWorker({}, (path) =>
    path === "/" ? fakeResponse({ redirected: true }) : fakeResponse(),
  );
  await expect(redirected.installed).rejects.toThrow();
});

it("stores renderer assets the page reports from the HTTP cache, ignoring unknown paths and ones already cached", async () => {
  const worker = await installWorker({}, () => fakeResponse());
  await worker.installed;
  const before = worker.fetched.length;
  await worker.message({
    type: "CACHE_ASSETS",
    paths: ["/assets/plantuml-CFsHeI4p.js", "/openiconic.js", "/assets/app-BnPOM0C2.js", "/evil.js", 42],
  });
  const reported = worker.fetched.slice(before);
  expect(reported).toEqual(["/assets/plantuml-CFsHeI4p.js", "/openiconic.js"]);
  expect(worker.stored).toEqual(expect.arrayContaining(["/assets/plantuml-CFsHeI4p.js", "/openiconic.js"]));
  await worker.message({ type: "CACHE_ASSETS", paths: ["/assets/plantuml-CFsHeI4p.js"] });
  expect(worker.fetched.length).toBe(before + 2);
});

it("pins the page CSP: blob: and wasm-unsafe-eval stay only because the srcdoc renderer frame inherits them", async () => {
  const { readFileSync } = await import("node:fs");
  const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  const policy = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html)?.[1] ?? "";
  const directives = new Map(
    policy.split(";").map((part) => {
      const [name, ...sources] = part.trim().split(/\s+/);
      return [name, sources] as const;
    }),
  );
  // The sandboxed srcdoc frame builds blob: scripts and a blob: worker; the engine needs WebAssembly. Its own
  // narrower policy is intersected with this one, so removing either source here breaks rendering.
  expect(directives.get("script-src")).toEqual(["'self'", "'wasm-unsafe-eval'", "blob:"]);
  expect(directives.get("worker-src")).toEqual(["'self'", "blob:"]);
  expect(directives.get("connect-src")).toEqual(["'self'"]);
  expect(directives.get("object-src")).toEqual(["'none'"]);
  expect(directives.get("script-src")).not.toContain("'unsafe-inline'");
  expect(directives.get("script-src")).not.toContain("'unsafe-eval'");
});
