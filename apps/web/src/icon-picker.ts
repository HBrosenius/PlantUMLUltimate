// Pure logic behind the icon picker: searching the bundled tupadr3 icon names and building the source edit that
// inserts one (the includes, then a macro line). Nothing here touches the DOM, a file or the network.
import { TUPADR3_SET_CREDITS, tupadr3Target } from "./render/tupadr3-library";
import { BOOTSTRAP_DEFAULT_INCLUDE, BOOTSTRAP_SET, isBootstrapTarget } from "./render/bootstrap-library";
import { BOOTSTRAP_SPRITE_PREFIX } from "./render/bootstrap-icons";
import {
  KUBERNETES_DEFAULT_INCLUDE,
  KUBERNETES_LABELS,
  KUBERNETES_SET,
  isKubernetesSpriteTarget,
} from "./render/kubernetes-sprites";

export interface IconEntry {
  set: string;
  name: string;
  /** The name with case and every `_`, `-` and space removed: what searches compare against. */
  key: string;
  /** Extra words that also match a search (for example `service` for the Kubernetes sprite `svc`). */
  alt?: string;
}

/** Lower case, with `_`, `-` and whitespace dropped, so `arrow circle`, `arrow-circle` and `arrow_circle` agree. */
export function normalizeIconSearch(text: string): string {
  let result = "";
  for (const char of text.toLowerCase()) {
    if (char === "_" || char === "-" || char.trim() === "") continue;
    result += char;
  }
  return result;
}

export function iconEntries(set: string, names: Iterable<string>): IconEntry[] {
  return [...names].map((name) => ({ set, name, key: normalizeIconSearch(name) }));
}

/** The Kubernetes sprites as picker entries; their label (`Service` for `svc`) is searchable too. */
export function kubernetesEntries(names: Iterable<string>): IconEntry[] {
  return [...names].map((name) => {
    const label = KUBERNETES_LABELS[name];
    const entry: IconEntry = { set: KUBERNETES_SET, name, key: normalizeIconSearch(name) };
    if (label) entry.alt = normalizeIconSearch(label);
    return entry;
  });
}

export const KUBERNETES_CREDIT = "Kubernetes icons, Apache 2.0";

/** The Bootstrap Icons as picker entries (names without `bi-`). */
export function bootstrapEntries(names: Iterable<string>): IconEntry[] {
  return iconEntries(BOOTSTRAP_SET, names);
}

export interface IconSearchResult {
  /** The best `limit` matches. */
  shown: IconEntry[];
  /** How many icons match in all. */
  total: number;
}

/**
 * Icons whose name contains the query, best first: an exact name, then names that start with the query, then
 * the rest, each group by name. An empty query matches everything. `set` limits the search to one set.
 */
export function searchIcons(
  entries: readonly IconEntry[],
  query: string,
  set: string,
  limit: number,
): IconSearchResult {
  const needle = normalizeIconSearch(query);
  const exact: IconEntry[] = [];
  const prefix: IconEntry[] = [];
  const inside: IconEntry[] = [];
  for (const entry of entries) {
    if (set && entry.set !== set) continue;
    if (!needle) inside.push(entry);
    else if (entry.key === needle) exact.push(entry);
    else if (entry.key.startsWith(needle)) prefix.push(entry);
    else if (entry.key.includes(needle) || entry.alt?.includes(needle)) inside.push(entry);
  }
  const byName = (a: IconEntry, b: IconEntry) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : a.set < b.set ? -1 : a.set > b.set ? 1 : 0;
  const all = [...exact.sort(byName), ...prefix.sort(byName), ...inside.sort(byName)];
  return { shown: all.slice(0, Math.max(0, limit)), total: all.length };
}

/** `FA5_USER` for the Font Awesome 5 icon `user`: how the bundled icon file names its macro. */
export function iconMacroName(set: string, name: string): string {
  if (set === KUBERNETES_SET) return `<$${name}>`;
  if (set === BOOTSTRAP_SET) return `<$${BOOTSTRAP_SPRITE_PREFIX}${name}>`;
  return `${TUPADR3_SET_CREDITS[set]?.prefix ?? set.toUpperCase()}_${name.toUpperCase()}`;
}

/** `arrow_circle-left` as `Arrow circle left`, for the label of the new element. */
export function iconLabel(name: string, set?: string): string {
  const known = set === KUBERNETES_SET ? KUBERNETES_LABELS[name] : undefined;
  if (known) return known;
  const words = name.split(/[_-]+/).filter(Boolean).join(" ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const IDENTIFIER = /[A-Za-z0-9_]+/g;

/**
 * An alias for the new element that no word of the source uses yet: `user_icon`, then `user_icon2` and so on.
 * The suffix keeps it clear of PlantUML keywords such as `database` or `cloud`.
 */
export function uniqueIconAlias(source: string, name: string): string {
  let base = "";
  for (const char of name.toLowerCase()) base += /[a-z0-9]/.test(char) ? char : "_";
  if (/^[0-9]/.test(base)) base = `i${base}`;
  const taken = new Set((source.match(IDENTIFIER) ?? []).map((word) => word.toLowerCase()));
  const first = `${base}_icon`;
  if (!taken.has(first)) return first;
  for (let n = 2; ; n++) if (!taken.has(`${first}${n}`)) return `${first}${n}`;
}

export interface IconInsertion {
  source: string;
  alias: string;
  macro: string;
  /** The `!include` lines this edit added, in order. */
  addedIncludes: string[];
}

const isBlank = (line: string) => line.trim() === "";
const startsBlock = (line: string) => line.trimStart().toLowerCase().startsWith("@start");
const endsBlock = (line: string) => line.trimStart().toLowerCase().startsWith("@end");

/** The target of a `!include <...>` line (the text between the angle brackets), or undefined. */
function angledTarget(line: string): string | undefined {
  const trimmed = line.trimStart();
  if (!trimmed.startsWith("!") || !trimmed.slice(1).trimStart().toLowerCase().startsWith("include")) return undefined;
  const open = trimmed.indexOf("<");
  const close = trimmed.indexOf(">", open + 1);
  return open < 0 || close < 0 ? undefined : trimmed.slice(open + 1, close);
}

const isInclude = (line: string) => {
  const trimmed = line.trimStart();
  return trimmed.startsWith("!") && trimmed.slice(1).trimStart().toLowerCase().startsWith("include");
};

/**
 * True when some line already includes this bundled item (`common`, an icon of a set, or `kubernetes` for any
 * Kubernetes sprite file, whatever its size or variant).
 */
function hasInclude(lines: readonly string[], wanted: string): boolean {
  return lines.some((line) => {
    const target = angledTarget(line);
    if (wanted === KUBERNETES_SET) return target !== undefined && isKubernetesSpriteTarget(target);
    if (wanted === BOOTSTRAP_SET) return target !== undefined && isBootstrapTarget(target);
    const parsed = target === undefined ? undefined : tupadr3Target(target);
    if (!parsed) return false;
    return wanted === "common"
      ? parsed.kind === "common"
      : parsed.kind === "icon" && wanted === `${parsed.set}/${parsed.name}`;
  });
}

/**
 * A Bootstrap icon works like a Kubernetes one: `!include <bootstrap/bootstrap>` (unless already included) and
 * `rectangle "<$bi-gear>\nGear" as gear_icon`.
 *
 * A Kubernetes sprite instead adds `!include <kubernetes/k8s-sprites-unlabeled-25pct>` (unless some Kubernetes sprite
 * file is already included) and `rectangle "<$pod>\nPod" as pod_icon`, since those sprites are drawn inside a label.
 *
 * The source with the icon added: `!include <tupadr3/common>` and `!include <tupadr3/<set>/<name>>` after
 * `@startuml` (the icon include after the last include above the new line), each only when not already there,
 * and `PREFIX_NAME(alias, "Label")` on its own line at `offset`, a blank line there being used up. A cursor
 * outside the diagram puts the macro just before `@enduml`.
 */
export function insertIcon(source: string, offset: number, set: string, name: string): IconInsertion {
  const lines = source.split("\n");
  const at = Math.min(Math.max(0, offset), source.length);
  let cursorLine = 0;
  for (let consumed = 0; cursorLine < lines.length - 1; cursorLine++) {
    consumed += lines[cursorLine]!.length + 1;
    if (consumed > at) break;
  }
  let start = -1;
  for (let i = 0; i <= cursorLine; i++) if (startsBlock(lines[i]!)) start = i;
  if (start < 0) start = lines.findIndex(startsBlock);
  let end = lines.length;
  for (let i = Math.max(start + 1, 0); i < lines.length; i++)
    if (endsBlock(lines[i]!)) {
      end = i;
      break;
    }
  if (end === lines.length && lines.length > 1 && isBlank(lines[end - 1]!)) end -= 1;

  const alias = uniqueIconAlias(source, name);
  const bootstrap = set === BOOTSTRAP_SET;
  const kubernetes = set === KUBERNETES_SET || bootstrap;
  const macro = kubernetes
    ? `rectangle "${iconMacroName(set, name)}\\n${iconLabel(name, set)}" as ${alias}`
    : `${iconMacroName(set, name)}(${alias}, "${iconLabel(name)}")`;
  const inside = (start < 0 || cursorLine > start) && cursorLine < end;
  // `after` is the index of the line the macro goes below; a blank line at the cursor is replaced instead.
  const replaceBlank = inside && isBlank(lines[cursorLine]!);
  const macroAfter = inside ? (replaceBlank ? cursorLine - 1 : cursorLine) : end - 1;

  const common = "tupadr3/common";
  const icon = bootstrap
    ? BOOTSTRAP_DEFAULT_INCLUDE
    : kubernetes
      ? KUBERNETES_DEFAULT_INCLUDE
      : `tupadr3/${set}/${name}`;
  const addCommon = !kubernetes && !hasInclude(lines, "common");
  const addIcon = !hasInclude(lines, kubernetes ? set : `${set}/${name}`);
  const added: string[] = [];
  const inserts = new Map<number, string[]>();
  const put = (after: number, text: string) => inserts.set(after, [...(inserts.get(after) ?? []), text]);
  if (addCommon) {
    put(start, `!include <${common}>`);
    added.push(`!include <${common}>`);
  }
  if (addIcon) {
    let anchor = start;
    for (let i = start + 1; i <= macroAfter && i < lines.length; i++) if (isInclude(lines[i]!)) anchor = i;
    put(anchor, `!include <${icon}>`);
    added.push(`!include <${icon}>`);
  }
  put(macroAfter, macro);

  const result: string[] = [];
  const emit = (after: number) => result.push(...(inserts.get(after) ?? []));
  emit(-1);
  lines.forEach((line, index) => {
    if (!(replaceBlank && index === cursorLine)) result.push(line);
    emit(index);
  });
  return { source: result.join("\n"), alias, macro, addedIncludes: added };
}

/**
 * Pixels (levels 0 to 15, the sprite's 4-bit gray) as RGBA that is black with the level as its opacity. Used as a
 * CSS mask, so the icon takes the text colour of the theme.
 */
export function spriteMaskPixels(levels: Uint8Array): Uint8Array {
  const rgba = new Uint8Array(levels.length * 4);
  for (let i = 0; i < levels.length; i++) rgba[i * 4 + 3] = (levels[i]! & 15) * 17;
  return rgba;
}

/** The offset of a 1-based line and column (as the editor reports its cursor), clamped to the source. */
export function offsetOfLineColumn(source: string, line: number, column: number): number {
  let offset = 0;
  for (let current = 1; current < line; current++) {
    const next = source.indexOf("\n", offset);
    if (next < 0) return source.length;
    offset = next + 1;
  }
  const end = source.indexOf("\n", offset);
  return Math.min(offset + Math.max(0, column - 1), end < 0 ? source.length : end);
}

/** The icon macros draw a `rectangle`, which only description diagrams (component, use case, C4) accept. */
export function diagramAcceptsIcons(kind: string): boolean {
  return kind === "component" || kind === "usecase" || kind === "c4";
}
