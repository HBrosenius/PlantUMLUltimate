import { describe, expect, it } from "vitest";
import { MAX_GIT_FILE_BYTES } from "./git-provider";
import {
  GitRateLimitError,
  MAX_GIT_CONCURRENCY,
  MAX_WORKSPACE_BYTES,
  MAX_WORKSPACE_FILES,
  type GitTreeFile,
} from "./git-workspace";
import { blobId, fakeGitHub, fakeGitLab, GITLAB, HOSTS, objectId, reply, type Call } from "./git-workspace.testkit";
import { GITLAB_BLOBS_QUERY, MAX_GITLAB_TREE_PAGES } from "./gitlab-workspace";

const OWNER = "team";
const REPO = "docs";
const GH = "https://api.github.com/repos/team/docs";
const GL = `${GITLAB}/api/v4/projects/team%2Fdocs`;

const source = (n: number) => `@startuml\nAlice -> Bob : ${n}\n@enduml\n`;
const many = (count: number) =>
  Object.fromEntries(Array.from({ length: count }, (_, i) => [`d/f${String(i).padStart(4, "0")}.puml`, source(i)]));
const listed = (files: Record<string, string | Uint8Array>): GitTreeFile[] =>
  Object.entries(files).map(([path, content]) => ({ path, blob: blobId(content) }));
const isBulk = (call: Call) => call.path.endsWith("/graphql");
/** The files one bulk query asked for. */
const asked = (call: Call): number =>
  call.body.variables.paths?.length ?? Object.keys(call.body.variables).filter((name) => /^o\d+$/.test(name)).length;

describe.each(HOSTS)("%s listTree", (_name, fake) => {
  const files = {
    "a.puml": source(1),
    "docs/B.PlantUML": source(2),
    "docs/deep/c.wsd": source(3),
    "docs/readme.md": "no",
    "docs/link.puml": { content: "../a.puml", mode: "120000" },
    "docs/sub.puml": { content: "submodule", mode: "160000" },
    "docs/bad\\name.puml": source(4),
    "docs/tab\t.puml": source(5),
    "docs/../up.puml": source(6),
    "docs//empty.puml": source(7),
    "other/d.pu": source(8),
  };

  it("lists the PlantUML files of a branch with a slash, at the commit it points to", async () => {
    const server = fake(files);
    const head = server.repo.head();
    server.repo.branches.set("feature/x", head);
    const tree = await server.client.listTree(OWNER, REPO, "feature/x");
    expect(tree.commit).toBe(head);
    expect(tree.files.map((file) => file.path).sort()).toEqual([
      "a.puml",
      "docs/B.PlantUML",
      "docs/deep/c.wsd",
      "other/d.pu",
    ]);
    expect(tree.files.find((file) => file.path === "a.puml")!.blob).toBe(blobId(source(1)));
    expect(tree).toMatchObject({ truncated: false, tooMany: false, skippedUnsafe: 4 });
    expect(server.calls.map((call) => call.url)).toEqual(
      server.client.info.id === "github"
        ? [`${GH}/git/ref/heads/feature/x`, `${GH}/git/trees/${head}?recursive=1`]
        : [
            `${GL}/repository/branches/feature%2Fx`,
            `${GL}/repository/tree?ref=${head}&recursive=true&per_page=100&pagination=keyset`,
          ],
    );
  });

  it("lists only a folder, with paths from the root", async () => {
    const server = fake(files);
    const tree = await server.client.listTree(OWNER, REPO, "main", { folder: "/docs/deep/" });
    expect(tree.files.map((file) => file.path)).toEqual(["docs/deep/c.wsd"]);
    const last = server.calls.at(-1)!;
    if (server.client.info.id === "gitlab") expect(last.search.get("path")).toBe("docs/deep");
    // GitHub reads the folder's own subtree, so a root that is too large to list does not matter.
    else expect(server.calls.filter((call) => call.search.get("recursive") === "1")).toEqual([last]);
    await expect(server.client.listTree(OWNER, REPO, "main", { folder: "../x" })).rejects.toMatchObject({
      kind: "unsupported",
    });
  });

  it("says when there are more than 1,000 files", async () => {
    const server = fake(many(MAX_WORKSPACE_FILES + 5));
    const tree = await server.client.listTree(OWNER, REPO, "main");
    expect(tree.files).toHaveLength(MAX_WORKSPACE_FILES);
    expect(tree.tooMany).toBe(true);
    expect((await fake(many(MAX_WORKSPACE_FILES)).client.listTree(OWNER, REPO, "main")).tooMany).toBe(false);
  });

  it("stops at once when aborted", async () => {
    const server = fake(files);
    const controller = new AbortController();
    controller.abort();
    await expect(server.client.listTree(OWNER, REPO, "main", { signal: controller.signal })).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(server.calls).toHaveLength(0);
  });
});

describe("listTree on one host", () => {
  it("reports GitHub's truncated tree and gives sizes", async () => {
    const server = fakeGitHub({ "a.puml": source(1) });
    server.state.intercept = (call) =>
      call.path.includes("/git/trees/")
        ? reply({
            truncated: true,
            tree: [{ path: "a.puml", type: "blob", mode: "100644", sha: objectId(1), size: 7 }],
          })
        : undefined;
    const tree = await server.client.listTree(OWNER, REPO, "main");
    expect(tree).toMatchObject({ truncated: true, files: [{ path: "a.puml", blob: objectId(1), size: 7 }] });
  });

  it("follows GitLab's next links", async () => {
    const server = fakeGitLab(many(5), { pageSize: 2 });
    const tree = await server.client.listTree(OWNER, REPO, "main");
    expect(tree.files).toHaveLength(5);
    expect(tree.truncated).toBe(false);
    const pages = server.calls.filter((call) => call.path.endsWith("/tree"));
    expect(pages.map((call) => call.search.get("page_token"))).toEqual([null, "2", "4"]);
  });

  it.each([
    "https://evil.example.com/api/v4/projects/team%2Fdocs/repository/tree?page_token=x",
    "http://gitlab.example.com/api/v4/projects/team%2Fdocs/repository/tree?page_token=x",
    `${GITLAB}/api/v4/projects/other%2Fproject/repository/tree?page_token=x`,
    `${GITLAB}/api/v4/user?page_token=x`,
  ])("does not follow the next link %s", async (link) => {
    const server = fakeGitLab({ "a.puml": source(1) });
    server.state.intercept = (call) =>
      call.path.endsWith("/tree") ? reply([], 200, { link: `<${link}>; rel="next"` }) : undefined;
    expect((await server.client.listTree(OWNER, REPO, "main")).truncated).toBe(true);
    // The branch and one page: nothing was sent anywhere the link named.
    expect(server.calls).toHaveLength(2);
  });

  it("accepts a next link that names the project by number, on its own path", async () => {
    const server = fakeGitLab({ "a.puml": source(1) });
    const next = `ref=${server.repo.head()}&page_token=0`;
    server.state.intercept = (call) =>
      call.path.endsWith("/tree") && !call.search.has("page_token")
        ? reply([], 200, { link: `<${GITLAB}/api/v4/projects/42/repository/tree?${next}>; rel="next"` })
        : undefined;
    expect((await server.client.listTree(OWNER, REPO, "main")).truncated).toBe(false);
    expect(server.calls.at(-1)!.url).toBe(`${GL}/repository/tree?${next}`);
  });

  it("stops GitLab's listing after the page limit and says so", async () => {
    const server = fakeGitLab({});
    server.state.intercept = (call) =>
      call.path.endsWith("/tree")
        ? reply([], 200, { link: `<${GL}/repository/tree?page_token=again>; rel="next"` })
        : undefined;
    expect((await server.client.listTree(OWNER, REPO, "main")).truncated).toBe(true);
    expect(server.calls.filter((call) => call.path.endsWith("/tree"))).toHaveLength(MAX_GITLAB_TREE_PAGES);
  });

  it("gives up with the reset time on a long rate limit", async () => {
    const server = fakeGitHub({ "a.puml": source(1) });
    server.state.intercept = () => reply({}, 429, { "retry-after": "600" });
    const error = await server.client.listTree(OWNER, REPO, "main").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GitRateLimitError);
    expect(error).toMatchObject({ kind: "rate-limited", resetAt: 1_600_000 });
  });
});

describe.each(HOSTS)("%s readFiles", (name, fake) => {
  const read = (server: ReturnType<typeof fake>, files: GitTreeFile[], options = {}) =>
    server.client.readFiles(OWNER, REPO, server.repo.head(), files, options);

  it("reads files in bulk, exactly as they are, with progress", async () => {
    const files = { "a.puml": "@startuml\r\nactor Åsa\r\n@enduml\r\n", "b/ö.puml": "\ufeff'bom\n", "c.puml": "�\n" };
    const server = fake(files);
    const progress: string[] = [];
    const result = await read(server, listed(files), {
      onProgress: (done: number, total: number) => progress.push(`${done}/${total}`),
    });
    expect([...result.files]).toEqual([
      ["a.puml", { content: files["a.puml"], blob: blobId(files["a.puml"]) }],
      // Dropped, as when one file is opened.
      ["b/ö.puml", { content: "'bom\n", blob: blobId(files["b/ö.puml"]) }],
      ["c.puml", { content: "�\n", blob: blobId("�\n") }],
    ]);
    expect(progress).toEqual(["1/3", "2/3", "3/3"]);
    expect(result).toMatchObject({ slow: false, unread: [], commit: server.repo.head() });
    expect(result.failures.size).toBe(0);
    expect(server.calls).toHaveLength(1);
  });

  it("reports binary, oversized and missing files per file", async () => {
    const files = {
      "ok.puml": source(1),
      "nul.puml": "a\0b",
      "latin1.puml": new Uint8Array([0x40, 0xe5, 0x0a]),
      "big.puml": "x".repeat(MAX_GIT_FILE_BYTES + 1),
    };
    const server = fake(files);
    const result = await read(server, [...listed(files), { path: "gone.puml", blob: objectId(5) }]);
    expect([...result.files.keys()]).toEqual(["ok.puml"]);
    expect(Object.fromEntries([...result.failures].map(([path, failure]) => [path, failure.reason]))).toEqual({
      "nul.puml": "not-text",
      "latin1.puml": "not-text",
      "big.puml": "too-large",
      "gone.puml": "missing",
    });
    expect(result.failures.get("nul.puml")!.message).toBe(
      "nul.puml is not UTF-8 text, so it cannot be opened as a diagram.",
    );
  });

  it("reports a file whose blob ID is not the expected one", async () => {
    const server = fake({ "a.puml": source(1) });
    server.state.intercept = (call) => {
      if (!isBulk(call)) return undefined;
      const node = { path: "a.puml", oid: objectId(9), rawSize: "1", byteSize: 1, rawTextBlob: "x", text: "x" };
      return reply({
        data: { repository: { b0: node }, project: { repository: { blobs: { nodes: [node] } } } },
      });
    };
    const result = await read(server, listed({ "a.puml": source(1) }));
    expect(result.files.size).toBe(0);
    expect(result.failures.get("a.puml")!.reason).toBe("mismatch");
  });

  it("reads a file on its own when the bulk text is not exactly the file", async () => {
    const files = { "a.puml": "a\r\nb\r\n" };
    const server = fake(files);
    server.state.intercept = (call) => {
      if (!isBulk(call)) return undefined;
      const oid = blobId(files["a.puml"]);
      const node = { path: "a.puml", oid, rawTextBlob: "a\nb\n", text: "a\nb\n" };
      return reply({
        data: { repository: { b0: node }, project: { repository: { blobs: { nodes: [node] } } } },
      });
    };
    const result = await read(server, listed(files));
    expect(result.files.get("a.puml")!.content).toBe("a\r\nb\r\n");
    expect(result.slow).toBe(false);
  });

  it.each([404, 403, 200])("reads one at a time when the bulk query is refused (%i)", async (status) => {
    const files = { ...many(3), "nul.puml": "a\0" };
    const server = fake(files);
    server.state.intercept = (call) =>
      isBulk(call)
        ? reply(status === 200 ? { data: null, errors: [{ type: "FORBIDDEN", message: "No" }] } : {}, status)
        : undefined;
    const result = await read(server, listed(files));
    expect(result.slow).toBe(true);
    expect(result.files.size).toBe(3);
    expect(result.failures.get("nul.puml")!.reason).toBe("not-text");
    expect(server.calls.filter(isBulk)).toHaveLength(1);
  });

  it("halves a batch that is too large for one query", async () => {
    const files = many(8);
    const server = fake(files);
    server.state.intercept = (call) =>
      isBulk(call) && asked(call) > 2 ? reply({ errors: [{ message: "Query has too much complexity" }] }) : undefined;
    const result = await read(server, listed(files));
    expect(result.files.size).toBe(8);
    expect(result.slow).toBe(false);
    expect(server.calls.map(asked)).toEqual([8, 4, 4, 2, 2, 2, 2]);
  });

  it("stops on a refused token", async () => {
    const server = fake(many(2));
    server.state.intercept = () => reply({}, 401);
    await expect(read(server, listed(many(2)))).rejects.toMatchObject({ kind: "unauthorized" });
    expect(server.calls).toHaveLength(1);
  });

  const limits: Array<[string, (call: Call) => Response]> = [
    ["429 with Retry-After", () => reply({}, 429, { "retry-after": "5" })],
    ["a GraphQL RATE_LIMITED error", () => reply({ errors: [{ type: "RATE_LIMITED" }] }, 200, { "retry-after": "5" })],
    ["403 with Retry-After", () => reply({}, 403, { "retry-after": "5" })],
  ];

  it.each(limits)("waits out a short rate limit: %s", async (_kind, limit) => {
    const server = fake(many(2));
    server.state.intercept = (call) => (server.calls.length === 1 ? limit(call) : undefined);
    const result = await read(server, listed(many(2)));
    expect(result.files.size).toBe(2);
    expect(server.slept).toEqual([5000]);
    expect(result.stopped).toBeUndefined();
  });

  it("gives up after a couple of waits", async () => {
    const server = fake(many(2));
    server.state.intercept = () => reply({}, 429, { "retry-after": "5" });
    const result = await read(server, listed(many(2)));
    expect(server.calls).toHaveLength(3);
    expect(result.stopped!.reason).toBe("rate-limited");
    expect(result.unread).toHaveLength(2);
  });

  it("keeps what was read when a long rate limit stops it", async () => {
    const files = many(700);
    const server = fake(files);
    let queries = 0;
    server.state.intercept = (call) =>
      isBulk(call) && ++queries > 1
        ? reply({ message: "rate limit" }, 403, {
            "x-ratelimit-remaining": "0",
            "ratelimit-remaining": "0",
            "x-ratelimit-reset": "4600",
            "ratelimit-reset": "4600",
          })
        : undefined;
    const result = await read(server, listed(files));
    expect(result.stopped).toMatchObject({ reason: "rate-limited", resetAt: 4_600_000 });
    expect(result.files.size).toBeGreaterThan(0);
    expect(result.files.size + result.unread.length).toBe(700);
    expect(result.failures.size).toBe(0);
    expect(server.slept).toEqual([]);
    expect(queries).toBeLessThanOrEqual(MAX_GIT_CONCURRENCY);
  });

  it("stops at once when aborted during a wait", async () => {
    const server = fake(many(2));
    const controller = new AbortController();
    server.state.intercept = () => reply({}, 429, { "retry-after": "20" });
    server.clock.sleep = (_ms, signal) =>
      new Promise((_resolve, reject) => {
        signal!.addEventListener("abort", () => reject(signal!.reason as Error));
        controller.abort();
      });
    await expect(read(server, listed(many(2)), { signal: controller.signal })).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(server.calls).toHaveLength(1);
    expect(server.calls[0]!.signal).toBe(controller.signal);
  });

  it("runs at most six requests at a time", async () => {
    const files = many(20);
    const server = fake(files);
    let running = 0;
    let most = 0;
    server.state.intercept = async (call) => {
      if (isBulk(call)) return reply({}, 404);
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 1));
      running--;
      return undefined;
    };
    expect((await read(server, listed(files))).files.size).toBe(20);
    expect(most).toBe(MAX_GIT_CONCURRENCY);
  });

  it("stops at 20 MB of text", async () => {
    const files = Object.fromEntries(
      Array.from({ length: 25 }, (_, i) => [`${i}.puml`, String(i % 10).repeat(999_000 + i)]),
    );
    const server = fake(files);
    const result = await read(server, listed(files));
    expect(result.stopped!.reason).toBe("size-limit");
    const total = [...result.files.values()].reduce((sum, file) => sum + file.content.length, 0);
    expect(total).toBeLessThanOrEqual(MAX_WORKSPACE_BYTES);
    expect(result.files.size).toBe(20);
    expect(result.files.size + result.unread.length).toBe(25);
  });

  it(`refuses a commit that is not an ID (${name})`, async () => {
    const server = fake({});
    await expect(server.client.readFiles(OWNER, REPO, "main", [])).rejects.toMatchObject({ kind: "unsupported" });
    expect(server.calls).toHaveLength(0);
  });
});

describe("a 429 without a readable wait", () => {
  const limited = () => reply({ message: "Too Many Requests" }, 429);

  it("waits 15 s and then 30 s on GitLab, and then stops", async () => {
    const server = fakeGitLab(many(2));
    server.state.intercept = limited;
    const result = await server.client.readFiles(OWNER, REPO, server.repo.head(), listed(many(2)));
    expect(server.slept).toEqual([15_000, 30_000]);
    expect(server.calls).toHaveLength(3);
    expect(result.stopped).toMatchObject({ reason: "rate-limited", resetAt: undefined });
  });

  it("carries on when GitLab answers after the wait, also for the branch", async () => {
    const server = fakeGitLab(many(2));
    server.state.intercept = () => (server.calls.length === 1 ? limited() : undefined);
    expect((await server.client.listTree(OWNER, REPO, "main")).files).toHaveLength(2);
    expect(server.slept).toEqual([15_000]);
  });

  it("stops at once on GitHub, which always lets the wait be read", async () => {
    const server = fakeGitHub(many(2));
    server.state.intercept = limited;
    await expect(server.client.listTree(OWNER, REPO, "main")).rejects.toBeInstanceOf(GitRateLimitError);
    expect(server.slept).toEqual([]);
  });
});

describe("bulk queries", () => {
  it("asks GitHub for 100 blobs at a time, by object ID in variables", async () => {
    const files = many(250);
    const server = fakeGitHub(files);
    const result = await server.client.readFiles(OWNER, REPO, server.repo.head(), listed(files));
    expect(result.files.size).toBe(250);
    expect(server.calls.map(asked)).toEqual([100, 100, 50]);
    const call = server.calls[2]!;
    expect([call.method, call.url]).toEqual(["POST", "https://api.github.com/graphql"]);
    expect(call.body.variables).toMatchObject({ owner: "team", name: "docs", o0: blobId(source(200)) });
    expect(call.body.query).toContain("b49:object(oid:$o49){... on Blob{oid byteSize isBinary isTruncated text}}");
    expect(call.body.query).not.toContain(blobId(source(200)));
  });

  it("batches GitHub by known bytes and does not ask for files that are too large", async () => {
    const server = fakeGitHub({});
    const files = Array.from({ length: 12 }, (_, i) => ({ path: `${i}.puml`, blob: objectId(i + 1), size: 900_000 }));
    files.push({ path: "big.puml", blob: objectId(99), size: MAX_GIT_FILE_BYTES + 1 });
    const result = await server.client.readFiles(OWNER, REPO, server.repo.head(), files);
    expect(server.calls.map(asked)).toEqual([5, 5, 2]);
    expect(result.failures.get("big.puml")!.reason).toBe("too-large");
  });

  it("never sends a blob ID that is not hex", async () => {
    const server = fakeGitHub({});
    const result = await server.client.readFiles(OWNER, REPO, server.repo.head(), [
      { path: "a.puml", blob: '") { viewer { login } } #' },
    ]);
    expect(result.failures.get("a.puml")!.reason).toBe("error");
    expect(server.calls).toHaveLength(0);
  });

  it("reads a file on its own when GitHub cuts its text off or gives none", async () => {
    const files = { "big.puml": "'x\n".repeat(200_000), "n.puml": source(2) };
    const server = fakeGitHub(files);
    server.state.intercept = (call) =>
      isBulk(call)
        ? reply({
            data: {
              repository: {
                b0: { oid: blobId(files["big.puml"]), isBinary: false, isTruncated: true, text: "'x\n" },
                b1: { oid: blobId(files["n.puml"]), isBinary: false, isTruncated: false, text: null },
              },
            },
          })
        : undefined;
    const result = await server.client.readFiles(OWNER, REPO, server.repo.head(), listed(files));
    expect(result.files.get("big.puml")!.content).toBe(files["big.puml"]);
    expect(result.files.get("n.puml")!.content).toBe(files["n.puml"]);
    expect(result).toMatchObject({ slow: false, failures: new Map() });
    expect(server.calls.slice(1).map((call) => call.url)).toEqual(
      Object.values(files).map((content) => `${GH}/git/blobs/${blobId(content)}`),
    );
  });

  it("reports truncated when the file read on its own is not whole either, and binary files at once", async () => {
    const server = fakeGitHub({});
    const files = [1, 2, 3].map((n) => ({ path: `${n}.puml`, blob: objectId(n) }));
    server.state.intercept = (call) => {
      if (isBulk(call))
        return reply({
          data: {
            repository: {
              b0: { oid: objectId(1), isBinary: false, isTruncated: true, text: "half" },
              b1: { oid: objectId(2), isBinary: false, isTruncated: true, text: "half" },
              b2: { oid: objectId(3), isBinary: true, isTruncated: false, text: null },
            },
          },
        });
      const content = Buffer.from("half").toString("base64");
      return call.path.endsWith(objectId(1))
        ? reply({ sha: objectId(1), size: 600_000, encoding: "base64", content })
        : reply({ sha: objectId(2), size: 600_000, encoding: "none", content: "" });
    };
    const result = await server.client.readFiles(OWNER, REPO, server.repo.head(), files);
    expect(result.files.size).toBe(0);
    expect(Object.fromEntries([...result.failures].map(([path, failure]) => [path, failure.reason]))).toEqual({
      "1.puml": "truncated",
      "2.puml": "truncated",
      "3.puml": "not-text",
    });
    expect(server.calls).toHaveLength(3);
  });

  it("asks GitLab for at most 50 paths, in a request under 10,000 characters", async () => {
    const files = many(120);
    const server = fakeGitLab(files);
    await server.client.readFiles(OWNER, REPO, server.repo.head(), listed(files));
    expect(server.calls.map(asked)).toEqual([50, 50, 20]);
    const call = server.calls[0]!;
    expect([call.method, call.url]).toEqual(["POST", `${GITLAB}/api/graphql`]);
    expect(call.body).toEqual({
      query: GITLAB_BLOBS_QUERY,
      variables: { project: "team/docs", ref: server.repo.head(), paths: Object.keys(files).slice(0, 50) },
    });

    const long = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`${"é/".repeat(150)}${i}.puml`, source(i)]));
    const other = fakeGitLab(long);
    const result = await other.client.readFiles(OWNER, REPO, other.repo.head(), listed(long));
    expect(result.files.size).toBe(60);
    expect(other.calls.map(asked).reduce((sum, count) => sum + count)).toBe(60);
    expect(Math.max(...other.calls.map(asked))).toBeLessThan(50);
    for (const request of other.calls) expect(JSON.stringify(request.body).length).toBeLessThan(10_000);
  });
});
