import { useState } from "react";
import { reviewBadge, wordingFor } from "../git/git-hosts";
import { RepositoryTree } from "./RepositoryTree";
import {
  changedPaths,
  kindLabel,
  type ChangeItem,
  type LinkedTab,
  type Listing,
  type RepositoryWorkspace,
} from "./repository-model";

export interface RepositoryPanelProps {
  record: RepositoryWorkspace;
  listing: Listing | undefined;
  changes: ChangeItem[];
  outdated: Array<{ tab: LinkedTab; host: "changed" | "deleted"; updatable: boolean }>;
  tabs: LinkedTab[];
  kinds: ReadonlyMap<string, string>;
  /** Why there is no file list: a token is missing, or listing failed. */
  problem: { message: string; settings?: boolean } | undefined;
  busy: string;
  status: string;
  onChoose(path: string, item?: ChangeItem): void;
  onDiscard(item: ChangeItem): void;
  onUpdate(tabId: string): void;
  onRefresh(): void;
  onClose(): void;
  onHide(): void;
  onOpenSettings(): void;
  panelRef(element: HTMLElement | null): void;
}

const plural = (count: number, word: string) => `${count.toLocaleString("en-US")} ${word}${count === 1 ? "" : "s"}`;

export function RepositoryPanel(props: RepositoryPanelProps) {
  const { record, listing, changes, outdated, tabs, kinds, problem, busy, status } = props;
  const host = wordingFor(record.provider).name;
  const [filter, setFilter] = useState("");
  const paths = [...new Set([...(listing?.files.keys() ?? []), ...changedPaths(record)])].sort();
  const changedMarks = (state: ChangeItem["host"]) =>
    state === "changed"
      ? [`changed here and on ${host}`]
      : state === "deleted"
        ? ["changed here", `deleted on ${host}`]
        : ["changed"];
  const marksFor = (path: string): string[] => {
    const items = changes.filter((change) => change.path === path);
    if (items.length)
      return [
        ...changedMarks(items.find((item) => item.host)?.host),
        ...(items.length > 1 ? [`${items.length} versions`] : []),
      ];
    const old = outdated.find((entry) => entry.tab.path === path);
    if (old) return [old.host === "deleted" ? `deleted on ${host}` : "newer version available"];
    return tabs.some((tab) => tab.path === path) ? ["open"] : [];
  };
  const shown = paths.filter((path) => path.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()));

  return (
    <aside
      ref={props.panelRef}
      tabIndex={-1}
      className="repository-panel"
      aria-label="Repository"
      onKeyDown={(event) => {
        // In the filter, Escape clears the text first.
        if (event.key === "Escape" && !(event.target instanceof HTMLInputElement && event.target.value)) props.onHide();
      }}
    >
      <header>
        <div>
          <span className="repository-kicker">{host} repository</span>
          <strong>
            <bdi>
              {record.owner}/{record.repo}
            </bdi>
          </strong>
          <small>
            Branch <bdi>{record.branch}</bdi>
            {record.folder && (
              <>
                {" "}
                · folder <bdi>{record.folder}</bdi>
              </>
            )}
          </small>
          <small className="repository-counts">
            {listing ? `${plural(listing.files.size, "file")} · ` : ""}
            {plural(changes.length, "change")}
          </small>
        </div>
        <button type="button" aria-label="Hide repository panel" onClick={props.onHide}>
          ×
        </button>
      </header>
      <div className="repository-actions">
        <button type="button" disabled={Boolean(busy)} onClick={props.onRefresh}>
          Refresh
        </button>
        <button type="button" onClick={props.onClose}>
          Close repository
        </button>
      </div>
      <p className="repository-status" role="status">
        {busy || status}
      </p>
      {problem && (
        <div className="repository-notice" role="alert">
          <p>{problem.message}</p>
          {problem.settings && (
            <button type="button" onClick={props.onOpenSettings}>
              Open Settings → {host}
            </button>
          )}
        </div>
      )}
      {listing?.truncated && (
        <p className="repository-notice">
          {host} did not list everything, so some files are missing. Open the repository again with a folder.
        </p>
      )}
      {listing?.tooMany && (
        <p className="repository-notice">
          Only {plural(listing.files.size, "PlantUML file")} are listed. Open the repository again with a folder to see
          the rest.
        </p>
      )}
      {Boolean(listing?.skippedUnsafe) && (
        <p className="repository-notice">
          {plural(listing!.skippedUnsafe, "file")} left out because the name is not safe to use.
        </p>
      )}
      <section aria-label="Files">
        <label>
          Filter files
          <input type="search" value={filter} onChange={(event) => setFilter(event.target.value)} />
        </label>
        {filter && (
          <p role="status">
            {shown.length} of {plural(paths.length, "file")} shown
          </p>
        )}
        <RepositoryTree
          paths={paths}
          filter={filter}
          onChoose={props.onChoose}
          describe={(id, folder) => {
            if (folder)
              return { marks: changes.some((change) => change.path.startsWith(id)) ? ["contains changes"] : [] };
            const kind = kinds.get(id);
            return { type: kind ? kindLabel(kind) : undefined, marks: marksFor(id) };
          }}
        />
      </section>
      {changes.length > 0 && (
        <section aria-labelledby="repository-changes-heading">
          <h2 id="repository-changes-heading">Changes</h2>
          <p>
            Proposing several files at once is not available yet. For now, open each changed file and use Propose
            change.
          </p>
          <ul className="repository-changes">
            {changes.map((item) => {
              const which = item.version ? ` (version ${item.version} of ${item.versions})` : "";
              const proposal = (item.tab ?? item.kept)?.origin.proposal;
              return (
                <li key={item.key}>
                  <bdi>{item.path}</bdi>
                  <span className="repository-mark">
                    {changedMarks(item.host).join(", ")}
                    {item.version ? `, version ${item.version} of ${item.versions}` : ""}
                    {item.tab ? (item.version ? ", in an open tab" : "") : ", closed"}
                    {proposal ? `, proposed in ${reviewBadge(record.provider, proposal.number)}` : ""}
                  </span>
                  <span>
                    <button
                      type="button"
                      aria-label={`Open ${item.path}${which}`}
                      onClick={() => props.onChoose(item.path, item)}
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      aria-label={`Discard change to ${item.path}${which}`}
                      onClick={() => props.onDiscard(item)}
                    >
                      Discard change
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {outdated.length > 0 && (
        <section aria-labelledby="repository-outdated-heading">
          <h2 id="repository-outdated-heading">Open files that differ on {host}</h2>
          <ul className="repository-changes">
            {outdated.map(({ tab, host: state, updatable }) => (
              <li key={tab.id}>
                <bdi>{tab.path}</bdi>
                <span className="repository-mark">
                  {state === "deleted" ? `deleted on ${host}` : "newer version available"}
                </span>
                {state === "changed" && updatable && (
                  <span>
                    <button type="button" aria-label={`Update ${tab.path}`} onClick={() => props.onUpdate(tab.id)}>
                      Update
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}
