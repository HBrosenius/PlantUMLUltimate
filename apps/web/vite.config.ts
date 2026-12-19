import { build as bundleWorker } from "esbuild";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import istanbul from "vite-plugin-istanbul";
import { buildConnectSources, connectSrcDirective, EXTRA_CONNECT_SRC_ENV } from "./src/connect-sources";
import { rendererFrameBootstrap } from "./src/render/renderer-frame";

const appVersion = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")).version as string;

export function localAppManifest(): Plugin {
  const manifest = JSON.parse(readFileSync(new URL("./public/manifest.webmanifest", import.meta.url), "utf8"));
  const source = JSON.stringify({
    ...manifest,
    name: "PlantUML Ultimate — Local",
    short_name: "PlantUML Local",
    description: "Local development app. Requires a running local server.",
    theme_color: "#9a3412",
    icons: [{ src: "/icon-local.svg", sizes: "any", type: "image/svg+xml", purpose: "any maskable" }],
  });
  return {
    name: "plantuml-local-app-identity",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url?.split("?")[0] !== "/manifest-local.webmanifest") return next();
        response.setHeader("Content-Type", "application/manifest+json");
        response.end(source);
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "manifest-local.webmanifest", source });
    },
  };
}

// @plantuml/core's engine lazily loads its OpenIconic sprite set (for a WBS/mindmap node's
// "<&name>" icon) by requesting "/openiconic.js" relative to the page's own origin — not
// relative to wherever the bundler placed plantuml.js — so it must be served verbatim at that
// exact root path rather than imported as a normal fingerprinted asset. Reading straight from
// the installed package (rather than committing a copy under public/) keeps it in sync with
// whatever @plantuml/core version is installed.
export function openIconicAsset(): Plugin {
  const source = readFileSync(fileURLToPath(import.meta.resolve("@plantuml/core/openiconic.js")));
  return {
    name: "plantuml-ultimate-openiconic",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url !== "/openiconic.js") return next();
        res.setHeader("Content-Type", "text/javascript");
        res.end(source);
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "openiconic.js", source });
    },
  };
}

/**
 * The hosts a built page may connect to: the app's known services, the origins of endpoints configured through
 * VITE_COLLABORATION_URL and VITE_JIRA_INTEGRATION_URL, and the sources in PLANTUML_ULTIMATE_EXTRA_CONNECT_SRC.
 * Throws on an invalid entry, so a bad setting fails the build.
 */
export function connectSourcesFromEnv(env: Record<string, string | undefined> = process.env): string[] {
  return buildConnectSources({
    extra: env[EXTRA_CONNECT_SRC_ENV],
    endpoints: [env.VITE_COLLABORATION_URL, env.VITE_JIRA_INTEGRATION_URL],
  });
}

// index.html carries `connect-src 'self'` only; builds add the allowed hosts here. The dev server's
// devContentSecurityPolicy keeps https: and wss: open so local mocks and self-hosted servers work.
export function connectSrcPolicy(sources: readonly string[]): Plugin {
  return {
    name: "plantuml-ultimate-connect-src",
    apply: "build",
    transformIndexHtml(html) {
      return html.replace("connect-src 'self'", `connect-src ${connectSrcDirective(sources)}`);
    },
  };
}

// The dev server needs Vite's inline React refresh preamble and its HMR socket; the built page
// keeps the strict policy from index.html.
export function devContentSecurityPolicy(): Plugin {
  return {
    name: "plantuml-ultimate-dev-csp",
    apply: "serve",
    transformIndexHtml(html) {
      return html
        .replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")
        .replace("connect-src 'self'", "connect-src 'self' https: wss: ws: http://localhost:* http://127.0.0.1:*");
    },
  };
}

// The renderer frame is a sandboxed srcdoc document, which inherits this page's CSP; its inline
// bootstrap is allowed by hash. Builds only: a hash source makes browsers ignore 'unsafe-inline',
// which the dev server's React refresh preamble needs.
export function rendererBootstrapHash(): Plugin {
  const hash = createHash("sha256").update(rendererFrameBootstrap).digest("base64");
  return {
    name: "plantuml-ultimate-renderer-bootstrap-hash",
    apply: "build",
    transformIndexHtml(html) {
      return html.replace("script-src 'self'", `script-src 'self' 'sha256-${hash}'`);
    },
  };
}

function isolatedRendererAssets(): Plugin {
  return {
    name: "isolated-renderer-assets",
    configureServer(server) {
      let bundled: Promise<string> | undefined;
      server.watcher.on("change", () => {
        bundled = undefined;
      });
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split("?")[0];
        if (path === "/__renderer_assets__/canonical.worker.js") {
          bundled ??= bundleWorker({
            entryPoints: [fileURLToPath(new URL("./src/render/canonical.worker.ts", import.meta.url))],
            bundle: true,
            write: false,
            format: "esm",
            platform: "browser",
            target: "es2022",
          }).then((r) => r.outputFiles[0]!.text);
          res.setHeader("Content-Type", "application/javascript");
          void bundled.then(
            (code) => res.end(code),
            () => {
              res.statusCode = 500;
              res.end("Renderer unavailable");
              bundled = undefined;
            },
          );
          return;
        }
        const asset =
          path === "/__renderer_assets__/plantuml.js"
            ? "@plantuml/core/plantuml.js"
            : path === "/__renderer_assets__/viz-global.js"
              ? "@plantuml/core/viz-global.js"
              : undefined;
        if (!asset) return next();
        res.setHeader("Content-Type", "application/javascript");
        res.end(readFileSync(fileURLToPath(import.meta.resolve(asset))));
      });
    },
  };
}

// Unhashed files at fixed paths: always refetched, never copied from an earlier cache.
const SHELL_PATHS = new Set([
  "/",
  "/index.html",
  "/manifest.webmanifest",
  "/favicon.svg",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable-512.png",
  "/icon-local.svg",
  "/theme-init.js",
]);
// The entry chunk, its stylesheet and the vendor chunks it imports statically: with these and the HTML the
// editor starts offline. Vite's content hashes are 8 characters of [A-Za-z0-9_-].
// The entry is emitted as `app-<hash>.js` (see `entryFileNames`) because Vite also names lazy chunks
// `index-<hash>.js`; a pattern on `index` would precache seven of them. Its stylesheet keeps the chunk
// name `index`; no lazy chunk has CSS of its own.
const SHELL_ASSET =
  /^\/assets\/(?:(?:app|react-vendor|editor-vendor|diagram-engines)-[\w-]{8}\.js|index-[\w-]{8}\.css)$/;

/**
 * Whether the service worker fetches a built file when it installs. Everything else (the 7 MB engine,
 * Graphviz, the worker, themes, lazy dialog chunks) is cached on first use by the fetch handler: a
 * visitor who never opens Reports should not download it, and the engine would otherwise be fetched
 * twice on a first visit, once by the renderer and once by the install.
 */
export function isShellAsset(fileName: string): boolean {
  const path = fileName.startsWith("/") ? fileName : `/${fileName}`;
  return SHELL_PATHS.has(path) || SHELL_ASSET.test(path);
}

export function serviceWorkerSource(files: readonly string[]): string {
  const paths = [...new Set([...SHELL_PATHS, "/openiconic.js", ...files])].sort();
  const shell = paths.filter(isShellAsset);
  // Hashed files are identical under the same name, so an install can copy them from the previous cache.
  const hashed = paths.filter((path) => path.startsWith("/assets/"));
  // The cache name still covers every file, so each deploy that changes any of them installs a new cache.
  const version = paths
    .join("\n")
    .split("")
    .reduce((hash, character) => Math.imul(hash ^ character.charCodeAt(0), 16_777_619) >>> 0, 2_166_136_261)
    .toString(16);
  return `const CACHE = "plantuml-ultimate-${version}";
const SHELL = ${JSON.stringify(shell)};
const HASHED = ${JSON.stringify(hashed)};
// The only same-origin GETs the fetch handler answers from or stores in the cache: built files and the
// known static paths. Everything else (other pages' assets, APIs, query-string URLs) goes to the network untouched.
const CACHEABLE = new Set([...SHELL, ...HASHED, "/openiconic.js"]);
// Only a plain 200 from this origin is stored. A redirected response cannot answer a navigation, a partial
// (206) one cannot be put in the cache, and an error page must not stand in for the file.
const storable = (response) => response.status === 200 && !response.redirected && response.type === "basic";
// The shell and other unhashed files must come from the network, not a stale HTTP cache entry: they
// are the only source of the cached shell now. Hashed assets are immutable by name, so a copy the page
// already downloaded is reused from the HTTP cache.
const installRequest = (path) => new Request(path, { cache: path.startsWith("/assets/") ? "force-cache" : "reload" });
async function install() {
  const cache = await caches.open(CACHE);
  const copied = new Set();
  // A deploy renames only the files whose content changed; carry the rest over instead of downloading them again.
  for (const key of await caches.keys()) {
    if (!key.startsWith("plantuml-ultimate-") || key === CACHE) continue;
    const previous = await caches.open(key);
    await Promise.all(HASHED.filter((path) => !copied.has(path)).map(async (path) => {
      const response = await previous.match(path);
      if (!response || copied.has(path)) return;
      copied.add(path);
      await cache.put(path, response);
    }));
  }
  // "/index.html" is stored from the "/" response: some hosts redirect /index.html to /, and a redirected
  // response is not storable.
  const fetched = SHELL.filter((path) => path !== "/index.html" && !copied.has(path));
  const results = await Promise.allSettled(fetched.map(async (path) => {
    const response = await fetch(installRequest(path));
    if (!storable(response)) throw new Error(path + " returned " + response.status);
    if (path === "/") await cache.put("/index.html", response.clone());
    await cache.put(path, response);
  }));
  // One missing icon or chunk is fetched on first use instead; without the HTML there is no offline start.
  const root = results[fetched.indexOf("/")];
  if (!root || root.status === "rejected") throw (root && root.reason) || new Error("/ was not installed");
}
self.addEventListener("install", (event) => event.waitUntil(install()));
self.addEventListener("activate", (event) => event.waitUntil(Promise.all([caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith("plantuml-ultimate-") && key !== CACHE).map((key) => caches.delete(key)))), self.clients.claim()])));
self.addEventListener("message", (event) => {
  const data = event.data;
  if (data === "SKIP_WAITING") { self.skipWaiting(); return; }
  // The page names renderer assets it has just downloaded itself. Storing them from the HTTP cache keeps a
  // first visit offline-capable without the install downloading the 7 MB engine a second time.
  if (!data || data.type !== "CACHE_ASSETS" || !Array.isArray(data.paths)) return;
  const paths = data.paths.filter((path) => typeof path === "string" && (HASHED.includes(path) || path === "/openiconic.js"));
  event.waitUntil(caches.open(CACHE).then((cache) => Promise.allSettled(paths.map(async (path) => {
    if (await cache.match(path)) return;
    const response = await fetch(new Request(path, { cache: "force-cache" }));
    if (storable(response)) await cache.put(path, response);
  }))));
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    // Static pages must never replace the cached editor used for offline startup.
    if (url.pathname !== "/" && url.pathname !== "/index.html") return;
    // Cache-first shell: a stalled or slow network must never delay startup. When the shell is
    // cached, serve it at once and let the browser check for a newer service worker in the
    // background; a new version installs its shell and is offered through the update prompt.
    event.respondWith(caches.open(CACHE).then((cache) => cache.match("/index.html").then((cached) => {
      if (cached) { event.waitUntil(self.registration.update().catch(() => undefined)); return cached; }
      return fetch(request).then((response) => { if (storable(response)) event.waitUntil(cache.put("/index.html", response.clone()).catch(() => undefined)); return response; });
    })));
    return;
  }
  // Built assets are stored the first time they are used, then served from the cache. Anything else, or a URL
  // with a query string (the cache is keyed by path only), is left to the network.
  if (url.search || !CACHEABLE.has(url.pathname)) return;
  event.respondWith(caches.match(url.pathname).then((cached) => cached || fetch(request).then((response) => {
    if (storable(response)) { const copy = response.clone(); event.waitUntil(caches.open(CACHE).then((cache) => cache.put(url.pathname, copy)).catch(() => undefined)); }
    return response;
  })));
});
`;
}

/** The built files the first preview fetches, as the page's `<link rel="preload">` tags. */
export function rendererPreloadTags(
  fileNames: readonly string[],
): Array<{ tag: "link"; attrs: Record<string, string>; injectTo: "head" }> {
  // Graphviz (1.4 MB) is left out: only Class, Use Case, Activity and Component diagrams need it.
  const wanted = [/^assets\/plantuml-[\w-]+\.js$/, /^assets\/canonical\.worker-[\w-]+\.js$/, /^openiconic\.js$/];
  for (const pattern of wanted) {
    const matches = fileNames.filter((name) => pattern.test(name));
    // A lazy chunk whose name starts like the engine's (`plantuml-url-*.js`) would be preloaded on every visit.
    if (matches.length > 1)
      throw new Error(`Renderer preload ${pattern} matches ${matches.join(", ")}: rename the chunk`);
  }
  return fileNames
    .filter((name) => wanted.some((pattern) => pattern.test(name)))
    .sort()
    .map((name) => ({
      tag: "link",
      // `loadRendererAssets` uses a same-origin `fetch()`; the preload must match its request mode and
      // credentials (`as="fetch"` + anonymous) or the browser discards the preloaded response.
      attrs: { rel: "preload", as: "fetch", crossorigin: "anonymous", href: `/${name}` },
      injectTo: "head",
    }));
}

// Without these hints the engine download starts only after the main bundle has executed (measured
// ~280 ms after navigation on a fast connection), and it is the largest asset on the critical path.
function rendererAssetPreload(): Plugin {
  return {
    name: "plantuml-ultimate-renderer-preload",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(_html, context) {
        return rendererPreloadTags(Object.keys(context.bundle ?? {}));
      },
    },
  };
}

function pwaServiceWorker(): Plugin {
  return {
    name: "plantuml-ultimate-pwa",
    apply: "build",
    generateBundle(_options, bundle) {
      const files = Object.values(bundle).map((item) => `/${item.fileName}`);
      this.emitFile({ type: "asset", fileName: "service-worker.js", source: serviceWorkerSource(files) });
    },
  };
}

export function jiraDevelopmentOrigin(
  origin: string | undefined,
  host: string | undefined,
  method: string | undefined,
): string | undefined {
  // The deployed Worker accepts only the production app, so the dev proxy presents that origin
  // for requests that really come from this dev server.
  if ((!origin && method === "GET") || (host && (origin === `http://${host}` || origin === `https://${host}`)))
    return "https://plantuml.brosenius.se";
  return origin;
}

// Over HTTPS the Worker's session cookies carry the `__Host-` prefix, which a browser accepts only
// with Secure and Path=/. The dev proxy serves them over http under /__jira/, so it strips the
// prefix on the way to the browser and restores it on the way back.
export function jiraDevelopmentCookieToBrowser(value: string): string {
  return value
    .replace(/^__Host-/, "")
    .replace(/;\s*Secure\b/gi, "")
    .replace(/Path=\//gi, "Path=/__jira/");
}

export function jiraDevelopmentCookieToWorker(header: string): string {
  return header.replace(/(^|;\s*)(jira_session|jira_oauth_session)=/g, "$1__Host-$2=");
}

// Browser-test coverage (`npm run test:coverage:e2e`): instrument the app's own sources so the
// Playwright run can read `window.__coverage__`. Off unless E2E_COVERAGE is set, so normal dev
// servers and builds are untouched.
const coveragePlugins: Plugin[] = process.env.E2E_COVERAGE
  ? [
      istanbul({
        cwd: fileURLToPath(new URL("../..", import.meta.url)),
        include: ["apps/web/src/**/*.{ts,tsx}", "packages/*/src/**/*.{ts,tsx}"],
        exclude: ["**/*.test.*", "**/*.d.ts", "**/node_modules/**", "**/*.worker.ts"],
        extension: [".ts", ".tsx"],
        requireEnv: false,
      }) as Plugin,
    ]
  : [];

export default defineConfig(({ command }) => {
  // Only builds restrict connections (and validate the setting); the dev server and tests are unrestricted.
  const connectSources = command === "build" ? connectSourcesFromEnv() : undefined;
  return {
    base: "/",
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
      ...(connectSources ? { __CONNECT_SRC__: JSON.stringify(connectSources) } : {}),
    },
    plugins: [
      react(),
      localAppManifest(),
      {
        name: "public-directory-index",
        configureServer(server) {
          // Vite's public middleware needs an explicit file; otherwise the SPA
          // fallback serves the editor at a static page's production directory URL.
          server.middlewares.use((request, _response, next) => {
            const directory = request.url?.split("?")[0];
            if (directory === "/guide/" || directory === "/training/") {
              request.url = request.url!.replace(directory, `${directory}index.html`);
            }
            next();
          });
        },
      },
      devContentSecurityPolicy(),
      connectSrcPolicy(connectSources ?? []),
      rendererBootstrapHash(),
      openIconicAsset(),
      isolatedRendererAssets(),
      rendererAssetPreload(),
      pwaServiceWorker(),
      ...coveragePlugins,
    ],
    server: {
      proxy: {
        "/__jira/api/": {
          target: "https://jira.plantuml.brosenius.se",
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/__jira/, ""),
          configure(proxy) {
            proxy.on("proxyReq", (upstream, request) => {
              const origin = jiraDevelopmentOrigin(request.headers.origin, request.headers.host, request.method);
              if (origin) upstream.setHeader("Origin", origin);
              const cookie = request.headers.cookie;
              if (cookie) upstream.setHeader("Cookie", jiraDevelopmentCookieToWorker(cookie));
            });
            proxy.on("proxyRes", (response) => {
              const cookies = response.headers["set-cookie"];
              if (cookies) response.headers["set-cookie"] = cookies.map(jiraDevelopmentCookieToBrowser);
            });
          },
        },
      },
    },
    worker: { format: "es" },
    build: {
      // PlantUML and Graphviz are intentionally emitted as large standalone assets and
      // loaded by the renderer iframe only when preview rendering is enabled.
      chunkSizeWarningLimit: 7_500,
      rollupOptions: {
        output: {
          entryFileNames: "assets/app-[hash].js",
          manualChunks(id) {
            if (!id.includes("node_modules") && !id.includes("/packages/")) return undefined;
            if (/node_modules\/(?:react|react-dom|scheduler)\//.test(id)) return "react-vendor";
            if (/node_modules\/(?:@codemirror|codemirror|@lezer)\//.test(id)) return "editor-vendor";
            if (id.includes("/packages/diagram-") || id.includes("/packages/language-")) return "diagram-engines";
            return undefined;
          },
        },
      },
    },
  };
});
