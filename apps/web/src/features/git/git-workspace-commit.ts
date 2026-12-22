/** `commitFiles` for both hosts: what is checked before anything is written. */
import { GitProviderError, MAX_GIT_FILE_BYTES } from "./git-provider";
import {
  GitBranchMovedError,
  GitFilesChangedError,
  GitRateLimitError,
  MAX_COMMIT_FILES,
  type GitChangedFile,
  type GitCommitChange,
  type GitCommitResult,
  type GitFileChange,
  type GitGuard,
} from "./git-workspace";
import {
  drain,
  isSafeRepositoryPath,
  OBJECT_ID,
  RateLimited,
  throttle,
  utf8Length,
  type GitApi,
} from "./git-workspace-shared";

/** A path on the commit the change will be made on. `other` is a folder, link or submodule, or under a file. */
export type TargetState = { kind: "file"; blob: string; lastCommit?: string; mode?: string } | { kind: "other" };

export interface CommitHost {
  api: GitApi;
  name: string;
  /** Throws when the name is not usable as a branch. */
  checkBranch(branch: string): void;
  defaultBranch(): Promise<string>;
  head(branch: string): Promise<string>;
  /** Reads paths at a commit; undefined means there is nothing there. */
  reader(commit: string): Promise<(path: string) => Promise<TargetState | undefined>>;
  /** Makes the commit on top of `parent`, on the new or existing branch. */
  write(
    change: GitCommitChange,
    parent: string,
    before: ReadonlyMap<string, TargetState>,
  ): Promise<{ commit: string; guards: Map<string, GitGuard | null> }>;
}

/** Without it the default branch could be written to, so it is never guessed. */
export function checkedDefaultBranch(value: unknown, project: string): string {
  if (typeof value === "string" && value) return value;
  throw new GitProviderError("http", `The default branch of ${project} could not be read, so nothing was committed.`);
}

const invalid = (message: string) => new GitProviderError("invalid", message);

/** The path a change needs to find unchanged: the old one for a move; none for a new file. */
export const guardedPath = (change: GitFileChange): string | undefined =>
  change.kind === "create" ? undefined : change.kind === "move" ? change.previousPath : change.path;

function validate(host: CommitHost, change: GitCommitChange): { branch: string } {
  const { changes } = change;
  if (!change.message.trim()) throw invalid("Enter a commit message.");
  if (!changes.length) throw invalid("There are no changes to commit.");
  if (changes.length > MAX_COMMIT_FILES)
    throw invalid(`At most ${MAX_COMMIT_FILES} files can be committed at once; this change has ${changes.length}.`);
  const paths = new Set<string>();
  for (const file of changes) {
    for (const path of file.kind === "move" ? [file.previousPath, file.path] : [file.path]) {
      if (!isSafeRepositoryPath(path)) throw invalid(`${JSON.stringify(path)} is not a file path in a repository.`);
      if (paths.has(path)) throw invalid(`${path} is in the change more than once.`);
      paths.add(path);
    }
    const content = file.kind === "delete" ? undefined : file.content;
    if (content === undefined && (file.kind === "create" || file.kind === "update"))
      throw invalid(`There is no content for ${file.path}.`);
    if (content !== undefined) {
      if (/\p{Surrogate}/u.test(content)) throw invalid(`${file.path} contains text that is not valid Unicode.`);
      if (utf8Length(content) > MAX_GIT_FILE_BYTES)
        throw new GitProviderError("too-large", `${file.path} is over 1 MB, so it cannot be committed.`);
    }
    if (file.kind !== "create" && !file.expected?.blob && !file.expected?.version)
      throw invalid(`The version of ${guardedPath(file)} that was changed is not known.`);
  }
  for (const path of paths) {
    const parts = path.split("/");
    for (let end = 1; end < parts.length; end++)
      if (paths.has(parts.slice(0, end).join("/")))
        throw invalid(`${path} is inside a path that the change uses as a file.`);
  }
  const branch = change.branch ?? change.newBranch;
  host.checkBranch(branch);
  if (branch === change.baseBranch)
    throw invalid(`Changes are never committed to ${branch}, the branch that was opened. Choose another branch.`);
  const commit = change.branch === undefined ? change.fromCommit : change.expectedHead;
  if (!OBJECT_ID.test(commit)) throw invalid("The base commit is not a valid ID.");
  return { branch };
}

function changedMessage(name: string, files: GitChangedFile[]): string {
  const words = { changed: "changed", deleted: "deleted", exists: "already there" } as const;
  const list = files.map((file) => `${file.path} (${words[file.reason]})`).join(", ");
  return `Nothing was committed, because these files are not as expected on ${name}: ${list}.`;
}

export function filesChanged(host: CommitHost, change: GitCommitChange, files: GitChangedFile[]): GitFilesChangedError {
  return new GitFilesChangedError(
    change.branch === undefined ? "base" : "proposal",
    change.branch ?? change.baseBranch,
    files,
    changedMessage(host.name, files),
  );
}

export async function commitFiles(
  host: CommitHost,
  owner: string,
  repo: string,
  change: GitCommitChange,
): Promise<GitCommitResult> {
  const { branch } = validate(host, change);
  const run = throttle(host.api, undefined);
  if (branch === (await run(() => host.defaultBranch())))
    throw invalid(`Changes are never committed to ${branch}, the default branch of ${owner}/${repo}.`);
  const parent = change.branch === undefined ? change.fromCommit : await run(() => host.head(branch));
  const read = await run(() => host.reader(parent));

  const before = new Map<string, TargetState>();
  const queue = change.changes
    .flatMap((file) => (file.kind === "move" ? [file.previousPath, file.path] : [file.path]))
    .map((path) => async () => {
      const state = await run(() => read(path));
      if (state) before.set(path, state);
    });
  await drain(queue);

  const moved: GitChangedFile[] = [];
  for (const file of change.changes) {
    const from = guardedPath(file);
    if (file.kind !== "create") {
      const state = before.get(from!);
      const { blob, version } = file.expected;
      if (!state) moved.push({ path: from!, reason: "deleted" });
      else if (
        state.kind !== "file" ||
        !((blob && state.blob === blob) || (version && (state.lastCommit ?? state.blob) === version))
      )
        moved.push({ path: from!, reason: "changed" });
    }
    if ((file.kind === "create" || file.kind === "move") && before.has(file.path))
      moved.push({ path: file.path, reason: "exists" });
  }
  if (moved.length) throw filesChanged(host, change, moved);
  // Read again just before writing: on GitLab nothing else ties the commit to the head that was expected.
  if (change.branch !== undefined && (await run(() => host.head(branch))) !== change.expectedHead)
    throw new GitBranchMovedError(branch);

  try {
    const { commit, guards } = await host.write(change, parent, before);
    return { commit, branch, guards };
  } catch (error) {
    // A write is not repeated after a rate limit; the caller is told when it ends.
    if (error instanceof RateLimited)
      throw new GitRateLimitError(error.error.message, error.resetAt, error.error.status);
    throw error;
  }
}
