import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  applyJiraFieldResolutions,
  buildJiraPullPlan,
  createJiraBaselines,
  createPublishedJiraBaselines,
  detachJiraTasks,
  findMissingJiraTasks,
  findJiraTaskDivergences,
  removeJiraTasks,
  setJiraDocumentBinding,
  summarizeJiraPullPlan,
  type JiraDocumentBinding,
  type JiraIssueSnapshot,
  type JiraMissingTask,
  type JiraFieldDifference,
  type JiraFieldResolution,
  type JiraPullChange,
  type JiraPullOptions,
  type JiraPullSummary,
  type JiraTaskDivergence,
} from "@plantuml-studio/jira-integration";
import {
  disconnectJira,
  connectJiraApiToken,
  jiraAuthorizationUrl,
  jiraConnection,
  jiraFields,
  jiraPopupReturnUrl,
  preferredJiraStartField,
  jiraSearch,
  jiraUpdateIssues,
  normalizeJiraIssue,
  type JiraField,
  type JiraIssueUpdate,
  type JiraIssueUpdateResult,
  type JiraSite,
  jiraOAuthFailureMessage,
} from "./jira-client";
import { JiraLinkIssue } from "./JiraLinkIssue";
import { useDialogFocus } from "./use-dialog-focus";

const activePublishes = new Set<string>();
const completedPublishes = new Map<string, JiraIssueUpdateResult[]>();
const PUBLISH_EVENT = "plantuml-studio:jira-publish-complete";

interface JiraReview {
  baseSource: string;
  issues: JiraIssueSnapshot[];
  siteUrl: string;
  options: JiraPullOptions;
  binding: JiraDocumentBinding;
  summary: JiraPullSummary;
  changes: JiraPullChange[];
  warnings: string[];
  divergences: JiraTaskDivergence[];
  missingTasks: JiraMissingTask[];
}

function resolutionKey(issueId: string, field: JiraFieldDifference["field"]): string {
  return `${issueId}:${field}`;
}

function displayJiraValue(value: JiraFieldDifference["local"]): string {
  if (value === undefined || value === null || value === "") return "Not set";
  return String(value);
}

const STALE_REVIEW_MESSAGE =
  "The chart changed after this review was prepared. Choose Back and review again against the current chart.";

export function JiraDialog({
  endpoint,
  source,
  binding,
  readOnly,
  linkTaskId,
  onApply,
  onClose,
}: {
  endpoint: string;
  source: string;
  binding: JiraDocumentBinding | undefined;
  readOnly: boolean;
  /** Task to preselect on the Link tab; opening for a task also opens that tab. */
  linkTaskId?: string | undefined;
  onApply(source: string, message: string): void;
  onClose(): void;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  // The latest chart source, read after awaits so a review never overwrites concurrent edits.
  const currentSource = useRef(source);
  currentSource.current = source;

  // Documents that were imported before keep opening on Import; everything else starts on Link.
  const [tab, setTab] = useState<"link" | "import">(linkTaskId || !binding ? "link" : "import");
  const [tokenSite, setTokenSite] = useState("");
  const [tokenEmail, setTokenEmail] = useState("");
  const [apiToken, setApiToken] = useState("");
  const [loading, setLoading] = useState(true);
  const [sites, setSites] = useState<JiraSite[]>([]);
  const [cloudId, setCloudId] = useState(binding?.cloudId ?? "");
  const [fields, setFields] = useState<JiraField[]>([]);
  const [startFieldId, setStartFieldId] = useState(binding?.startFieldId ?? "");
  const [jql, setJql] = useState(binding?.jql ?? "");
  const [includeAssignee, setIncludeAssignee] = useState(binding?.includeAssignee ?? false);
  const [includeDependencies, setIncludeDependencies] = useState(binding?.includeDependencies ?? true);
  const [publishChanges, setPublishChanges] = useState(binding?.mode === "review-publish");
  const resultKey = `plantuml-studio.jira-results:${endpoint}:${binding?.bindingId ?? "unbound"}`;
  const [busy, setBusy] = useState(activePublishes.has(resultKey));
  const [progress, setProgress] = useState(
    activePublishes.has(resultKey) ? "Publishing Jira… Closing this panel does not undo requests." : "",
  );
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [publishResults, setPublishResults] = useState<JiraIssueUpdateResult[]>(() => {
    try {
      const saved: unknown = completedPublishes.get(resultKey) ?? JSON.parse(sessionStorage.getItem(resultKey) ?? "[]");
      return Array.isArray(saved)
        ? saved.filter((item): item is JiraIssueUpdateResult =>
            Boolean(
              item &&
              typeof item.issueId === "string" &&
              typeof item.issueKey === "string" &&
              typeof item.ok === "boolean",
            ),
          )
        : [];
    } catch {
      return [];
    }
  });
  const searchController = useRef<AbortController | undefined>(undefined);
  const publishing = useRef(activePublishes.has(resultKey));
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    const finished = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== resultKey) return;
      setPublishResults(completedPublishes.get(resultKey) ?? []);
      setNeedsRefresh(true);
      publishing.current = false;
      setBusy(false);
      setProgress("");
    };
    window.addEventListener(PUBLISH_EVENT, finished);
    return () => {
      mounted.current = false;
      window.removeEventListener(PUBLISH_EVENT, finished);
    };
  }, [resultKey]);
  const close = () => {
    searchController.current?.abort();
    onClose();
  };
  useDialogFocus(dialog, close);
  useEffect(() => () => searchController.current?.abort(), []);
  const [error, setError] = useState<string>();
  const [review, setReview] = useState<JiraReview>();
  const [resolutions, setResolutions] = useState<Record<string, JiraFieldResolution["choice"]>>({});
  const [removalChoices, setRemovalChoices] = useState<Record<string, "keep" | "remove">>({});
  const selectedSite = sites.find((site) => site.id === cloudId);
  const dateFields = useMemo(() => fields.filter((field) => field.type === "date"), [fields]);

  const loadConnection = useCallback(
    async (isActive: () => boolean = () => true, requireSession = false) => {
      setLoading(true);
      setError(undefined);
      try {
        const connection = await jiraConnection(endpoint);
        if (!isActive()) return;
        if (requireSession && (!connection.connected || !connection.sites?.length)) {
          throw new Error(
            "Jira accepted your credentials, but the browser could not keep the connection session. Restart the local development server and try again.",
          );
        }
        const nextSites = connection.sites ?? [];
        setSites(nextSites);
        setCloudId((current) => (nextSites.some((site) => site.id === current) ? current : (nextSites[0]?.id ?? "")));
      } catch (reason) {
        if (isActive()) setError(reason instanceof Error ? reason.message : "Could not reach Jira");
      } finally {
        if (isActive()) setLoading(false);
      }
    },
    [endpoint],
  );

  useEffect(() => {
    let active = true;
    void loadConnection(() => active);
    return () => {
      active = false;
    };
  }, [loadConnection]);

  useEffect(() => {
    const receiveAuthorization = (event: MessageEvent<unknown>) => {
      if (event.origin !== window.location.origin || !event.data || typeof event.data !== "object") return;
      const message = event.data as { type?: unknown; result?: unknown };
      if (message.type !== "plantuml-studio:jira-oauth") return;
      if (message.result === "connected") void loadConnection();
      else setError(jiraOAuthFailureMessage(message.result));
    };
    window.addEventListener("message", receiveAuthorization);
    return () => window.removeEventListener("message", receiveAuthorization);
  }, [loadConnection]);

  useEffect(() => {
    if (!cloudId) {
      setFields([]);
      return;
    }
    let active = true;
    void jiraFields(endpoint, cloudId)
      .then((next) => {
        if (!active) return;
        setFields(next);
        setStartFieldId((current) => {
          if (next.some((field) => field.id === current && field.type === "date")) return current;
          return preferredJiraStartField(next) ?? "";
        });
      })
      .catch(
        (reason: unknown) => active && setError(reason instanceof Error ? reason.message : "Could not load fields"),
      );
    return () => {
      active = false;
    };
  }, [cloudId, endpoint]);

  const connect = () => {
    const returnUrl = jiraPopupReturnUrl(window.location.href);
    const popup = window.open(
      jiraAuthorizationUrl(endpoint, returnUrl),
      "plantuml-studio-jira-oauth",
      "popup,width=720,height=760",
    );
    if (!popup) setError("Allow popups for this site to connect Jira");
  };

  const disconnect = async () => {
    setError(undefined);
    try {
      await disconnectJira(endpoint);
      setSites([]);
      setCloudId("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not disconnect Jira");
    }
  };

  const prepareReview = async () => {
    if (!selectedSite || !jql.trim() || busy) return;
    setBusy(true);
    setError(undefined);
    const controller = new AbortController();
    searchController.current = controller;
    setProgress("Reading Jira…");
    try {
      const issues: JiraIssueSnapshot[] = [];
      const seenTokens = new Set<string>();
      let nextPageToken: string | undefined;
      for (let page = 0; page < 50; page += 1) {
        const result = await jiraSearch(
          endpoint,
          {
            cloudId,
            jql: jql.trim(),
            fields: [...(startFieldId ? [startFieldId] : []), ...(includeDependencies ? ["issuelinks"] : [])],
            ...(nextPageToken ? { nextPageToken } : {}),
          },
          controller.signal,
        );
        controller.signal.throwIfAborted();
        issues.push(
          ...result.issues.flatMap((issue) => {
            const normalized = normalizeJiraIssue(issue, startFieldId || undefined);
            return normalized ? [normalized] : [];
          }),
        );
        setProgress(`Read ${page + 1} pages · ${issues.length} issues`);
        if (!result.nextPageToken) break;
        if (seenTokens.has(result.nextPageToken)) throw new Error("Jira returned a repeated page token");
        seenTokens.add(result.nextPageToken);
        nextPageToken = result.nextPageToken;
        if (page === 49) throw new Error("The Jira query returned more than 5,000 issues; narrow the JQL query");
      }
      const options: JiraPullOptions = {
        includeAssignee,
        includeDependencies,
        manageStartDate: Boolean(startFieldId),
        manageDueDate: true,
        ...(binding?.managedDependencyKeys ? { managedDependencyKeys: binding.managedDependencyKeys } : {}),
      };
      const plan = buildJiraPullPlan(source, selectedSite.url, issues, options);
      const divergences = findJiraTaskDivergences(source, issues, binding?.baselines);
      const missingTasks = findMissingJiraTasks(source, issues, binding?.baselines);
      const nextBinding: JiraDocumentBinding = {
        version: 1,
        bindingId: binding?.bindingId ?? crypto.randomUUID(),
        cloudId,
        siteUrl: selectedSite.url,
        jql: jql.trim(),
        mode: publishChanges ? "review-publish" : "pull",
        ...(startFieldId ? { startFieldId } : {}),
        ...(includeAssignee ? { includeAssignee: true } : {}),
        ...(includeDependencies ? { includeDependencies: true } : {}),
        baselines: createJiraBaselines(issues),
        managedDependencyKeys: plan.managedDependencyKeys,
      };
      setReview({
        baseSource: source,
        issues,
        siteUrl: selectedSite.url,
        options,
        binding: nextBinding,
        summary: summarizeJiraPullPlan(plan),
        changes: plan.changes.filter((change) => change.kind !== "unchanged"),
        warnings: plan.warnings,
        divergences,
        missingTasks,
      });
      setNeedsRefresh(false);
      setResolutions({});
      setRemovalChoices({});
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not import Jira issues");
    } finally {
      searchController.current = undefined;
      setBusy(false);
      setProgress("");
    }
  };

  const applyReview = async () => {
    if (!review || readOnly || busy || needsRefresh) return;
    if (unresolvedCount > 0 || unresolvedRemovalCount > 0) return;
    if (currentSource.current !== review.baseSource) {
      setError(STALE_REVIEW_MESSAGE);
      return;
    }
    const selected: JiraFieldResolution[] = review.divergences.flatMap((divergence) =>
      [...divergence.conflicts, ...divergence.localChanges].map((difference) => ({
        issueId: divergence.issueId,
        field: difference.field,
        choice: resolutions[resolutionKey(divergence.issueId, difference.field)]!,
      })),
    );
    const resolvedIssues = applyJiraFieldResolutions(review.issues, review.divergences, selected);
    const updatesByIssue = new Map<string, JiraIssueUpdate>();
    const publishedResolutions: JiraFieldResolution[] = [];
    if (review.binding.mode === "review-publish") {
      for (const { divergence, difference } of reviewDifferences) {
        if (resolutions[resolutionKey(divergence.issueId, difference.field)] !== "local") continue;
        const issue = review.issues.find((candidate) => candidate.id === divergence.issueId);
        if (!issue) continue;
        const update = updatesByIssue.get(issue.id) ?? { issueId: issue.id, issueKey: issue.key, fields: {} };
        let publishedField = true;
        if (difference.field === "summary" && typeof difference.local === "string")
          update.fields.summary = difference.local;
        else if (difference.field === "startDate" && review.binding.startFieldId)
          update.fields[review.binding.startFieldId] = typeof difference.local === "string" ? difference.local : null;
        else if (difference.field === "dueDate")
          update.fields.duedate = typeof difference.local === "string" ? difference.local : null;
        else publishedField = false;
        if (!publishedField) continue;
        updatesByIssue.set(issue.id, update);
        publishedResolutions.push({ issueId: issue.id, field: difference.field, choice: "local" });
      }
    }
    let published = 0;
    if (updatesByIssue.size > 0) {
      setBusy(true);
      setError(undefined);
      publishing.current = true;
      activePublishes.add(resultKey);
      setProgress(`Publishing 0 of ${updatesByIssue.size} issues. Closing this panel does not undo requests.`);
      try {
        const results = await jiraUpdateIssues(
          endpoint,
          {
            cloudId: review.binding.cloudId,
            updates: [...updatesByIssue.values()],
          },
          (completed, total) =>
            setProgress(`Published ${completed} of ${total} issues. Closing this panel does not undo requests.`),
        );
        completedPublishes.set(resultKey, results);
        setPublishResults(results);
        try {
          sessionStorage.setItem(resultKey, JSON.stringify(results));
        } catch {
          /* Results remain visible in this panel. */
        }
        setNeedsRefresh(true);
        const failures = results.filter((result) => !result.ok);
        published = results.length - failures.length;
        if (failures.length > 0) {
          setError(
            `Published ${published} issue${published === 1 ? "" : "s"}; ${failures.map((result) => `${result.issueKey}: ${result.outcome === "uncertain" ? "outcome uncertain" : result.outcome === "not-attempted" ? "not attempted" : "rejected"}${result.status ? ` (${result.status})` : ""}`).join(", ")}. Refresh Jira before retrying.`,
          );
          return;
        }
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Could not publish Jira changes");
        return;
      } finally {
        activePublishes.delete(resultKey);
        window.dispatchEvent(new CustomEvent(PUBLISH_EVENT, { detail: resultKey }));
        publishing.current = false;
        setProgress("");
        setBusy(false);
      }
    }
    if (currentSource.current !== review.baseSource) {
      setError(
        `${published ? `Published ${published} issue${published === 1 ? "" : "s"} to Jira, but the` : "The"} chart changed during synchronization, so it was not updated. Choose Back and review again.`,
      );
      return;
    }
    if (!mounted.current) return;
    const plan = buildJiraPullPlan(review.baseSource, review.siteUrl, resolvedIssues, review.options);
    const removedIssueIds = review.missingTasks
      .filter((task) => removalChoices[task.issueId] === "remove")
      .map((task) => task.issueId);
    const detachedIssueIds = review.missingTasks
      .filter((task) => removalChoices[task.issueId] === "keep")
      .map((task) => task.issueId);
    const handledAliases = new Set(review.missingTasks.map((task) => `jira_${task.issueId}`));
    const publishedBaselines = createPublishedJiraBaselines(review.issues, review.divergences, publishedResolutions);
    const nextBinding = {
      ...review.binding,
      baselines: { ...review.binding.baselines, ...publishedBaselines },
      managedDependencyKeys: plan.managedDependencyKeys.filter((key) =>
        key.split(">").every((alias) => !handledAliases.has(alias)),
      ),
    };
    const nextSource = setJiraDocumentBinding(
      detachJiraTasks(removeJiraTasks(plan.source, removedIssueIds), detachedIssueIds),
      nextBinding,
    );
    const changed = plan.changes.filter((change) => change.kind !== "unchanged").length;
    onApply(
      nextSource,
      `Jira synchronized ${resolvedIssues.length} issues · ${changed} chart changes${published ? ` · ${published} published` : ""}`,
    );
    onClose();
  };

  const reviewDifferences = review
    ? review.divergences.flatMap((divergence) =>
        [...divergence.conflicts, ...divergence.localChanges].map((difference) => ({ divergence, difference })),
      )
    : [];
  const unresolvedCount = reviewDifferences.filter(
    ({ divergence, difference }) => !resolutions[resolutionKey(divergence.issueId, difference.field)],
  ).length;
  const unresolvedRemovalCount = review?.missingTasks.filter((task) => !removalChoices[task.issueId]).length ?? 0;

  const resolveAll = (choice: JiraFieldResolution["choice"]) =>
    setResolutions(
      Object.fromEntries(
        reviewDifferences.map(({ divergence, difference }) => [
          resolutionKey(divergence.issueId, difference.field),
          choice,
        ]),
      ),
    );

  return (
    <div className="modal-backdrop" onMouseDown={close}>
      <div
        ref={dialog}
        className="task-dialog jira-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Jira integration"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <h2>Jira</h2>
            <p>
              {review
                ? "Review Jira changes before updating the chart."
                : sites.length
                  ? `Connected to ${selectedSite?.name ?? sites[0]?.name}. Link tasks to issues to show their status, or import a query to create tasks.`
                  : "Connect Jira to link tasks to issues or import a query into this Gantt chart."}
            </p>
          </div>
          <button type="button" aria-label="Close Jira integration" onClick={close}>
            ×
          </button>
        </header>
        {loading ? (
          <p>Checking Jira connection…</p>
        ) : sites.length === 0 ? (
          <>
            <p>Connect Jira to choose a site and import issues. Credentials stay in the integration service.</p>
            <form
              className="jira-token-form"
              onSubmit={async (event) => {
                event.preventDefault();
                setBusy(true);
                setError(undefined);
                try {
                  await connectJiraApiToken(endpoint, { siteUrl: tokenSite, email: tokenEmail, apiToken });
                  setApiToken("");
                  await loadConnection(() => true, true);
                } catch (cause) {
                  setError(cause instanceof Error ? cause.message : "Could not connect to Jira");
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label>
                Jira site URL
                <input
                  type="url"
                  required
                  placeholder="https://team.atlassian.net"
                  value={tokenSite}
                  onChange={(event) => setTokenSite(event.target.value)}
                  disabled={busy}
                />
              </label>
              <label>
                Email address
                <input
                  type="email"
                  required
                  autoComplete="username"
                  value={tokenEmail}
                  onChange={(event) => setTokenEmail(event.target.value)}
                  disabled={busy}
                />
              </label>
              <label>
                API token
                <input
                  type="password"
                  required
                  autoComplete="off"
                  value={apiToken}
                  onChange={(event) => setApiToken(event.target.value)}
                  disabled={busy}
                />
              </label>
              <p>
                Create an{" "}
                <a
                  href="https://id.atlassian.com/manage-profile/security/api-tokens"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Atlassian API token
                </a>{" "}
                with access to read Jira issues, fields, and your user profile. To publish changes, also allow issue
                updates. Tokens with and without scopes are supported.
              </p>
              <button type="submit" className="primary" disabled={busy}>
                {busy ? "Connecting…" : "Connect with API token"}
              </button>
            </form>
            <div className="dialog-actions">
              <button type="button" onClick={close}>
                Cancel
              </button>
              <button type="button" disabled={busy} onClick={connect}>
                Connect with Atlassian OAuth
              </button>
            </div>
          </>
        ) : review ? (
          <>
            <div className="jira-review-summary" role="group" aria-label="Jira synchronization summary">
              <span>
                <strong>{review.summary.created}</strong> created
              </span>
              <span>
                <strong>{review.summary.updated}</strong> updated
              </span>
              <span>
                <strong>{review.summary.dependencies}</strong> dependencies
              </span>
              <span>
                <strong>{review.summary.unchanged}</strong> unchanged
              </span>
            </div>
            {review.changes.length === 0 ? (
              <p className="jira-review-empty">The chart is already up to date.</p>
            ) : (
              <ul className="jira-review-list">
                {review.changes.slice(0, 100).map((change, index) => (
                  <li key={`${change.issueId}-${change.kind}-${index}`}>
                    <strong>{change.issueKey}</strong>
                    <span>
                      {change.kind === "dependency-created"
                        ? "dependency added"
                        : change.kind === "dependency-removed"
                          ? "dependency removed"
                          : change.kind}
                    </span>
                    {change.fields.length > 0 && <small>{change.fields.join(", ")}</small>}
                  </li>
                ))}
                {review.changes.length > 100 && <li>…and {review.changes.length - 100} more changes</li>}
              </ul>
            )}
            {review.warnings.length > 0 && (
              <details className="jira-review-warnings">
                <summary>{review.warnings.length} warnings</summary>
                <ul>
                  {review.warnings.map((warning, index) => (
                    <li key={index}>{warning}</li>
                  ))}
                </ul>
              </details>
            )}
            {review.divergences.length > 0 && (
              <div className="jira-conflicts">
                <div className="jira-conflict-heading">
                  <div>
                    <strong>{reviewDifferences.length} fields need resolution</strong>
                    <p>Choose which value the Gantt chart should keep.</p>
                  </div>
                  <div>
                    <button type="button" onClick={() => resolveAll("local")}>
                      Keep all local
                    </button>
                    <button type="button" onClick={() => resolveAll("jira")}>
                      Use all Jira
                    </button>
                  </div>
                </div>
                <div className="jira-conflict-list">
                  {reviewDifferences.map(({ divergence, difference }) => {
                    const key = resolutionKey(divergence.issueId, difference.field);
                    const choice = resolutions[key];
                    return (
                      <section key={key} aria-label={`${divergence.issueKey} ${difference.field}`}>
                        <header>
                          <strong>{divergence.issueKey}</strong>
                          <span>{difference.field}</span>
                          {divergence.conflicts.includes(difference) && <em>changed in both</em>}
                        </header>
                        <div className="jira-conflict-values">
                          <small>
                            Baseline<strong>{displayJiraValue(difference.baseline)}</strong>
                          </small>
                          <small>
                            Local<strong>{displayJiraValue(difference.local)}</strong>
                          </small>
                          <small>
                            Jira<strong>{displayJiraValue(difference.remote)}</strong>
                          </small>
                        </div>
                        <div className="jira-conflict-actions">
                          <button
                            type="button"
                            className={choice === "local" ? "selected" : undefined}
                            aria-pressed={choice === "local"}
                            onClick={() => setResolutions((current) => ({ ...current, [key]: "local" }))}
                          >
                            {review.binding.mode === "review-publish" &&
                            (difference.field === "summary" ||
                              difference.field === "dueDate" ||
                              (difference.field === "startDate" && review.binding.startFieldId))
                              ? "Publish local"
                              : "Keep local"}
                          </button>
                          <button
                            type="button"
                            className={choice === "jira" ? "selected" : undefined}
                            aria-pressed={choice === "jira"}
                            onClick={() => setResolutions((current) => ({ ...current, [key]: "jira" }))}
                          >
                            Use Jira
                          </button>
                        </div>
                      </section>
                    );
                  })}
                </div>
              </div>
            )}
            {review.missingTasks.length > 0 && (
              <div className="jira-removals">
                <div className="jira-conflict-heading">
                  <div>
                    <strong>{review.missingTasks.length} tasks are no longer in the Jira query</strong>
                    <p>They may have moved, been deleted, or fallen outside the current JQL filter.</p>
                  </div>
                  <div>
                    <button
                      type="button"
                      onClick={() =>
                        setRemovalChoices(Object.fromEntries(review.missingTasks.map((task) => [task.issueId, "keep"])))
                      }
                    >
                      Keep all
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setRemovalChoices(
                          Object.fromEntries(review.missingTasks.map((task) => [task.issueId, "remove"])),
                        )
                      }
                    >
                      Remove all
                    </button>
                  </div>
                </div>
                <div className="jira-removal-list">
                  {review.missingTasks.map((task) => {
                    const choice = removalChoices[task.issueId];
                    return (
                      <section key={task.issueId}>
                        <div>
                          <strong>{task.issueKey}</strong>
                          <span>{task.summary}</span>
                          {task.locallyChanged && <em>locally edited</em>}
                          {task.dependencyLabels.length > 0 && (
                            <em>
                              Linked to {task.dependencyLabels.length} task
                              {task.dependencyLabels.length === 1 ? "" : "s"}: {task.dependencyLabels.join(", ")}
                            </em>
                          )}
                        </div>
                        <div className="jira-conflict-actions">
                          <button
                            type="button"
                            className={choice === "keep" ? "selected" : undefined}
                            aria-pressed={choice === "keep"}
                            onClick={() => setRemovalChoices((current) => ({ ...current, [task.issueId]: "keep" }))}
                          >
                            Keep local
                          </button>
                          <button
                            type="button"
                            className={choice === "remove" ? "selected danger" : undefined}
                            aria-pressed={choice === "remove"}
                            onClick={() => setRemovalChoices((current) => ({ ...current, [task.issueId]: "remove" }))}
                          >
                            Remove
                          </button>
                        </div>
                      </section>
                    );
                  })}
                </div>
              </div>
            )}
            <div className="dialog-actions">
              <button type="button" disabled={busy} onClick={() => setReview(undefined)}>
                Back
              </button>
              <span />
              <button type="button" onClick={close}>
                Cancel
              </button>
              <button
                type="button"
                className="primary"
                disabled={readOnly || busy || needsRefresh || unresolvedCount > 0 || unresolvedRemovalCount > 0}
                onClick={() => void applyReview()}
              >
                {busy
                  ? "Publishing Jira…"
                  : unresolvedCount + unresolvedRemovalCount > 0
                    ? `Resolve ${unresolvedCount + unresolvedRemovalCount} items`
                    : "Apply changes"}
              </button>
            </div>
          </>
        ) : (
          <>
            <label>
              Jira site
              <select value={cloudId} onChange={(event) => setCloudId(event.target.value)}>
                {sites.map((site) => (
                  <option key={site.id} value={site.id}>
                    {site.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="jira-tabs" role="tablist" aria-label="Jira actions">
              {(["link", "import"] as const).map((name) => (
                <button
                  key={name}
                  type="button"
                  role="tab"
                  id={`jira-tab-${name}`}
                  aria-selected={tab === name}
                  aria-controls={`jira-panel-${name}`}
                  tabIndex={tab === name ? 0 : -1}
                  className={tab === name ? "selected" : undefined}
                  onClick={() => setTab(name)}
                >
                  {name === "link" ? "Link issue" : "Import from query"}
                </button>
              ))}
            </div>
            {tab === "link" && selectedSite && (
              <div role="tabpanel" id="jira-panel-link" aria-labelledby="jira-tab-link">
                <JiraLinkIssue
                  endpoint={endpoint}
                  site={selectedSite}
                  source={source}
                  initialTaskId={linkTaskId}
                  readOnly={readOnly}
                  onLink={(next, message) => {
                    onApply(next, message);
                    close();
                  }}
                />
                <div className="dialog-actions">
                  <button type="button" onClick={() => void disconnect()}>
                    Disconnect
                  </button>
                  <span />
                  <button type="button" onClick={close}>
                    Close
                  </button>
                </div>
              </div>
            )}
            {tab === "import" && (
              <div role="tabpanel" id="jira-panel-import" aria-labelledby="jira-tab-import">
                <label>
                  JQL
                  <textarea
                    required
                    rows={3}
                    placeholder="project = APP ORDER BY Rank"
                    value={jql}
                    onChange={(event) => setJql(event.target.value)}
                  />
                </label>
                <fieldset className="jira-field-mapping">
                  <legend>Field mapping</legend>
                  <p>Choose which Jira fields supply the dates used by PlantUML tasks.</p>
                  <label>
                    PlantUML start date
                    <select value={startFieldId} onChange={(event) => setStartFieldId(event.target.value)}>
                      <option value="">Do not synchronize</option>
                      {dateFields.map((field) => (
                        <option key={field.id} value={field.id}>
                          {field.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    PlantUML due date
                    <select value="duedate" disabled aria-describedby="jira-due-date-note">
                      <option value="duedate">Due date (Jira system field)</option>
                    </select>
                  </label>
                  <p id="jira-due-date-note" className="jira-field-note" role="status">
                    {startFieldId
                      ? `Start date is mapped to ${dateFields.find((field) => field.id === startFieldId)?.name ?? startFieldId}.`
                      : "Select a Jira date field to synchronize task start dates. Due dates will still be synchronized."}
                  </p>
                </fieldset>
                <label className="jira-check">
                  <input
                    type="checkbox"
                    checked={includeAssignee}
                    onChange={(event) => setIncludeAssignee(event.target.checked)}
                  />
                  Import assignee as a 100% resource
                </label>
                <label className="jira-check">
                  <input
                    type="checkbox"
                    checked={publishChanges}
                    onChange={(event) => setPublishChanges(event.target.checked)}
                  />
                  Allow reviewed summary and date changes to be published to Jira
                </label>
                <label className="jira-check">
                  <input
                    type="checkbox"
                    checked={includeDependencies}
                    onChange={(event) => setIncludeDependencies(event.target.checked)}
                  />
                  Import Jira “blocks” links as task dependencies
                </label>
                <p className="jira-disclosure">
                  Imported summaries, dates, statuses, and assignees become part of the PlantUML file and may be visible
                  to anyone it is shared with.
                </p>
                <div className="dialog-actions">
                  <button type="button" onClick={() => void disconnect()}>
                    Disconnect
                  </button>
                  <span />
                  <button type="button" onClick={close}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="primary"
                    disabled={readOnly || busy || !jql.trim()}
                    onClick={() => void prepareReview()}
                  >
                    {busy ? "Checking Jira…" : binding ? "Review refresh" : "Review import"}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
        {busy && <p role="status">{progress || "Working…"}</p>}
        {busy && searchController.current && !publishing.current && (
          <button type="button" onClick={() => searchController.current?.abort()}>
            Cancel reading
          </button>
        )}
        {publishResults.length > 0 && (
          <section aria-label="Jira publish results">
            <h3>Last publish results</h3>
            <p>Refresh Jira before retrying uncertain writes. Closing the panel does not undo requests.</p>
            <ul>
              {publishResults.map((result) => (
                <li key={result.issueId}>
                  {result.issueKey}:{" "}
                  {result.ok
                    ? "Published"
                    : result.outcome === "uncertain"
                      ? "Outcome uncertain — read Jira before retrying"
                      : result.outcome === "not-attempted"
                        ? "Not attempted"
                        : `Rejected (${result.status ?? "unknown"})`}
                </li>
              ))}
            </ul>
          </section>
        )}
        {error && (
          <p className="field-error jira-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
