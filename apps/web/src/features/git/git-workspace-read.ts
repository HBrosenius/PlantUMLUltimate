/**
 * `readFiles` for both hosts: batches of a bulk (GraphQL) query, one-file reading when the host refuses it,
 * and the checks that make sure a returned text really is the file that was asked for.
 */
import { decodeUtf8Bytes, GitProviderError, MAX_GIT_FILE_BYTES } from "./git-provider";
import {
  GitRateLimitError,
  MAX_WORKSPACE_BYTES,
  type GitReadFailureReason,
  type GitReadOptions,
  type GitReadResult,
  type GitTreeFile,
} from "./git-workspace";
import {
  asObject,
  asString,
  drain,
  gitBlobId,
  OBJECT_ID,
  rateLimitFrom,
  systemClock,
  throttle,
  utf8Length,
  type GitApi,
  type Json,
} from "./git-workspace-shared";

/** What the bulk query said about one file. */
export interface BulkBlob {
  oid: string | undefined;
  size: number | undefined;
  text: string | undefined;
  binary: boolean;
  truncated: boolean;
}

/** One file read on its own: its exact bytes. */
export interface SingleBlob {
  oid: string;
  size: number;
  bytes: () => Uint8Array;
}

export interface ReadHost {
  api: GitApi;
  /** "GitHub" or "GitLab". */
  name: string;
  what: string;
  graphqlPath: string;
  /** The files of one query each. */
  batches(files: GitTreeFile[]): GitTreeFile[][];
  query(batch: GitTreeFile[]): Json;
  /** The answers by path, or undefined when `data` does not describe the repository at all. */
  parse(batch: GitTreeFile[], data: Json): Map<string, BulkBlob> | undefined;
  readOne(file: GitTreeFile, signal: AbortSignal | undefined): Promise<SingleBlob>;
}

type BulkAnswer =
  | { kind: "ok"; blobs: Map<string, BulkBlob>; partial: boolean }
  /** The bulk query is not available to this token or server. */
  | { kind: "refused" }
  /** The query failed in a way a smaller batch may avoid. */
  | { kind: "smaller" };

async function bulk(host: ReadHost, batch: GitTreeFile[], signal: AbortSignal | undefined): Promise<BulkAnswer> {
  const response = await host.api.send("POST", host.graphqlPath, host.query(batch), signal);
  if (!response.ok) {
    const error = await host.api.failure(response, host.what, false);
    if (error.kind === "rate-limited") throw rateLimitFrom(response, error, (host.api.clock ?? systemClock).now());
    if (error.kind === "unauthorized") throw error;
    // 413 and 5xx are what a query that is too large or too slow gets.
    return response.status === 413 || response.status >= 500 ? { kind: "smaller" } : { kind: "refused" };
  }
  let body: Json | undefined;
  try {
    body = asObject(await response.json());
  } catch {
    signal?.throwIfAborted();
  }
  if (!body) return { kind: "refused" };
  const errors = (Array.isArray(body.errors) ? body.errors : []).map((entry) => asObject(entry) ?? {});
  const types = errors.map((error) => asString(error.type) ?? asString(asObject(error.extensions)?.code) ?? "");
  if (
    types.includes("RATE_LIMITED") ||
    errors.some((error) => /rate limit/i.test(asString(error.message) ?? "") && !body.data)
  ) {
    const limited = new GitProviderError("rate-limited", `${host.name}'s rate limit was reached.`, response.status);
    throw rateLimitFrom(response, limited, (host.api.clock ?? systemClock).now());
  }
  const data = asObject(body.data);
  const blobs = data && host.parse(batch, data);
  if (blobs) return { kind: "ok", blobs, partial: errors.length > 0 };
  // No repository in the answer. Errors about the query itself (complexity, size, time) go away with a smaller one.
  return errors.length && !types.some((type) => /FORBIDDEN|NOT_FOUND|SCOPE/i.test(type))
    ? { kind: "smaller" }
    : { kind: "refused" };
}

export async function readFiles(
  host: ReadHost,
  commit: string,
  requested: GitTreeFile[],
  { signal, onProgress }: GitReadOptions = {},
): Promise<GitReadResult> {
  if (!OBJECT_ID.test(commit)) throw new GitProviderError("unsupported", "The commit is not a valid ID.");
  const wanted = [...new Map(requested.map((file) => [file.path, file])).values()];
  const result: GitReadResult = { commit, files: new Map(), failures: new Map(), unread: [], slow: false };
  const run = throttle(host.api, signal);
  const queue: Array<() => Promise<void>> = [];
  let bytes = 0;
  let done = 0;

  const progress = () => onProgress?.(++done, wanted.length);
  const fail = (file: GitTreeFile, reason: GitReadFailureReason, detail?: string) => {
    const messages: Record<GitReadFailureReason, string> = {
      "too-large": `${file.path} is over 1 MB, so it is not opened.`,
      "not-text": `${file.path} is not UTF-8 text, so it cannot be opened as a diagram.`,
      missing: `${file.path} was not found on ${host.name}.`,
      truncated: `${host.name} did not send all of ${file.path}.`,
      mismatch: `${host.name} sent a different version of ${file.path} than the one listed.`,
      error: `${file.path} could not be read from ${host.name}.`,
    };
    result.failures.set(file.path, { reason, message: detail ?? messages[reason] });
    progress();
  };

  /** Keeps a text, unless the total would pass the limit; a leading byte order mark is dropped, as for one file. */
  const keep = (file: GitTreeFile, text: string) => {
    const content = text.startsWith("\ufeff") ? text.slice(1) : text;
    const length = utf8Length(content);
    // Past the size limit nothing more is kept; what arrives after a rate limit still is.
    if (result.stopped?.reason === "size-limit") return;
    if (bytes + length > MAX_WORKSPACE_BYTES) {
      result.stopped = {
        reason: "size-limit",
        message: `More than ${MAX_WORKSPACE_BYTES / 1_000_000} MB of diagram text. Open a folder instead of the whole repository.`,
      };
      return;
    }
    bytes += length;
    result.files.set(file.path, { content, blob: file.blob });
    progress();
  };

  /** Runs one request; a long rate limit stops the call, another failure is recorded for its files. */
  const task = (files: GitTreeFile[], work: () => Promise<void>) => async () => {
    if (result.stopped) return;
    try {
      await run(work);
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof GitRateLimitError) {
        result.stopped ??= { reason: "rate-limited", message: error.message, resetAt: error.resetAt };
        return;
      }
      if (!(error instanceof GitProviderError) || error.kind === "unauthorized") throw error;
      const reason = error.kind === "not-found" ? "missing" : "error";
      for (const file of files) fail(file, reason, reason === "missing" ? undefined : error.message);
    }
  };

  /** `cut`: the bulk query did not give the whole file, so failing to get it here is reported as that. */
  const single = (file: GitTreeFile, cut = false) =>
    task([file], async () => {
      let blob: SingleBlob;
      try {
        blob = await host.readOne(file, signal);
      } catch (error) {
        if (cut && error instanceof GitProviderError && error.kind === "unsupported") return fail(file, "truncated");
        throw error;
      }
      if (blob.oid !== file.blob) return fail(file, "mismatch");
      if (blob.size > MAX_GIT_FILE_BYTES) return fail(file, "too-large");
      const content = blob.bytes();
      if (content.length < blob.size) return fail(file, "truncated");
      let text: string;
      try {
        text = decodeUtf8Bytes(content);
      } catch {
        return fail(file, "not-text");
      }
      if (text.includes("\0")) return fail(file, "not-text");
      keep(file, text);
    });

  /**
   * The bulk query gives a decoded string, not bytes, and a host may replace or convert what is not UTF-8
   * without saying so. So the text is kept only when its Git blob ID is the listed one, with or without a byte
   * order mark: that proves it is exactly the file. Otherwise NUL or U+FFFD means binary or another encoding,
   * and anything else is read again as bytes, where decoding decides.
   */
  const check = async (file: GitTreeFile, blob: BulkBlob) => {
    if (blob.oid !== file.blob) return fail(file, "mismatch");
    if ((blob.size ?? 0) > MAX_GIT_FILE_BYTES) return fail(file, "too-large");
    if (blob.binary) return fail(file, "not-text");
    // GitHub cuts long texts off (from about 500 kB); the file read on its own is whole.
    if (blob.truncated || blob.text === undefined) {
      queue.push(single(file, true));
      return;
    }
    const { text } = blob;
    if (text.includes("\0")) return fail(file, "not-text");
    const length = file.blob.length;
    if ((await gitBlobId(text, length)) === file.blob || (await gitBlobId(`\ufeff${text}`, length)) === file.blob)
      keep(file, text);
    else if (text.includes("\ufffd")) fail(file, "not-text");
    else queue.push(single(file));
  };

  const batchTask = (batch: GitTreeFile[]): (() => Promise<void>) =>
    task(batch, async () => {
      // Decided by an earlier batch: do not ask again.
      if (result.slow) {
        queue.push(...batch.map((file) => single(file)));
        return;
      }
      const answer = await bulk(host, batch, signal);
      if (answer.kind === "smaller" && batch.length > 1) {
        const half = Math.ceil(batch.length / 2);
        queue.push(batchTask(batch.slice(0, half)), batchTask(batch.slice(half)));
        return;
      }
      if (answer.kind !== "ok") {
        result.slow = true;
        queue.push(...batch.map((file) => single(file)));
        return;
      }
      for (const file of batch) {
        const blob = answer.blobs.get(file.path);
        if (!blob) fail(file, answer.partial ? "error" : "missing");
        else await check(file, blob);
      }
    });

  const readable: GitTreeFile[] = [];
  for (const file of wanted) {
    // IDs go into queries and URLs, so anything else is never sent.
    if (!OBJECT_ID.test(file.blob)) fail(file, "error");
    else if ((file.size ?? 0) > MAX_GIT_FILE_BYTES) fail(file, "too-large");
    else readable.push(file);
  }
  queue.push(...host.batches(readable).map(batchTask));
  signal?.throwIfAborted();
  await drain(queue);
  signal?.throwIfAborted();
  if (result.stopped)
    result.unread = wanted
      .map((file) => file.path)
      .filter((path) => !result.files.has(path) && !result.failures.has(path));
  return result;
}
