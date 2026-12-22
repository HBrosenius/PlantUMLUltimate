// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeGitProvider } from "./fake-git-provider.testkit";
import { GitProviderError } from "./git-provider";
import { ProposeNewFileDialog } from "./ProposeNewFileDialog";

const hosts = vi.hoisted(() => ({ state: { ready: true, provider: undefined as unknown } }));
vi.mock("./git-clients", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./git-clients")>()),
  useGitProvider: () => hosts.state,
}));

const SOURCE = "@startuml\nAlice -> Bob\n@enduml\n";
let provider: ReturnType<typeof fakeGitProvider>;

function open(props: { provider?: "github" | "gitlab"; fileName?: string } = {}) {
  const onProposed = vi.fn();
  const onClose = vi.fn();
  const onOpenSettings = vi.fn();
  render(
    <ProposeNewFileDialog
      source={SOURCE}
      fileName={props.fileName ?? "My flow.txt"}
      onProposed={onProposed}
      onClose={onClose}
      onOpenSettings={onOpenSettings}
      {...(props.provider ? { provider: props.provider } : {})}
    />,
  );
  return { onProposed, onClose, onOpenSettings };
}

async function choose() {
  await screen.findByLabelText("Repository");
  fireEvent.change(screen.getByLabelText("Repository"), { target: { value: "octo/diagrams" } });
  await screen.findByLabelText("Base branch");
}
const field = (name: string | RegExp) => screen.getByLabelText(name) as HTMLInputElement;
const openButton = () => screen.getByRole("button", { name: /Open pull request|Proposing/ }) as HTMLButtonElement;

beforeEach(() => {
  provider = fakeGitProvider();
  hosts.state = { ready: true, provider };
});
afterEach(cleanup);

describe("ProposeNewFileDialog", () => {
  it("waits for the token check, then sends the visitor to Settings when there is no token", () => {
    hosts.state = { ready: false, provider: undefined };
    const { onClose, onOpenSettings } = open();
    expect(screen.getByRole("status").textContent).toBe("Checking for a saved token…");
    cleanup();
    hosts.state = { ready: true, provider: undefined };
    const second = open();
    expect(screen.getByRole("dialog", { name: "Propose as new file on GitHub" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open Settings → GitHub" }));
    expect(second.onClose).toHaveBeenCalled();
    expect(second.onOpenSettings).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(onOpenSettings).not.toHaveBeenCalled();
  });

  it("uses GitLab wording for a GitLab project", () => {
    hosts.state = { ready: true, provider: undefined };
    open({ provider: "gitlab" });
    expect(screen.getByRole("dialog", { name: "Propose as new file on GitLab" })).toBeTruthy();
    expect(screen.getByText(/To propose a file, add a GitLab token/)).toBeTruthy();
  });

  it("suggests a PlantUML path, branch, commit message and title from the tab name", async () => {
    open();
    await choose();
    expect(field("File path").value).toBe("My flow.puml");
    expect(field("New branch name").value).toMatch(/^plantuml\/my-flow-\d{8}$/);
    expect(field("Commit message").value).toBe("Add My flow.puml");
    expect(field(/Pull request title/).value).toBe("Add My flow.puml");
    expect(screen.getByTestId("github-propose-body").textContent).toContain("Alice -> Bob");
  });

  it.each([
    ["", /Enter a file path/],
    ["/docs/a.puml", /remove the slash/],
    ["docs\\a.puml", /Use \/ between folders/],
    ["docs/", /must end with a file name/],
    ["docs//a.puml", /empty folder name/],
    ["../a.puml", /cannot contain \./],
    ["docs/a.txt", /PlantUML extension/],
  ])("refuses the file path %j and does not enable proposing", async (path, message) => {
    open();
    await choose();
    fireEvent.change(field("File path"), { target: { value: path } });
    expect(screen.getByRole("status").textContent).toMatch(message);
    expect(field("File path").getAttribute("aria-invalid")).toBe("true");
    expect(openButton().disabled).toBe(true);
    fireEvent.submit(openButton().closest("form")!);
    expect(provider.createBranch).not.toHaveBeenCalled();
  });

  it("keeps the derived names following the path until the user edits them", async () => {
    open();
    await choose();
    fireEvent.change(field("Commit message"), { target: { value: "My own message" } });
    fireEvent.change(field("File path"), { target: { value: "docs/auth.puml" } });
    expect(field("Commit message").value).toBe("My own message");
    expect(field("New branch name").value).toMatch(/^plantuml\/auth-/);
    expect(field(/Pull request title/).value).toBe("Add auth.puml");
    fireEvent.change(field("New branch name"), { target: { value: "mine" } });
    fireEvent.change(field(/Pull request title/), { target: { value: "My title" } });
    fireEvent.change(field("File path"), { target: { value: "docs/other.puml" } });
    expect(field("New branch name").value).toBe("mine");
    expect(field(/Pull request title/).value).toBe("My title");
  });

  it("needs a repository and a branch name before it can open a request", async () => {
    open();
    expect(openButton().disabled).toBe(true);
    await choose();
    expect(openButton().disabled).toBe(false);
    fireEvent.change(field("New branch name"), { target: { value: "  " } });
    expect(openButton().disabled).toBe(true);
  });

  it("commits to a new branch, opens the request and reports it", async () => {
    const { onProposed } = open();
    await choose();
    fireEvent.change(field("File path"), { target: { value: "docs/flow.puml" } });
    fireEvent.change(field("New branch name"), { target: { value: "plantuml/flow" } });
    fireEvent.click(openButton());
    await screen.findByText("Opened pull request #7 in octo/diagrams.");
    expect(provider.createBranch).toHaveBeenCalledWith("octo", "diagrams", "plantuml/flow", "head-sha");
    expect(provider.putFile).toHaveBeenCalledWith(
      "octo",
      "diagrams",
      expect.objectContaining({ path: "docs/flow.puml", branch: "plantuml/flow", content: SOURCE }),
    );
    expect(onProposed).toHaveBeenCalledWith(
      expect.objectContaining({
        path: "docs/flow.puml",
        ref: "main",
        proposal: expect.objectContaining({ number: 7 }),
      }),
    );
    expect(screen.getByRole("link", { name: "Open pull request #7 on GitHub" }).getAttribute("href")).toBe(
      "https://github.com/octo/diagrams/pull/7",
    );
    expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
  });

  it("explains a branch name that is already taken", async () => {
    provider.createBranch.mockRejectedValue(new GitProviderError("invalid", "Reference already exists", 422));
    open();
    await choose();
    fireEvent.click(openButton());
    expect((await screen.findByRole("alert")).textContent).toMatch(/A branch named plantuml\/.* already exists/);
    expect(provider.putFile).not.toHaveBeenCalled();
  });

  it("refuses a path that already exists on the base branch", async () => {
    provider.getFile.mockResolvedValue({ name: "x", path: "x", size: 1, content: "", version: "v" });
    open();
    await choose();
    fireEvent.click(openButton());
    expect((await screen.findByRole("alert")).textContent).toMatch(/already exists on main in octo\/diagrams/);
  });

  it("shows a generic message for an unexpected failure", async () => {
    provider.getBranchHead.mockRejectedValue(new Error("boom"));
    open();
    await choose();
    fireEvent.click(openButton());
    expect((await screen.findByRole("alert")).textContent).toBe("Something went wrong while talking to GitHub.");
    expect(openButton().disabled).toBe(false);
  });

  it("offers the first commit when the repository is empty", async () => {
    provider.getBranchHead.mockRejectedValue(new GitProviderError("empty-repository", "empty"));
    const { onProposed } = open();
    await choose();
    fireEvent.click(openButton());
    const addFirst = await screen.findByRole("button", { name: "Add as first commit on main" });
    expect(screen.getByText(/octo\/diagrams is empty/)).toBeTruthy();
    fireEvent.click(addFirst);
    await screen.findByText(/as its first commit on/);
    expect(provider.putFile).toHaveBeenCalledWith(
      "octo",
      "diagrams",
      expect.objectContaining({ path: "My flow.puml", content: SOURCE }),
    );
    expect(provider.putFile.mock.calls[0]![2]).not.toHaveProperty("branch");
    expect(onProposed).toHaveBeenCalledWith(expect.objectContaining({ ref: "main" }));
    expect(screen.getByRole("link", { name: /Open My flow.puml on GitHub/ })).toBeTruthy();
  });

  it("reports a failed first commit", async () => {
    provider.getBranchHead.mockRejectedValue(new GitProviderError("empty-repository", "empty"));
    provider.putFile.mockRejectedValue(new GitProviderError("forbidden", "No push access."));
    open();
    await choose();
    fireEvent.click(openButton());
    fireEvent.click(await screen.findByRole("button", { name: "Add as first commit on main" }));
    await waitFor(() => expect(screen.getByText("No push access.")).toBeTruthy());
  });

  it("closes through Cancel", () => {
    const { onClose } = open();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
  });
});
