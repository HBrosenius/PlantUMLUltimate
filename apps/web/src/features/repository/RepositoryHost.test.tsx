// @vitest-environment jsdom
import "fake-indexeddb/auto";
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { useState, useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetGitHubToken, resetGitHubForTests, saveGitHubToken } from "../github/github-settings";
import { importedDiagramKind } from "../../import-source";
import { useDocumentTabLifecycle } from "../../use-document-tab-lifecycle";
import type { GitOrigin } from "../git/git-origin";
import { blobId, fakeGitHub, reply, TOKEN } from "../git/git-workspace.testkit";
import { clearRepositoryCache } from "./repository-cache";
import {
  repositoryKeeps,
  requestedRepository,
  requestRepository,
  subscribeRepositoryRequest,
} from "./repository-entry";
import type { RepositoryWorkspace, RepositoryTab } from "./repository-model";
import { RepositoryHost } from "./RepositoryHost";

const A = "@startuml\nAlice -> Bob : a\n@enduml\n";
const B = "@startgantt\n[Design] lasts 2 days\n@endgantt\n";
const EDIT = "@startuml\nAlice -> Bob : changed\n@enduml\n";

function server() {
  const net = fakeGitHub({ "docs/flow.puml": A, "docs/plan.puml": B, "top.puml": A, "README.md": "x" });
  net.state.intercept = (call) => {
    if (call.path === "/user/repos")
      return reply([{ full_name: "team/docs", name: "docs", owner: { login: "team" }, default_branch: "main" }]);
    if (call.path === "/repos/team/docs/branches") return reply([{ name: "main" }]);
    const contents = "/repos/team/docs/contents/";
    if (call.path.startsWith(contents)) {
      const path = decodeURIComponent(call.path.slice(contents.length));
      const file = net.repo.commits.get(call.search.get("ref")!)?.get(path);
      if (!file) return reply({ message: "Not Found" }, 404);
      const content = String(file.content);
      return reply({
        type: "file",
        name: path.split("/").pop(),
        path,
        sha: blobId(content),
        size: content.length,
        encoding: "base64",
        content: Buffer.from(content).toString("base64"),
      });
    }
    return undefined;
  };
  return net;
}

interface State {
  documents: Array<RepositoryTab & { githubOrigin?: GitOrigin }>;
  activeId: string;
  repository?: object | undefined;
}

let state: State;
let change: (next: (current: State) => State) => void;
let notices: string[];

function Harness({
  net,
  initial,
  occupied = false,
  readOnly = false,
}: {
  net: ReturnType<typeof server>;
  initial: State;
  occupied?: boolean;
  readOnly?: boolean;
}) {
  const [value, setValue] = useState(initial);
  state = value;
  change = setValue;
  const [notify] = useState(() => (message: string) => void notices.push(message));
  const requested = useSyncExternalStore(subscribeRepositoryRequest, requestedRepository);
  return (
    <>
      <button type="button" onClick={() => requestRepository("github")}>
        Ask
      </button>
      <RepositoryHost
        request={requested}
        fetchImpl={net.fetch}
        occupied={occupied}
        navigatorOpen={false}
        closeNavigator={() => undefined}
        openSettings={() => undefined}
        notify={notify}
        commitSource={(source) => {
          if (readOnly) return false;
          setValue((current) => ({
            ...current,
            documents: current.documents.map((item) => (item.id === current.activeId ? { ...item, source } : item)),
          }));
          return true;
        }}
        importDocumentFile={async (opened) => {
          const { source, githubOrigin } = opened;
          // As the app does it: the kind is detected from the source unless it is given.
          const diagramKind = (opened as { diagramKind?: string }).diagramKind ?? importedDiagramKind(source);
          setValue((current) => {
            const id = `tab-${current.documents.length + 1}-${Math.random()}`;
            return {
              ...current,
              documents: [...current.documents, { id, source, diagramKind, githubOrigin }],
              activeId: id,
            };
          });
        }}
        tabs={{
          documents: value.documents,
          activeId: value.activeId,
          session: value,
          activateDocument: (id) => setValue((current) => ({ ...current, activeId: id })),
          updateDocumentFormat: (id, patch) =>
            setValue((current) => ({
              ...current,
              documents: current.documents.map((item) => (item.id === id ? { ...item, ...patch } : item)),
            })),
          setRepository: (update) => setValue((current) => ({ ...current, repository: update(current.repository) })),
        }}
      />
    </>
  );
}

const empty = (): State => ({ documents: [], activeId: "" });
const record = () => state.repository as RepositoryWorkspace | undefined;
const panel = () => screen.getByRole("complementary", { name: "Repository" });
const item = (name: RegExp) => within(panel()).getByRole("treeitem", { name });
const edit = (source: string) =>
  act(() =>
    change((current) => ({
      ...current,
      documents: current.documents.map((tab) => (tab.id === current.activeId ? { ...tab, source } : tab)),
    })),
  );
const closeActive = () =>
  act(() =>
    change((current) => ({
      ...current,
      documents: current.documents.filter((tab) => tab.id !== current.activeId),
      activeId: "",
    })),
  );

async function open(net: ReturnType<typeof server>, initial = empty()) {
  const view = render(<Harness net={net} initial={initial} />);
  fireEvent.click(screen.getByRole("button", { name: "Ask" }));
  const dialog = await screen.findByRole("dialog", { name: "Open repository from GitHub" });
  fireEvent.change(await within(dialog).findByRole("combobox", { name: "Repository" }), {
    target: { value: "team/docs" },
  });
  await within(dialog).findByRole("combobox", { name: "Branch" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Open repository" }));
  await screen.findByRole("tree", { name: "Repository files" });
  return view;
}

async function openFile(name: RegExp) {
  const count = state.documents.length;
  fireEvent.click(item(name));
  await waitFor(() => expect(state.documents).toHaveLength(count + 1));
}

beforeEach(async () => {
  notices = [];
  resetGitHubForTests();
  clearRepositoryCache();
  requestRepository(undefined);
  await saveGitHubToken(TOKEN, false);
});
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await forgetGitHubToken();
});

describe("the repository panel", () => {
  it("lists only the tree on open, opens a file as a tab and focuses it the second time", async () => {
    const net = server();
    await open(net);
    expect(panel()).toHaveTextContent("3 files · 0 changes");
    expect(net.calls.filter((call) => call.path.includes("/contents/"))).toHaveLength(0);
    await openFile(/flow\.puml/);
    expect(state.documents[0]!.githubOrigin).toMatchObject({ ref: "main", path: "docs/flow.puml", sha: blobId(A) });
    expect(item(/flow\.puml/)).toHaveAccessibleName(/Sequence.*open/);
    act(() => change((current) => ({ ...current, activeId: "" })));
    fireEvent.click(item(/flow\.puml/));
    await waitFor(() => expect(state.activeId).toBe(state.documents[0]!.id));
    expect(state.documents).toHaveLength(1);
    expect(repositoryKeeps(state.documents[0]!)).toBe(true);
    expect(record()!.changes).toEqual([]);
  });

  it("marks an edit in words, keeps it when the tab closes and reopens it offline", async () => {
    const net = server();
    await open(net);
    await openFile(/flow\.puml/);
    edit(EDIT);
    await waitFor(() => expect(record()!.changes).toHaveLength(1));
    expect(record()!.changes[0]).toEqual({ path: "docs/flow.puml", blob: blobId(A), base: A });
    expect(item(/flow\.puml/)).toHaveAccessibleName(/changed/);
    expect(item(/docs/)).toHaveAccessibleName(/contains changes/);
    closeActive();
    await waitFor(() => expect(record()!.kept).toHaveLength(1));
    expect(record()!.kept[0]).toMatchObject({ path: "docs/flow.puml", text: EDIT, base: A });
    expect(notices.at(-1)).toContain("Your change is kept");
    expect(panel()).toHaveTextContent("changed, closed");
    const requests = net.calls.length;
    await openFile(/flow\.puml/);
    expect(net.calls).toHaveLength(requests);
    expect(state.documents[0]!.source).toBe(EDIT);
    await waitFor(() => expect(record()!.kept).toHaveLength(0));
    expect(record()!.changes).toHaveLength(1);
  });

  it("discards an open and a closed change after a confirmation", async () => {
    const net = server();
    await open(net);
    await openFile(/flow\.puml/);
    edit(EDIT);
    await openFile(/plan\.puml/);
    edit(`${B}' more\n`);
    closeActive();
    await waitFor(() => expect(record()!.kept).toHaveLength(1));
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
    const discard = (path: string) =>
      fireEvent.click(within(panel()).getByRole("button", { name: `Discard change to ${path}` }));
    discard("docs/plan.puml");
    expect(record()!.kept).toHaveLength(1);
    discard("docs/plan.puml");
    await waitFor(() => expect(record()!.kept).toHaveLength(0));
    discard("docs/flow.puml");
    await waitFor(() => expect(state.documents[0]!.source).toBe(A));
    await waitFor(() => expect(record()!.changes).toHaveLength(0));
    expect(confirm).toHaveBeenCalledTimes(3);
  });

  it("refreshes without losing a change and offers the newer version of an unchanged tab", async () => {
    const net = server();
    await open(net);
    await openFile(/flow\.puml/);
    edit(EDIT);
    await openFile(/plan\.puml/);
    await openFile(/top\.puml/);
    edit(EDIT);
    closeActive();
    await waitFor(() => expect(record()!.kept).toHaveLength(1));
    net.repo.push({
      "docs/flow.puml": "@startuml\ntheirs\n@enduml\n",
      "docs/plan.puml": `${B}' theirs\n`,
      "top.puml": null,
    });
    fireEvent.click(within(panel()).getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(panel()).toHaveTextContent("Refreshed."));
    expect(item(/flow\.puml/)).toHaveAccessibleName(/changed here and on GitHub/);
    expect(item(/top\.puml/)).toHaveAccessibleName(/deleted on GitHub/);
    expect(item(/plan\.puml/)).toHaveAccessibleName(/newer version available/);
    expect(state.documents[0]!.source).toBe(EDIT);
    expect(state.documents[1]!.source).toBe(B);
    expect(record()!.kept[0]!.text).toBe(EDIT);
    fireEvent.click(within(panel()).getByRole("button", { name: "Update docs/plan.puml" }));
    await waitFor(() => expect(state.documents[1]!.source).toBe(`${B}' theirs\n`));
    await waitFor(() => expect(state.documents[1]!.githubOrigin!.sha).toBe(blobId(`${B}' theirs\n`)));
    expect(record()!.changes.map((entry) => entry.path)).toEqual(["docs/flow.puml"]);
  });

  it("drops a change that the host now has", async () => {
    const net = server();
    await open(net);
    await openFile(/flow\.puml/);
    edit(EDIT);
    closeActive();
    await waitFor(() => expect(record()!.kept).toHaveLength(1));
    net.repo.push({ "docs/flow.puml": EDIT });
    fireEvent.click(within(panel()).getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(record()!.kept).toHaveLength(0));
    expect(panel()).toHaveTextContent("Already on GitHub: docs/flow.puml.");
  });

  it("is one Tab stop with arrows, Home, End, typing and filtering", async () => {
    await open(server());
    const tree = screen.getByRole("tree");
    const stops = () =>
      within(tree)
        .getAllByRole("treeitem")
        .filter((row) => row.tabIndex === 0);
    const key = (name: string) => fireEvent.keyDown(document.activeElement!, { key: name });
    expect(stops()).toHaveLength(1);
    stops()[0]!.focus();
    expect(document.activeElement).toBe(item(/docs/));
    expect(document.activeElement).toHaveAttribute("aria-expanded", "true");
    key("ArrowLeft");
    expect(document.activeElement).toHaveAttribute("aria-expanded", "false");
    expect(within(tree).getAllByRole("treeitem")).toHaveLength(2);
    key("ArrowRight");
    key("ArrowRight");
    expect(document.activeElement).toBe(item(/flow\.puml/));
    expect(document.activeElement).toHaveAttribute("aria-level", "2");
    key("ArrowDown");
    expect(document.activeElement).toBe(item(/plan\.puml/));
    key("ArrowLeft");
    expect(document.activeElement).toBe(item(/docs/));
    key("End");
    expect(document.activeElement).toBe(item(/top\.puml/));
    key("Home");
    expect(document.activeElement).toBe(item(/docs/));
    key("p");
    expect(document.activeElement).toBe(item(/plan\.puml/));
    expect(stops()).toEqual([document.activeElement]);
    key("Enter");
    await waitFor(() => expect(state.documents).toHaveLength(1));
    fireEvent.change(within(panel()).getByRole("searchbox", { name: "Filter files" }), { target: { value: "top" } });
    expect(within(tree).getAllByRole("treeitem")).toHaveLength(1);
    expect(panel()).toHaveTextContent("1 of 3 files shown");
  });

  it("keeps the changes without a token and asks before closing", async () => {
    const net = server();
    const view = await open(net);
    await openFile(/flow\.puml/);
    edit(EDIT);
    closeActive();
    await waitFor(() => expect(record()!.kept).toHaveLength(1));
    const saved = state;
    view.unmount();
    clearRepositoryCache();
    await forgetGitHubToken();
    render(<Harness net={net} initial={saved} />);
    await waitFor(() => expect(panel()).toHaveTextContent("The files are not listed"));
    expect(panel()).toHaveTextContent("changed, closed");
    fireEvent.click(item(/flow\.puml/));
    await waitFor(() => expect(state.documents).toHaveLength(1));
    expect(state.documents[0]!.source).toBe(EDIT);
    edit(`${EDIT}' again\n`);
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
    fireEvent.click(within(panel()).getByRole("button", { name: "Close repository" }));
    expect(record()).toBeDefined();
    fireEvent.click(within(panel()).getByRole("button", { name: "Close repository" }));
    await waitFor(() => expect(record()).toBeUndefined());
    expect(confirm.mock.calls[0]![0]).toContain("1 unproposed change");
    expect(state.documents[0]!.source).toBe(`${EDIT}' again\n`);
    expect(state.documents[0]!.githubOrigin).toBeDefined();
  });

  it("stays open in the dialog when a folder has no PlantUML files", async () => {
    render(<Harness net={server()} initial={empty()} />);
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    const dialog = await screen.findByRole("dialog", { name: "Open repository from GitHub" });
    fireEvent.change(await within(dialog).findByRole("combobox", { name: "Repository" }), {
      target: { value: "team/docs" },
    });
    await within(dialog).findByRole("combobox", { name: "Branch" });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Folder (optional)" }), { target: { value: "no" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Open repository" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("not a folder");
    expect(record()).toBeUndefined();
  });
});

/** A session left by a reload: one changed tab whose base text the record has. */
function reloaded(): State {
  const githubOrigin: GitOrigin = {
    owner: "team",
    repo: "docs",
    ref: "main",
    path: "docs/flow.puml",
    sha: blobId(A),
    htmlUrl: "https://github.com/team/docs/blob/main/docs/flow.puml",
  };
  const tab = { id: "early", source: EDIT, diagramKind: "sequence", githubOrigin, dirty: true, fileName: "flow.puml" };
  return {
    documents: [tab, { id: "other", source: B, diagramKind: "gantt", dirty: false, fileName: "other.puml" } as never],
    activeId: "early",
    repository: {
      version: 1,
      provider: "github",
      owner: "team",
      repo: "docs",
      branch: "main",
      commit: "1".repeat(40),
      changes: [{ path: "docs/flow.puml", blob: blobId(A), base: A }],
      kept: [],
    },
  };
}

/** The tab strip's close actions, as they run before the workspace code has loaded. */
function tabActions(initial: State) {
  const current = { ...initial };
  const remove = (keep: (id: string) => boolean) => {
    current.documents = current.documents.filter((document) => keep(document.id));
    current.activeId = current.documents[0]?.id ?? "";
  };
  const { result } = renderHook(() =>
    useDocumentTabLifecycle({
      tabs: {
        activeId: current.activeId,
        documents: current.documents as never,
        session: current,
        activateDocument: () => undefined,
        closeDocument: (id: string) => remove((other) => other !== id),
        duplicateDocument: () => "",
        closeOtherDocuments: (id: string) => remove((other) => other === id),
      },
      selectedTaskId: undefined,
      setSelectedTaskId: () => undefined,
      resetTransientSelection: () => undefined,
      removeHistory: () => undefined,
      retainHistories: () => undefined,
      releaseDocumentResources: () => undefined,
      retainDocumentResources: () => undefined,
      closeTabMenu: () => undefined,
      openNewDocumentDialog: () => undefined,
      setInteractionMessage: () => undefined,
    }),
  );
  return { result, current };
}

describe("closing a tab before the workspace code has loaded", () => {
  it.each(["close", "close others"])("keeps the change (%s)", async (how) => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const { result, current } = tabActions(reloaded());
    act(() => (how === "close" ? result.current.closeTab("early") : result.current.closeOtherTabs("other")));
    expect(confirm).toHaveBeenCalledTimes(1);
    render(<Harness net={server()} initial={current} />);
    await waitFor(() => expect(record()!.kept).toHaveLength(1));
    expect(record()!.kept[0]).toMatchObject({ path: "docs/flow.puml", text: EDIT, base: A });
  });
});

describe("a kept change", () => {
  const huge = `@startuml\n' ${"x".repeat(600_000)}\n@enduml\n`;
  it.each([
    ["is larger than the editor opens from a host", huge],
    ["is not a complete diagram", "@startuml\nAlice -> Bob : half"],
  ])("can be opened again when it %s", async (_, text) => {
    const initial = reloaded();
    const tab = initial.documents[0]!;
    const repository = initial.repository as RepositoryWorkspace;
    render(
      <Harness
        net={server()}
        initial={{
          documents: [],
          activeId: "",
          repository: {
            ...repository,
            changes: [],
            kept: [
              { path: "docs/flow.puml", blob: blobId(A), base: A, text, kind: "sequence", origin: tab.githubOrigin! },
            ],
          },
        }}
      />,
    );
    fireEvent.click(await within(panel()).findByRole("treeitem", { name: /flow\.puml/ }));
    await waitFor(() => expect(state.documents).toHaveLength(1));
    expect(state.documents[0]!.source).toBe(text);
  });
});

const button = (name: string | RegExp) => within(panel()).getByRole("button", { name });
const announced = () => within(panel()).getAllByRole("status")[0]!.textContent;

describe("two versions of one file", () => {
  async function two() {
    await open(server());
    await openFile(/flow\.puml/);
    edit(EDIT);
    closeActive();
    await waitFor(() => expect(record()!.kept).toHaveLength(1));
    // Opened again elsewhere (as "Open from GitHub" does) and changed differently.
    const origin = record()!.kept[0]!.origin;
    act(() =>
      change((current) => ({
        ...current,
        documents: [{ id: "second", source: `${A}' second\n`, diagramKind: "sequence", githubOrigin: origin }],
        activeId: "second",
      })),
    );
    await waitFor(() => expect(record()!.changes).toHaveLength(1));
  }

  it("lists both, and each is discarded alone", async () => {
    await two();
    expect(panel()).toHaveTextContent("2 changes");
    expect(item(/flow\.puml/)).toHaveAccessibleName(/2 versions/);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    fireEvent.click(button("Discard change to docs/flow.puml (version 1 of 2)"));
    await waitFor(() => expect(state.documents[0]!.source).toBe(A));
    await waitFor(() => expect(record()!.changes).toEqual([]));
    expect(record()!.kept.map((entry) => entry.text)).toEqual([EDIT]);
    expect(confirm.mock.calls[0]![0]).toContain("version 1 of 2");
  });

  it("opens the kept one beside the open one", async () => {
    await two();
    fireEvent.click(button("Open docs/flow.puml (version 2 of 2)"));
    await waitFor(() => expect(state.documents).toHaveLength(2));
    expect(state.documents[1]!.source).toBe(EDIT);
  });

  it("discarding the kept one leaves the tab's edit", async () => {
    await two();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    fireEvent.click(button("Discard change to docs/flow.puml (version 2 of 2)"));
    await waitFor(() => expect(record()!.kept).toEqual([]));
    expect(state.documents[0]!.source).toBe(`${A}' second\n`);
    expect(record()!.changes).toHaveLength(1);
  });
});

describe("edits to tabs", () => {
  it("says so when a discard or update cannot be made", async () => {
    const net = server();
    const view = await open(net);
    await openFile(/flow\.puml/);
    await openFile(/plan\.puml/);
    edit(`${B}' mine\n`);
    await waitFor(() => expect(record()!.changes).toHaveLength(1));
    net.repo.push({ "docs/flow.puml": "@startuml\ntheirs\n@enduml\n" });
    fireEvent.click(button("Refresh"));
    await waitFor(() => expect(announced()).toContain("Refreshed."));
    view.rerender(<Harness net={net} initial={empty()} readOnly />);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    fireEvent.click(button("Discard change to docs/plan.puml"));
    await waitFor(() => expect(announced()).toBe("The change to docs/plan.puml could not be discarded."));
    fireEvent.click(button("Update docs/flow.puml"));
    await waitFor(() => expect(announced()).toBe("docs/flow.puml could not be updated."));
    expect(state.documents[0]!.source).toBe(A);
    expect(state.documents[0]!.githubOrigin!.sha).toBe(blobId(A));
  });

  it("offers Update only once the tab is known to be unchanged", async () => {
    const net = server();
    await open(net);
    await openFile(/flow\.puml/);
    const origin = state.documents[0]!.githubOrigin!;
    // A tab whose base cannot be read: not its own text, and the host does not have the blob.
    act(() =>
      change((current) => ({
        ...current,
        documents: [{ id: "u", source: A, diagramKind: "sequence", githubOrigin: { ...origin, sha: "9".repeat(40) } }],
      })),
    );
    fireEvent.click(button("Refresh"));
    await waitFor(() => expect(announced()).toContain("Refreshed."));
    expect(within(panel()).queryByRole("button", { name: /^Update/ })).toBeNull();
  });

  it("reads a base again on Refresh after it failed, not while typing", async () => {
    const net = server();
    const intercept = net.state.intercept!;
    let fail = true;
    const reads = () => net.calls.filter((call) => call.path.includes("/git/blobs/")).length;
    net.state.intercept = (call) =>
      fail && call.path.includes("/git/blobs/") ? reply({ message: "down" }, 500) : intercept(call);
    // As after a reload: a changed tab whose base the record does not have.
    const initial = reloaded();
    const repository = initial.repository as RepositoryWorkspace;
    const commit = net.repo.head();
    render(<Harness net={net} initial={{ ...initial, repository: { ...repository, commit, changes: [] } }} />);
    net.repo.push({ "docs/flow.puml": "@startuml\nnewer\n@enduml\n" });
    await waitFor(() => expect(reads()).toBe(1));
    act(() => change((current) => ({ ...current, activeId: "early" })));
    edit(`${EDIT}' 1\n`);
    edit(`${EDIT}' 2\n`);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(reads()).toBe(1);
    expect(record()!.changes[0]!.base).toBeUndefined();
    fail = false;
    fireEvent.click(button("Refresh"));
    await waitFor(() => expect(record()!.changes[0]!.base).toBe(A));
  });

  it("leaves out the sentence about closed files when there are none", async () => {
    await open(server());
    await openFile(/flow\.puml/);
    edit(EDIT);
    await waitFor(() => expect(record()!.changes).toHaveLength(1));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    fireEvent.click(button("Close repository"));
    expect(confirm.mock.calls[0]![0]).toBe("Close team/docs with 1 unproposed change? Open tabs stay as they are.");
  });
});

describe("listing problems", () => {
  async function ask(tree: () => Response | Promise<Response>) {
    const net = server();
    const intercept = net.state.intercept!;
    net.state.intercept = (call) => (call.path.includes("/git/trees/") ? tree() : intercept(call));
    render(<Harness net={net} initial={empty()} />);
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    const dialog = await screen.findByRole("dialog", { name: "Open repository from GitHub" });
    fireEvent.change(await within(dialog).findByRole("combobox", { name: "Repository" }), {
      target: { value: "team/docs" },
    });
    await within(dialog).findByRole("combobox", { name: "Branch" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Open repository" }));
    return { net, dialog };
  }
  const blobs = (names: string[]) => names.map((path) => ({ path, type: "blob", mode: "100644", sha: blobId(A) }));

  it.each([
    ["truncated", ["a.puml"], true, "did not list everything"],
    ["too many", Array.from({ length: 1001 }, (_, index) => `d${index}.puml`), false, "more than 1,000"],
  ])("explains a %s listing and opens what was listed on request", async (_, names, truncated, words) => {
    const { dialog } = await ask(() => reply({ sha: "x", truncated, tree: blobs(names) }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(words);
    expect(record()).toBeUndefined();
    fireEvent.click(within(dialog).getByRole("button", { name: /^Open the [\d,]+ listed files$/ }));
    await waitFor(() => expect(record()).toBeDefined());
    expect(panel()).toHaveTextContent(truncated ? "did not list everything" : "Only 1,000 PlantUML files");
  });

  it("says how many unsafe names were left out", async () => {
    await ask(() => reply({ sha: "x", truncated: false, tree: blobs(["a.puml", "../b.puml"]) }));
    await screen.findByRole("tree", { name: "Repository files" });
    expect(panel()).toHaveTextContent("1 file left out because the name is not safe to use.");
    expect(panel()).toHaveTextContent("1 file · 0 changes");
  });

  it("shows a rate limit", async () => {
    const { dialog } = await ask(() =>
      reply({ message: "API rate limit exceeded" }, 403, { "x-ratelimit-remaining": "0" }),
    );
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("GitHub's rate limit was reached.");
    expect(record()).toBeUndefined();
  });

  it("stops listing on Cancel", async () => {
    let answer!: (response: Response) => void;
    const { net, dialog } = await ask(() => new Promise<Response>((resolve) => (answer = resolve)));
    await within(dialog).findByText("Listing files…");
    const call = net.calls.find((item) => item.path.includes("/git/trees/"))!;
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(call.signal!.aborted).toBe(true);
    await act(async () => answer(reply({ sha: "x", truncated: false, tree: blobs(["a.puml"]) })));
    expect(record()).toBeUndefined();
  });
});
