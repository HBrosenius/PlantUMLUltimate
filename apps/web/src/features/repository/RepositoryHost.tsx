import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { importedDiagramKind } from "../../import-source";
import type { DiagramKind } from "../../model";
import { createOrigin, originVersion, withOriginVersion, type GitOrigin } from "../git/git-origin";
import { describeGitError, gitLabTarget, GITHUB_TARGET, wordingFor } from "../git/git-hosts";
import { useGitProvider } from "../git/git-clients";
import { GitProviderError, type GitProvider, type GitProviderId } from "../git/git-provider";
import { gitBlobId } from "../git/git-workspace-shared";
import type { GitTree } from "../git/git-workspace";
import { requestRepository, setRepositoryKeeper, takeHeldTabs } from "./repository-entry";
import {
  baseText,
  blobCandidates,
  changedPaths,
  changeItems,
  linkedTabs,
  normalizeRepository,
  outdatedTabs,
  reconcile,
  repositoryIdentity,
  sameChanges,
  sameText,
  serverOf,
  type ChangeItem,
  type KeptChange,
  type LinkedTab,
  type Listing,
  type RepositoryTab,
  type RepositoryWorkspace,
} from "./repository-model";
import { clearRepositoryCache, guardKey, repositoryGuards, repositoryTexts } from "./repository-cache";
import { OpenRepositoryDialog, type OpenedRepository } from "./OpenRepositoryDialog";
import { RepositoryPanel } from "./RepositoryPanel";

/** As for one file opened from a Git host: the editor opens at most 500 kB. */
const MAX_SOURCE_LENGTH = 500_000;

export interface RepositoryHostProps {
  /** Set while the "Open repository" dialog is asked for. */
  request: GitProviderId | undefined;
  tabs: {
    documents: readonly RepositoryTab[];
    activeId: string;
    session: { repository?: object | undefined };
    activateDocument(id: string): void;
    updateDocumentFormat(id: string, patch: { githubOrigin: GitOrigin }, flushRecovery?: boolean): void;
    setRepository(update: (current: object | undefined) => object | undefined): void;
  };
  commitSource(source: string, description: string, validate?: boolean): boolean;
  importDocumentFile(opened: {
    kind: "legacy";
    importedSource: true;
    githubOrigin: GitOrigin;
    diagramKind?: DiagramKind;
    source: string;
    bytes: Uint8Array;
    fileName: string;
    size: number;
    lastModified: number;
  }): Promise<unknown>;
  notify(message: string): void;
  openSettings(provider: GitProviderId): void;
  /** An inspector or utility panel has the right-hand side. */
  occupied: boolean;
  /** The document navigator has it. */
  navigatorOpen: boolean;
  closeNavigator(): void;
  fetchImpl?: typeof fetch;
}

const discardedNotice = ({ kept }: RepositoryWorkspace) =>
  kept.length ? ` Changes in closed files (${kept.length}) are discarded.` : "";

const sameEntry = (a: KeptChange, b: KeptChange) => a.path === b.path && a.blob === b.blob && a.text === b.text;

const toListing = (tree: GitTree): Listing => ({
  commit: tree.commit,
  files: new Map(tree.files.map((file) => [file.path, file])),
  truncated: tree.truncated,
  tooMany: tree.tooMany,
  skippedUnsafe: tree.skippedUnsafe,
});

/** Owns the open repository: the dialog that opens one, and the panel of the one that is open. */
export function RepositoryHost(props: RepositoryHostProps) {
  const { tabs, request } = props;
  const stored = tabs.session.repository;
  const record = useMemo(() => normalizeRepository(stored), [stored]);
  const [listed, setListed] = useState<{ identity: string; listing: Listing }>();
  const identity = record && repositoryIdentity(record);

  function opened({ target, owner, repo, branch, folder, tree }: OpenedRepository) {
    const next: RepositoryWorkspace = {
      version: 1,
      provider: target.provider,
      ...(target.provider === "gitlab" ? { server: target.server } : {}),
      owner,
      repo,
      branch,
      ...(folder ? { folder } : {}),
      commit: tree.commit,
      changes: [],
      kept: [],
    };
    const nextIdentity = repositoryIdentity(next);
    const same = record && identity === nextIdentity;
    if (
      record &&
      !same &&
      changedPaths(record).length &&
      !window.confirm(
        `Close ${record.owner}/${record.repo} and open ${owner}/${repo}?${discardedNotice(record)} Open tabs stay as they are.`,
      )
    )
      return;
    if (!same) clearRepositoryCache();
    setListed({ identity: nextIdentity, listing: toListing(tree) });
    tabs.setRepository(() => (same ? { ...next, changes: record.changes, kept: record.kept } : next));
    requestRepository(undefined);
    props.closeNavigator();
    props.notify(`Opened ${owner}/${repo}: ${tree.files.length} PlantUML files`);
  }

  return (
    <>
      {request && (
        <OpenRepositoryDialog
          key={request}
          provider={request}
          onOpened={opened}
          onClose={() => requestRepository(undefined)}
          onOpenSettings={() => props.openSettings(request)}
          {...(props.fetchImpl ? { fetchImpl: props.fetchImpl } : {})}
        />
      )}
      {record && (
        <OpenWorkspace
          {...props}
          key={identity}
          record={record}
          listing={listed?.identity === identity ? listed!.listing : undefined}
          onListed={(listing) => setListed({ identity: identity!, listing })}
        />
      )}
    </>
  );
}

interface PendingEdit {
  tabId: string;
  path: string;
  text: string;
  description: string;
  /** The text the tab must still have; an update must not replace anything typed since. */
  expected?: string | undefined;
  origin?: GitOrigin | undefined;
  /** What to announce once the edit is in, or could not be made. */
  done: string;
  failed: string;
}

function OpenWorkspace(
  props: RepositoryHostProps & {
    record: RepositoryWorkspace;
    listing: Listing | undefined;
    onListed(listing: Listing): void;
  },
) {
  const { record, listing, tabs, notify } = props;
  const words = wordingFor(record.provider);
  const target = record.provider === "gitlab" ? gitLabTarget(serverOf(record)) : GITHUB_TARGET;
  const { ready, provider: client } = useGitProvider(target, props.fetchImpl);
  const linked = useMemo(() => linkedTabs(record, tabs.documents), [record, tabs.documents]);
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState("");
  const [status, setStatus] = useState("");
  const [failure, setFailure] = useState("");
  const [resolved, setResolved] = useState(0);
  const [pending, setPending] = useState<PendingEdit[]>([]);
  const differs = useRef(new Set<string>());
  const resolving = useRef(new Set<string>());
  const previous = useRef<LinkedTab[]>([]);
  const linkedNow = useRef(linked);
  linkedNow.current = linked;
  const latest = useRef({ record, tabs });
  latest.current = { record, tabs };
  const abort = useRef(new AbortController());
  const tried = useRef(false);
  const opening = useRef(false);
  // Set when the person hides or shows the panel, so that focus follows to what replaces the pressed button.
  const focusNext = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    abort.current = controller;
    return () => {
      controller.abort();
      // A listing that was aborted here is asked for again when the effects run again.
      tried.current = false;
    };
  }, []);

  useLayoutEffect(() => {
    setRepositoryKeeper((id) => linkedNow.current.some((tab) => tab.id === id));
    return () => setRepositoryKeeper(undefined);
  }, []);

  // Before paint, so that a closed tab's text is in the record when recovery is next written.
  useLayoutEffect(() => {
    // Tabs closed before this code was loaded. A tab nobody edited has nothing to keep.
    const held = (takeHeldTabs() as Array<RepositoryTab & { dirty?: boolean }>).filter(
      (tab) => tab.dirty || record.changes.some((entry) => entry.path === tab.githubOrigin?.path),
    );
    if (held.length) previous.current = [...previous.current, ...linkedTabs(record, held)];
    const next = reconcile({
      record,
      tabs: linked,
      previous: previous.current,
      openIds: new Set(tabs.documents.map((document) => document.id)),
      bases: repositoryTexts,
      differs: differs.current,
    });
    previous.current = linked;
    if (!sameChanges(record, next))
      tabs.setRepository((current) => current && { ...current, changes: next.changes, kept: next.kept });
    if (next.closed.length)
      notify(`Closed ${next.closed.join(", ")}. Your change is kept in the repository workspace.`);
  }, [record, linked, tabs, notify, resolved]);

  // A read that failed is tried again with a new client, and on Refresh; not on every keystroke.
  useEffect(() => resolving.current.clear(), [client]);

  // Learn the base text of tabs seen for the first time: the tab itself when its blob ID matches, else the host.
  useEffect(() => {
    const matches = async (text: string, blob: string) => {
      for (const candidate of blobCandidates(text)) if ((await gitBlobId(candidate, blob.length)) === blob) return true;
      return false;
    };
    for (const tab of linked) {
      const { blob } = tab;
      if (!blob || baseText(record, blob, repositoryTexts) !== undefined) continue;
      const key = `${tab.id} ${blob}`;
      if (resolving.current.has(key)) continue;
      resolving.current.add(key);
      void (async () => {
        if (await matches(tab.text, blob)) {
          repositoryTexts.set(blob, tab.text);
          return;
        }
        differs.current.add(tab.id);
        if (!client) return;
        repositoryTexts.set(
          blob,
          await client.getVersionText(record.owner, record.repo, {
            version: originVersion(tab.origin) ?? blob,
            blob,
            path: tab.path,
          }),
        );
      })()
        .catch(() => undefined)
        .finally(() => setResolved((value) => value + 1));
    }
    // A text kept without its base can turn out to be the base itself, and then there is no change.
    for (const entry of record.kept) {
      const { blob } = entry;
      if (!blob || entry.base !== undefined) continue;
      const key = `kept ${blob} ${entry.path}`;
      if (resolving.current.has(key)) continue;
      resolving.current.add(key);
      void matches(entry.text, blob).then((same) => {
        if (!same) return;
        repositoryTexts.set(blob, entry.text);
        tabs.setRepository((current) => {
          const value = normalizeRepository(current);
          return value && { ...value, kept: value.kept.filter((item) => !sameEntry(item, entry)) };
        });
      });
    }
  }, [linked, client, record, resolved, tabs]);

  // Edits to tabs go through the usual source commit, so that Undo restores them. One at a time, as active tab.
  useEffect(() => {
    const [edit, ...rest] = pending;
    if (!edit) return;
    const document = tabs.documents.find((item) => item.id === edit.tabId);
    if (document && tabs.activeId !== edit.tabId) {
      tabs.activateDocument(edit.tabId);
      return;
    }
    setPending(rest);
    if (!document) return setStatus(edit.failed);
    if (edit.expected !== undefined && document.source !== edit.expected)
      return setStatus(`${edit.path} was edited, so it was not updated.`);
    if (!sameText(document.source, edit.text) && !props.commitSource(edit.text, edit.description, false))
      return setStatus(edit.failed);
    if (edit.origin) tabs.updateDocumentFormat(edit.tabId, { githubOrigin: edit.origin }, true);
    setStatus(edit.done);
  }, [pending, tabs, props]);

  const fail = (error: unknown) => {
    if (!abort.current.signal.aborted) setStatus(describeGitError(error, words.name));
  };

  /** A file at the listed commit, from memory when it was read before. */
  async function read(path: string, at: Listing, api: GitProvider | undefined) {
    const listed = at.files.get(path);
    if (!listed) throw new GitProviderError("not-found", `${path} is not in the file list.`);
    const text = repositoryTexts.get(listed.blob);
    const guard = repositoryGuards.get(guardKey(path, listed.blob));
    if (text !== undefined && guard) return { text, blob: listed.blob, ...guard };
    if (!api) throw new GitProviderError("unauthorized", `To read files, ${words.tokenAdvice.read} in Settings.`);
    const file = await api.getFile(record.owner, record.repo, at.commit, path);
    const blob = file.blob ?? file.version;
    const next = { version: file.version, htmlUrl: api.fileUrl(record.owner, record.repo, record.branch, path) };
    repositoryTexts.set(blob, file.content);
    repositoryGuards.set(guardKey(path, blob), next);
    return { text: file.content, blob, ...next };
  }

  const originFor = (path: string, file: { version: string; blob: string; htmlUrl: string }) =>
    createOrigin(
      { id: record.provider, server: serverOf(record) },
      {
        owner: record.owner,
        repo: record.repo,
        ref: record.branch,
        path,
        version: file.version,
        // GitHub's guard is the blob ID itself, and its origins do not keep it twice.
        blob: record.provider === "gitlab" ? file.blob : undefined,
        htmlUrl: file.htmlUrl,
      },
    );

  const withVersion = (origin: GitOrigin, file: { version: string; blob: string }) =>
    withOriginVersion(origin, file.version, record.provider === "gitlab" ? file.blob : undefined);

  /** Opens a file from the tree, or one version of it from the list of changes. */
  async function choose(path: string, item?: ChangeItem) {
    if (opening.current) return;
    const narrow = window.matchMedia?.("(max-width: 600px)").matches;
    const done = (message: string) => {
      setStatus(message);
      if (narrow) setHidden(true);
    };
    const versions = changeItems(record, linked, listing, repositoryTexts).filter((entry) => entry.path === path);
    const kept = item ? item.kept : versions.some((entry) => entry.tab) ? undefined : versions.at(-1)?.kept;
    const open = item?.tab ?? versions.find((entry) => entry.tab)?.tab ?? linked.find((tab) => tab.path === path);
    if (open && !kept) {
      tabs.activateDocument(open.id);
      done(`Showing ${path}`);
      return;
    }
    // A kept text needs no host, so it opens while the files are still being listed.
    if (busy && !kept) return;
    opening.current = true;
    setBusy(`Opening ${path}…`);
    try {
      let source = kept?.text;
      let origin = kept?.origin;
      if (source === undefined || !origin) {
        if (!listing) throw new GitProviderError("not-found", "The file list is not loaded yet.");
        const file = await read(path, listing, client);
        source = file.text;
        origin = originFor(path, file);
        // The limit is for files from the host; the person's own kept text always opens.
        if (source.length > MAX_SOURCE_LENGTH)
          throw new GitProviderError("too-large", `${path} is larger than the 500 kB the editor opens.`);
      }
      if (abort.current.signal.aborted) return;
      await props.importDocumentFile({
        kind: "legacy",
        importedSource: true,
        githubOrigin: origin,
        ...(kept?.kind ? { diagramKind: kept.kind as DiagramKind } : {}),
        source,
        bytes: new TextEncoder().encode(source),
        fileName: path.slice(path.lastIndexOf("/") + 1),
        size: new Blob([source]).size,
        lastModified: Date.now(),
      });
      done(`Opened ${path}`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : describeGitError(error, words.name));
    } finally {
      opening.current = false;
      setBusy("");
    }
  }

  async function load(ref: string, refreshed: boolean) {
    if (!client) return;
    setBusy("Listing files…");
    setFailure("");
    try {
      const at = toListing(
        await client.listTree(record.owner, record.repo, ref, {
          folder: record.folder,
          signal: abort.current.signal,
        }),
      );
      if (abort.current.signal.aborted) return;
      props.onListed(at);
      tabs.setRepository((current) => current && { ...current, commit: at.commit });
      if (refreshed) await settle(at, client);
    } catch (error) {
      if (!abort.current.signal.aborted) setFailure(describeGitError(error, words.name));
    } finally {
      setBusy("");
    }
  }

  /** After a refresh: a change that the host now has too is no change; everything else is kept and marked. */
  async function settle(at: Listing, api: GitProvider) {
    const onHost = async (text: string, path: string) => {
      const blob = at.files.get(path)?.blob;
      if (!blob) return undefined;
      for (const candidate of blobCandidates(text)) if ((await gitBlobId(candidate, blob.length)) === blob) return blob;
      return undefined;
    };
    const same: string[] = [];
    const merged = new Set<string>();
    for (const entry of latest.current.record.kept)
      if (await onHost(entry.text, entry.path)) merged.add(`${entry.path}\n${entry.text}`);
    if (merged.size) {
      same.push(...[...merged].map((key) => key.slice(0, key.indexOf("\n"))));
      tabs.setRepository((current) => {
        const value = normalizeRepository(current);
        return value && { ...value, kept: value.kept.filter((entry) => !merged.has(`${entry.path}\n${entry.text}`)) };
      });
    }
    for (const tab of linkedNow.current) {
      const blob = await onHost(tab.text, tab.path);
      if (!blob || blob === tab.blob) continue;
      const file = await read(tab.path, at, api);
      same.push(tab.path);
      // The text is already the host's, so only the origin moves to the version that has it.
      tabs.updateDocumentFormat(tab.id, { githubOrigin: withVersion(tab.origin, file) }, true);
    }
    const now = latest.current.record;
    const moved = new Set(
      changeItems(now, linkedNow.current, at, repositoryTexts).flatMap((item) => (item.host ? [item.path] : [])),
    ).size;
    const newer = outdatedTabs(now, linkedNow.current, at).length;
    setStatus(
      [
        "Refreshed.",
        moved ? `${moved} changed file${moved === 1 ? " differs" : "s differ"} on ${words.name} too.` : "",
        newer ? `${newer} open file${newer === 1 ? " has" : "s have"} a newer version.` : "",
        same.length ? `Already on ${words.name}: ${same.join(", ")}.` : "",
      ]
        .filter(Boolean)
        .join(" "),
    );
  }

  // After a reload the files are listed again, at the commit they were read at.
  useEffect(() => {
    if (listing) tried.current = true;
    if (!client || listing || tried.current) return;
    tried.current = true;
    void load(record.commit, false);
    // `load` reads the latest values; only a client or a missing list starts it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, listing]);

  /** Discards one version: what one tab changed, or one text kept from a closed tab. */
  function discard({ path, tab, kept, version, versions }: ChangeItem) {
    const which = version ? ` (version ${version} of ${versions})` : "";
    const question = tab
      ? `Discard your change to ${path}${which}? It goes back to the version from ${words.name} it started from.`
      : `Discard your change to ${path}${which}? The text kept from the closed tab is removed.`;
    if (!window.confirm(question)) return;
    if (kept) {
      tabs.setRepository((current) => {
        const value = normalizeRepository(current);
        return value && { ...value, kept: value.kept.filter((entry) => !sameEntry(entry, kept)) };
      });
      setStatus(`Discarded the change to ${path}`);
      return;
    }
    const base = baseText(record, tab!.blob, repositoryTexts);
    if (base === undefined) {
      setStatus(`The version ${path} started from could not be read. Connect to ${words.name} and try Refresh.`);
      return;
    }
    setPending((queue) => [
      ...queue,
      {
        tabId: tab!.id,
        path,
        text: base,
        description: "Discard repository change",
        done: `Discarded the change to ${path}`,
        failed: `The change to ${path} could not be discarded.`,
      },
    ]);
  }

  async function update(tabId: string) {
    const tab = linked.find((item) => item.id === tabId);
    const base = tab && baseText(record, tab.blob, repositoryTexts);
    if (!tab || !listing || busy || base === undefined || !sameText(tab.text, base)) return;
    setBusy(`Updating ${tab.path}…`);
    try {
      const file = await read(tab.path, listing, client);
      setPending((queue) => [
        ...queue,
        {
          tabId,
          path: tab.path,
          text: file.text,
          expected: tab.text,
          description: `Update from ${words.name}`,
          origin: withVersion(tab.origin, file),
          done: `Updated ${tab.path}`,
          failed: `${tab.path} could not be updated.`,
        },
      ]);
    } catch (error) {
      fail(error);
    } finally {
      setBusy("");
    }
  }

  function close() {
    const count = changeItems(record, linked, listing, repositoryTexts).length;
    if (
      count &&
      !window.confirm(
        `Close ${record.owner}/${record.repo} with ${count} unproposed change${count === 1 ? "" : "s"}?${discardedNotice(record)} Open tabs stay as they are.`,
      )
    )
      return;
    clearRepositoryCache();
    tabs.setRepository(() => undefined);
    notify(`Closed ${record.owner}/${record.repo}`);
  }

  // Detection reads whole texts, so those that typing does not change are analysed apart from the tabs.
  const storedKinds = useMemo(() => {
    const known = new Map<string, string>();
    for (const file of listing?.files.values() ?? []) {
      const text = repositoryTexts.get(file.blob);
      if (text === undefined) continue;
      try {
        known.set(file.path, importedDiagramKind(text));
      } catch {
        // Not a diagram on its own, such as an include file.
      }
    }
    for (const entry of record.kept) if (entry.kind) known.set(entry.path, entry.kind);
    return known;
    // `resolved` and `linked.length`: a file read since then adds its text to the cache.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [record.kept, listing, resolved, linked.length]);
  const kinds = new Map(storedKinds);
  for (const tab of linked) kinds.set(tab.path, tab.kind);

  const takeFocus = (element: HTMLElement | null) => {
    if (!element || !focusNext.current) return;
    focusNext.current = false;
    element.focus();
  };

  if (props.occupied) return null;
  const changes = changeItems(record, linked, listing, repositoryTexts);
  const count = changes.length;
  if (hidden || props.navigatorOpen)
    return (
      <button
        ref={takeFocus}
        type="button"
        className="repository-show"
        onClick={() => {
          focusNext.current = true;
          props.closeNavigator();
          setHidden(false);
        }}
      >
        Show repository ({count} change{count === 1 ? "" : "s"})
      </button>
    );
  const problem = failure
    ? { message: failure }
    : ready && !client && !listing
      ? {
          message: `The files are not listed: ${words.tokenAdvice.read} to list and open them.${count ? " Your changes are kept." : ""}`,
          settings: true,
        }
      : undefined;
  return (
    <RepositoryPanel
      record={record}
      listing={listing}
      changes={changes}
      outdated={outdatedTabs(record, linked, listing, repositoryTexts)}
      tabs={linked}
      kinds={kinds}
      problem={problem}
      busy={busy}
      status={status}
      onChoose={(path, item) => void choose(path, item)}
      onDiscard={discard}
      onUpdate={(id) => void update(id)}
      onRefresh={() => {
        resolving.current.clear();
        setResolved((value) => value + 1);
        if (client) void load(record.branch, true);
        else setStatus(`To refresh, ${words.tokenAdvice.read} in Settings.`);
      }}
      onClose={close}
      panelRef={takeFocus}
      onHide={() => {
        focusNext.current = true;
        setHidden(true);
      }}
      onOpenSettings={() => props.openSettings(record.provider)}
    />
  );
}
