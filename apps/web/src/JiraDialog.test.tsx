// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { parseJiraDocumentBinding, type JiraDocumentBinding } from "@plantuml-studio/jira-integration";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JiraDialog } from "./JiraDialog";

// The client functions delegate to the real ones (the first tests stub fetch), unless a test overrides them.
const client = vi.hoisted(() => ({
  fns: {} as Record<string, ReturnType<typeof vi.fn>>,
  originals: {} as Record<string, (...args: never[]) => unknown>,
}));
vi.mock("./jira-client", async (importOriginal) => {
  const original = await importOriginal<typeof import("./jira-client")>();
  for (const name of [
    "jiraConnection",
    "jiraFields",
    "jiraSearch",
    "jiraUpdateIssues",
    "disconnectJira",
    "connectJiraApiToken",
  ] as const) {
    client.originals[name] = original[name] as never;
    client.fns[name] = vi.fn(original[name] as never);
  }
  return { ...original, ...client.fns };
});

beforeEach(() => {
  for (const [name, fn] of Object.entries(client.fns))
    fn.mockReset().mockImplementation(client.originals[name] as never);
  sessionStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("connects with email and API token and links to Atlassian token creation", async () => {
  let connected = false;
  const outbound = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).endsWith("/api/connect-token")) {
      expect(JSON.parse(String(init?.body))).toEqual({
        siteUrl: "https://acme.atlassian.net",
        email: "user@example.com",
        apiToken: "secret",
      });
      connected = true;
      return Response.json({ connected: true });
    }
    if (String(input).includes("/api/fields")) return Response.json({ fields: [] });
    return Response.json({
      connected,
      sites: connected ? [{ id: "cloud-1", url: "https://acme.atlassian.net", name: "Acme" }] : [],
    });
  });
  vi.stubGlobal("fetch", outbound);
  render(
    <JiraDialog
      endpoint="https://integrations.example"
      source="@startgantt\n@endgantt"
      binding={undefined}
      readOnly={false}
      onApply={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  const token = await screen.findByLabelText("API token");
  expect(token.getAttribute("type")).toBe("password");
  expect(screen.getByRole("link", { name: "Atlassian API token" }).getAttribute("href")).toBe(
    "https://id.atlassian.com/manage-profile/security/api-tokens",
  );
  expect(screen.getByRole("button", { name: "Connect with Atlassian OAuth" })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Jira site URL"), { target: { value: "https://acme.atlassian.net" } });
  fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "user@example.com" } });
  fireEvent.change(token, { target: { value: "secret" } });
  fireEvent.click(screen.getByRole("button", { name: "Connect with API token" }));
  await waitFor(() => expect(screen.queryByLabelText("API token")).toBeNull());
});

it("reports a lost session after Jira accepts the token instead of silently returning to the form", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/api/connect-token")) return Response.json({ connected: true });
      return Response.json({ connected: false }, { status: 401 });
    }),
  );
  render(
    <JiraDialog
      endpoint="https://integrations.example"
      source="@startgantt\n@endgantt"
      binding={undefined}
      readOnly={false}
      onApply={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  await screen.findByLabelText("API token");
  fireEvent.change(screen.getByLabelText("Jira site URL"), { target: { value: "https://acme.atlassian.net" } });
  fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "user@example.com" } });
  fireEvent.change(screen.getByLabelText("API token"), { target: { value: "secret" } });
  fireEvent.click(screen.getByRole("button", { name: "Connect with API token" }));
  expect((await screen.findByRole("alert")).textContent).toContain("browser could not keep the connection session");
});

const ENDPOINT = "https://integrations.example";
const SITE = { id: "cloud-1", url: "https://acme.atlassian.net", name: "Acme" };
const GANTT = "@startgantt\nProject starts 2026-01-05\n@endgantt";
const issue = (id: number, summary: string, due: string, extra: Record<string, unknown> = {}) => ({
  id: String(id),
  key: `APP-${id - 10000}`,
  fields: { summary, updated: "2026-01-01T00:00:00.000Z", duedate: due, ...extra },
});
const ISSUES = [issue(10001, "Design", "2026-01-20"), issue(10002, "Build", "2026-02-10")];
const FIELDS = [
  { id: "customfield_1", name: "Start date", custom: true, type: "date" },
  { id: "customfield_2", name: "Sprint", custom: true, type: "array" },
];

function connected(overrides: Partial<Record<string, unknown>> = {}) {
  client.fns.jiraConnection!.mockResolvedValue({ connected: true, sites: [SITE] });
  client.fns.jiraFields!.mockResolvedValue(FIELDS);
  client.fns.jiraSearch!.mockResolvedValue({ issues: ISSUES });
  client.fns.disconnectJira!.mockResolvedValue(undefined);
  for (const [name, value] of Object.entries(overrides)) client.fns[name]!.mockResolvedValue(value);
}

function open(props: Partial<Parameters<typeof JiraDialog>[0]> = {}) {
  const onApply = vi.fn();
  const onClose = vi.fn();
  const view = render(
    <JiraDialog
      endpoint={ENDPOINT}
      source={GANTT}
      binding={undefined}
      readOnly={false}
      onApply={onApply}
      onClose={onClose}
      {...props}
    />,
  );
  return { onApply, onClose, view };
}
const importTab = async () => {
  fireEvent.click(await screen.findByRole("tab", { name: "Import from query" }));
};
const typeJql = (value = "project = APP") => fireEvent.change(screen.getByLabelText("JQL"), { target: { value } });
const reviewButton = () =>
  screen.getByRole("button", { name: /Review (import|refresh)|Checking Jira/ }) as HTMLButtonElement;

describe("JiraDialog connection", () => {
  it("is a named modal dialog and shows the connection check first", async () => {
    connected();
    open();
    expect(screen.getByRole("dialog", { name: "Jira integration" }).getAttribute("aria-modal")).toBe("true");
    expect(screen.getByText("Checking Jira connection…")).toBeTruthy();
    expect(await screen.findByText(/Connected to Acme/)).toBeTruthy();
  });

  it("shows why Jira could not be reached", async () => {
    client.fns.jiraConnection!.mockRejectedValue(new Error("Integration service is down."));
    open();
    expect((await screen.findByRole("alert")).textContent).toBe("Integration service is down.");
    client.fns.jiraConnection!.mockRejectedValue("odd");
    cleanup();
    open();
    expect((await screen.findByRole("alert")).textContent).toBe("Could not reach Jira");
  });

  it("closes from the x button, Cancel and the backdrop, but not from a press inside", async () => {
    client.fns.jiraConnection!.mockResolvedValue({ connected: false });
    const { onClose } = open();
    await screen.findByLabelText("API token");
    fireEvent.mouseDown(screen.getByRole("dialog"));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Close Jira integration" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.mouseDown(screen.getByRole("dialog").parentElement!);
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("shows API token connection errors and clears the token after submitting it", async () => {
    client.fns.jiraConnection!.mockResolvedValue({ connected: false });
    client.fns.connectJiraApiToken!.mockRejectedValueOnce(new Error("Jira rejected the credentials."));
    open();
    fireEvent.change(await screen.findByLabelText("Jira site URL"), {
      target: { value: "https://acme.atlassian.net" },
    });
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "u@example.com" } });
    fireEvent.change(screen.getByLabelText("API token"), { target: { value: "secret-token" } });
    fireEvent.click(screen.getByRole("button", { name: "Connect with API token" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Jira rejected the credentials.");
    client.fns.connectJiraApiToken!.mockRejectedValueOnce("odd");
    fireEvent.click(screen.getByRole("button", { name: "Connect with API token" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Could not connect to Jira"));
    client.fns.connectJiraApiToken!.mockResolvedValueOnce(undefined);
    client.fns.jiraConnection!.mockResolvedValue({ connected: true, sites: [SITE] });
    client.fns.jiraFields!.mockResolvedValue([]);
    fireEvent.click(screen.getByRole("button", { name: "Connect with API token" }));
    expect(await screen.findByText(/Connected to Acme/)).toBeTruthy();
    expect(document.body.textContent).not.toContain("secret-token");
  });

  it("opens the Atlassian OAuth popup, and says so when popups are blocked", async () => {
    client.fns.jiraConnection!.mockResolvedValue({ connected: false });
    const popup = vi.fn(() => null);
    vi.stubGlobal("open", popup);
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Connect with Atlassian OAuth" }));
    expect(popup).toHaveBeenCalledWith(
      expect.stringContaining(`${ENDPOINT}/oauth/start?return_url=`),
      "plantuml-studio-jira-oauth",
      expect.any(String),
    );
    expect(screen.getByRole("alert").textContent).toBe("Allow popups for this site to connect Jira");
  });

  it("reloads the connection when the OAuth popup reports success, and explains a failure", async () => {
    client.fns.jiraConnection!.mockResolvedValue({ connected: false });
    open();
    await screen.findByLabelText("API token");
    const message = (data: unknown, origin = window.location.origin) =>
      act(() => {
        window.dispatchEvent(new MessageEvent("message", { data, origin }));
      });
    message({ type: "plantuml-studio:jira-oauth", result: "rate-limited" });
    expect(screen.getByRole("alert").textContent).toBe("Too many sign-in attempts, try again in a minute.");
    message({ type: "plantuml-studio:jira-oauth", result: "denied" });
    expect(screen.getByRole("alert").textContent).toBe("Jira authorization was not completed");
    // Other origins and unrelated messages are ignored.
    message({ type: "plantuml-studio:jira-oauth", result: "connected" }, "https://evil.example");
    message({ type: "other" });
    message("text");
    message(null);
    expect(client.fns.jiraConnection).toHaveBeenCalledTimes(1);
    client.fns.jiraConnection!.mockResolvedValue({ connected: true, sites: [SITE] });
    client.fns.jiraFields!.mockResolvedValue([]);
    message({ type: "plantuml-studio:jira-oauth", result: "connected" });
    expect(await screen.findByText(/Connected to Acme/)).toBeTruthy();
  });

  it("disconnects, and reports a failure to do so", async () => {
    connected();
    open();
    await screen.findByText(/Connected to Acme/);
    client.fns.disconnectJira!.mockRejectedValueOnce(new Error("Could not disconnect Jira (500)"));
    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Could not disconnect Jira (500)");
    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    await screen.findByLabelText("API token");
    expect(client.fns.disconnectJira).toHaveBeenCalledTimes(2);
  });

  it("offers a choice of sites and the link tab by default for a new chart", async () => {
    connected({
      jiraConnection: {
        connected: true,
        sites: [SITE, { id: "cloud-2", url: "https://beta.atlassian.net", name: "Beta" }],
      },
    });
    open();
    const site = (await screen.findByLabelText("Jira site")) as HTMLSelectElement;
    expect(Array.from(site.options).map((option) => option.textContent)).toEqual(["Acme", "Beta"]);
    expect(screen.getByRole("tab", { name: "Link issue" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.change(site, { target: { value: "cloud-2" } });
    await waitFor(() => expect(client.fns.jiraFields).toHaveBeenLastCalledWith(ENDPOINT, "cloud-2"));
  });

  it("starts on Import for a chart that was imported before, and on Link when opened for a task", async () => {
    connected();
    const binding = {
      version: 1,
      bindingId: "b1",
      cloudId: "cloud-1",
      siteUrl: SITE.url,
      jql: "project = APP",
      mode: "pull",
    } as JiraDocumentBinding;
    open({ binding });
    expect((await screen.findByRole("tab", { name: "Import from query" })).getAttribute("aria-selected")).toBe("true");
    expect((screen.getByLabelText("JQL") as HTMLTextAreaElement).value).toBe("project = APP");
    expect(screen.getByRole("button", { name: "Review refresh" })).toBeTruthy();
    cleanup();
    open({ binding, linkTaskId: "build" });
    expect((await screen.findByRole("tab", { name: "Link issue" })).getAttribute("aria-selected")).toBe("true");
  });

  it("closes after linking an issue to a task", async () => {
    connected();
    client.fns.jiraSearch!.mockResolvedValue({ issues: [{ key: "APP-1", fields: { summary: "Design" } }] });
    const { onApply, onClose } = open({ source: "@startgantt\n[Design] as [design] lasts 2 days\n@endgantt" });
    fireEvent.change(await screen.findByLabelText("Issue key or link"), { target: { value: "APP-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Look up issue" }));
    await screen.findByText("Design", { selector: "p.jira-link-preview" }).catch(() => undefined);
    await waitFor(() =>
      expect((screen.getByRole("button", { name: "Link task" }) as HTMLButtonElement).disabled).toBe(false),
    );
    fireEvent.click(screen.getByRole("button", { name: "Link task" }));
    expect(onApply).toHaveBeenCalledWith(
      expect.stringContaining("https://acme.atlassian.net/browse/APP-1"),
      "Linked Design to APP-1",
    );
    expect(onClose).toHaveBeenCalled();
  });
});

describe("JiraDialog import and review", () => {
  async function prepared(props: Partial<Parameters<typeof JiraDialog>[0]> = {}) {
    connected();
    const handlers = open(props);
    await importTab();
    typeJql();
    return handlers;
  }

  it("keeps Review disabled until there is a query, and for read-only charts", async () => {
    connected();
    open({ readOnly: true });
    await importTab();
    expect(reviewButton().disabled).toBe(true);
    typeJql();
    expect(reviewButton().disabled).toBe(true);
    cleanup();
    open();
    await importTab();
    expect(reviewButton().disabled).toBe(true);
    typeJql("  ");
    expect(reviewButton().disabled).toBe(true);
    typeJql("project = APP");
    expect(reviewButton().disabled).toBe(false);
  });

  it("maps the start date field and says what it will do", async () => {
    connected();
    open();
    await importTab();
    await waitFor(() =>
      expect((screen.getByLabelText("PlantUML start date") as HTMLSelectElement).value).toBe("customfield_1"),
    );
    expect(screen.getByRole("status").textContent).toBe("Start date is mapped to Start date.");
    expect(
      Array.from((screen.getByLabelText("PlantUML start date") as HTMLSelectElement).options).map((o) => o.textContent),
    ).toEqual(["Do not synchronize", "Start date"]);
    fireEvent.change(screen.getByLabelText("PlantUML start date"), { target: { value: "" } });
    expect(screen.getByRole("status").textContent).toMatch(/Select a Jira date field/);
    expect((screen.getByLabelText("PlantUML due date") as HTMLSelectElement).disabled).toBe(true);
  });

  it("reports fields that could not be loaded", async () => {
    connected();
    client.fns.jiraFields!.mockRejectedValue(new Error("Fields unavailable."));
    open();
    expect((await screen.findByRole("alert")).textContent).toBe("Fields unavailable.");
  });

  it("reviews what an import would create, then applies it with a binding and closes", async () => {
    const { onApply, onClose } = await prepared();
    fireEvent.click(reviewButton());
    const summary = await screen.findByRole("group", { name: "Jira synchronization summary" });
    expect(summary.textContent).toContain("2 created");
    expect(screen.getByRole("list").textContent).toContain("APP-1");
    expect(client.fns.jiraSearch).toHaveBeenCalledWith(
      ENDPOINT,
      expect.objectContaining({
        cloudId: "cloud-1",
        jql: "project = APP",
        fields: expect.arrayContaining(["issuelinks"]),
      }),
      expect.any(AbortSignal),
    );
    fireEvent.click(screen.getByRole("button", { name: "Apply changes" }));
    expect(onClose).toHaveBeenCalled();
    const [source, message] = onApply.mock.calls[0] as [string, string];
    expect(message).toMatch(/Jira synchronized 2 issues · 2 chart changes/);
    expect(source).toContain("Design");
    expect(source).toContain("Build");
    const binding = parseJiraDocumentBinding(source);
    expect(binding).toMatchObject({ cloudId: "cloud-1", jql: "project = APP", mode: "pull", siteUrl: SITE.url });
    expect(Object.keys(binding!.baselines ?? {})).toEqual(["10001", "10002"]);
  });

  it("goes back from the review to the query, and cancels", async () => {
    const { onClose } = await prepared();
    fireEvent.click(reviewButton());
    await screen.findByRole("group", { name: "Jira synchronization summary" });
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect((screen.getByLabelText("JQL") as HTMLTextAreaElement).value).toBe("project = APP");
    fireEvent.click(reviewButton());
    await screen.findByRole("group", { name: "Jira synchronization summary" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("reads every page of results and stops on a repeated page token", async () => {
    connected();
    client.fns
      .jiraSearch!.mockResolvedValueOnce({ issues: [ISSUES[0]], nextPageToken: "t1" })
      .mockResolvedValueOnce({ issues: [ISSUES[1]] });
    open();
    await importTab();
    typeJql();
    fireEvent.click(reviewButton());
    const summary = await screen.findByRole("group", { name: "Jira synchronization summary" });
    expect(summary.textContent).toContain("2 created");
    expect(client.fns.jiraSearch!.mock.calls[1]![1]).toMatchObject({ nextPageToken: "t1" });
    cleanup();
    client.fns.jiraSearch!.mockReset().mockResolvedValue({ issues: [ISSUES[0]], nextPageToken: "same" });
    open();
    await importTab();
    typeJql();
    fireEvent.click(reviewButton());
    expect((await screen.findByRole("alert")).textContent).toBe("Jira returned a repeated page token");
  });

  it("explains a failed read and lets the user try again", async () => {
    connected();
    client.fns.jiraSearch!.mockRejectedValueOnce(new Error("JQL is invalid."));
    open();
    await importTab();
    typeJql("nonsense");
    fireEvent.click(reviewButton());
    expect((await screen.findByRole("alert")).textContent).toBe("JQL is invalid.");
    client.fns.jiraSearch!.mockRejectedValueOnce("odd");
    fireEvent.click(reviewButton());
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Could not import Jira issues"));
    expect(reviewButton().disabled).toBe(false);
  });

  it("shows progress while reading and can cancel the reading", async () => {
    connected();
    let signal: AbortSignal | undefined;
    client.fns.jiraSearch!.mockImplementation(
      (_endpoint: string, _request: unknown, abort?: AbortSignal) =>
        new Promise((_, reject) => {
          signal = abort;
          abort?.addEventListener("abort", () => reject(new Error("The request was cancelled.")));
        }),
    );
    open();
    await importTab();
    typeJql();
    fireEvent.click(reviewButton());
    expect(await screen.findByText("Reading Jira…")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel reading" }));
    expect(signal?.aborted).toBe(true);
    expect((await screen.findByRole("alert")).textContent).toBe("The request was cancelled.");
  });

  it("refuses an out-of-date review when the chart changed after it was prepared", async () => {
    connected();
    const { onApply, view } = open();
    await importTab();
    typeJql();
    fireEvent.click(reviewButton());
    await screen.findByRole("group", { name: "Jira synchronization summary" });
    view.rerender(
      <JiraDialog
        endpoint={ENDPOINT}
        source={`${GANTT}\n' edited`}
        binding={undefined}
        readOnly={false}
        onApply={onApply}
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Apply changes" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/The chart changed after this review was prepared/);
    expect(onApply).not.toHaveBeenCalled();
  });
});

describe("JiraDialog refresh, conflicts, removals and publishing", () => {
  /** Imports the two issues through the dialog and returns the resulting chart and its binding. */
  async function firstImport(publish = false) {
    connected();
    const { onApply } = open();
    await importTab();
    typeJql();
    if (publish) fireEvent.click(screen.getByLabelText(/Allow reviewed summary and date changes/));
    fireEvent.click(reviewButton());
    await screen.findByRole("group", { name: "Jira synchronization summary" });
    fireEvent.click(screen.getByRole("button", { name: "Apply changes" }));
    const [source] = onApply.mock.calls[0] as [string, string];
    cleanup();
    return { source, binding: parseJiraDocumentBinding(source)! };
  }
  const refresh = async (source: string, binding: JiraDocumentBinding, jira = ISSUES) => {
    client.fns.jiraSearch!.mockReset().mockResolvedValue({ issues: jira });
    const handlers = open({ source, binding });
    await screen.findByRole("button", { name: "Review refresh" });
    fireEvent.click(reviewButton());
    await screen.findByRole("group", { name: "Jira synchronization summary" });
    return handlers;
  };

  it("says the chart is up to date when nothing changed in Jira", async () => {
    const { source, binding } = await firstImport();
    await refresh(source, binding);
    expect(screen.getByText("The chart is already up to date.")).toBeTruthy();
    expect(screen.getByRole("group", { name: "Jira synchronization summary" }).textContent).toContain("2 unchanged");
  });

  it("applies updates made in Jira without asking, and describes them", async () => {
    const { source, binding } = await firstImport();
    const { onApply } = await refresh(source, binding, [
      issue(10001, "Design renamed in Jira", "2026-01-20"),
      ISSUES[1]!,
    ]);
    expect(screen.getByRole("list").textContent).toContain("APP-1");
    expect(screen.getByRole("list").textContent).toContain("updated");
    fireEvent.click(screen.getByRole("button", { name: "Apply changes" }));
    expect(onApply.mock.calls[0]![0]).toContain("Design renamed in Jira");
  });

  it("makes the user resolve fields changed on both sides before applying", async () => {
    const { source, binding } = await firstImport();
    const local = source.replace("[Design] as", "[Design (local)] as");
    const { onApply } = await refresh(local, binding, [issue(10001, "Design (Jira)", "2026-01-20"), ISSUES[1]!]);
    expect(screen.getByText("1 fields need resolution")).toBeTruthy();
    const section = screen.getByRole("region", { name: "APP-1 summary" });
    expect(within(section).getByText("changed in both")).toBeTruthy();
    expect(within(section).getByText("Design (local)")).toBeTruthy();
    expect(within(section).getByText("Design (Jira)")).toBeTruthy();
    const apply = screen.getByRole("button", { name: "Resolve 1 items" }) as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    fireEvent.click(within(section).getByRole("button", { name: "Keep local" }));
    expect(within(section).getByRole("button", { name: "Keep local" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(section).getByRole("button", { name: "Use Jira" }));
    expect(within(section).getByRole("button", { name: "Keep local" }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "Keep all local" }));
    expect((screen.getByRole("button", { name: "Apply changes" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Use all Jira" }));
    fireEvent.click(screen.getByRole("button", { name: "Apply changes" }));
    expect(onApply.mock.calls[0]![0]).toContain("Design (Jira)");
    expect(onApply.mock.calls[0]![0]).not.toContain("Design (local)");
  });

  it("keeps the local value when asked to keep local", async () => {
    const { source, binding } = await firstImport();
    const { onApply } = await refresh(source.replace("[Design] as", "[Design (local)] as"), binding, ISSUES);
    fireEvent.click(screen.getByRole("button", { name: "Keep all local" }));
    fireEvent.click(screen.getByRole("button", { name: "Apply changes" }));
    expect(onApply.mock.calls[0]![0]).toContain("Design (local)");
  });

  it("asks what to do with tasks that left the query, and removes or keeps them as told", async () => {
    const { source, binding } = await firstImport();
    const { onApply } = await refresh(source, binding, [ISSUES[0]!]);
    expect(screen.getByText("1 tasks are no longer in the Jira query")).toBeTruthy();
    const apply = screen.getByRole("button", { name: "Resolve 1 items" }) as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    const remove = screen.getByRole("button", { name: "Remove" });
    fireEvent.click(remove);
    expect(remove.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Keep all" }));
    expect(screen.getByRole("button", { name: "Keep local" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Remove all" }));
    fireEvent.click(screen.getByRole("button", { name: "Apply changes" }));
    expect(onApply.mock.calls[0]![0]).not.toContain("Build");
    expect(onApply.mock.calls[0]![0]).toContain("Design");
  });

  it("publishes local summary changes to Jira once chosen, and reports the result", async () => {
    const { source, binding } = await firstImport(true);
    expect(binding.mode).toBe("review-publish");
    client.fns.jiraUpdateIssues!.mockImplementation(
      async (
        _e: string,
        request: { updates: Array<{ issueId: string; issueKey: string }> },
        progress?: (done: number, total: number) => void,
      ) => {
        progress?.(1, request.updates.length);
        return request.updates.map((update) => ({ issueId: update.issueId, issueKey: update.issueKey, ok: true }));
      },
    );
    const { onApply, onClose } = await refresh(source.replace("[Design] as", "[Design (local)] as"), binding);
    const section = screen.getByRole("region", { name: "APP-1 summary" });
    fireEvent.click(within(section).getByRole("button", { name: "Publish local" }));
    fireEvent.click(screen.getByRole("button", { name: "Apply changes" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(client.fns.jiraUpdateIssues).toHaveBeenCalledWith(
      ENDPOINT,
      { cloudId: "cloud-1", updates: [{ issueId: "10001", issueKey: "APP-1", fields: { summary: "Design (local)" } }] },
      expect.any(Function),
    );
    expect(onApply.mock.calls[0]![1]).toMatch(/1 published/);
  });

  it("keeps the dialog open and says which issues failed to publish, offering no retry before a refresh", async () => {
    const { source, binding } = await firstImport(true);
    client.fns.jiraUpdateIssues!.mockResolvedValue([{ issueId: "10001", issueKey: "APP-1", ok: false, status: 403 }]);
    const { onApply, onClose } = await refresh(source.replace("[Design] as", "[Design (local)] as"), binding);
    fireEvent.click(
      within(screen.getByRole("region", { name: "APP-1 summary" })).getByRole("button", { name: "Publish local" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Apply changes" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /Published 0 issues; APP-1: rejected \(403\)\. Refresh Jira before retrying\./,
    );
    const results = screen.getByRole("region", { name: "Jira publish results" });
    expect(results.textContent).toContain("APP-1: Rejected (403)");
    expect((screen.getByRole("button", { name: "Apply changes" }) as HTMLButtonElement).disabled).toBe(true);
    expect(onApply).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(sessionStorage.length).toBeGreaterThan(0);
  });

  it("describes uncertain and unattempted publish outcomes", async () => {
    sessionStorage.setItem(
      `plantuml-studio.jira-results:${ENDPOINT}:b1`,
      JSON.stringify([
        { issueId: "1", issueKey: "APP-1", ok: false, outcome: "uncertain" },
        { issueId: "2", issueKey: "APP-2", ok: false, outcome: "not-attempted" },
        { issueId: "3", issueKey: "APP-3", ok: true },
        { bad: true },
      ]),
    );
    connected();
    open({
      binding: {
        version: 1,
        bindingId: "b1",
        cloudId: "cloud-1",
        siteUrl: SITE.url,
        jql: "x",
        mode: "pull",
      } as JiraDocumentBinding,
    });
    const results = await screen.findByRole("region", { name: "Jira publish results" });
    expect(results.textContent).toContain("APP-1: Outcome uncertain — read Jira before retrying");
    expect(results.textContent).toContain("APP-2: Not attempted");
    expect(results.textContent).toContain("APP-3: Published");
    expect(within(results).getAllByRole("listitem")).toHaveLength(3);
  });

  it("reports a publish that throws, and keeps the chart untouched", async () => {
    const { source, binding } = await firstImport(true);
    client.fns.jiraUpdateIssues!.mockRejectedValue(new Error("Network down."));
    const { onApply } = await refresh(source.replace("[Design] as", "[Design (local)] as"), binding);
    fireEvent.click(
      within(screen.getByRole("region", { name: "APP-1 summary" })).getByRole("button", { name: "Publish local" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Apply changes" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Network down.");
    expect(onApply).not.toHaveBeenCalled();
  });
});
