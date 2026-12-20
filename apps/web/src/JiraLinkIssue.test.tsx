// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JiraLinkIssue } from "./JiraLinkIssue";

const client = vi.hoisted(() => ({ jiraSearch: vi.fn() }));
vi.mock("./jira-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./jira-client")>()),
  jiraSearch: client.jiraSearch,
}));

const SITE = { id: "cloud-1", url: "https://acme.atlassian.net", name: "Acme" };
const SOURCE = "@startgantt\n[Design] as [design] lasts 2 days\n[Build] as [build] lasts 3 days\n@endgantt";

beforeEach(() => {
  client.jiraSearch.mockReset();
});
afterEach(cleanup);

function link(props: Partial<Parameters<typeof JiraLinkIssue>[0]> = {}) {
  const onLink = vi.fn();
  render(
    <JiraLinkIssue
      endpoint="https://integrations.example"
      site={SITE}
      source={SOURCE}
      initialTaskId={undefined}
      readOnly={false}
      onLink={onLink}
      {...props}
    />,
  );
  return onLink;
}
const lookUp = (value: string) => {
  fireEvent.change(screen.getByLabelText("Issue key or link"), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Look up issue" }));
};
const found = (fields: Record<string, unknown> = {}) => ({
  issues: [
    {
      key: "APP-7",
      fields: { summary: "Do the thing", status: { name: "In Progress" }, assignee: { displayName: "Ada" }, ...fields },
    },
  ],
});

describe("JiraLinkIssue", () => {
  it("asks for a task first when the chart has none", () => {
    link({ source: "@startgantt\n@endgantt" });
    expect(screen.getByText(/Add a task to the chart first/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Look up issue" })).toBeNull();
  });

  it("leaves tasks created by the Jira import out of the list", () => {
    link({ source: `${SOURCE.replace("@endgantt", "")}[Imported] as [jira_5] lasts 1 day\n@endgantt` });
    const options = screen.getAllByRole("option").map((option) => option.textContent);
    expect(options).toEqual(["Design", "Build"]);
  });

  it("preselects the initial task, and falls back to the first when it is gone", () => {
    link({ initialTaskId: "build" });
    expect((screen.getByLabelText("Task") as HTMLSelectElement).value).toBe("build");
    cleanup();
    link({ initialTaskId: "missing" });
    expect((screen.getByLabelText("Task") as HTMLSelectElement).value).toBe("design");
  });

  it("keeps Look up disabled until something is typed, and Link task until an issue was found", () => {
    link();
    const submit = screen.getByRole("button", { name: "Look up issue" }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Link task" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Issue key or link"), { target: { value: "app-7" } });
    expect(submit.disabled).toBe(false);
  });

  it("looks up an issue by key, previews its summary, status and assignee, and links the chosen task", async () => {
    client.jiraSearch.mockResolvedValue(found());
    const onLink = link();
    fireEvent.change(screen.getByLabelText("Task"), { target: { value: "build" } });
    lookUp("app-7");
    const preview = await screen.findByRole("status");
    expect(preview.textContent).toContain("APP-7");
    expect(preview.textContent).toContain("Do the thing");
    expect(preview.textContent).toContain("In Progress · Ada");
    expect(client.jiraSearch).toHaveBeenCalledWith("https://integrations.example", {
      cloudId: "cloud-1",
      jql: expect.stringContaining("APP-7"),
      fields: ["status", "summary", "assignee"],
    });
    fireEvent.click(screen.getByRole("button", { name: "Link task" }));
    expect(onLink).toHaveBeenCalledWith(
      expect.stringContaining("https://acme.atlassian.net/browse/APP-7"),
      "Linked Build to APP-7",
    );
  });

  it("accepts an issue link on the selected site", async () => {
    client.jiraSearch.mockResolvedValue(found());
    link();
    lookUp("https://acme.atlassian.net/browse/APP-7");
    await screen.findByRole("status");
    expect((client.jiraSearch.mock.calls[0]![1] as { jql: string }).jql).toContain("APP-7");
  });

  it("explains an input that is not an issue, and a link for another site, without calling Jira", () => {
    link();
    lookUp("hello");
    expect(screen.getByRole("alert").textContent).toBe("Enter an issue key such as APP-123, or an issue link.");
    lookUp("https://other.atlassian.net/browse/APP-7");
    expect(screen.getByRole("alert").textContent).toContain("not the selected Jira site");
    expect(client.jiraSearch).not.toHaveBeenCalled();
  });

  it("says when the issue is not found or not visible", async () => {
    client.jiraSearch.mockResolvedValue({ issues: [] });
    link();
    lookUp("APP-9");
    expect((await screen.findByRole("alert")).textContent).toBe("Issue not found, or you have no access to it.");
    expect((screen.getByRole("button", { name: "Link task" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows why Jira could not be reached, or a generic message", async () => {
    client.jiraSearch.mockRejectedValueOnce(new Error("Jira is down."));
    link();
    lookUp("APP-7");
    expect((await screen.findByRole("alert")).textContent).toBe("Jira is down.");
    client.jiraSearch.mockRejectedValueOnce("odd");
    lookUp("APP-8");
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Could not reach Jira"));
  });

  it("shows a missing status and tolerates sparse issue fields", async () => {
    client.jiraSearch.mockResolvedValue({ issues: [{ key: "APP-7", fields: {} }] });
    link();
    lookUp("APP-7");
    const preview = await screen.findByRole("status");
    expect(preview.textContent).toContain("Status unavailable");
    expect(preview.textContent).not.toContain("·");
  });

  it("disables the lookup while it runs and forgets the preview when the input changes", async () => {
    let resolve!: (value: unknown) => void;
    client.jiraSearch.mockImplementation(() => new Promise((done) => (resolve = done)));
    link();
    lookUp("APP-7");
    expect((screen.getByRole("button", { name: "Looking up…" }) as HTMLButtonElement).disabled).toBe(true);
    resolve(found());
    await screen.findByRole("status");
    fireEvent.change(screen.getByLabelText("Issue key or link"), { target: { value: "APP-8" } });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("never links in read-only mode", async () => {
    client.jiraSearch.mockResolvedValue(found());
    const onLink = link({ readOnly: true });
    lookUp("APP-7");
    await screen.findByRole("status");
    const button = screen.getByRole("button", { name: "Link task" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(onLink).not.toHaveBeenCalled();
  });

  it("reports when the task has vanished from the chart before linking", async () => {
    client.jiraSearch.mockResolvedValue(found());
    const onLink = vi.fn();
    const props = {
      endpoint: "https://integrations.example",
      site: SITE,
      initialTaskId: "design",
      readOnly: false,
      onLink,
    };
    const { rerender } = render(<JiraLinkIssue {...props} source={SOURCE} />);
    lookUp("APP-7");
    await screen.findByRole("status");
    // The tab's source changes under the dialog: the chosen task is gone, so the first remaining one is used.
    rerender(<JiraLinkIssue {...props} source={SOURCE.replace(/\[Design\] as \[design\] lasts 2 days\n/, "")} />);
    fireEvent.click(screen.getByRole("button", { name: "Link task" }));
    expect(onLink).toHaveBeenCalledWith(expect.any(String), "Linked Build to APP-7");
  });
});
