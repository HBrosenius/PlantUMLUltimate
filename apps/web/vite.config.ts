import { build as bundleWorker } from "esbuild";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import istanbul from "vite-plugin-istanbul";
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
function openIconicAsset(): Plugin {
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

// The dev server needs Vite's inline React refresh preamble and its HMR socket; the built page
// keeps the strict policy from index.html.
export function devContentSecurityPolicy(): Plugin {
  return {
    name: "plantuml-ultimate-dev-csp",
    apply: "serve",
    transformIndexHtml(html) {
      return html
        .replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")
        .replace("connect-src 'self'", "connect-src 'self' ws: http://localhost:* http://127.0.0.1:*");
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

export function serviceWorkerSource(files: readonly string[]): string {
  const paths = [
    ...new Set([
      "/",
      "/index.html",
      "/manifest.webmanifest",
      "/favicon.svg",
      "/icon-192.png",
      "/icon-512.png",
      "/icon-maskable-512.png",
      "/icon-local.svg",
      "/theme-init.js",
      ...files,
    ]),
  ].sort();
  const version = paths
    .join("\n")
    .split("")
    .reduce((hash, character) => Math.imul(hash ^ character.charCodeAt(0), 16_777_619) >>> 0, 2_166_136_261)
    .toString(16);
  return `const CACHE = "plantuml-ultimate-${version}";
const PRECACHE = ${JSON.stringify(paths)};
// The shell and other unhashed files must come from the network, not a stale HTTP cache entry: they
// are the only source of the cached shell now. Hashed assets are immutable by name, so a copy the page
// already downloaded (the 1.4 MB renderer engine, for one) is reused from the HTTP cache.
const precacheRequest = (path) => new Request(path, { cache: path.startsWith("/assets/") ? "force-cache" : "reload" });
self.addEventListener("install", (event) => event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE.map(precacheRequest)))));
self.addEventListener("activate", (event) => event.waitUntil(Promise.all([caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith("plantuml-ultimate-") && key !== CACHE).map((key) => caches.delete(key)))), self.clients.claim()])));
self.addEventListener("message", (event) => { if (event.data === "SKIP_WAITING") self.skipWaiting(); });
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    // Static pages must never replace the cached editor used for offline startup.
    if (url.pathname !== "/" && url.pathname !== "/index.html") return;
    // Cache-first shell: a stalled or slow network must never delay startup. When the shell is
    // cached, serve it at once and let the browser check for a newer service worker in the
    // background; a new version installs with its full precache and is offered through the update prompt.
    event.respondWith(caches.open(CACHE).then((cache) => cache.match("/index.html").then((cached) => {
      if (cached) { event.waitUntil(self.registration.update().catch(() => undefined)); return cached; }
      return fetch(request).then((response) => { if (response.ok) cache.put("/index.html", response.clone()); return response; });
    })));
    return;
  }
  event.respondWith(caches.match(url.pathname).then((cached) => cached || fetch(request).then((response) => { if (response.ok) { const copy = response.clone(); caches.open(CACHE).then((cache) => cache.put(url.pathname, copy)); } return response; })));
});
`;
}

/** The built files the first preview fetches, as the page's `<link rel="preload">` tags. */
export function rendererPreloadTags(
  fileNames: readonly string[],
): Array<{ tag: "link"; attrs: Record<string, string>; injectTo: "head" }> {
  // Graphviz (1.4 MB) is left out: only Class, Use Case, Activity and Component diagrams need it.
  const wanted = [/^assets\/plantuml-[\w-]+\.js$/, /^assets\/canonical\.worker-[\w-]+\.js$/, /^openiconic\.js$/];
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

export default defineConfig({
  base: "/",
  define: { __APP_VERSION__: JSON.stringify(appVersion) },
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
});
