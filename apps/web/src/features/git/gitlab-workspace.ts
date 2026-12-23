/**
 * The repository workspace calls on GitLab. Loaded on the first call, so it is not in the main bundle.
 *
 * What is marked ASSUMPTION has not been checked against a real server with a token.
 */
import { encodeBase64Utf8, GitProviderError } from "./git-provider";
import {
  GitBranchExistsError,
  type GitChangedFile,
  type GitCommitChange,
  type GitCommitResult,
  type GitGuard,
  type GitListTreeOptions,
  type GitReadOptions,
  type GitReadResult,
  type GitTree,
  type GitTreeFile,
} from "./git-workspace";
import {
  checkedDefaultBranch,
  commitFiles as commit,
  filesChanged,
  guardedPath,
  type CommitHost,
} from "./git-workspace-commit";
import { readFiles as read, type BulkBlob, type ReadHost } from "./git-workspace-read";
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
} from "./git-workspace-shared";

/** At most this many pages of 100 tree entries are read; more reports the tree as truncated. */
export const MAX_GITLAB_TREE_PAGES = 200;
/** GraphQL paths per query: 100 are refused for complexity (W0). */
export const GITLAB_BATCH_FILES = 50;
/** GitLab refuses queries over 10,000 characters; the query text and variables together stay under it. */
export const GITLAB_QUERY_CHARACTERS = 10_000;

export const GITLAB_BLOBS_QUERY =
  "query($project:ID!,$ref:String!,$paths:[String!]!){project(fullPath:$project){repository{blobs(ref:$ref,paths:$paths){nodes{path oid rawSize rawTextBlob}}}}}";

/**
 * gitlab.com does not let a browser read `Retry-After` or `RateLimit-*` (checked on 22 December 2026), so a
 * 429 there says nothing about how long to wait.
 */
export const GITLAB_UNREADABLE_WAITS = [15_000, 30_000] as const;

/** `send` takes a path under `<server>/api`, for example `/v4/user` or `/graphql`. */
export interface GitLabApi extends GitApi {
  server: string;
  /** `/projects/<encoded full path>`. */
  projectBase(owner: string, repo: string): string;
  filePath(path: string): string;
  branchName(branch: string): string;
  head(owner: string, repo: string, branch: string): Promise<string>;
}

const patient = (api: GitLabApi): GitLabApi => ({ ...api, unreadableWaits: GITLAB_UNREADABLE_WAITS });

/** A branch's commit, asked for here so that a rate limit can be waited out. */
async function headOf(api: GitLabApi, owner: string, repo: string, branch: string, signal?: AbortSignal) {
  const what = `branch ${branch} in ${owner}/${repo}`;
  const path = `/v4${api.projectBase(owner, repo)}/repository/branches/${api.branchName(branch)}`;
  try {
    const { data } = await call(api, what, "GET", path, undefined, signal);
    const id = asString(asObject(asObject(data)?.commit)?.id);
    if (id && OBJECT_ID.test(id)) return id;
  } catch (error) {
    if (!(error instanceof GitProviderError && error.kind === "not-found")) throw error;
  }
  // No such branch: the client's own call says why, for example that the project is empty.
  return api.head(owner, repo, branch);
}

/**
 * The query part of the `Link` header's next page, or undefined to stop. The link must be on this server and
 * lead to this project's tree (GitLab may name the project by its number). Only its query is used, on the path
 * built here, so the token cannot be sent anywhere a header names.
 */
function nextPage(response: Response, server: string, treePath: string): { search: string } | "foreign" | undefined {
  const link = /<([^>]*)>\s*;[^,]*\brel="?next"?/.exec(response.headers.get("link") ?? "")?.[1];
  if (link === undefined) return undefined;
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return "foreign";
  }
  const path = url.pathname.replace(/%2f/gi, "%2F");
  const ours = path === `/api/v4${treePath}` || /^\/api\/v4\/projects\/\d+\/repository\/tree$/.test(path);
  return url.origin === server && ours ? { search: url.search } : "foreign";
}

export async function listTree(
  client: GitLabApi,
  owner: string,
  repo: string,
  ref: string,
  { folder, signal }: GitListTreeOptions = {},
): Promise<GitTree> {
  const api = patient(client);
  const prefix = checkedFolder(folder);
  const run = throttle(api, signal);
  const commitId = OBJECT_ID.test(ref) ? ref : await run(() => headOf(api, owner, repo, ref, signal));
  const treePath = `${api.projectBase(owner, repo)}/repository/tree`;
  const what = `the files of ${owner}/${repo} at ${ref}`;
  let search = `?ref=${commitId}&recursive=true&per_page=100&pagination=keyset${prefix ? `&path=${encodeURIComponent(prefix)}` : ""}`;
  const collector = treeCollector();
  let truncated = false;
  for (let page = 1; ; page++) {
    const { data, response } = await run(() => call(api, what, "GET", `/v4${treePath}${search}`, undefined, signal));
    if (!Array.isArray(data)) throw new GitProviderError("http", "GitLab did not list the files.");
    for (const raw of data) {
      const entry = asObject(raw) ?? {};
      collector.add({ path: entry.path, type: entry.type, mode: entry.mode, id: entry.id });
    }
    const next = nextPage(response, api.server, treePath);
    if (next === undefined) break;
    // One file too many is enough to know; the rest of a huge tree is not read.
    if (next === "foreign" || page >= MAX_GITLAB_TREE_PAGES || collector.result.tooMany) {
      truncated = true;
      break;
    }
    search = next.search;
  }
  return { commit: commitId, truncated, ...collector.result };
}

/**
 * GitLab also limits a query's answer to 20 MB, and its tree gives no sizes. Asking for sizes first would
 * double the requests (gitlab.com Free allows 100 a minute) for a case that needs 50 files of 400 kB each, so
 * a batch that fails is split in half instead.
 */
function batches(project: string, ref: string, files: GitTreeFile[]): GitTreeFile[][] {
  const empty = JSON.stringify({ query: GITLAB_BLOBS_QUERY, variables: { project, ref, paths: [] } }).length;
  const result: GitTreeFile[][] = [];
  let batch: GitTreeFile[] = [];
  let length = empty;
  for (const file of files) {
    const added = JSON.stringify(file.path).length + 1;
    if (batch.length && (batch.length >= GITLAB_BATCH_FILES || length + added >= GITLAB_QUERY_CHARACTERS)) {
      result.push(batch);
      batch = [];
      length = empty;
    }
    batch.push(file);
    length += added;
  }
  if (batch.length) result.push(batch);
  return result;
}

export function readFiles(
  api: GitLabApi,
  owner: string,
  repo: string,
  commitId: string,
  files: GitTreeFile[],
  options?: GitReadOptions,
): Promise<GitReadResult> {
  const base = `/v4${api.projectBase(owner, repo)}`;
  const project = `${owner}/${repo}`;
  const host: ReadHost = {
    api,
    name: "GitLab",
    what: `the files of ${project}`,
    graphqlPath: "/graphql",
    batches: (wanted) => batches(project, commitId, wanted),
    query: (batch) => ({
      query: GITLAB_BLOBS_QUERY,
      variables: { project, ref: commitId, paths: batch.map((file) => file.path) },
    }),
    parse: (_batch, data) => {
      const nodes = asObject(asObject(asObject(data.project)?.repository)?.blobs)?.nodes;
      if (!Array.isArray(nodes)) return undefined;
      const blobs = new Map<string, BulkBlob>();
      for (const node of nodes) {
        const raw = asObject(node) ?? {};
        const path = asString(raw.path);
        if (path === undefined) continue;
        // rawSize is a BigInt in GitLab's schema, which arrives as a string.
        const size = Number(raw.rawSize ?? Number.NaN);
        blobs.set(path, {
          oid: asString(raw.oid),
          size: Number.isFinite(size) ? size : undefined,
          text: asString(raw.rawTextBlob),
          binary: raw.rawTextBlob === null,
          truncated: false,
        });
      }
      return blobs;
    },
    readOne: async (file, signal) => {
      const path = `${base}/repository/files/${api.filePath(file.path)}?ref=${commitId}`;
      const { data } = await call(api, file.path, "GET", path, undefined, signal);
      const raw = asObject(data);
      const content = asString(raw?.content);
      if (content === undefined || raw?.encoding !== "base64")
        throw new GitProviderError("unsupported", `GitLab did not return the content of ${file.path}.`);
      return {
        oid: asString(raw.blob_id) ?? "",
        size: typeof raw.size === "number" ? raw.size : 0,
        bytes: () => Uint8Array.from(atob(content.replace(/\s/g, "")), (character) => character.charCodeAt(0)),
      };
    },
  };
  return read({ ...host, api: patient(api) }, commitId, files, options);
}

export function commitFiles(
  api: GitLabApi,
  owner: string,
  repo: string,
  change: GitCommitChange,
): Promise<GitCommitResult> {
  const base = `/v4${api.projectBase(owner, repo)}`;
  const name = `${owner}/${repo}`;

  const host: CommitHost = {
    api,
    name: "GitLab",
    checkBranch: (branch) => void api.branchName(branch),
    async defaultBranch() {
      const { data } = await call(api, name, "GET", base);
      return checkedDefaultBranch(asObject(data)?.default_branch, name);
    },
    head: (branch) => headOf(api, owner, repo, branch),
    // The tree has no last_commit_id, so each file's is read here, with its blob ID, from headers.
    reader: async (parent) => async (path) => {
      let response: Response;
      try {
        const url = `${base}/repository/files/${api.filePath(path)}?ref=${parent}`;
        ({ response } = await call(api, `${path} in ${name}`, "HEAD", url));
      } catch (error) {
        if (error instanceof GitProviderError && error.kind === "not-found") return undefined;
        throw error;
      }
      const blob = response.headers.get("x-gitlab-blob-id");
      const lastCommit = response.headers.get("x-gitlab-last-commit-id");
      if (!blob || !lastCommit) throw new GitProviderError("http", `GitLab did not give the version of ${path}.`);
      return { kind: "file", blob, lastCommit };
    },
    async write(change, parent, before) {
      const branch = change.branch ?? change.newBranch;
      const actions = change.changes.map((file): Json => {
        const from = guardedPath(file);
        const state = from === undefined ? undefined : before.get(from);
        const lastCommit = state?.kind === "file" ? state.lastCommit : undefined;
        const content = file.kind === "delete" ? undefined : file.content;
        return {
          action: file.kind,
          file_path: file.path,
          ...(file.kind === "move" ? { previous_path: file.previousPath } : {}),
          // A move without content keeps the file's content.
          ...(content === undefined ? {} : { content: encodeBase64Utf8(content), encoding: "base64" }),
          // ASSUMPTION: one outdated last_commit_id refuses the whole commit (to check against gitlab.com).
          // The comparison made before this request does not rely on it.
          ...(lastCommit ? { last_commit_id: lastCommit } : {}),
        };
      });
      const what = `${change.changes.length} files in ${name}`;
      let id: string | undefined;
      try {
        const { data } = await call(api, what, "POST", `${base}/repository/commits`, {
          branch,
          // ASSUMPTION: start_sha creates the branch at that commit together with this one, so a refused
          // commit leaves no branch behind, and last_commit_id is checked against that commit.
          ...(change.branch === undefined ? { start_sha: parent } : {}),
          commit_message: change.message,
          actions,
        });
        id = asString(asObject(data)?.id);
      } catch (error) {
        if (!(error instanceof GitProviderError)) throw error;
        // ASSUMPTION: the wording of these refusals.
        const all = (reason: GitChangedFile["reason"], paths: Array<string | undefined>) =>
          filesChanged(
            host,
            change,
            paths.flatMap((path) => (path === undefined ? [] : [{ path, reason }])),
          );
        if (/branch.*already exists/i.test(error.message)) throw new GitBranchExistsError(branch);
        if (/file with this name already exists/i.test(error.message))
          throw all(
            "exists",
            change.changes.map((file) => (file.kind === "create" || file.kind === "move" ? file.path : undefined)),
          );
        if (/file with this name doesn.t exist/i.test(error.message))
          throw all("deleted", change.changes.map(guardedPath));
        // GitLab does not say which file is outdated, so every file it could be is listed.
        if (error.kind === "conflict") throw all("changed", change.changes.map(guardedPath));
        throw error;
      }
      if (!id || !OBJECT_ID.test(id)) throw new GitProviderError("http", "GitLab did not confirm the commit.");
      const guards = new Map<string, GitGuard | null>();
      for (const file of change.changes) {
        if (file.kind === "move") guards.set(file.previousPath, null);
        if (file.kind === "delete") {
          guards.set(file.path, null);
          continue;
        }
        const old = file.kind === "move" ? before.get(file.previousPath) : undefined;
        const blob =
          file.content === undefined
            ? old?.kind === "file"
              ? old.blob
              : undefined
            : await gitBlobId(file.content, parent.length);
        // The new commit is the last one to touch every file it wrote.
        guards.set(file.path, { blob, version: id });
      }
      return { commit: id, guards };
    },
  };
  return commit({ ...host, api: patient(api) }, owner, repo, change);
}
