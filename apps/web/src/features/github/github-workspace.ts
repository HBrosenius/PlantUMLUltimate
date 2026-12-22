/** The repository workspace calls on GitHub. Loaded on the first call, so it is not in the main bundle. */
import { GitProviderError } from "../git/git-provider";
import {
  GitBranchExistsError,
  GitBranchMovedError,
  type GitCommitChange,
  type GitCommitResult,
  type GitGuard,
  type GitListTreeOptions,
  type GitReadOptions,
  type GitReadResult,
  type GitTree,
  type GitTreeFile,
} from "../git/git-workspace";
import {
  checkedDefaultBranch,
  commitFiles as commit,
  filesChanged,
  guardedPath,
  type CommitHost,
} from "../git/git-workspace-commit";
import { readFiles as read, type BulkBlob, type ReadHost } from "../git/git-workspace-read";
import {
  asObject,
  asString,
  call,
  checkedFolder,
  gitBlobId,
  OBJECT_ID,
  throttle,
  treeCollector,
  type GitApi,
  type Json,
} from "../git/git-workspace-shared";

/** GraphQL blobs per query (W0: 213 in one query took a second and cost 1 point). */
export const GITHUB_BATCH_FILES = 100;
/** Known bytes per query, so that one query stays well within GitHub's ten seconds. */
export const GITHUB_BATCH_BYTES = 5_000_000;

export interface GitHubApi extends GitApi {
  repositoryBase(owner: string, repo: string): string;
  /** The branch name encoded for a ref path; throws when it is not a branch name. */
  branchRef(branch: string): string;
}

function entriesOf(data: unknown): Json[] {
  const tree = asObject(data)?.tree;
  if (!Array.isArray(tree)) throw new GitProviderError("http", "GitHub did not list the files.");
  return tree.map((entry) => asObject(entry) ?? {});
}

async function commitOf(api: GitHubApi, owner: string, repo: string, ref: string, signal?: AbortSignal) {
  if (OBJECT_ID.test(ref)) return ref;
  const what = `branch ${ref} in ${owner}/${repo}`;
  const path = `${api.repositoryBase(owner, repo)}/git/ref/heads/${api.branchRef(ref)}`;
  const { data } = await call(api, what, "GET", path, undefined, signal);
  const sha = asString(asObject(asObject(data)?.object)?.sha);
  if (!sha || !OBJECT_ID.test(sha))
    throw new GitProviderError("not-found", `${ref} is not a branch in ${owner}/${repo}.`, 404);
  return sha;
}

export async function listTree(
  api: GitHubApi,
  owner: string,
  repo: string,
  ref: string,
  { folder, signal }: GitListTreeOptions = {},
): Promise<GitTree> {
  const prefix = checkedFolder(folder);
  const run = throttle(api, signal);
  const commitId = await run(() => commitOf(api, owner, repo, ref, signal));
  const what = `the files of ${owner}/${repo} at ${ref}`;
  const tree = async (sha: string, recursive: boolean) => {
    const path = `${api.repositoryBase(owner, repo)}/git/trees/${sha}${recursive ? "?recursive=1" : ""}`;
    return (await run(() => call(api, what, "GET", path, undefined, signal))).data;
  };
  // Folder by folder, so that a repository too large to list at once still lists a folder of it.
  let sha = commitId;
  for (const segment of prefix ? prefix.split("/") : []) {
    const next = entriesOf(await tree(sha, false)).find((entry) => entry.path === segment && entry.type === "tree");
    const id = asString(next?.sha);
    if (!id || !OBJECT_ID.test(id))
      throw new GitProviderError("not-found", `${prefix} is not a folder in ${owner}/${repo} at ${ref}.`, 404);
    sha = id;
  }
  const data = await tree(sha, true);
  const collector = treeCollector(prefix);
  for (const entry of entriesOf(data))
    collector.add({ path: entry.path, type: entry.type, mode: entry.mode, id: entry.sha, size: entry.size });
  return { commit: commitId, truncated: asObject(data)?.truncated === true, ...collector.result };
}

function batches(files: GitTreeFile[]): GitTreeFile[][] {
  const result: GitTreeFile[][] = [];
  let batch: GitTreeFile[] = [];
  let bytes = 0;
  for (const file of files) {
    const size = file.size ?? 0;
    if (batch.length && (batch.length >= GITHUB_BATCH_FILES || bytes + size > GITHUB_BATCH_BYTES)) {
      result.push(batch);
      batch = [];
      bytes = 0;
    }
    batch.push(file);
    bytes += size;
  }
  if (batch.length) result.push(batch);
  return result;
}

export function readFiles(
  api: GitHubApi,
  owner: string,
  repo: string,
  commitId: string,
  files: GitTreeFile[],
  options?: GitReadOptions,
): Promise<GitReadResult> {
  const base = api.repositoryBase(owner, repo);
  const what = `the files of ${owner}/${repo}`;
  const host: ReadHost = {
    api,
    name: "GitHub",
    what,
    graphqlPath: "/graphql",
    batches,
    // Object IDs go in as variables; only the generated names are part of the query text.
    query: (batch) => ({
      query: `query($owner:String!,$name:String!,${batch.map((_, i) => `$o${i}:GitObjectID!`).join(",")}){repository(owner:$owner,name:$name){${batch
        .map((_, i) => `b${i}:object(oid:$o${i}){... on Blob{oid byteSize isBinary isTruncated text}}`)
        .join(" ")}}}`,
      variables: { owner, name: repo, ...Object.fromEntries(batch.map((file, i) => [`o${i}`, file.blob])) },
    }),
    parse: (batch, data) => {
      const repository = asObject(data.repository);
      if (!repository) return undefined;
      const blobs = new Map<string, BulkBlob>();
      batch.forEach((file, i) => {
        const raw = asObject(repository[`b${i}`]);
        if (!raw) return;
        blobs.set(file.path, {
          oid: asString(raw.oid),
          size: typeof raw.byteSize === "number" ? raw.byteSize : undefined,
          text: asString(raw.text),
          binary: raw.isBinary === true || (raw.isBinary === null && raw.text === null),
          truncated: raw.isTruncated === true,
        });
      });
      return blobs;
    },
    readOne: async (file, signal) => {
      const { data } = await call(api, file.path, "GET", `${base}/git/blobs/${file.blob}`, undefined, signal);
      const raw = asObject(data);
      const content = asString(raw?.content);
      if (content === undefined || raw?.encoding !== "base64")
        throw new GitProviderError("unsupported", `GitHub did not return the content of ${file.path}.`);
      return {
        oid: asString(raw.sha) ?? "",
        size: typeof raw.size === "number" ? raw.size : 0,
        bytes: () => Uint8Array.from(atob(content.replace(/\s/g, "")), (character) => character.charCodeAt(0)),
      };
    },
  };
  return read(host, commitId, files, options);
}

export function commitFiles(
  api: GitHubApi,
  owner: string,
  repo: string,
  change: GitCommitChange,
): Promise<GitCommitResult> {
  const base = api.repositoryBase(owner, repo);
  const name = `${owner}/${repo}`;
  const get = async (path: string, what: string) => asObject((await call(api, what, "GET", path)).data) ?? {};
  const post = async (method: string, path: string, what: string, body: Json) =>
    asObject((await call(api, what, method, path, body)).data) ?? {};
  const madeId = (data: Json) => {
    const sha = asString(data.sha);
    if (!sha || !OBJECT_ID.test(sha)) throw new GitProviderError("http", "GitHub did not confirm the commit.");
    return sha;
  };
  let baseTree = "";

  const host: CommitHost = {
    api,
    name: "GitHub",
    checkBranch: (branch) => void api.branchRef(branch),
    defaultBranch: async () => checkedDefaultBranch((await get(base, name)).default_branch, name),
    head: (branch) => commitOf(api, owner, repo, branch),
    async reader(parent) {
      const commitData = await get(`${base}/git/commits/${parent}`, `commit ${parent} in ${name}`);
      baseTree = asString(asObject(commitData.tree)?.sha) ?? "";
      if (!OBJECT_ID.test(baseTree)) throw new GitProviderError("http", "GitHub did not describe the base commit.");
      // One folder at a time: it gives the file mode, and is never cut off the way a whole large tree is.
      const trees = new Map<string, Promise<Json[]>>();
      const entries = (sha: string) => {
        let listed = trees.get(sha);
        if (!listed) {
          listed = call(api, `the files of ${name}`, "GET", `${base}/git/trees/${sha}`).then(({ data }) =>
            entriesOf(data),
          );
          trees.set(sha, listed);
          listed.catch(() => trees.delete(sha));
        }
        return listed;
      };
      return async (path) => {
        const segments = path.split("/");
        let sha = baseTree;
        for (let index = 0; index < segments.length; index++) {
          const entry = (await entries(sha)).find((candidate) => candidate.path === segments[index]);
          if (!entry) return undefined;
          const id = asString(entry.sha);
          const mode = asString(entry.mode);
          if (index === segments.length - 1)
            return entry.type === "blob" && id && mode && mode !== "120000"
              ? { kind: "file", blob: id, mode }
              : { kind: "other" };
          if (entry.type !== "tree" || !id) return { kind: "other" };
          sha = id;
        }
        return undefined;
      };
    },
    async write(change, parent, before) {
      const what = `${change.changes.length} files in ${name}`;
      const branch = change.branch ?? change.newBranch;
      const tree: Json[] = [];
      const guards = new Map<string, GitGuard | null>();
      for (const file of change.changes) {
        const from = guardedPath(file);
        const state = from === undefined ? undefined : before.get(from);
        const old = state?.kind === "file" ? state : undefined;
        // The mode is kept, so that an executable file stays executable.
        const entry = { mode: old?.mode ?? "100644", type: "blob" };
        if (file.kind === "delete") {
          tree.push({ path: file.path, ...entry, sha: null });
          guards.set(file.path, null);
          continue;
        }
        if (file.kind === "move") {
          tree.push({ path: file.previousPath, ...entry, sha: null });
          guards.set(file.previousPath, null);
        }
        const content = file.content;
        const blob = content === undefined ? old!.blob : await gitBlobId(content, parent.length);
        tree.push({ path: file.path, ...entry, ...(content === undefined ? { sha: blob } : { content }) });
        guards.set(file.path, { blob, version: blob });
      }
      // Until a branch points at it, a tree or commit is unreachable: a later step that fails leaves nothing
      // anyone can see, and GitHub removes such objects in time.
      let treeSha: string;
      try {
        treeSha = madeId(await post("POST", `${base}/git/trees`, what, { base_tree: baseTree, tree }));
      } catch (error) {
        if (!(error instanceof GitProviderError && /BadObjectState/i.test(error.message))) throw error;
        const gone = change.changes.flatMap((file) =>
          file.kind === "delete" || file.kind === "move"
            ? [{ path: guardedPath(file)!, reason: "deleted" as const }]
            : [],
        );
        throw filesChanged(host, change, gone);
      }
      const commitSha = madeId(
        await post("POST", `${base}/git/commits`, what, {
          message: change.message,
          tree: treeSha,
          parents: [parent],
        }),
      );
      try {
        if (change.branch === undefined)
          await post("POST", `${base}/git/refs`, `branch ${branch} in ${name}`, {
            ref: `refs/heads/${branch}`,
            sha: commitSha,
          });
        else
          await post("PATCH", `${base}/git/refs/heads/${api.branchRef(branch)}`, `branch ${branch} in ${name}`, {
            sha: commitSha,
            force: false,
          });
      } catch (error) {
        if (!(error instanceof GitProviderError)) throw error;
        if (/reference already exists/i.test(error.message)) throw new GitBranchExistsError(branch);
        if (/not a fast forward|reference does not exist/i.test(error.message)) throw new GitBranchMovedError(branch);
        throw error;
      }
      return { commit: commitSha, guards };
    },
  };
  return commit(host, owner, repo, change);
}
