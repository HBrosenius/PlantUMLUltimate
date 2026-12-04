import { execFile } from "node:child_process";

/**
 * Every Git call in the CLI goes through `runGit`: `execFile` with an argument array, never a shell, never a
 * string-built command. Git is only ever asked to read the local repository; the CLI makes no network call.
 */
export class GitError extends Error {
  readonly code: "not-found" | "too-large" | "failed";
  constructor(code: "not-found" | "too-large" | "failed", message: string) {
    super(message);
    this.name = "GitError";
    this.code = code;
  }
}

const LISTING_BYTES = 64 * 1024 * 1024;

/** The child environment: no `GIT_*` variable from the caller can point Git at another repository or tool. */
function gitEnvironment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.toUpperCase().startsWith("GIT_")) env[key] = value;
  }
  env["GIT_TERMINAL_PROMPT"] = "0";
  env["GIT_OPTIONAL_LOCKS"] = "0";
  return env;
}

export function runGit(cwd: string, args: readonly string[], maxBuffer = LISTING_BYTES): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    execFile(
      "git",
      ["-c", "core.fsmonitor=false", ...args],
      { cwd, maxBuffer, encoding: "buffer", windowsHide: true, env: gitEnvironment() },
      (error, stdout, stderr) => {
        if (!error) {
          resolve(stdout);
          return;
        }
        const code = (error as NodeJS.ErrnoException).code;
        if (code === "ENOENT") reject(new GitError("not-found", "git was not found on PATH"));
        else if (code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER")
          reject(new GitError("too-large", "git output too large"));
        else reject(new GitError("failed", stderr.toString("utf8").trim().split("\n")[0] || "git failed"));
      },
    );
  });
}

async function gitText(cwd: string, args: readonly string[]): Promise<string> {
  return (await runGit(cwd, args)).toString("utf8");
}

function nulSeparated(text: string): string[] {
  return text.split("\0").filter((item) => item.length > 0);
}

/** The repository's top-level directory, or undefined outside a Git working tree. */
export async function repositoryRoot(cwd: string): Promise<string | undefined> {
  try {
    const top = (await gitText(cwd, ["rev-parse", "--show-toplevel"])).trim();
    return top || undefined;
  } catch (error) {
    if (error instanceof GitError && error.code === "not-found") throw error;
    return undefined;
  }
}

/** Resolve a ref to a full commit id. The id (hex only) is what later calls use, never the user's text. */
export async function resolveCommit(cwd: string, ref: string): Promise<string | undefined> {
  try {
    const id = (await gitText(cwd, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`])).trim();
    return /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(id) ? id : undefined;
  } catch (error) {
    if (error instanceof GitError && error.code === "not-found") throw error;
    return undefined;
  }
}

/** Tracked and untracked-but-not-ignored files of the working tree (so `.gitignore` is respected). */
export async function listWorkingTree(root: string): Promise<string[]> {
  const listing = await gitText(root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]);
  return [...new Set(nulSeparated(listing))];
}

export async function listUntracked(root: string): Promise<string[]> {
  return nulSeparated(await gitText(root, ["ls-files", "-z", "--others", "--exclude-standard"]));
}

export async function listCommitTree(root: string, commit: string): Promise<string[]> {
  return nulSeparated(await gitText(root, ["ls-tree", "-r", "-z", "--name-only", "--full-tree", commit]));
}

export type RawStatus = "A" | "M" | "D" | "R" | "T";

export interface RawChange {
  status: RawStatus;
  path: string;
  oldPath?: string;
}

/**
 * `git diff --raw -z -M` between a base commit and either a head commit or the working tree. External diff
 * programs and text conversion filters are switched off.
 */
export async function diffChanges(root: string, base: string, head: string | undefined): Promise<RawChange[]> {
  const args = ["diff", "--raw", "-z", "-M", "--no-abbrev", "--no-ext-diff", "--no-textconv", "--end-of-options", base];
  if (head) args.push(head);
  args.push("--");
  const tokens = (await gitText(root, args)).split("\0");
  const changes: RawChange[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const meta = tokens[index]!;
    if (!meta.startsWith(":")) continue;
    const letter = meta.slice(meta.lastIndexOf(" ") + 1).charAt(0);
    if (letter === "R" || letter === "C") {
      const oldPath = tokens[index + 1];
      const path = tokens[index + 2];
      index += 2;
      if (oldPath === undefined || path === undefined) continue;
      changes.push(letter === "R" ? { status: "R", path, oldPath } : { status: "A", path });
    } else {
      const path = tokens[index + 1];
      index += 1;
      if (path === undefined) continue;
      if (letter === "A" || letter === "M" || letter === "D" || letter === "T") changes.push({ status: letter, path });
    }
  }
  return changes;
}

/** The content of a file at a commit, or undefined when it does not exist there. `too-large` past `limit` bytes. */
export async function readBlob(
  root: string,
  commit: string,
  path: string,
  limit: number,
): Promise<Buffer | "too-large" | undefined> {
  try {
    return await runGit(root, ["cat-file", "blob", `${commit}:${path}`], limit + 1).then((buffer) =>
      buffer.length > limit ? "too-large" : buffer,
    );
  } catch (error) {
    if (error instanceof GitError && error.code === "too-large") return "too-large";
    if (error instanceof GitError && error.code === "not-found") throw error;
    return undefined;
  }
}
