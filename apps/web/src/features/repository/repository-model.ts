/**
 * The repository workspace as data: the record kept in the session, which tabs belong to it, the change set
 * derived from those tabs and the closed changed files, what the host's listing says about each, and the
 * folder tree. Nothing here talks to a host or to the browser.
 *
 * The text of an open file lives in its tab only. The record keeps, for an open changed file, the text it
 * started from (`changes`), and for a closed changed file also the changed text (`kept`). Unchanged files
 * and the file list are never stored.
 */
import { isDiagramKind } from "@plantuml-studio/document-format/diagram-kinds";
import {
  GITHUB_SERVER,
  normalizeGitOrigin,
  normalizeServer,
  originProvider,
  originServer,
  originVersion,
  type GitOrigin,
} from "../git/git-origin";
import type { GitProviderId } from "../git/git-provider";

export interface RepositoryChange {
  path: string;
  /** The blob the change was made from. */
  blob?: string | undefined;
  /** That blob's text; missing only when it could not be read back. */
  base?: string | undefined;
}

export interface KeptChange extends RepositoryChange {
  text: string;
  /** The closed tab's diagram kind, so that it reopens even while its source is incomplete. */
  kind?: string | undefined;
  /** The closed tab's origin, so that reopening it keeps its guard and its pull request. */
  origin: GitOrigin;
}

export interface RepositoryWorkspace {
  version: 1;
  provider: GitProviderId;
  /** GitLab only. */
  server?: string | undefined;
  owner: string;
  repo: string;
  branch: string;
  folder?: string | undefined;
  /** The commit the files are listed and read at. */
  commit: string;
  changes: RepositoryChange[];
  kept: KeptChange[];
}

/** What of a tab the workspace looks at. */
export interface RepositoryTab {
  id: string;
  source: string;
  diagramKind: string;
  encrypted?: boolean | undefined;
  githubOrigin?: GitOrigin | undefined;
}

export interface LinkedTab {
  id: string;
  path: string;
  text: string;
  blob: string | undefined;
  kind: string;
  origin: GitOrigin;
}

export interface ListedFile {
  path: string;
  blob: string;
}

export interface Listing {
  commit: string;
  files: Map<string, ListedFile>;
  truncated: boolean;
  tooMany: boolean;
  skippedUnsafe: number;
}

const string = (value: unknown, max = 4096): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max;

function change(value: unknown): RepositoryChange | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { path, blob, base } = value as Record<string, unknown>;
  if (!string(path)) return undefined;
  return {
    path,
    ...(string(blob, 64) ? { blob } : {}),
    // A text has no size limit: what is written must be read back, or a change would be lost.
    ...(typeof base === "string" ? { base } : {}),
  };
}

function keptChange(value: unknown): KeptChange | undefined {
  const entry = change(value);
  if (!entry) return undefined;
  const { text, kind, origin } = value as Record<string, unknown>;
  const safeOrigin = normalizeGitOrigin(origin);
  if (typeof text !== "string" || !safeOrigin) return undefined;
  return { ...entry, text, ...(isDiagramKind(kind) ? { kind } : {}), origin: safeOrigin };
}

const list = <T>(value: unknown, read: (item: unknown) => T | undefined): T[] =>
  Array.isArray(value) ? value.flatMap((item) => read(item) ?? []) : [];

/** Validates a stored record. A damaged entry is dropped on its own; a damaged identity drops the record. */
export function normalizeRepository(value: unknown): RepositoryWorkspace | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  const { provider, server, owner, repo, branch, folder, commit } = record;
  if (record.version !== 1 || (provider !== "github" && provider !== "gitlab")) return undefined;
  if (!string(owner) || !string(repo) || !string(branch) || !string(commit, 64)) return undefined;
  if (provider === "gitlab" && (typeof server !== "string" || normalizeServer(server) !== server)) return undefined;
  return {
    version: 1,
    provider,
    ...(provider === "gitlab" ? { server: server as string } : {}),
    owner,
    repo,
    branch,
    ...(string(folder) ? { folder } : {}),
    commit,
    changes: list(record.changes, change),
    kept: list(record.kept, keptChange),
  };
}

export const serverOf = (record: Pick<RepositoryWorkspace, "server">) => record.server ?? GITHUB_SERVER;

export const repositoryIdentity = (
  record: Pick<RepositoryWorkspace, "provider" | "server" | "owner" | "repo" | "branch">,
) =>
  JSON.stringify([
    record.provider,
    serverOf(record),
    record.owner.toLowerCase(),
    record.repo.toLowerCase(),
    record.branch,
  ]);

/** The blob a tab's text was made from. GitHub's overwrite guard is the blob ID itself. */
export const originBlob = (origin: GitOrigin): string | undefined =>
  origin.blob ?? (originProvider(origin) === "github" ? originVersion(origin) : undefined);

/**
 * The tabs that show a file of this repository and branch. A tab saved as an encrypted document is not one:
 * its text must not be copied into the recovery record.
 */
export function linkedTabs(record: RepositoryWorkspace, documents: readonly RepositoryTab[]): LinkedTab[] {
  const identity = repositoryIdentity(record);
  return documents.flatMap((document) => {
    const origin = document.githubOrigin;
    if (!origin || document.encrypted || origin.proposal?.newFile) return [];
    const own = repositoryIdentity({
      provider: originProvider(origin),
      server: originServer(origin),
      owner: origin.owner,
      repo: origin.repo,
      branch: origin.ref,
    });
    if (own !== identity) return [];
    return [
      {
        id: document.id,
        path: origin.path,
        text: document.source,
        blob: originBlob(origin),
        kind: document.diagramKind,
        origin,
      },
    ];
  });
}

/** The same text apart from line endings and a byte order mark, which the editor does not keep apart. */
export const sameText = (a: string, b: string): boolean => a === b || plain(a) === plain(b);
// The check keeps the usual case, neither of the two, from copying both texts on every keystroke.
const plain = (text: string) =>
  text.includes("\r") || text.charCodeAt(0) === 0xfeff ? text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n") : text;

/** Texts whose blob ID would show that `text` is that blob, as the editor may have changed only these. */
export function blobCandidates(text: string): string[] {
  const lf = plain(text);
  const crlf = lf.replace(/\n/g, "\r\n");
  return [...new Set([text, lf, crlf, `\uFEFF${lf}`, `\uFEFF${crlf}`])];
}

export interface Reconciled {
  changes: RepositoryChange[];
  kept: KeptChange[];
  /** Paths whose change moved from a tab that was closed into the workspace. */
  closed: string[];
}

/**
 * Derives the change set after the tabs changed. `previous` are the linked tabs seen last time: one that is
 * gone and differs from its base moves into `kept`, so closing a tab never loses a change. `bases` holds base
 * texts by blob ID; `differs` names tabs known to differ from a base that could not be read.
 */
export function reconcile({
  record,
  tabs,
  previous,
  openIds,
  bases,
  differs = new Set(),
}: {
  record: RepositoryWorkspace;
  tabs: readonly LinkedTab[];
  previous: readonly LinkedTab[];
  openIds: ReadonlySet<string>;
  bases: ReadonlyMap<string, string>;
  differs?: ReadonlySet<string>;
}): Reconciled {
  const stored = [...record.changes, ...record.kept];
  const baseOf = (blob: string | undefined) =>
    blob === undefined
      ? undefined
      : (bases.get(blob) ?? stored.find((entry) => entry.blob === blob && entry.base !== undefined)?.base);
  const closed: string[] = [];
  const kept = record.kept.filter(
    (entry) => !tabs.some((tab) => tab.path === entry.path && sameText(tab.text, entry.text)),
  );
  for (const tab of previous) {
    if (openIds.has(tab.id)) continue;
    const base = baseOf(tab.blob);
    if (base !== undefined && sameText(tab.text, base)) continue;
    const elsewhere = [...tabs, ...kept].some((other) => other.path === tab.path && sameText(other.text, tab.text));
    if (elsewhere) continue;
    kept.push({
      path: tab.path,
      ...(tab.blob ? { blob: tab.blob } : {}),
      ...(base !== undefined ? { base } : {}),
      text: tab.text,
      ...(isDiagramKind(tab.kind) ? { kind: tab.kind } : {}),
      origin: tab.origin,
    });
    closed.push(tab.path);
  }
  const changes: RepositoryChange[] = [];
  for (const path of [...new Set(tabs.map((tab) => tab.path))].sort()) {
    for (const tab of tabs.filter((item) => item.path === path)) {
      const base = baseOf(tab.blob);
      if (base !== undefined ? sameText(tab.text, base) : !differs.has(tab.id)) continue;
      changes.push({ path, ...(tab.blob ? { blob: tab.blob } : {}), ...(base !== undefined ? { base } : {}) });
      break;
    }
  }
  return { changes, kept, closed };
}

export const sameChanges = (record: RepositoryWorkspace, next: Reconciled): boolean =>
  next.changes.length === record.changes.length &&
  next.changes.every((entry, index) => {
    const other = record.changes[index]!;
    return entry.path === other.path && entry.blob === other.blob && entry.base === other.base;
  }) &&
  next.kept.length === record.kept.length &&
  next.kept.every((entry, index) => entry === record.kept[index]);

export const changedPaths = (record: RepositoryWorkspace): string[] =>
  [...new Set([...record.changes, ...record.kept].map((entry) => entry.path))].sort();

const inFolder = (path: string, folder: string | undefined) => !folder || path.startsWith(`${folder}/`);

/** What the listing says about a file that was read as `blob`. Unknown without a listing. */
export function hostState(
  listing: Listing | undefined,
  folder: string | undefined,
  path: string,
  blob: string | undefined,
): "changed" | "deleted" | undefined {
  if (!listing) return undefined;
  const file = listing.files.get(path);
  if (!file) return !listing.truncated && !listing.tooMany && inFolder(path, folder) ? "deleted" : undefined;
  return blob !== undefined && file.blob !== blob ? "changed" : undefined;
}

/** One changed version of a file: a changed tab, or the text kept from a closed one. */
export interface ChangeItem {
  key: string;
  path: string;
  /** The changed tab; undefined for a closed file. */
  tab?: LinkedTab | undefined;
  kept?: KeptChange | undefined;
  /** Set, from 1, when the file has more than one version. */
  version?: number | undefined;
  versions: number;
  host: "changed" | "deleted" | undefined;
}

/** The base text of a blob: read earlier, or stored in the record. */
export function baseText(
  record: RepositoryWorkspace,
  blob: string | undefined,
  bases: ReadonlyMap<string, string> = new Map(),
): string | undefined {
  if (blob === undefined) return undefined;
  return (
    bases.get(blob) ??
    [...record.changes, ...record.kept].find((entry) => entry.blob === blob && entry.base !== undefined)?.base
  );
}

export function changeItems(
  record: RepositoryWorkspace,
  tabs: readonly LinkedTab[],
  listing: Listing | undefined,
  bases?: ReadonlyMap<string, string>,
): ChangeItem[] {
  return changedPaths(record).flatMap((path) => {
    const entry = record.changes.find((item) => item.path === path);
    const changed = entry
      ? tabs.filter((tab) => {
          if (tab.path !== path) return false;
          const base = baseText(record, tab.blob, bases);
          return base === undefined ? tab.blob === entry.blob : !sameText(tab.text, base);
        })
      : [];
    const rows = [
      ...changed.map((tab) => ({ key: `tab ${tab.id}`, tab, blob: tab.blob })),
      ...record.kept.flatMap((kept, index) =>
        kept.path === path ? [{ key: `kept ${index} ${path}`, kept, blob: kept.blob }] : [],
      ),
    ];
    return rows.map(({ blob, ...row }, index) => ({
      ...row,
      path,
      ...(rows.length > 1 ? { version: index + 1 } : {}),
      versions: rows.length,
      host: hostState(listing, record.folder, path, blob),
    }));
  });
}

/**
 * Unchanged open tabs whose file on the host is not the one they were opened from. `updatable` only when the
 * tab's base text is known and the tab equals it: until then it could hold edits that an update would replace.
 */
export function outdatedTabs(
  record: RepositoryWorkspace,
  tabs: readonly LinkedTab[],
  listing: Listing | undefined,
  bases?: ReadonlyMap<string, string>,
): Array<{ tab: LinkedTab; host: "changed" | "deleted"; updatable: boolean }> {
  const changed = new Set(changedPaths(record));
  return tabs.flatMap((tab) => {
    if (changed.has(tab.path)) return [];
    const host = hostState(listing, record.folder, tab.path, tab.blob);
    if (!host) return [];
    const base = baseText(record, tab.blob, bases);
    return [{ tab, host, updatable: base !== undefined && sameText(tab.text, base) }];
  });
}

export interface TreeNode {
  /** The path of the file or folder; unique among both. */
  id: string;
  name: string;
  folder: boolean;
  children: TreeNode[];
}

const byName = (a: TreeNode, b: TreeNode) =>
  Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name, undefined, { numeric: true });

export function buildTree(paths: Iterable<string>): TreeNode[] {
  const root: TreeNode = { id: "", name: "", folder: true, children: [] };
  const folders = new Map<string, TreeNode>([["", root]]);
  for (const path of new Set(paths)) {
    const segments = path.split("/");
    let parent = root;
    for (let index = 0; index < segments.length - 1; index++) {
      const id = `${segments.slice(0, index + 1).join("/")}/`;
      let folder = folders.get(id);
      if (!folder) {
        folder = { id, name: segments[index]!, folder: true, children: [] };
        folders.set(id, folder);
        parent.children.push(folder);
      }
      parent = folder;
    }
    parent.children.push({ id: path, name: segments.at(-1)!, folder: false, children: [] });
  }
  for (const folder of folders.values()) folder.children.sort(byName);
  return root.children;
}

export interface TreeRow {
  node: TreeNode;
  level: number;
  position: number;
  size: number;
  expanded?: boolean | undefined;
  parent: string | undefined;
}

/** The rows on screen. A filter matches paths and opens every folder that holds a match. */
export function visibleRows(nodes: TreeNode[], expanded: ReadonlySet<string>, filter = ""): TreeRow[] {
  const query = filter.trim().toLocaleLowerCase();
  const matches = (node: TreeNode): boolean =>
    node.folder ? node.children.some(matches) : node.id.toLocaleLowerCase().includes(query);
  const rows: TreeRow[] = [];
  const walk = (items: TreeNode[], level: number, parent: string | undefined) => {
    const shown = query ? items.filter(matches) : items;
    shown.forEach((node, index) => {
      const open = node.folder ? Boolean(query) || expanded.has(node.id) : undefined;
      rows.push({ node, level, position: index + 1, size: shown.length, expanded: open, parent });
      if (open) walk(node.children, level + 1, node.id);
    });
  };
  walk(nodes, 1, undefined);
  return rows;
}

const KIND_LABELS: Record<string, string> = {
  wbs: "WBS",
  usecase: "Use Case",
  c4: "C4",
  plantuml: "PlantUML",
};

export const kindLabel = (kind: string): string =>
  KIND_LABELS[kind] ?? `${kind.charAt(0).toUpperCase()}${kind.slice(1)}`;
