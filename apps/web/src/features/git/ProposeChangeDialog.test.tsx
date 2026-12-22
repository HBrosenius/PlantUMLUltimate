// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeGitProvider } from "./fake-git-provider.testkit";
import type { GitOrigin } from "./git-origin";
import { GitProviderError } from "./git-provider";
import { ProposeChangeDialog } from "./ProposeChangeDialog";

const hosts = vi.hoisted(() => ({ state: { ready: true, provider: undefined as unknown } }));
vi.mock("./git-clients", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./git-clients")>()),
  useGitProvider: () => hosts.state,
}));

const BASE = "@startuml\nAlice -> Bob\n@enduml\n";
const EDITED = "@startuml\nAlice -> Bob : hi\n@enduml\n";
// A longer file, so an edit at the top and a newer line at the bottom merge without overlapping.
const LONG_BASE = "@startuml\nAlice -> Bob\nBob -> Carol\nCarol -> Dave\nDave -> Eve\nEve -> Frank\n@enduml\n";
const LONG_EDITED = LONG_BASE.replace("Alice -> Bob", "Alice -> Bob : hi");
const LONG_UPSTREAM = LONG_BASE.replace("Eve -> Frank", "Eve -> Frank\nFrank -> Gina");
const ORIGIN: GitOrigin = {
  owner: "octo",
  repo: "diagrams",
  ref: "main",
  path: "docs/flow.puml",
  sha: "blob-1",
  htmlUrl: "https://github.com/octo/diagrams/blob/main/docs/flow.puml",
};
let provider: ReturnType<typeof fakeGitProvider>;

function open(props: { origin?: GitOrigin; source?: string; onSourceMerged?: () => boolean } = {}) {
  const onProposed = vi.fn();
  const onClose = vi.fn();
  const onOpenSettings = vi.fn();
  const onSourceMerged = vi.fn(props.onSourceMerged ?? (() => true));
  render(
    <ProposeChangeDialog
      origin={props.origin ?? ORIGIN}
      source={props.source ?? EDITED}
      fileName="flow.puml"
      diagramKind="sequence"
      onProposed={onProposed}
      onSourceMerged={onSourceMerged}
      onClose={onClose}
      onOpenSettings={onOpenSettings}
    />,
  );
  return { onProposed, onClose, onOpenSettings, onSourceMerged };
}
const field = (name: string | RegExp) => screen.getByLabelText(name) as HTMLInputElement;
const submitButton = (name: string | RegExp = /Open pull request|Add commit|Proposing/) =>
  screen.getByRole("button", { name }) as HTMLButtonElement;
const ready = () => screen.findByLabelText("Branch");

beforeEach(() => {
  provider = fakeGitProvider({ getVersionText: vi.fn(async () => BASE) });
  hosts.state = { ready: true, provider };
});
afterEach(cleanup);

describe("ProposeChangeDialog", () => {
  it("is a named dialog that waits for the token check and then points at Settings without a token", () => {
    hosts.state = { ready: false, provider: undefined };
    open();
    expect(screen.getByRole("status").textContent).toBe("Checking for a saved token…");
    cleanup();
    hosts.state = { ready: true, provider: undefined };
    const { onClose, onOpenSettings } = open();
    expect(screen.getByRole("dialog", { name: "Propose change on GitHub" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open Settings → GitHub" }));
    expect(onClose).toHaveBeenCalled();
    expect(onOpenSettings).toHaveBeenCalled();
  });

  it("compares with the opened version and previews the description", async () => {
    open();
    expect(screen.getByRole("status").textContent).toBe("Comparing with the version you opened…");
    await ready();
    expect(provider.getVersionText).toHaveBeenCalledWith("octo", "diagrams", {
      version: "blob-1",
      blob: undefined,
      path: "docs/flow.puml",
    });
    expect(field("Branch").value).toMatch(/^plantuml\/flow-\d{8}$/);
    expect(field("Commit message").value).toBe("Update flow.puml");
    expect(field(/Pull request title/).value).toBe("Update flow.puml");
    expect(screen.getByTestId("github-propose-body").textContent).toContain("docs/flow.puml");
    expect(screen.getByText(/Commits/).textContent).toContain("docs/flow.puml");
  });

  it("says there is nothing to propose when the source is unchanged (ignoring line endings)", async () => {
    open({ source: BASE.replace(/\n/g, "\r\n") });
    await ready();
    expect(screen.getByRole("status").textContent).toBe("There are no changes to propose yet.");
    expect(submitButton().disabled).toBe(true);
  });

  it("opens a pull request with the typed names, trimmed, and reports it", async () => {
    const { onProposed } = open();
    await ready();
    fireEvent.change(field("Branch"), { target: { value: "  plantuml/mine  " } });
    fireEvent.change(field("Commit message"), { target: { value: "" } });
    fireEvent.change(field(/Pull request title/), { target: { value: "  My title " } });
    fireEvent.click(submitButton());
    await screen.findByText("Opened pull request #7 in octo/diagrams.");
    expect(provider.createBranch).toHaveBeenCalledWith("octo", "diagrams", "plantuml/mine", "head-sha");
    expect(provider.putFile).toHaveBeenCalledWith(
      "octo",
      "diagrams",
      expect.objectContaining({
        path: "docs/flow.puml",
        branch: "plantuml/mine",
        message: "Update flow.puml",
        content: EDITED,
        version: "blob-1",
      }),
    );
    expect(provider.createReview).toHaveBeenCalledWith(
      "octo",
      "diagrams",
      expect.objectContaining({ title: "My title", head: "plantuml/mine", base: "main" }),
    );
    expect(onProposed).toHaveBeenCalledWith(
      expect.objectContaining({ proposal: expect.objectContaining({ branch: "plantuml/mine", number: 7 }) }),
    );
    expect(screen.getByRole("link", { name: "Open pull request #7 on GitHub" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
  });

  it("explains a branch name that already exists", async () => {
    provider.createBranch.mockRejectedValue(new GitProviderError("invalid", "exists", 422));
    open();
    await ready();
    fireEvent.change(field("Branch"), { target: { value: "taken" } });
    fireEvent.click(submitButton());
    expect((await screen.findByRole("alert")).textContent).toBe(
      "A branch named taken already exists. Choose another name.",
    );
    expect(provider.putFile).not.toHaveBeenCalled();
  });

  it("shows load failures and a generic message for unknown errors", async () => {
    provider.getVersionText.mockRejectedValue(new GitProviderError("not-found", "The file is gone."));
    open();
    expect((await screen.findByRole("alert")).textContent).toBe("The file is gone.");
    expect(screen.queryByText("Comparing with the version you opened…")).toBeNull();
    cleanup();
    provider.getVersionText.mockRejectedValue(new Error("boom"));
    open();
    expect((await screen.findByRole("alert")).textContent).toBe("Something went wrong while talking to GitHub.");
  });

  it("adds a commit to the tab's open pull request instead of opening another", async () => {
    const proposal = {
      branch: "plantuml/flow",
      number: 7,
      htmlUrl: "https://github.com/octo/diagrams/pull/7",
      sha: "blob-2",
    };
    provider.getReview.mockResolvedValue({
      number: 7,
      label: "#7",
      htmlUrl: proposal.htmlUrl,
      state: "open",
      merged: false,
    });
    provider.updateReview.mockResolvedValue({
      number: 7,
      label: "#7",
      htmlUrl: proposal.htmlUrl,
      state: "open",
      merged: false,
    });
    open({ origin: { ...ORIGIN, proposal } });
    await screen.findByRole("button", { name: "Add commit" });
    expect(screen.queryByLabelText("Branch")).toBeNull();
    expect(screen.getByRole("link", { name: "pull request #7" }).getAttribute("href")).toBe(proposal.htmlUrl);
    fireEvent.click(submitButton("Add commit"));
    await screen.findByText("Added a commit to pull request #7 and updated its description.");
    expect(provider.createBranch).not.toHaveBeenCalled();
    expect(provider.putFile).toHaveBeenCalledWith(
      "octo",
      "diagrams",
      expect.objectContaining({ branch: "plantuml/flow", version: "blob-2" }),
    );
  });

  it("merges newer upstream changes, shows what changes, and proposes the merged source", async () => {
    const upstream = LONG_UPSTREAM;
    provider.getVersionText.mockResolvedValue(LONG_BASE);
    provider.putFile.mockRejectedValueOnce(new GitProviderError("conflict", "changed", 409));
    provider.getFile.mockResolvedValue({
      name: "flow.puml",
      path: "docs/flow.puml",
      size: 1,
      content: upstream,
      version: "blob-9",
    });
    const { onSourceMerged, onProposed } = open({ source: LONG_EDITED });
    await ready();
    fireEvent.click(submitButton());
    expect((await screen.findByRole("status")).textContent).toMatch(/changed on main since you opened it/);
    expect(screen.getByRole("heading", { name: "What changed on main" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "What your proposal will add on top" })).toBeTruthy();
    expect(provider.deleteBranch).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Use merged version and propose" }));
    await screen.findByText("Opened pull request #7 in octo/diagrams.");
    expect(onSourceMerged).toHaveBeenCalledWith(
      expect.stringContaining("Frank -> Gina"),
      expect.objectContaining({ sha: "blob-9" }),
    );
    expect(onProposed).toHaveBeenCalled();
  });

  it("stops when the merged version cannot be applied to the tab", async () => {
    const upstream = LONG_UPSTREAM;
    provider.getVersionText.mockResolvedValue(LONG_BASE);
    provider.putFile.mockRejectedValueOnce(new GitProviderError("conflict", "changed", 409));
    provider.getFile.mockResolvedValue({
      name: "flow.puml",
      path: "docs/flow.puml",
      size: 1,
      content: upstream,
      version: "blob-9",
    });
    open({ source: LONG_EDITED, onSourceMerged: () => false });
    await ready();
    fireEvent.click(submitButton());
    fireEvent.click(await screen.findByRole("button", { name: "Use merged version and propose" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The merged version could not be applied to the tab.");
  });

  it("reports overlapping edits as a conflict and commits nothing", async () => {
    const upstream = "@startuml\nAlice -> Bob : other\n@enduml\n";
    provider.putFile.mockRejectedValueOnce(new GitProviderError("conflict", "changed", 409));
    provider.getFile.mockResolvedValue({
      name: "flow.puml",
      path: "docs/flow.puml",
      size: 1,
      content: upstream,
      version: "blob-9",
    });
    open();
    await ready();
    fireEvent.click(submitButton());
    expect((await screen.findByRole("alert")).textContent).toMatch(/the same parts were edited in both places/);
    expect(screen.getByText(/Open the file from GitHub again/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /propose/i })).toBeNull();
  });

  it("keeps the original message when upstream turns out not to be newer, and when reading it fails", async () => {
    provider.putFile.mockRejectedValue(new GitProviderError("conflict", "changed", 409));
    provider.getFile.mockResolvedValue({
      name: "flow.puml",
      path: "docs/flow.puml",
      size: 1,
      content: BASE,
      version: "blob-1",
    });
    open();
    await ready();
    fireEvent.click(submitButton());
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/was not overwritten/));
    provider.getFile.mockRejectedValue(new GitProviderError("network", "Offline."));
    fireEvent.click(submitButton());
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Offline."));
  });

  it("closes through Cancel", async () => {
    const { onClose } = open();
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
  });
});
