/**
 * The repository workspace's calls on a Git host (`listTree`, `readFiles`, `commitFiles` on `GitProvider`):
 * their inputs, results, limits and typed errors. Kept apart from `git-provider.ts` so that none of it is in
 * the main bundle; the code itself is loaded on the first call.
 */
import { GitProviderError } from "./git-provider";
import { UpstreamChangedError } from "./git-propose";

/** At most this many PlantUML files are listed for one workspace; more sets `tooMany`. */
export const MAX_WORKSPACE_FILES = 1_000;
/** At most this much file text (UTF-8 bytes) is read by one `readFiles` call. */
export const MAX_WORKSPACE_BYTES = 20_000_000;
/** At most this many files in one commit. */
export const MAX_COMMIT_FILES = 100;
/** At most this many requests of one call run at a time. */
export const MAX_GIT_CONCURRENCY = 6;
/** A rate limit is waited out only when the host asks for at most this long; otherwise the call stops. */
export const MAX_RATE_LIMIT_WAIT_MS = 30_000;
/** How many times one request is repeated after waiting for a rate limit. */
export const MAX_RATE_LIMIT_RETRIES = 2;

/** Injected in tests so that waiting for a rate limit takes no time. */
export interface GitClock {
  now(): number;
  /** Resolves after `ms`, or rejects with the signal's reason as soon as it aborts. */
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
}

export interface GitTreeFile {
  /** From the repository root, also when a folder was asked for. */
  path: string;
  blob: string;
  /** In bytes. GitHub gives it; GitLab's tree does not. */
  size?: number;
}

export interface GitTree {
  /** The commit everything was read at; pass it to `readFiles`. */
  commit: string;
  files: GitTreeFile[];
  /** The host did not list the whole tree, so files may be missing. Ask for a folder. */
  truncated: boolean;
  /** There are more than `MAX_WORKSPACE_FILES` PlantUML files; only that many are in `files`. */
  tooMany: boolean;
  /** PlantUML files left out because their path is not safe to use. */
  skippedUnsafe: number;
}

export interface GitListTreeOptions {
  folder?: string | undefined;
  signal?: AbortSignal | undefined;
}

export interface GitReadOptions {
  signal?: AbortSignal | undefined;
  /** `done` files (read or failed) of `total`. */
  onProgress?: ((done: number, total: number) => void) | undefined;
}

export interface GitContent {
  content: string;
  blob: string;
}

export type GitReadFailureReason =
  /** Over `MAX_GIT_FILE_BYTES`. */
  | "too-large"
  /** Binary, or not UTF-8. */
  | "not-text"
  /** The host has no such file or blob. */
  | "missing"
  /** The host would not send all of it. */
  | "truncated"
  /** The host sent a different blob than the one asked for. */
  | "mismatch"
  /** The request for it failed. */
  | "error";

export interface GitReadFailure {
  reason: GitReadFailureReason;
  message: string;
}

export interface GitReadResult {
  commit: string;
  /** Keyed by path. */
  files: Map<string, GitContent>;
  failures: Map<string, GitReadFailure>;
  /** Paths that were not tried because the call stopped early; empty unless `stopped` is set. */
  unread: string[];
  stopped?: { reason: "rate-limited" | "size-limit"; message: string; resetAt?: number | undefined };
  /** True when the host refused the bulk query and files were read one at a time. */
  slow: boolean;
}

/**
 * What a file is expected to be before it is overwritten. `blob` is what the tree gives. `version` is the
 * host's own guard: GitHub's blob SHA, GitLab's last commit ID for the file. One of them must match.
 */
export interface GitGuard {
  blob?: string | undefined;
  version?: string | undefined;
}

export type GitFileChange =
  | { kind: "create"; path: string; content: string }
  | { kind: "update"; path: string; content: string; expected: GitGuard }
  | { kind: "delete"; path: string; expected: GitGuard }
  /** `expected` is about `previousPath`; `path` must not exist. Leave `content` out to keep it unchanged. */
  | { kind: "move"; path: string; previousPath: string; content?: string | undefined; expected: GitGuard };

export type GitCommitTarget = {
  /** The branch the workspace was opened on. It is never written to. */
  baseBranch: string;
} & (
  | { newBranch: string; fromCommit: string; branch?: undefined }
  | { branch: string; expectedHead: string; newBranch?: undefined }
);

export type GitCommitChange = GitCommitTarget & { message: string; changes: GitFileChange[] };

export interface GitCommitResult {
  commit: string;
  branch: string;
  /** The new guard for every path in the change; null when the path no longer exists. */
  guards: Map<string, GitGuard | null>;
}

export class GitRateLimitError extends GitProviderError {
  constructor(
    message: string,
    /** When the limit ends, in milliseconds since 1970, if the host said. */
    readonly resetAt: number | undefined,
    status?: number,
  ) {
    super("rate-limited", message, status);
    this.name = "GitRateLimitError";
  }
}

export interface GitChangedFile {
  path: string;
  reason: "changed" | "deleted" | "exists";
}

/** Some files are not what the change was made against, so nothing was committed. */
export class GitFilesChangedError extends UpstreamChangedError {
  constructor(
    target: "base" | "proposal",
    branch: string,
    readonly files: GitChangedFile[],
    message: string,
  ) {
    super(target, branch, message);
    this.name = "GitFilesChangedError";
  }
}

/** The proposal branch moved (or is gone), so nothing was committed to it. */
export class GitBranchMovedError extends UpstreamChangedError {
  constructor(branch: string) {
    super(
      "proposal",
      branch,
      `${branch} has moved since it was last read, so nothing was committed. Read the branch again before proposing.`,
    );
    this.name = "GitBranchMovedError";
  }
}

export class GitBranchExistsError extends GitProviderError {
  constructor(branch: string) {
    super("invalid", `A branch named ${branch} already exists. Choose another name.`, 422);
    this.name = "GitBranchExistsError";
  }
}
