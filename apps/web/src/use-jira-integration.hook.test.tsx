// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./jira-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./jira-client")>()),
  jiraConnection: vi.fn(),
  jiraFields: vi.fn(),
  jiraSearch: vi.fn(),
}));

import { jiraConnection, jiraFields, jiraSearch } from "./jira-client";
import { useJiraIntegration } from "./use-jira-integration";

const connection = vi.mocked(jiraConnection);
const fields = vi.mocked(jiraFields);
const search = vi.mocked(jiraSearch);

const SITE = "https://acme.atlassian.net";
const task = (id: string, key: string, origin = SITE) => ({ id, links: [{ url: `${origin}/browse/${key}` }] }) as never;
const docOf = (...tasks: unknown[]) => ({ tasks }) as never;

let endpointCounter = 0;
function setup(tasks: unknown[], source = "", setInteractionMessage = vi.fn()) {
  // The start-field lookup is cached per endpoint and site, so every test gets its own endpoint.
  localStorage.setItem("plantuml-studio.jira-integration-server", `https://int-${(endpointCounter += 1)}.test`);
  const doc = docOf(...tasks);
  const view = renderHook(() => useJiraIntegration({ source, document: doc, setInteractionMessage }));
  return { ...view, setInteractionMessage };
}

const flush = () => act(() => vi.advanceTimersByTimeAsync(700));

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  connection.mockReset();
  fields.mockReset().mockResolvedValue([]);
  search.mockReset();
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("endpoint resolution", () => {
  it("prefers the stored server and falls back to the default", () => {
    const stored = setup([]);
    expect(stored.result.current.endpoint).toMatch(/^https:\/\/int-\d+\.test$/);
    localStorage.clear();
    const view = renderHook(() =>
      useJiraIntegration({ source: "", document: docOf(), setInteractionMessage: vi.fn() }),
    );
    expect(view.result.current.endpoint).toBeTruthy();
    expect(view.result.current.endpoint.startsWith("https://")).toBe(true);
  });
});

describe("linked Jira status", () => {
  it("does nothing without linked tasks", async () => {
    const { result } = setup([{ id: "t1" }]);
    await flush();
    expect(connection).not.toHaveBeenCalled();
    expect(result.current.linkedJiraCount).toBe(0);
    expect(result.current.diagramStatuses.size).toBe(0);
  });

  it("marks tasks not-connected when the user has no Jira session", async () => {
    connection.mockResolvedValue({ connected: false } as never);
    const { result } = setup([task("t1", "ABC-1")]);
    await flush();
    expect(search).not.toHaveBeenCalled();
    expect(result.current.diagramStatuses.get("t1")).toBe("live-unknown");
    expect(result.current.linkedDetails.get("t1")).toMatchObject({
      issueKey: "ABC-1",
      url: `${SITE}/browse/ABC-1`,
      unavailable: "not-connected",
    });
  });

  it("marks tasks site-not-connected when the link points at an unconnected site", async () => {
    connection.mockResolvedValue({
      connected: true,
      sites: [{ id: "c", url: "https://other.atlassian.net" }],
    } as never);
    const { result } = setup([task("t1", "ABC-1")]);
    await flush();
    expect(result.current.linkedDetails.get("t1")?.unavailable).toBe("site-not-connected");
    expect(search).not.toHaveBeenCalled();
  });

  it("maps live statuses and details from the search response", async () => {
    connection.mockResolvedValue({ connected: true, sites: [{ id: "cloud-a", url: `${SITE}/` }] } as never);
    fields.mockResolvedValue([{ id: "customfield_1", name: "Start date", type: "date" }] as never);
    search.mockResolvedValue({
      issues: [
        {
          key: "abc-1",
          fields: {
            summary: "Build it",
            status: { name: "In Progress", statusCategory: { key: "indeterminate" } },
            assignee: { displayName: "Ada" },
          },
        },
        { key: "ABC-2", fields: { status: { name: 5, statusCategory: { key: "done" } }, assignee: null } },
      ],
    } as never);
    const { result } = setup([task("t1", "ABC-1"), task("t2", "ABC-2"), task("t3", "ABC-3")]);
    await flush();
    expect(search.mock.calls[0]?.[1]).toMatchObject({
      cloudId: "cloud-a",
      jql: "key in (ABC-1, ABC-2, ABC-3)",
    });
    expect(search.mock.calls[0]?.[1].fields).toContain("customfield_1");
    const s = result.current.diagramStatuses;
    expect(s.get("t1")).toBe("live-progress");
    expect(s.get("t2")).toBe("live-done");
    expect(s.get("t3")).toBe("live-unknown");
    expect(result.current.linkedDetails.get("t1")).toMatchObject({
      summary: "Build it",
      statusName: "In Progress",
      assignee: "Ada",
    });
    expect(result.current.linkedDetails.get("t2")?.statusName).toBeUndefined();
    expect(result.current.linkedDetails.get("t3")?.unavailable).toBe("not-found");
    expect(result.current.linkedSyncedAt).toBeTypeOf("number");
    expect(result.current.linkedRefreshing).toBe(false);
  });

  it("searches without a start field when the field lookup fails", async () => {
    connection.mockResolvedValue({ connected: true, sites: [{ id: "cloud-b", url: SITE }] } as never);
    fields.mockRejectedValue(new Error("403"));
    search.mockResolvedValue({ issues: [] } as never);
    setup([task("t1", "ABC-1")]);
    await flush();
    expect(search.mock.calls[0]?.[1].fields).not.toContain("customfield_1");
  });

  it("marks one site unreachable when its search fails, but still resolves the others", async () => {
    const other = "https://beta.atlassian.net";
    connection.mockResolvedValue({
      connected: true,
      sites: [
        { id: "a", url: SITE },
        { id: "b", url: other },
      ],
    } as never);
    search.mockRejectedValueOnce(new Error("502")).mockResolvedValueOnce({
      issues: [{ key: "XYZ-9", fields: { status: { statusCategory: { key: "new" } } } }],
    } as never);
    const { result } = setup([task("t1", "ABC-1"), task("t2", "XYZ-9", other)]);
    await flush();
    expect(result.current.linkedDetails.get("t1")?.unavailable).toBe("unreachable");
    expect(result.current.diagramStatuses.get("t2")).toBe("live-todo");
  });

  it("marks everything unreachable on the first failed connection and keeps earlier results afterwards", async () => {
    connection.mockRejectedValueOnce(new Error("offline"));
    const { result } = setup([task("t1", "ABC-1")]);
    await flush();
    expect(result.current.diagramStatuses.get("t1")).toBe("live-unknown");
    expect(result.current.linkedDetails.get("t1")?.unavailable).toBe("unreachable");

    connection.mockResolvedValue({ connected: true, sites: [{ id: "c", url: SITE }] } as never);
    search.mockResolvedValue({
      issues: [{ key: "ABC-1", fields: { status: { statusCategory: { key: "done" } } } }],
    } as never);
    act(() => result.current.refreshLinkedJira());
    await flush();
    expect(result.current.diagramStatuses.get("t1")).toBe("live-done");

    connection.mockRejectedValue(new Error("offline"));
    act(() => result.current.refreshLinkedJira());
    await flush();
    expect(result.current.diagramStatuses.get("t1")).toBe("live-done");
    expect(result.current.linkedRefreshing).toBe(false);
  });

  it("ignores links that are not https browse links", async () => {
    const { result } = setup([task("t1", "ABC-1", "http://insecure.example")]);
    await flush();
    expect(result.current.linkedJiraCount).toBe(0);
    expect(connection).not.toHaveBeenCalled();
  });

  it("refreshes when the tab becomes visible, at most once a minute", async () => {
    connection.mockResolvedValue({ connected: false } as never);
    setup([task("t1", "ABC-1")]);
    await flush();
    expect(connection).toHaveBeenCalledTimes(1);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await flush();
    expect(connection).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(61_000));
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await flush();
    expect(connection).toHaveBeenCalledTimes(2);
  });

  it("re-reads statuses after the Jira dialog closes", async () => {
    connection.mockResolvedValue({ connected: false } as never);
    const { result } = setup([task("t1", "ABC-1")]);
    await flush();
    act(() => result.current.setJiraDialogOpen(true));
    await flush();
    expect(connection).toHaveBeenCalledTimes(1);
    act(() => result.current.setJiraDialogOpen(false));
    await flush();
    expect(connection).toHaveBeenCalledTimes(2);
  });

  it("aborts the pending lookup on unmount", async () => {
    connection.mockResolvedValue({ connected: false } as never);
    const { unmount } = setup([task("t1", "ABC-1")]);
    unmount();
    await flush();
    expect(connection).not.toHaveBeenCalled();
  });
});

describe("synchronised (bound) tasks", () => {
  it("reports no statuses for tasks without a stored baseline", () => {
    const { result } = setup([{ id: "t1", alias: { value: "jira_10001" } }], "@startgantt\n@endgantt");
    expect(result.current.taskStatuses.size).toBe(0);
    expect(result.current.binding).toBeUndefined();
  });
});

describe("OAuth return", () => {
  it("opens the Jira dialog and strips the parameter after a successful redirect", () => {
    window.history.replaceState(null, "", "/?jira=connected&view=split");
    const { result } = setup([]);
    expect(result.current.jiraDialogOpen).toBe(true);
    expect(window.location.search).toBe("?view=split");
  });

  it("shows a failure message instead of opening the dialog", () => {
    window.history.replaceState(null, "", "/?jira=rate-limited");
    const { result, setInteractionMessage } = setup([]);
    expect(result.current.jiraDialogOpen).toBe(false);
    expect(setInteractionMessage).toHaveBeenCalledWith("Too many sign-in attempts, try again in a minute.");
    expect(window.location.search).toBe("");
  });

  it("hands the result to the opener from a popup and closes it, only to its own origin", () => {
    window.history.replaceState(null, "", "/?jira=connected&jira_popup=1");
    const postMessage = vi.fn();
    const close = vi.spyOn(window, "close").mockImplementation(() => undefined);
    Object.defineProperty(window, "opener", { configurable: true, value: { postMessage } });
    const { result } = setup([]);
    expect(postMessage).toHaveBeenCalledWith(
      { type: "plantuml-studio:jira-oauth", result: "connected" },
      window.location.origin,
    );
    expect(close).toHaveBeenCalled();
    expect(result.current.jiraDialogOpen).toBe(false);
    Object.defineProperty(window, "opener", { configurable: true, value: null });
  });

  it("falls back to the in-page flow when the popup flag has no opener", () => {
    window.history.replaceState(null, "", "/?jira=connected&jira_popup=1");
    const { result } = setup([]);
    expect(result.current.jiraDialogOpen).toBe(true);
  });
});
