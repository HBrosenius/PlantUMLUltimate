import type { JiraIssueSnapshot } from "@plantuml-studio/jira-integration";
import { jiraNetworkError } from "./app-identity";
import { connectBlockedMessage } from "./connect-sources";

export interface JiraSite {
  id: string;
  url: string;
  name: string;
  avatarUrl?: string;
}

export interface JiraField {
  id: string;
  name: string;
  custom: boolean;
  type?: string;
}

/** What to tell the user when the OAuth popup or redirect returned something other than "connected". */
export function jiraOAuthFailureMessage(result: unknown): string {
  return result === "rate-limited"
    ? "Too many sign-in attempts, try again in a minute."
    : "Jira authorization was not completed";
}

export function preferredJiraStartField(fields: readonly JiraField[]): string | undefined {
  const matches = fields.filter(
    (field) => field.type === "date" && field.name.trim().toLocaleLowerCase() === "start date",
  );
  return matches.length === 1 ? matches[0]?.id : undefined;
}

interface JiraConnectionResponse {
  connected: boolean;
  sites?: JiraSite[];
}

interface RawJiraIssue {
  id: string;
  key: string;
  fields?: Record<string, unknown>;
}

interface JiraSearchResponse {
  issues: RawJiraIssue[];
  nextPageToken?: string;
}

export interface JiraIssueUpdate {
  issueId: string;
  issueKey: string;
  fields: Record<string, string | null>;
}

export interface JiraIssueUpdateResult {
  issueId: string;
  issueKey: string;
  ok: boolean;
  status?: number;
  outcome?: "uncertain" | "not-attempted";
}

class JiraRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "JiraRequestError";
  }
}

// In development the default Worker is reached through the dev proxy, which the Worker's CORS
// allowlist requires; every Jira request must use this base.
function jiraApiBase(endpoint: string): string {
  const base = endpoint.replace(/\/$/, "");
  return import.meta.env.DEV && base === "https://jira.plantuml.brosenius.se" ? "/__jira" : base;
}

async function apiJson<T>(endpoint: string, path: string, init?: RequestInit): Promise<T> {
  const base = endpoint.replace(/\/$/, "");
  const apiBase = jiraApiBase(endpoint);
  const blocked = connectBlockedMessage(base);
  if (blocked) throw new Error(blocked);
  let response: Response;
  try {
    response = await fetch(`${apiBase}${path}`, {
      ...init,
      credentials: "include",
      signal: init?.signal ?? AbortSignal.timeout(60_000),
    });
  } catch (error) {
    if (init?.signal?.aborted) throw error;
    const address = typeof location === "undefined" ? "https://plantuml.brosenius.se" : location.href;
    throw new Error(jiraNetworkError(base, address), { cause: error });
  }
  if (!response.ok) {
    let message = `Jira request failed (${response.status})`;
    try {
      const body = (await response.json()) as { error?: unknown };
      if (typeof body.error === "string") message = body.error;
    } catch {
      // Keep the status-based fallback when the service did not return JSON.
    }
    throw new JiraRequestError(message, response.status);
  }
  return response.json() as Promise<T>;
}

export async function jiraConnection(endpoint: string): Promise<JiraConnectionResponse> {
  try {
    return await apiJson<JiraConnectionResponse>(endpoint, "/api/connection");
  } catch (error) {
    if (error instanceof JiraRequestError && error.status === 401) return { connected: false };
    throw error;
  }
}

export function jiraAuthorizationUrl(endpoint: string, returnUrl: string): string {
  return `${endpoint.replace(/\/$/, "")}/oauth/start?return_url=${encodeURIComponent(returnUrl)}`;
}

export function jiraPopupReturnUrl(currentUrl: string): string {
  const url = new URL(currentUrl);
  url.hash = "";
  url.searchParams.delete("jira");
  url.searchParams.set("jira_popup", "1");
  return url.toString();
}

export async function jiraFields(endpoint: string, cloudId: string): Promise<JiraField[]> {
  const result = await apiJson<{ fields: JiraField[] }>(endpoint, `/api/fields?cloudId=${encodeURIComponent(cloudId)}`);
  return result.fields;
}

export async function jiraSearch(
  endpoint: string,
  request: { cloudId: string; jql: string; fields: string[]; nextPageToken?: string },
  signal?: AbortSignal,
): Promise<JiraSearchResponse> {
  return apiJson<JiraSearchResponse>(endpoint, "/api/issues/search", {
    ...(signal ? { signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]) } : {}),
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
}

export async function jiraUpdateIssues(
  endpoint: string,
  request: { cloudId: string; updates: JiraIssueUpdate[]; startFieldId?: string },
  onProgress?: (completed: number, total: number) => void,
): Promise<JiraIssueUpdateResult[]> {
  // The Worker only writes a custom field when the request names it as the start-date field.
  const customFields = new Set(
    request.updates.flatMap((update) => Object.keys(update.fields).filter((field) => field.startsWith("customfield_"))),
  );
  const startFieldId = request.startFieldId ?? (customFields.size === 1 ? [...customFields][0] : undefined);
  const results: JiraIssueUpdateResult[] = [];
  for (let offset = 0; offset < request.updates.length; offset += 25) {
    try {
      const response = await apiJson<{ results: JiraIssueUpdateResult[] }>(endpoint, "/api/issues/update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cloudId: request.cloudId,
          ...(startFieldId ? { startFieldId } : {}),
          updates: request.updates.slice(offset, offset + 25),
        }),
      });
      const batch = request.updates.slice(offset, offset + 25);
      results.push(
        ...batch.map(
          (update) =>
            response.results.find((result) => result.issueId === update.issueId) ?? {
              issueId: update.issueId,
              issueKey: update.issueKey,
              ok: false,
              outcome: "uncertain" as const,
            },
        ),
      );
      if (results.some((result) => !result.ok)) {
        results.push(
          ...request.updates
            .slice(offset + 25)
            .map(({ issueId, issueKey }) => ({ issueId, issueKey, ok: false, outcome: "not-attempted" as const })),
        );
        return results;
      }
      onProgress?.(Math.min(offset + 25, request.updates.length), request.updates.length);
    } catch {
      // A lost response cannot prove whether any write in this batch reached Jira.
      results.push(
        ...request.updates.slice(offset).map(({ issueId, issueKey }, index) => ({
          issueId,
          issueKey,
          ok: false,
          outcome: index < 25 ? ("uncertain" as const) : ("not-attempted" as const),
        })),
      );
      return results;
    }
  }
  return results;
}

export async function disconnectJira(endpoint: string): Promise<void> {
  const response = await fetch(`${jiraApiBase(endpoint)}/api/disconnect`, {
    method: "POST",
    credentials: "include",
  });
  if (!response.ok && response.status !== 204) throw new Error(`Could not disconnect Jira (${response.status})`);
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : undefined;
}

function blockedByIssueIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    const link = record(candidate);
    const type = record(link?.type);
    const inwardIssue = record(link?.inwardIssue);
    const inwardDescription = typeof type?.inward === "string" ? type.inward.toLowerCase() : "";
    const outwardDescription = typeof type?.outward === "string" ? type.outward.toLowerCase() : "";
    const isBlocksLink = outwardDescription === "blocks" || inwardDescription === "is blocked by";
    return isBlocksLink && typeof inwardIssue?.id === "string" && /^\d+$/.test(inwardIssue.id) ? [inwardIssue.id] : [];
  });
}

export function normalizeJiraIssue(issue: RawJiraIssue, startFieldId?: string): JiraIssueSnapshot | undefined {
  if (!/^\d+$/.test(issue.id) || !/^[A-Z][A-Z0-9_]*-\d+$/i.test(issue.key)) return undefined;
  const fields = issue.fields ?? {};
  const summary = typeof fields.summary === "string" ? fields.summary : "";
  const updated = typeof fields.updated === "string" ? fields.updated : "";
  if (!summary || !updated) return undefined;
  const dueDate = typeof fields.duedate === "string" ? fields.duedate : undefined;
  const startDate = startFieldId && typeof fields[startFieldId] === "string" ? fields[startFieldId] : undefined;
  const assignee = record(fields.assignee);
  const status = record(fields.status);
  const statusCategory = record(status?.statusCategory)?.key;
  const completion = statusCategory === "done" ? 100 : statusCategory === "indeterminate" ? 50 : 0;
  const blockedBy = blockedByIssueIds(fields.issuelinks);
  return {
    id: issue.id,
    key: issue.key,
    summary,
    updated,
    ...(startDate ? { startDate } : {}),
    ...(dueDate ? { dueDate } : {}),
    completion,
    ...(blockedBy.length > 0 ? { blockedByIssueIds: [...new Set(blockedBy)] } : {}),
    ...(assignee && typeof assignee.accountId === "string" && typeof assignee.displayName === "string"
      ? { assignee: { accountId: assignee.accountId, displayName: assignee.displayName } }
      : { assignee: null }),
  };
}

export async function connectJiraApiToken(
  endpoint: string,
  credentials: { siteUrl: string; email: string; apiToken: string },
): Promise<JiraConnectionResponse> {
  return apiJson(endpoint, "/api/connect-token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(credentials),
  });
}
