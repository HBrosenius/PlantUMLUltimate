/** Small stateful GitHub and GitLab servers for the repository workspace tests. No request leaves the process. */
import { createHash } from "node:crypto";
import { createGitHubClient } from "../github/github-client";
import { createGitLabClient } from "./gitlab-client";
import type { GitClock } from "./git-workspace";

export const TOKEN = "unit-test-token-0000";
export const GITLAB = "https://gitlab.example.com";

export const blobId = (content: string | Uint8Array) => {
  const bytes = typeof content === "string" ? Buffer.from(content, "utf8") : Buffer.from(content);
  return createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
};
export const objectId = (n: number) => n.toString(16).padStart(40, "0");

export interface FakeFile {
  content: string | Uint8Array;
  mode?: string | undefined;
  /** The last commit that touched it (GitLab's guard). */
  commit?: string | undefined;
}
type Files = Map<string, FakeFile>;

export interface Call {
  method: string;
  url: string;
  path: string;
  search: URLSearchParams;
  body: any;
  headers: Record<string, string>;
  signal: AbortSignal | undefined;
}

export const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });

export function fakeClock() {
  const slept: number[] = [];
  let time = 1_000_000;
  const clock: GitClock = {
    now: () => time,
    sleep: async (ms, signal) => {
      signal?.throwIfAborted();
      slept.push(ms);
      time += ms;
    },
  };
  return { clock, slept };
}

const bytesOf = (file: FakeFile) => Buffer.from(file.content as Uint8Array);
const isText = (bytes: Buffer) => !bytes.includes(0) && Buffer.from(bytes.toString("utf8"), "utf8").equals(bytes);

export type Intercept = (call: Call) => Response | undefined | Promise<Response | undefined>;

function repository(initial: Record<string, string | Uint8Array | FakeFile>) {
  let counter = 100;
  const next = () => objectId(++counter);
  const commits = new Map<string, Files>();
  const branches = new Map<string, string>();
  const first = next();
  commits.set(
    first,
    new Map(
      Object.entries(initial).map(([path, file]) => [
        path,
        {
          commit: first,
          ...(typeof file === "string" || file instanceof Uint8Array ? { content: file } : file),
        },
      ]),
    ),
  );
  branches.set("main", first);
  const filesOf = (branch = "main") => commits.get(branches.get(branch)!)!;
  const commit = (files: Files) => {
    const id = next();
    for (const file of files.values()) file.commit ??= id;
    commits.set(id, files);
    return id;
  };
  /** A commit by someone else, outside the app. A null content deletes. */
  const push = (changes: Record<string, string | null>, branch = "main") => {
    const files = new Map(filesOf(branch));
    for (const [path, content] of Object.entries(changes))
      if (content === null) files.delete(path);
      else files.set(path, { ...files.get(path), content, commit: undefined });
    const id = commit(files);
    branches.set(branch, id);
    return id;
  };
  const blob = (sha: string) => {
    for (const files of commits.values())
      for (const file of files.values()) if (blobId(file.content) === sha) return bytesOf(file);
    return undefined;
  };
  const text = (path: string, branch = "main") => {
    const file = filesOf(branch).get(path);
    return file && bytesOf(file).toString("utf8");
  };
  return { next, commits, branches, filesOf, commit, push, blob, text, head: (b = "main") => branches.get(b)! };
}

/** The direct or all entries below `folder`, as a Git tree lists them. */
function entries(files: Files, folder: string, recursive: boolean, treeId: (folder: string) => string) {
  const prefix = folder ? `${folder}/` : "";
  const result = new Map<string, { path: string; type: string; mode: string; sha: string; size?: number }>();
  for (const [path, file] of files) {
    if (!path.startsWith(prefix)) continue;
    const parts = path.slice(prefix.length).split("/");
    for (let end = 1; end <= (recursive ? parts.length : 1); end++) {
      const name = parts.slice(0, end).join("/");
      if (end < parts.length)
        result.set(name, { path: name, type: "tree", mode: "040000", sha: treeId(`${prefix}${name}`) });
      else {
        const mode = file.mode ?? "100644";
        const type = mode === "160000" ? "commit" : "blob";
        result.set(name, { path: name, type, mode, sha: blobId(file.content), size: bytesOf(file).length });
      }
    }
  }
  return [...result.values()];
}

function server(origin: string, route: (call: Call) => Response) {
  const calls: Call[] = [];
  const state: { intercept: Intercept | undefined } = { intercept: undefined };
  const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.origin !== origin) throw new Error(`Request to another origin: ${url.href}`);
    if (init!.credentials !== "omit" || init!.cache !== "no-store") throw new Error("Wrong request options");
    const headers = init!.headers as Record<string, string>;
    if (headers.Authorization !== `Bearer ${TOKEN}`) throw new Error("Wrong authorization");
    const call: Call = {
      method: init!.method ?? "GET",
      url: url.href,
      path: url.pathname,
      search: url.searchParams,
      body: init!.body ? JSON.parse(String(init!.body)) : undefined,
      headers,
      signal: init!.signal ?? undefined,
    };
    calls.push(call);
    return (await state.intercept?.(call)) ?? route(call);
  };
  const writes = () => calls.filter((c) => !["GET", "HEAD"].includes(c.method) && !c.path.endsWith("/graphql"));
  return { calls, writes, state, fetch: fetchImpl as unknown as typeof fetch };
}

export function fakeGitHub(initial: Record<string, string | Uint8Array | FakeFile> = {}) {
  const repo = repository(initial);
  const trees = new Map<string, { files: Files; folder: string }>();
  const treeOf = (files: Files) => (folder: string) => {
    const id = createHash("sha1").update(`tree ${folder} ${trees.size} ${repo.next()}`).digest("hex");
    trees.set(id, { files, folder });
    return id;
  };
  const made = new Map<string, { tree: string; parent: string }>();
  const base = "/repos/team/docs";
  const net = server("https://api.github.com", ({ method, path, search, body }) => {
    const missing = () => reply({ message: "Not Found" }, 404);
    const refused = (message: string) => reply({ message }, 422);
    const at = (suffix: string) => (path.startsWith(`${base}${suffix}`) ? path.slice(base.length + suffix.length) : "");
    if (method === "GET" && path === base) return reply({ default_branch: "main" });
    if (method === "GET" && at("/git/ref/heads/")) {
      const sha = repo.branches.get(decodeURIComponent(at("/git/ref/heads/")));
      return sha ? reply({ object: { sha } }) : missing();
    }
    if (method === "GET" && at("/git/commits/")) {
      const files = repo.commits.get(at("/git/commits/"));
      return files ? reply({ tree: { sha: treeOf(files)("") } }) : missing();
    }
    if (method === "GET" && at("/git/trees/")) {
      const id = at("/git/trees/");
      const found = repo.commits.has(id) ? { files: repo.commits.get(id)!, folder: "" } : trees.get(id);
      if (!found) return missing();
      const tree = entries(found.files, found.folder, search.get("recursive") === "1", treeOf(found.files));
      return reply({ sha: id, tree, truncated: false });
    }
    if (method === "GET" && at("/git/blobs/")) {
      const bytes = repo.blob(at("/git/blobs/"));
      return bytes
        ? reply({ sha: at("/git/blobs/"), size: bytes.length, encoding: "base64", content: bytes.toString("base64") })
        : missing();
    }
    if (method === "POST" && path === "/graphql") {
      const found: Record<string, unknown> = {};
      for (const [name, oid] of Object.entries(body.variables as Record<string, string>)) {
        if (!/^o\d+$/.test(name)) continue;
        const bytes = repo.blob(oid);
        found[`b${name.slice(1)}`] = bytes
          ? {
              oid,
              byteSize: bytes.length,
              isBinary: !isText(bytes),
              isTruncated: false,
              text: isText(bytes) ? bytes.toString("utf8") : null,
            }
          : null;
      }
      return reply({ data: { repository: found } });
    }
    if (method === "POST" && path === `${base}/git/trees`) {
      const from = trees.get(body.base_tree)!;
      const files = new Map(from.files);
      for (const entry of body.tree) {
        if (entry.sha === null) {
          if (!files.delete(entry.path)) return refused("GitRPC::BadObjectState");
        } else
          files.set(entry.path, {
            content: entry.content ?? repo.blob(entry.sha)!,
            mode: entry.mode,
          });
      }
      return reply({ sha: treeOf(files)("") }, 201);
    }
    if (method === "POST" && path === `${base}/git/commits`) {
      const id = repo.commit(trees.get(body.tree)!.files);
      made.set(id, { tree: body.tree, parent: body.parents[0] });
      return reply({ sha: id }, 201);
    }
    if (method === "POST" && path === `${base}/git/refs`) {
      const name = body.ref.replace("refs/heads/", "");
      if (repo.branches.has(name)) return refused("Reference already exists");
      repo.branches.set(name, body.sha);
      return reply({}, 201);
    }
    if (method === "PATCH" && at("/git/refs/heads/")) {
      const name = decodeURIComponent(at("/git/refs/heads/"));
      if (!repo.branches.has(name)) return refused("Reference does not exist");
      if (made.get(body.sha)?.parent !== repo.head(name)) return refused("Update is not a fast forward");
      repo.branches.set(name, body.sha);
      return reply({});
    }
    return missing();
  });
  const { clock, slept } = fakeClock();
  const client = createGitHubClient({ token: TOKEN, fetch: net.fetch, clock });
  return { ...net, repo, client, clock, slept };
}

export function fakeGitLab(
  initial: Record<string, string | Uint8Array | FakeFile> = {},
  options: { pageSize?: number } = {},
) {
  const repo = repository(initial);
  const pageSize = options.pageSize ?? 100;
  const base = "/api/v4/projects/team%2Fdocs";
  const net = server(GITLAB, ({ method, path, search, body }) => {
    const missing = () => reply({ message: "404 Not Found" }, 404);
    const refused = (message: string) => reply({ message }, 400);
    const at = (suffix: string) => (path.startsWith(`${base}${suffix}`) ? path.slice(base.length + suffix.length) : "");
    const filesAt = () => repo.commits.get(search.get("ref")!);
    if (method === "GET" && path === base) return reply({ default_branch: "main" });
    if (method === "GET" && at("/repository/branches/")) {
      const id = repo.branches.get(decodeURIComponent(at("/repository/branches/")));
      return id ? reply({ commit: { id } }) : missing();
    }
    if (method === "GET" && path === `${base}/repository/tree`) {
      const folder = search.get("path") ?? "";
      const all = entries(filesAt()!, folder, true, () => objectId(1)).map((entry) => ({
        id: entry.sha,
        type: entry.type,
        mode: entry.mode,
        path: folder ? `${folder}/${entry.path}` : entry.path,
      }));
      const start = Number(search.get("page_token") ?? 0);
      const nextSearch = new URLSearchParams(search);
      nextSearch.set("page_token", String(start + pageSize));
      const link: Record<string, string> =
        start + pageSize < all.length
          ? { link: `<${GITLAB}${base}/repository/tree?${nextSearch.toString()}>; rel="next"` }
          : {};
      return reply(all.slice(start, start + pageSize), 200, link);
    }
    if (at("/repository/files/")) {
      const file = filesAt()?.get(decodeURIComponent(at("/repository/files/")));
      if (!file) return method === "HEAD" ? new Response(null, { status: 404 }) : missing();
      if (method === "HEAD")
        return new Response(null, {
          status: 200,
          headers: { "x-gitlab-blob-id": blobId(file.content), "x-gitlab-last-commit-id": file.commit! },
        });
      const bytes = bytesOf(file);
      return reply({
        blob_id: blobId(file.content),
        size: bytes.length,
        encoding: "base64",
        content: bytes.toString("base64"),
      });
    }
    if (method === "POST" && path === "/api/graphql") {
      const files = repo.commits.get(body.variables.ref)!;
      const nodes = (body.variables.paths as string[]).flatMap((name) => {
        const file = files.get(name);
        if (!file) return [];
        const bytes = bytesOf(file);
        return [
          {
            path: name,
            oid: blobId(file.content),
            rawSize: String(bytes.length),
            rawTextBlob: isText(bytes) ? bytes.toString("utf8") : null,
          },
        ];
      });
      return reply({ data: { project: { repository: { blobs: { nodes } } } } });
    }
    if (method === "POST" && path === `${base}/repository/commits`) {
      const exists = repo.branches.has(body.branch);
      if (body.start_sha && exists) return refused(`A branch called '${body.branch}' already exists.`);
      const files = new Map(body.start_sha ? repo.commits.get(body.start_sha)! : repo.filesOf(body.branch));
      for (const action of body.actions) {
        const from = action.previous_path ?? action.file_path;
        const old = files.get(from);
        if (action.action === "create" && files.has(action.file_path))
          return refused("A file with this name already exists");
        if (action.action !== "create" && !old) return refused("A file with this name doesn't exist");
        if (action.last_commit_id && old!.commit !== action.last_commit_id)
          return refused("You are attempting to update a file that has changed since you started editing it.");
        if (action.action === "delete" || action.action === "move") files.delete(from);
        if (action.action !== "delete")
          files.set(action.file_path, {
            content: action.content === undefined ? old!.content : Buffer.from(action.content, "base64"),
            mode: old?.mode,
          });
      }
      const id = repo.commit(files);
      repo.branches.set(body.branch, id);
      return reply({ id }, 201);
    }
    return missing();
  });
  const { clock, slept } = fakeClock();
  const client = createGitLabClient({ server: GITLAB, token: TOKEN, fetch: net.fetch, clock });
  return { ...net, repo, client, clock, slept };
}

export const HOSTS = [
  ["GitHub", fakeGitHub],
  ["GitLab", fakeGitLab],
] as const;
