import { describe, expect, it } from "vitest";
import {
  GitBranchExistsError,
  GitBranchMovedError,
  GitFilesChangedError,
  MAX_COMMIT_FILES,
  type GitCommitChange,
  type GitFileChange,
} from "./git-workspace";
import { UpstreamChangedError } from "./git-propose";
import { blobId, fakeGitHub, fakeGitLab, GITLAB, HOSTS, reply, TOKEN } from "./git-workspace.testkit";

const OWNER = "team";
const REPO = "docs";
const GH = "https://api.github.com/repos/team/docs";
const GL = `${GITLAB}/api/v4/projects/team%2Fdocs`;

const START = {
  "docs/a.puml": "a\n",
  "docs/b.puml": "b\n",
  "old.puml": "old\n",
  "run.puml": { content: "run\n", mode: "100755" },
};
const guard = (content: string) => ({ blob: blobId(content) });
const EDITED = "@startuml\r\nactor Åsa 😀\r\n@enduml\r\n";
const CHANGES: GitFileChange[] = [
  { kind: "create", path: "docs/new/c.puml", content: EDITED },
  { kind: "update", path: "run.puml", content: "run 2\n", expected: guard("run\n") },
  { kind: "delete", path: "docs/b.puml", expected: guard("b\n") },
  { kind: "move", previousPath: "old.puml", path: "docs/moved.puml", expected: guard("old\n") },
];
const onNewBranch = (head: string, changes = CHANGES): GitCommitChange => ({
  baseBranch: "main",
  newBranch: "plantuml/work",
  fromCommit: head,
  message: "Change diagrams",
  changes,
});

describe.each(HOSTS)("%s commitFiles", (_name, fake) => {
  const commit = (server: ReturnType<typeof fake>, change: GitCommitChange) =>
    server.client.commitFiles(OWNER, REPO, change);
  const failure = <T>(promise: Promise<unknown>) => promise.then(() => undefined as T).catch((e: unknown) => e as T);

  it("creates, updates, deletes and moves in one commit on a new branch", async () => {
    const server = fake(START);
    const head = server.repo.head();
    const result = await commit(server, onNewBranch(head));
    expect(result.branch).toBe("plantuml/work");
    expect(server.repo.head("plantuml/work")).toBe(result.commit);
    expect(server.repo.head()).toBe(head);
    const files = server.repo.filesOf("plantuml/work");
    expect([...files.keys()].sort()).toEqual(["docs/a.puml", "docs/moved.puml", "docs/new/c.puml", "run.puml"]);
    expect(Buffer.from(files.get("docs/new/c.puml")!.content as Uint8Array).toString("utf8")).toBe(EDITED);
    expect(files.get("run.puml")!.mode).toBe("100755");
    expect(server.repo.text("docs/moved.puml", "plantuml/work")).toBe("old\n");
    expect(result.guards.get("docs/b.puml")).toBeNull();
    expect(result.guards.get("old.puml")).toBeNull();
    expect(result.guards.get("docs/new/c.puml")!.blob).toBe(blobId(EDITED));
    expect(result.guards.get("docs/moved.puml")!.blob).toBe(blobId("old\n"));

    // The new guards work for a follow-up on the same branch.
    const next = await commit(server, {
      baseBranch: "main",
      branch: "plantuml/work",
      expectedHead: result.commit,
      message: "More",
      changes: [
        { kind: "update", path: "docs/new/c.puml", content: "c2\n", expected: result.guards.get("docs/new/c.puml")! },
        { kind: "delete", path: "docs/moved.puml", expected: result.guards.get("docs/moved.puml")! },
        {
          kind: "move",
          previousPath: "run.puml",
          path: "docs/run.puml",
          content: "run 3\n",
          expected: result.guards.get("run.puml")!,
        },
      ],
    });
    expect(server.repo.head("plantuml/work")).toBe(next.commit);
    expect(server.repo.text("docs/new/c.puml", "plantuml/work")).toBe("c2\n");
    expect(server.repo.text("docs/run.puml", "plantuml/work")).toBe("run 3\n");
    expect(server.repo.filesOf("plantuml/work").has("docs/moved.puml")).toBe(false);
  });

  it("writes nothing and names every file that is not as expected", async () => {
    const server = fake(START);
    server.repo.push({ "run.puml": "theirs\n", "docs/b.puml": null, "docs/new/c.puml": "theirs\n" });
    server.repo.push({ "docs/moved.puml": "theirs\n" });
    const error = await failure<GitFilesChangedError>(commit(server, onNewBranch(server.repo.head())));
    expect(error).toBeInstanceOf(GitFilesChangedError);
    expect(error).toBeInstanceOf(UpstreamChangedError);
    expect(error).toMatchObject({ kind: "conflict", target: "base", branch: "main" });
    expect(error.files).toEqual([
      { path: "docs/new/c.puml", reason: "exists" },
      { path: "run.puml", reason: "changed" },
      { path: "docs/b.puml", reason: "deleted" },
      { path: "docs/moved.puml", reason: "exists" },
    ]);
    expect(error.message).toContain("run.puml (changed), docs/b.puml (deleted)");
    expect(error.message).not.toContain(TOKEN);
    expect(server.writes()).toEqual([]);
  });

  it("writes nothing when one file of several is outdated on the proposal branch", async () => {
    const server = fake(START);
    server.repo.branches.set("work", server.repo.head());
    const expectedHead = server.repo.push({ "docs/b.puml": "theirs\n" }, "work");
    const error = await failure<GitFilesChangedError>(
      commit(server, { baseBranch: "main", branch: "work", expectedHead, message: "m", changes: CHANGES }),
    );
    expect(error).toMatchObject({ target: "proposal", files: [{ path: "docs/b.puml", reason: "changed" }] });
    expect(server.writes()).toEqual([]);
    expect(server.repo.head("work")).toBe(expectedHead);
  });

  it("writes nothing when the proposal branch has moved", async () => {
    const server = fake(START);
    server.repo.branches.set("work", server.repo.head());
    const expectedHead = server.repo.head();
    server.repo.push({ "elsewhere.puml": "x" }, "work");
    const error = await failure(
      commit(server, { baseBranch: "main", branch: "work", expectedHead, message: "m", changes: CHANGES }),
    );
    expect(error).toBeInstanceOf(GitBranchMovedError);
    expect(server.writes()).toEqual([]);
  });

  it("says that a branch name exists, and leaves that branch alone", async () => {
    const server = fake(START);
    server.repo.branches.set("plantuml/work", server.repo.head());
    const theirs = server.repo.push({ "x.puml": "x" }, "plantuml/work");
    const error = await failure(commit(server, onNewBranch(server.repo.head())));
    expect(error).toBeInstanceOf(GitBranchExistsError);
    expect(error).toMatchObject({ kind: "invalid", status: 422 });
    expect(server.repo.head("plantuml/work")).toBe(theirs);
  });

  it("never writes to the default branch or the opened branch", async () => {
    const server = fake(START);
    const head = server.repo.head();
    const content = { message: "m", changes: CHANGES };
    const refused: GitCommitChange[] = [
      { ...content, baseBranch: "release", newBranch: "main", fromCommit: head },
      { ...content, baseBranch: "release", branch: "main", expectedHead: head },
      { ...content, baseBranch: "release", newBranch: "release", fromCommit: head },
    ];
    for (const change of refused) await expect(commit(server, change)).rejects.toThrow(/never committed/);
    expect(server.writes()).toEqual([]);
  });

  const bad: Array<[string, Partial<GitCommitChange> | GitFileChange[], RegExp]> = [
    ["no changes", [], /no changes/],
    ["a duplicate path", [CHANGES[0]!, CHANGES[0]!], /more than once/],
    [
      "a path used by a move and an update",
      [CHANGES[3]!, { kind: "update", path: "old.puml", content: "x", expected: guard("old\n") }],
      /more than once/,
    ],
    [
      "a move to itself",
      [{ kind: "move", previousPath: "old.puml", path: "old.puml", expected: guard("old\n") }],
      /more than once/,
    ],
    ["an unsafe path", [{ kind: "create", path: "a/../b.puml", content: "x" }], /not a file path/],
    [
      "a file inside a file",
      [
        { kind: "create", path: "n.puml", content: "x" },
        { kind: "create", path: "n.puml/m.puml", content: "x" },
      ],
      /uses as a file/,
    ],
    ["content over the limit", [{ kind: "create", path: "n.puml", content: "å".repeat(500_001) }], /over 1 MB/],
    ["no expected version", [{ kind: "delete", path: "old.puml", expected: {} }], /not known/],
    [
      "too many files",
      Array.from({ length: MAX_COMMIT_FILES + 1 }, (_, i) => ({ kind: "create", path: `${i}.puml`, content: "" })),
      /At most 100/,
    ],
    ["no message", { message: " " }, /commit message/],
    ["a bad branch name", { newBranch: "a..b" }, /not a valid branch name/],
  ];

  it.each(bad)("refuses %s before the first request", async (_case, change, message) => {
    const server = fake(START);
    const head = server.repo.head();
    const full = Array.isArray(change) ? onNewBranch(head, change) : ({ ...onNewBranch(head), ...change } as never);
    await expect(commit(server, full)).rejects.toThrow(message);
    expect(server.calls).toEqual([]);
  });
});

describe.each(HOSTS)("%s default branch", (_name, fake) => {
  it.each([{}, { default_branch: null }, { default_branch: "" }])(
    "commits nothing when it cannot be read: %j",
    async (answer) => {
      const server = fake(START);
      server.state.intercept = (call) => (/(team\/docs|team%2Fdocs)$/.test(call.path) ? reply(answer) : undefined);
      await expect(server.client.commitFiles(OWNER, REPO, onNewBranch(server.repo.head()))).rejects.toMatchObject({
        name: "GitProviderError",
        message: "The default branch of team/docs could not be read, so nothing was committed.",
      });
      expect(server.calls).toHaveLength(1);
    },
  );
});

describe("GitLab writes after a 429 without a readable wait", () => {
  it("waits before reading but never repeats the commit", async () => {
    const server = fakeGitLab(START);
    let reads = 0;
    server.state.intercept = (call) => (call.method === "POST" || ++reads === 1 ? reply({}, 429) : undefined);
    await expect(server.client.commitFiles(OWNER, REPO, onNewBranch(server.repo.head()))).rejects.toMatchObject({
      name: "GitRateLimitError",
    });
    expect(server.slept).toEqual([15_000]);
    expect(server.writes()).toHaveLength(1);
  });
});

describe("GitHub commit requests", () => {
  it("builds a tree, a commit and then the new branch", async () => {
    const server = fakeGitHub(START);
    const head = server.repo.head();
    const result = await server.client.commitFiles(OWNER, REPO, onNewBranch(head));
    expect(server.writes().map((call) => [call.method, call.url])).toEqual([
      ["POST", `${GH}/git/trees`],
      ["POST", `${GH}/git/commits`],
      ["POST", `${GH}/git/refs`],
    ]);
    const [tree, made, ref] = server.writes();
    expect(tree!.body).toEqual({
      base_tree: expect.any(String),
      tree: [
        { path: "docs/new/c.puml", mode: "100644", type: "blob", content: EDITED },
        { path: "run.puml", mode: "100755", type: "blob", content: "run 2\n" },
        { path: "docs/b.puml", mode: "100644", type: "blob", sha: null },
        { path: "old.puml", mode: "100644", type: "blob", sha: null },
        { path: "docs/moved.puml", mode: "100644", type: "blob", sha: blobId("old\n") },
      ],
    });
    expect(made!.body).toEqual({ message: "Change diagrams", tree: expect.any(String), parents: [head] });
    expect(ref!.body).toEqual({ ref: "refs/heads/plantuml/work", sha: result.commit });
    expect(result.guards.get("run.puml")).toEqual({ blob: blobId("run 2\n"), version: blobId("run 2\n") });
  });

  const followUp = (head: string): GitCommitChange => ({
    baseBranch: "main",
    branch: "plantuml/work#1",
    expectedHead: head,
    message: "m",
    changes: [CHANGES[1]!],
  });

  it("moves the branch without force", async () => {
    const server = fakeGitHub(START);
    server.repo.branches.set("plantuml/work#1", server.repo.head());
    const result = await server.client.commitFiles(OWNER, REPO, followUp(server.repo.head()));
    const last = server.writes().at(-1)!;
    expect([last.method, last.url, last.body]).toEqual([
      "PATCH",
      `${GH}/git/refs/heads/plantuml/work%231`,
      { sha: result.commit, force: false },
    ]);
  });

  it("does not retry or force when the branch moves between the check and the write", async () => {
    const server = fakeGitHub(START);
    server.repo.branches.set("plantuml/work#1", server.repo.head());
    let theirs = "";
    server.state.intercept = (call) => {
      if (call.method === "POST" && call.path.endsWith("/git/commits"))
        theirs = server.repo.push({ "elsewhere.puml": "x" }, "plantuml/work#1");
      return undefined;
    };
    await expect(server.client.commitFiles(OWNER, REPO, followUp(server.repo.head()))).rejects.toBeInstanceOf(
      GitBranchMovedError,
    );
    expect(server.writes().filter((call) => call.method === "PATCH")).toHaveLength(1);
    expect(server.repo.head("plantuml/work#1")).toBe(theirs);
  });

  it("explains a file that is already gone when the tree is made", async () => {
    const server = fakeGitHub(START);
    server.state.intercept = (call) =>
      call.method === "POST" && call.path.endsWith("/git/trees")
        ? reply({ message: "GitRPC::BadObjectState" }, 422)
        : undefined;
    await expect(server.client.commitFiles(OWNER, REPO, onNewBranch(server.repo.head()))).rejects.toMatchObject({
      name: "GitFilesChangedError",
      files: [
        { path: "docs/b.puml", reason: "deleted" },
        { path: "old.puml", reason: "deleted" },
      ],
    });
    expect(server.repo.branches.has("plantuml/work")).toBe(false);
  });

  it("leaves no branch when making the commit fails", async () => {
    const server = fakeGitHub(START);
    server.state.intercept = (call) =>
      call.method === "POST" && call.path.endsWith("/git/commits") ? reply({}, 500) : undefined;
    await expect(server.client.commitFiles(OWNER, REPO, onNewBranch(server.repo.head()))).rejects.toMatchObject({
      kind: "http",
    });
    expect(server.repo.branches.has("plantuml/work")).toBe(false);
  });
});

describe.each(HOSTS)("%s rate limits while committing", (_name, fake) => {
  it("waits out a short one before writing, and does not repeat a write", async () => {
    const server = fake(START);
    let reads = 0;
    server.state.intercept = (call) => {
      if (call.method === "POST") return reply({}, 429, { "retry-after": "5" });
      return ++reads === 1 ? reply({}, 429, { "retry-after": "5" }) : undefined;
    };
    await expect(server.client.commitFiles(OWNER, REPO, onNewBranch(server.repo.head()))).rejects.toMatchObject({
      name: "GitRateLimitError",
      kind: "rate-limited",
      resetAt: 1_010_000,
    });
    expect(server.slept).toEqual([5000]);
    expect(server.writes()).toHaveLength(1);
  });
});

describe("GitLab commit requests", () => {
  it("reads each file's version by HEAD and sends one commit from the given commit", async () => {
    const server = fakeGitLab(START);
    const head = server.repo.head();
    const result = await server.client.commitFiles(OWNER, REPO, onNewBranch(head));
    expect(server.calls.filter((call) => call.method === "HEAD").map((call) => call.url)).toContain(
      `${GL}/repository/files/docs%2Fb.puml?ref=${head}`,
    );
    const writes = server.writes();
    expect(writes.map((call) => [call.method, call.url])).toEqual([["POST", `${GL}/repository/commits`]]);
    const b64 = (text: string) => Buffer.from(text, "utf8").toString("base64");
    expect(writes[0]!.body).toEqual({
      branch: "plantuml/work",
      start_sha: head,
      commit_message: "Change diagrams",
      actions: [
        { action: "create", file_path: "docs/new/c.puml", content: b64(EDITED), encoding: "base64" },
        { action: "update", file_path: "run.puml", content: b64("run 2\n"), encoding: "base64", last_commit_id: head },
        { action: "delete", file_path: "docs/b.puml", last_commit_id: head },
        { action: "move", file_path: "docs/moved.puml", previous_path: "old.puml", last_commit_id: head },
      ],
    });
    expect(result.guards.get("run.puml")).toEqual({ blob: blobId("run 2\n"), version: result.commit });
  });

  it("accepts the last commit ID as the guard, as a tab from one file has it", async () => {
    const server = fakeGitLab(START);
    const head = server.repo.head();
    await server.client.commitFiles(
      OWNER,
      REPO,
      onNewBranch(head, [{ kind: "delete", path: "old.puml", expected: { version: head } }]),
    );
    expect(server.writes()).toHaveLength(1);
  });

  it.each([
    ["You are attempting to update a file that has changed since you started editing it.", "changed"],
    ["A file with this name doesn't exist", "deleted"],
  ])("turns the refusal %s into the typed error", async (message, reason) => {
    const server = fakeGitLab(START);
    server.state.intercept = (call) => (call.method === "POST" ? reply({ message }, 400) : undefined);
    await expect(server.client.commitFiles(OWNER, REPO, onNewBranch(server.repo.head()))).rejects.toMatchObject({
      name: "GitFilesChangedError",
      files: ["run.puml", "docs/b.puml", "old.puml"].map((path) => ({ path, reason })),
    });
  });
});
