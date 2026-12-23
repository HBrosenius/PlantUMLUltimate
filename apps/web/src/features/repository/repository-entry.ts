/**
 * The only part of the repository workspace in the main bundle: how the menus ask for it, what the session
 * record keeps of it, and whether it keeps the text of a tab that is being closed. Everything else in this
 * folder is loaded when a repository is opened or restored.
 */
import type { GitProviderId } from "../git/git-provider";

/**
 * The session field. Kept as an unknown object here; `repository-model` validates it when it is read, so that
 * records with and without it load in every build.
 */
export interface RepositorySessionField {
  repository?: object | undefined;
}

export const repositoryField = ({ repository }: { repository?: unknown }): RepositorySessionField =>
  repository && typeof repository === "object" ? { repository } : {};

let requested: GitProviderId | undefined;
const listeners = new Set<() => void>();

/** Shows the "Open repository" dialog for a host; undefined closes it. */
export function requestRepository(provider: GitProviderId | undefined): void {
  requested = provider;
  listeners.forEach((listener) => listener());
}
export const requestedRepository = () => requested;
export function subscribeRepositoryRequest(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

let keeper: ((documentId: string) => boolean) | undefined;
export function setRepositoryKeeper(next: ((documentId: string) => boolean) | undefined): void {
  keeper = next;
}
/** Tabs closed before the workspace code was there to keep their change. It takes them when it loads. */
const held = new Map<string, object>();

/**
 * True when closing this tab loses nothing, because the open repository keeps its change. Call it for every tab
 * that is about to close while the session has a repository: until the workspace code has loaded, the tab is
 * only remembered here, in memory, and the answer is no.
 */
export function repositoryKeeps(document: { id: string }): boolean {
  if (keeper) return keeper(document.id);
  held.set(document.id, document);
  return false;
}

export function takeHeldTabs(): object[] {
  const tabs = [...held.values()];
  held.clear();
  return tabs;
}

const stamps = new WeakMap<object, number>();
let stamped = 0;
/**
 * A `JSON.stringify` replacer for change detection: the repository record, which can be large and is never
 * changed in place, is represented by which object it is instead of being serialized on every keystroke.
 */
export function stampRepository(key: string, value: unknown): unknown {
  if (key !== "repository" || !value || typeof value !== "object") return value;
  if (!stamps.has(value)) stamps.set(value, ++stamped);
  return stamps.get(value);
}
