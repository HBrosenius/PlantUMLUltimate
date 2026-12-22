/** What GitHub and GitLab share in the repository workspace calls: paths, limits, waiting and the queue. */
import { GitProviderError, isPlantUmlFileName } from "./git-provider";
import {
  GitRateLimitError,
  MAX_GIT_CONCURRENCY,
  MAX_RATE_LIMIT_RETRIES,
  MAX_RATE_LIMIT_WAIT_MS,
  MAX_WORKSPACE_FILES,
  type GitClock,
  type GitTreeFile,
} from "./git-workspace";

export type Json = Record<string, unknown>;

export const asString = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);
export const asObject = (value: unknown): Json | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : undefined;

export const OBJECT_ID = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

/**
 * Whether a path from a repository may be used. Looser than `validateProjectPath`, which also refuses names
 * that are fine in Git: only what could climb out of a folder or hide in a message is refused.
 */
export function isSafeRepositoryPath(path: string): boolean {
  if (/[\\\p{Cc}]/u.test(path)) return false;
  return path.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

/** The folder without outer slashes; "" for the whole repository. */
export function checkedFolder(folder: string | undefined): string {
  const trimmed = (folder ?? "").replace(/^\/+|\/+$/g, "");
  if (trimmed && !isSafeRepositoryPath(trimmed))
    throw new GitProviderError("unsupported", `${folder} is not a folder in a repository.`);
  return trimmed;
}

export interface RawTreeEntry {
  path: unknown;
  type: unknown;
  mode: unknown;
  id: unknown;
  size?: unknown;
}

/** Keeps the PlantUML files of a tree: no symbolic links (mode 120000), submodules or unsafe paths. */
export function treeCollector(prefix = "") {
  const files: GitTreeFile[] = [];
  const result = { files, tooMany: false, skippedUnsafe: 0 };
  return {
    result,
    add(entry: RawTreeEntry) {
      const path = asString(entry.path);
      const blob = asString(entry.id);
      if (entry.type !== "blob" || entry.mode === "120000" || entry.mode === "160000") return;
      if (path === undefined || !blob || !OBJECT_ID.test(blob) || !isPlantUmlFileName(path)) return;
      const full = prefix ? `${prefix}/${path}` : path;
      if (!isSafeRepositoryPath(full)) result.skippedUnsafe++;
      else if (files.length >= MAX_WORKSPACE_FILES) result.tooMany = true;
      else files.push({ path: full, blob, ...(typeof entry.size === "number" ? { size: entry.size } : {}) });
    },
  };
}

export const utf8Length = (text: string) => new TextEncoder().encode(text).length;

/** Git's ID of a blob with these bytes (SHA-1, or SHA-256 when the repository's IDs are that long). */
export async function gitBlobId(text: string, idLength = 40): Promise<string> {
  const body = new TextEncoder().encode(text);
  const header = new TextEncoder().encode(`blob ${body.length}\0`);
  const bytes = new Uint8Array(header.length + body.length);
  bytes.set(header);
  bytes.set(body, header.length);
  const digest = await crypto.subtle.digest(idLength === 64 ? "SHA-256" : "SHA-1", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export const systemClock: GitClock = {
  now: () => Date.now(),
  sleep: (ms, signal) =>
    new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(signal.reason as Error);
      const onAbort = () => {
        clearTimeout(timer);
        reject(signal!.reason as Error);
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      signal?.addEventListener("abort", onAbort, { once: true });
    }),
};

/** Thrown inside a throttled request when the host answers that a rate limit was reached. */
export class RateLimited {
  constructor(
    readonly error: GitProviderError,
    readonly waitMs: number | undefined,
    readonly resetAt: number | undefined,
  ) {}
}

/** How long the host asks to wait: `Retry-After`, or the reset time once nothing is left of the limit. */
export function rateLimitFrom(response: Response, error: GitProviderError, now: number): RateLimited {
  const header = (name: string) => response.headers.get(name);
  const retryAfter = header("retry-after");
  let resetAt: number | undefined;
  if (retryAfter !== null) {
    const seconds = Number(retryAfter);
    const at = Number.isFinite(seconds) ? now + seconds * 1000 : Date.parse(retryAfter);
    if (Number.isFinite(at)) resetAt = at;
  }
  const spent = header("x-ratelimit-remaining") === "0" || header("ratelimit-remaining") === "0";
  if (resetAt === undefined && (spent || response.status === 429)) {
    const reset = Number(header("x-ratelimit-reset") ?? header("ratelimit-reset"));
    if (Number.isFinite(reset) && reset > 0) resetAt = reset * 1000;
  }
  return new RateLimited(error, resetAt === undefined ? undefined : Math.max(0, resetAt - now), resetAt);
}

/** The requests of one call: short rate limits are waited out, and after a long one nothing more is sent. */
export function throttle(
  { clock = systemClock, unreadableWaits }: Pick<GitApi, "clock" | "unreadableWaits">,
  signal: AbortSignal | undefined,
) {
  let pausedUntil = 0;
  let halted: GitRateLimitError | undefined;
  return async function run<T>(attempt: () => Promise<T>): Promise<T> {
    for (let retry = 0; ; retry++) {
      signal?.throwIfAborted();
      const pause = pausedUntil - clock.now();
      if (pause > 0) await clock.sleep(pause, signal);
      if (halted) throw halted;
      try {
        const value = await attempt();
        signal?.throwIfAborted();
        return value;
      } catch (error) {
        signal?.throwIfAborted();
        if (!(error instanceof RateLimited)) throw error;
        const waitMs = error.waitMs ?? (error.error.status === 429 ? unreadableWaits?.[retry] : undefined);
        if (waitMs === undefined || waitMs > MAX_RATE_LIMIT_WAIT_MS || retry >= MAX_RATE_LIMIT_RETRIES) {
          halted = new GitRateLimitError(error.error.message, error.resetAt, error.error.status);
          throw halted;
        }
        pausedUntil = Math.max(pausedUntil, clock.now() + waitMs);
        await clock.sleep(waitMs, signal);
      }
    }
  };
}

/** Runs queued tasks, at most `MAX_GIT_CONCURRENCY` at a time. A task may queue more. */
export async function drain(queue: Array<() => Promise<void>>): Promise<void> {
  const running = new Set<Promise<void>>();
  try {
    while (queue.length || running.size) {
      while (queue.length && running.size < MAX_GIT_CONCURRENCY) {
        const task: Promise<void> = queue.shift()!().finally(() => running.delete(task));
        running.add(task);
      }
      await Promise.race(running);
    }
  } finally {
    queue.length = 0;
  }
}

/** What both host modules need from their client: its authenticated fetch and its error mapping. */
export interface GitApi {
  send(method: string, path: string, body?: Json, signal?: AbortSignal): Promise<Response>;
  failure(response: Response, what: string, write: boolean): Promise<GitProviderError>;
  /** Left out outside tests. */
  clock?: GitClock | undefined;
  /** How long to wait, try by try, after a 429 that gives no time the browser can read. */
  unreadableWaits?: readonly number[] | undefined;
}

export interface ApiAnswer {
  data: unknown;
  response: Response;
}

/** One request with the client's headers and error mapping; a rate limit is thrown as `RateLimited`. */
export async function call(
  api: GitApi,
  what: string,
  method: string,
  path: string,
  body?: Json,
  signal?: AbortSignal,
): Promise<ApiAnswer> {
  const response = await api.send(method, path, body, signal);
  if (!response.ok) {
    const error = await api.failure(response, what, method !== "GET" && method !== "HEAD");
    if (error.kind === "rate-limited") throw rateLimitFrom(response, error, (api.clock ?? systemClock).now());
    throw error;
  }
  if (method === "HEAD") return { data: undefined, response };
  try {
    return { data: (await response.json()) as unknown, response };
  } catch {
    signal?.throwIfAborted();
    throw new GitProviderError("http", `The answer for ${what} could not be read.`, response.status);
  }
}
