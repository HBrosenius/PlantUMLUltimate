// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { parseWorkspaceBackupBundle, prepareWorkspaceRestore, serializeWorkspaceBackup } from "../../workspace-backup";
import {
  DEFAULT_SESSION,
  loadWorkspace,
  normalizeSession,
  resetRecoveryJournalState,
  saveWorkspaceRecovery,
} from "../../workspace-storage";
import type { GitOrigin } from "../git/git-origin";
import { repositoryField, repositoryKeeps, setRepositoryKeeper, takeHeldTabs } from "./repository-entry";
import {
  blobCandidates,
  buildTree,
  changedPaths,
  changeItems,
  hostState,
  kindLabel,
  linkedTabs,
  normalizeRepository,
  outdatedTabs,
  reconcile,
  sameChanges,
  visibleRows,
  type LinkedTab,
  type Listing,
  type RepositoryWorkspace,
} from "./repository-model";

const BLOB_A = "a".repeat(40);
const BLOB_B = "b".repeat(40);
const BASE = "@startuml\nA -> B\n@enduml\n";
const EDIT = "@startuml\nA -> C\n@enduml\n";

const origin = (path: string, sha = BLOB_A, extra: Partial<GitOrigin> = {}): GitOrigin => ({
  owner: "Team",
  repo: "docs",
  ref: "main",
  path,
  sha,
  htmlUrl: `https://github.com/Team/docs/blob/main/${path}`,
  ...extra,
});

const record = (extra: Partial<RepositoryWorkspace> = {}): RepositoryWorkspace => ({
  version: 1,
  provider: "github",
  owner: "team",
  repo: "docs",
  branch: "main",
  commit: "c".repeat(40),
  changes: [],
  kept: [],
  ...extra,
});

const document = (id: string, path: string, source = BASE, extra: object = {}) => ({
  id,
  source,
  diagramKind: "sequence",
  githubOrigin: origin(path),
  ...extra,
});

const listing = (files: Array<[string, string]>, extra: Partial<Listing> = {}): Listing => ({
  commit: "d".repeat(40),
  files: new Map(files.map(([path, blob]) => [path, { path, blob }])),
  truncated: false,
  tooMany: false,
  skippedUnsafe: 0,
  ...extra,
});

const bases = new Map([[BLOB_A, BASE]]);
const run = (from: RepositoryWorkspace, tabs: LinkedTab[], previous: LinkedTab[] = [], open = tabs) =>
  reconcile({ record: from, tabs, previous, openIds: new Set(open.map((tab) => tab.id)), bases });

describe("linked tabs", () => {
  it("takes tabs of the same repository and branch, whatever the case of the owner", () => {
    const tabs = linkedTabs(record(), [
      document("1", "a.puml"),
      { id: "2", source: BASE, diagramKind: "gantt" },
      document("3", "a.puml", BASE, { githubOrigin: origin("a.puml", BLOB_A, { ref: "other" }) }),
      document("4", "a.puml", BASE, { encrypted: true }),
      document("5", "new.puml", BASE, {
        githubOrigin: origin("new.puml", BLOB_A, {
          proposal: { branch: "p", number: 1, htmlUrl: "https://github.com/Team/docs/pull/1", newFile: true },
        }),
      }),
    ]);
    expect(tabs.map((tab) => [tab.id, tab.blob])).toEqual([["1", BLOB_A]]);
  });
});

describe("the change set", () => {
  const tab = (id: string, text: string, path = "a.puml") => linkedTabs(record(), [document(id, path, text)])[0]!;

  it("lists an edited tab with its base text and not its new text", () => {
    const next = run(record(), [tab("1", EDIT)]);
    expect(next.changes).toEqual([{ path: "a.puml", blob: BLOB_A, base: BASE }]);
    expect(next.kept).toEqual([]);
  });

  it("is empty for an unchanged tab, also when only line endings differ", () => {
    expect(run(record(), [tab("1", BASE.replace(/\n/g, "\r\n"))]).changes).toEqual([]);
  });

  it("keeps the text and origin of a changed tab that is closed", () => {
    const next = run(record({ changes: [{ path: "a.puml", blob: BLOB_A, base: BASE }] }), [], [tab("1", EDIT)]);
    expect(next.changes).toEqual([]);
    expect(next.kept).toEqual([
      { path: "a.puml", blob: BLOB_A, base: BASE, text: EDIT, kind: "sequence", origin: origin("a.puml") },
    ]);
    expect(next.closed).toEqual(["a.puml"]);
  });

  it("keeps nothing for an unchanged tab that is closed", () => {
    expect(run(record(), [], [tab("1", BASE)]).kept).toEqual([]);
  });

  it("drops the kept text once a tab has it again, and keeps it beside a different one", () => {
    const kept = [{ path: "a.puml", blob: BLOB_A, base: BASE, text: EDIT, origin: origin("a.puml") }];
    const reopened = run(record({ kept }), [tab("2", EDIT)]);
    expect(reopened.kept).toEqual([]);
    expect(reopened.changes).toEqual([{ path: "a.puml", blob: BLOB_A, base: BASE }]);
    expect(run(record({ kept }), [tab("2", BASE)]).kept).toHaveLength(1);
  });

  it("counts a tab whose base cannot be read once it is known to differ", () => {
    const unknown = linkedTabs(record(), [document("1", "a.puml", EDIT, { githubOrigin: origin("a.puml", BLOB_B) })]);
    expect(run(record(), unknown).changes).toEqual([]);
    const next = reconcile({
      record: record(),
      tabs: unknown,
      previous: [],
      openIds: new Set(["1"]),
      bases,
      differs: new Set(["1"]),
    });
    expect(next.changes).toEqual([{ path: "a.puml", blob: BLOB_B }]);
    // Closing it still keeps the text.
    expect(run(record(), [], unknown).kept[0]!.text).toBe(EDIT);
  });

  it("offers candidates for line endings and a byte order mark", () => {
    expect(blobCandidates("\uFEFFa\r\nb")).toEqual(["\uFEFFa\r\nb", "a\nb", "a\r\nb", "\uFEFFa\nb"]);
  });
});

describe("what the host says", () => {
  it("marks a changed or deleted file, and nothing where the listing is incomplete", () => {
    expect(hostState(listing([["a.puml", BLOB_A]]), undefined, "a.puml", BLOB_A)).toBeUndefined();
    expect(hostState(listing([["a.puml", BLOB_B]]), undefined, "a.puml", BLOB_A)).toBe("changed");
    expect(hostState(listing([]), undefined, "a.puml", BLOB_A)).toBe("deleted");
    expect(hostState(listing([], { truncated: true }), undefined, "a.puml", BLOB_A)).toBeUndefined();
    expect(hostState(listing([]), "docs", "a.puml", BLOB_A)).toBeUndefined();
    expect(hostState(undefined, undefined, "a.puml", BLOB_A)).toBeUndefined();
  });

  it("describes changes and outdated unchanged tabs", () => {
    const from = record({ kept: [{ path: "k.puml", blob: BLOB_A, text: EDIT, origin: origin("k.puml") }] });
    const tabs = linkedTabs(from, [document("1", "a.puml")]);
    const at = listing([
      ["a.puml", BLOB_B],
      ["k.puml", BLOB_B],
    ]);
    expect(changeItems(from, tabs, at).map((item) => [item.path, item.host, Boolean(item.tab)])).toEqual([
      ["k.puml", "changed", false],
    ]);
    expect(outdatedTabs(from, tabs, at).map((entry) => [entry.tab.path, entry.host])).toEqual([["a.puml", "changed"]]);
    expect(changedPaths(from)).toEqual(["k.puml"]);
  });
});

describe("the tree", () => {
  const tree = buildTree(["b.puml", "docs/x/deep.puml", "docs/a10.puml", "docs/a2.puml"]);

  it("puts folders first, sorts by number and opens what is expanded", () => {
    const rows = visibleRows(tree, new Set(["docs/"]));
    expect(rows.map((row) => [row.node.name, row.level, row.position, row.size, row.expanded])).toEqual([
      ["docs", 1, 1, 2, true],
      ["x", 2, 1, 3, false],
      ["a2.puml", 2, 2, 3, undefined],
      ["a10.puml", 2, 3, 3, undefined],
      ["b.puml", 1, 2, 2, undefined],
    ]);
  });

  it("filters by path and opens the folders of matches", () => {
    expect(visibleRows(tree, new Set(), "DEEP").map((row) => row.node.id)).toEqual([
      "docs/",
      "docs/x/",
      "docs/x/deep.puml",
    ]);
  });

  it("names kinds", () => {
    expect([kindLabel("wbs"), kindLabel("usecase"), kindLabel("gantt")]).toEqual(["WBS", "Use Case", "Gantt"]);
  });
});

describe("recovery", () => {
  const stored = record({
    folder: "docs",
    changes: [{ path: "a.puml", blob: BLOB_A, base: BASE }],
    kept: [{ path: "k.puml", blob: BLOB_A, base: BASE, text: EDIT, origin: origin("k.puml") }],
  });

  it("reads a stored record and drops only damaged entries", () => {
    expect(normalizeRepository(JSON.parse(JSON.stringify(stored)))).toEqual(stored);
    const damaged = { ...stored, changes: [{ path: 3 }], kept: [...stored.kept, { path: "x.puml", text: "t" }] };
    expect(normalizeRepository(damaged)).toEqual({ ...stored, changes: [] });
    for (const bad of [undefined, 1, {}, { ...stored, version: 2 }, { ...stored, provider: "gitlab" }])
      expect(normalizeRepository(bad)).toBeUndefined();
  });

  it("stays through normalizing, and an older session loads as before", () => {
    const older = normalizeSession(DEFAULT_SESSION);
    expect(older).not.toHaveProperty("repository");
    expect(normalizeSession({ ...DEFAULT_SESSION, repository: stored }).repository).toEqual(stored);
    expect(normalizeSession({ ...DEFAULT_SESSION, repository: "nonsense" })).not.toHaveProperty("repository");
    expect(normalizeSession({ ...DEFAULT_SESSION, documents: [], repository: stored }).repository).toEqual(stored);
    expect(repositoryField({ repository: null })).toEqual({});
  });

  it("is written to the recovery journal and read back, and a full storage is reported", async () => {
    resetRecoveryJournalState();
    localStorage.clear();
    expect(saveWorkspaceRecovery({ ...DEFAULT_SESSION, repository: stored })).toBe(true);
    expect((await loadWorkspace()).repository).toEqual(stored);
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    expect(saveWorkspaceRecovery({ ...DEFAULT_SESSION, repository: { ...stored, commit: "e".repeat(40) } })).toBe(
      false,
    );
    full.mockRestore();
  });

  it("is carried by a workspace backup", () => {
    const backup = serializeWorkspaceBackup({ ...DEFAULT_SESSION, repository: stored });
    const restored = prepareWorkspaceRestore(parseWorkspaceBackupBundle(backup));
    expect(restored.session.repository).toEqual(stored);
  });

  it("keeps no tab until the workspace registers itself", () => {
    expect(repositoryKeeps({ id: "1" })).toBe(false);
    expect(takeHeldTabs()).toEqual([{ id: "1" }]);
    setRepositoryKeeper((id) => id === "1");
    expect([repositoryKeeps({ id: "1" }), repositoryKeeps({ id: "2" })]).toEqual([true, false]);
    expect(takeHeldTabs()).toEqual([]);
    setRepositoryKeeper(undefined);
  });
});

describe("what reconcile produces", () => {
  const huge = (mark: string) => `@startuml\n' ${mark.repeat(1_200_000)}\n@enduml\n`;
  const longPath = `${"folder-with-a-long-name/".repeat(120)}${"ö".repeat(200)}.puml`;
  const link = (server: string, path: string, gitlab: boolean) =>
    `${server}/team/docs${gitlab ? "/-" : ""}/blob/main/${path.split("/").map(encodeURIComponent).join("/")}`;
  const github = record();
  const gitlab = record({ provider: "gitlab", server: "https://gitlab.com", owner: `group/${"sub/".repeat(80)}team` });
  const cases: Array<[string, RepositoryWorkspace, GitOrigin]> = [
    ["GitHub", github, origin(longPath, BLOB_A, { htmlUrl: link("https://github.com", longPath, false) })],
    [
      "GitHub with a pull request",
      github,
      origin("a.puml", BLOB_A, {
        proposal: {
          branch: "plantuml/a",
          number: 3,
          sha: BLOB_B,
          htmlUrl: "https://github.com/team/docs/pull/3",
        },
      }),
    ],
    [
      "GitLab",
      gitlab,
      {
        provider: "gitlab",
        server: "https://gitlab.com",
        owner: gitlab.owner,
        repo: "docs",
        ref: "main",
        path: longPath,
        version: "e".repeat(40),
        blob: BLOB_A,
        htmlUrl: link("https://gitlab.com", longPath, true),
      },
    ],
  ];

  it.each(cases)("survives being stored, and settles (%s)", (_, from, githubOrigin) => {
    const sources = new Map([[BLOB_A, huge("b")]]);
    const open = linkedTabs(from, [{ id: "open", source: huge("o"), diagramKind: "sequence", githubOrigin }]);
    const closed = linkedTabs(from, [{ id: "closed", source: huge("c"), diagramKind: "sequence", githubOrigin }]);
    expect([...open, ...closed]).toHaveLength(2);
    const step = (current: RepositoryWorkspace, previous: LinkedTab[]) =>
      reconcile({ record: current, tabs: open, previous, openIds: new Set(["open"]), bases: sources });
    const first = step(from, closed);
    expect(first.changes).toHaveLength(1);
    expect(first.kept).toHaveLength(1);
    const stored = { ...from, changes: first.changes, kept: first.kept };
    const read = normalizeRepository(JSON.parse(JSON.stringify(stored)))!;
    expect(read).toEqual(stored);
    const second = step(read, open);
    expect(sameChanges(read, second)).toBe(true);
  });
});
