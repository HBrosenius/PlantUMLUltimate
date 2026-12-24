import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { Browser, BrowserContext, Page } from "playwright-core";

/**
 * Headless rendering for `plantuml-studio report` (B6 R3, plan section 4, option A).
 *
 * Playwright's Chromium loads a harness page that is built from the web app's own renderer modules
 * (`apps/web/src/headless`, built into `dist/render`): the same `@plantuml/core` engine, worker, include
 * expander, font handling and SVG sanitiser the app uses. The page is served from local files by a Playwright
 * route handler; there is no HTTP server and no listening port. Every other request is aborted and counted.
 */

/** A host name that only exists inside this browser context: nothing resolves it, the route handler answers it. */
// https, so the page is a secure context (the app needs crypto.randomUUID).
const HARNESS_ORIGIN = "https://plantuml-report.invalid";
const HARNESS_PAGE = "headless.html";

export interface RenderRequest {
  source: string;
  kind: string | null;
  /** Draw every line and sub-item of each card on a Kanban board; otherwise only the titles. */
  boardDetails?: boolean;
}

export type RenderOutcome =
  | { ok: true; svg: string; notes: string[] }
  | { ok: false; reason: "timeout" | "limit" | "syntax" | "engine" | "unavailable"; error: string; notes: string[] };

export interface Renderer {
  render(request: RenderRequest): Promise<RenderOutcome>;
  /** The app's SVG sanitiser (`sanitizeSvg`, DOMPurify), run in the harness page. */
  sanitize(svg: string): Promise<string>;
  /** Requests the page made that were not answered from the local harness files. Always empty unless blocked. */
  blockedRequests(): readonly string[];
  /** Every request the page made, for tests (URL only). */
  allRequests(): readonly string[];
  close(): Promise<void>;
}

export class RendererUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RendererUnavailableError";
  }
}

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

/** Where `dist/render` is: next to the bundle (`dist/cli.mjs`), or, when run from source, in the package's `dist`. */
export function harnessDirectory(): string | undefined {
  for (const relative of ["./render/", "../../dist/render/"]) {
    const candidate = fileURLToPath(new URL(relative, import.meta.url));
    if (existsSync(join(candidate, HARNESS_PAGE))) return candidate;
  }
  return undefined;
}

/**
 * Maps a request path to a file inside the harness directory. Only plain relative file names below it are served:
 * the path is decoded once, must not contain `..`, a backslash, a NUL or a drive letter, and the resolved file must
 * still be inside the directory.
 */
export function harnessFile(directory: string, pathname: string): string | undefined {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return undefined;
  }
  const relative = decoded === "/" ? HARNESS_PAGE : decoded.replace(/^\//, "");
  if (!relative || relative.includes("\0") || relative.includes("\\") || /^[A-Za-z]:/.test(relative)) return undefined;
  if (relative.split("/").some((part) => part === ".." || part === "." || part === "")) return undefined;
  const file = normalize(join(directory, ...relative.split("/")));
  const root = directory.endsWith(sep) ? directory : directory + sep;
  return file.startsWith(root) ? file : undefined;
}

export interface CreateRendererOptions {
  /** Per-diagram time limit in milliseconds. Default 30 s, as in the app. */
  timeoutMs?: number;
  /** Where the harness was built (tests); default `harnessDirectory()`. */
  directory?: string;
}

async function loadChromium(): Promise<typeof import("playwright-core").chromium> {
  try {
    return (await import("playwright-core")).chromium;
  } catch {
    throw new RendererUnavailableError(
      "Playwright is not installed. Run `npm ci`, then `npx playwright install chromium` (the report needs a browser).",
    );
  }
}

export async function createRenderer(options: CreateRendererOptions = {}): Promise<Renderer> {
  const directory = options.directory ?? harnessDirectory();
  if (!directory) {
    throw new RendererUnavailableError(
      "The render harness is not built. Run `npm run build -w plantuml-studio` first.",
    );
  }
  const timeoutMs = options.timeoutMs ?? 30_000;
  const chromium = await loadChromium();
  let browser: Browser;
  try {
    browser = await chromium.launch({
      headless: true,
      // Nothing may be resolved by name; the harness host is answered by the route handler before any lookup.
      args: ["--host-resolver-rules=MAP * ~NOTFOUND"],
    });
  } catch (error) {
    const first = error instanceof Error ? error.message.split("\n")[0] : String(error);
    throw new RendererUnavailableError(
      `Could not start Chromium (${first}). Run \`npx playwright install chromium\` to download it.`,
    );
  }
  const blocked: string[] = [];
  const requests: string[] = [];
  let context: BrowserContext;
  let page: Page;
  try {
    context = await browser.newContext({ serviceWorkers: "block", acceptDownloads: false, javaScriptEnabled: true });
    await context.route("**/*", async (route) => {
      const url = route.request().url();
      requests.push(url);
      let parsed: URL | undefined;
      try {
        parsed = new URL(url);
      } catch {
        parsed = undefined;
      }
      if (parsed && parsed.origin === HARNESS_ORIGIN && route.request().method() === "GET") {
        const file = harnessFile(directory, parsed.pathname);
        if (file) {
          try {
            const body = await readFile(file);
            await route.fulfill({
              status: 200,
              contentType: CONTENT_TYPES[extname(file)] ?? "application/octet-stream",
              body,
            });
            return;
          } catch {
            // Falls through to a 404.
          }
        }
        await route.fulfill({ status: 404, contentType: "text/plain", body: "Not found" });
        return;
      }
      blocked.push(url);
      await route.abort("blockedbyclient");
    });
    page = await context.newPage();
    await page.goto(`${HARNESS_ORIGIN}/${HARNESS_PAGE}`, { waitUntil: "load" });
    await page.waitForFunction(
      () => Boolean((globalThis as { plantumlHeadless?: unknown }).plantumlHeadless),
      undefined,
      {
        timeout: 30_000,
      },
    );
  } catch (error) {
    await browser.close().catch(() => undefined);
    throw new RendererUnavailableError(
      `Could not start the render harness: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`,
    );
  }

  let broken = false;
  return {
    async render(request) {
      if (broken) return { ok: false, reason: "unavailable", error: "The renderer stopped earlier", notes: [] };
      try {
        // The harness enforces the per-diagram limit itself; this outer limit only guards against a stuck page.
        const outer = new Promise<never>((_, reject) => {
          setTimeout(() => reject(new Error("The renderer did not answer")), timeoutMs + 20_000).unref();
        });
        const result = await Promise.race([
          page.evaluate(
            (input) =>
              (
                globalThis as unknown as { plantumlHeadless: { render(r: unknown): Promise<unknown> } }
              ).plantumlHeadless.render(input),
            { source: request.source, kind: request.kind, timeoutMs, boardDetails: request.boardDetails === true },
          ),
          outer,
        ]);
        return normalizeResult(result);
      } catch (error) {
        broken = true;
        return {
          ok: false,
          reason: "unavailable",
          error: error instanceof Error ? error.message.split("\n")[0]! : "The renderer failed",
          notes: [],
        };
      }
    },
    sanitize(svg) {
      return page.evaluate(
        (input) =>
          (globalThis as unknown as { plantumlHeadless: { sanitize(s: string): string } }).plantumlHeadless.sanitize(
            input,
          ),
        svg,
      );
    },
    blockedRequests: () => blocked,
    allRequests: () => requests,
    async close() {
      await browser.close().catch(() => undefined);
    },
  };
}

function normalizeResult(value: unknown): RenderOutcome {
  const result = value as Record<string, unknown> | null;
  const notes = Array.isArray(result?.["notes"])
    ? result["notes"].filter((n): n is string => typeof n === "string")
    : [];
  if (result?.["ok"] === true && typeof result["svg"] === "string") return { ok: true, svg: result["svg"], notes };
  const reason = result?.["reason"];
  return {
    ok: false,
    reason:
      reason === "timeout" || reason === "limit" || reason === "syntax" || reason === "engine" ? reason : "engine",
    error: typeof result?.["error"] === "string" ? result["error"].slice(0, 2000) : "The renderer failed",
    notes,
  };
}
