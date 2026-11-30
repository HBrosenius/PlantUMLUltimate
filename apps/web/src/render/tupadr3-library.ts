// The bundled tupadr3 icon sets (see stdlib/tupadr3/README.md): `<tupadr3/common>`, `<tupadr3/font-awesome-5/user>`,
// `<tupadr3/material/...>`, `<tupadr3/devicons/...>` and `<tupadr3/devicons2/...>`. Like the C4 library this is data loaded on demand: the include expander is
// synchronous, so `resolveTupadr3` only answers from what `loadTupadr3` has loaded. The index and the buckets are
// lazy chunks (nothing is fetched at runtime). Anything not in an index stays blocked.
import type { Tupadr3Entry } from "./tupadr3-icons";

const indexLoaders = import.meta.glob("./stdlib/tupadr3/*/index.json", { import: "default" }) as Record<
  string,
  () => Promise<Record<string, string>>
>;
const bucketLoaders = import.meta.glob("./stdlib/tupadr3/*/bucket-*.json", { import: "default" }) as Record<
  string,
  () => Promise<Record<string, Tupadr3Entry>>
>;
const commonLoaders = import.meta.glob("./stdlib/tupadr3/common.puml", {
  import: "default",
  query: "?raw",
}) as Record<string, () => Promise<string>>;

/** What the user is told about each bundled set; `prefix` is the macro prefix, as in `FA5_USER`. */
export const TUPADR3_SET_CREDITS: Readonly<Record<string, { name: string; licence: string; prefix: string }>> = {
  "font-awesome-5": { name: "Font Awesome 5 Free", licence: "CC BY 4.0", prefix: "FA5" },
  material: { name: "Material Design Icons", licence: "Apache 2.0", prefix: "MATERIAL" },
  devicons: { name: "Devicons", licence: "MIT", prefix: "DEV" },
  devicons2: { name: "Devicon", licence: "MIT", prefix: "DEV2" },
};

export const tupadr3SetNames: readonly string[] = Object.keys(TUPADR3_SET_CREDITS);

export const tupadr3Credit = (set: string): string | undefined => {
  const credit = TUPADR3_SET_CREDITS[set];
  return credit ? `${credit.name}, ${credit.licence}` : undefined;
};

export type Tupadr3Target = { kind: "common" } | { kind: "icon"; set: string; name: string };

const NAME = /^[a-z0-9_-]{1,80}$/;

/**
 * The bundled item an angled include target names (the text between `<` and `>`), or undefined for anything
 * else, which stays blocked. Names are matched case-insensitively, like the C4 library.
 */
export function tupadr3Target(target: string): Tupadr3Target | undefined {
  const parts = target
    .trim()
    .toLowerCase()
    .replace(/\.puml$/, "")
    .split("/");
  if (parts[0] !== "tupadr3") return undefined;
  if (parts.length === 2 && parts[1] === "common") return { kind: "common" };
  const set = parts[1];
  const name = parts[2];
  if (parts.length !== 3 || !set || !name || !Object.hasOwn(TUPADR3_SET_CREDITS, set) || !NAME.test(name))
    return undefined;
  return { kind: "icon", set, name };
}

const indexes = new Map<string, Record<string, string>>();
/** Lower-case icon name to its real name in the index, per set. */
const lowerNames = new Map<string, Map<string, string>>();
/** Text per include name (`tupadr3/common`); null means the target is not in the index. */
const texts = new Map<string, string | null>();
const pending = new Map<string, Promise<void>>();

const targetKey = (target: Tupadr3Target) =>
  target.kind === "common" ? "tupadr3/common" : `tupadr3/${target.set}/${target.name}`;

export const tupadr3Label = (target: Tupadr3Target) => `<${targetKey(target)}>`;
export const tupadr3FileId = (target: Tupadr3Target) => `library:${targetKey(target)}`;

/** The loaded text, null when the item is known not to exist, undefined while it is not loaded yet. */
export function resolveTupadr3(target: Tupadr3Target): string | null | undefined {
  return texts.get(targetKey(target));
}

export function loadTupadr3Index(set: string): Promise<Record<string, string>> {
  const known = indexes.get(set);
  if (known) return Promise.resolve(known);
  const load = indexLoaders[`./stdlib/tupadr3/${set}/index.json`];
  if (!load) return Promise.resolve({});
  return load().then((index) => {
    indexes.set(set, index);
    lowerNames.set(set, new Map(Object.keys(index).map((name) => [name.toLowerCase(), name])));
    return index;
  });
}

const buckets = new Map<string, Promise<Record<string, Tupadr3Entry>>>();

/**
 * The packed sprite entry of one icon, for previews. Reads the same lazy index and bucket chunks as the include
 * expander (no network) and keeps each bucket once. Resolves to undefined for an unknown icon.
 */
export async function loadTupadr3Entry(set: string, name: string): Promise<Tupadr3Entry | undefined> {
  const index = await loadTupadr3Index(set);
  const bucket = Object.hasOwn(index, name) ? index[name] : undefined;
  const load = bucket ? bucketLoaders[`./stdlib/tupadr3/${set}/bucket-${bucket}.json`] : undefined;
  if (!bucket || !load) return undefined;
  const key = `${set}/${bucket}`;
  let entries = buckets.get(key);
  if (!entries) {
    entries = load();
    buckets.set(key, entries);
    entries.catch(() => buckets.delete(key));
  }
  return (await entries)[name];
}

async function loadText(target: Tupadr3Target): Promise<string | null> {
  if (target.kind === "common") {
    const load = commonLoaders["./stdlib/tupadr3/common.puml"];
    return load ? (await load()).replace(/\r\n?/g, "\n") : null;
  }
  const index = await loadTupadr3Index(target.set);
  const name = lowerNames.get(target.set)?.get(target.name);
  const bucket = name ? index[name] : undefined;
  if (!name || !bucket) return null;
  const load = bucketLoaders[`./stdlib/tupadr3/${target.set}/bucket-${bucket}.json`];
  if (!load) return null;
  const [entries, { regenerateTupadr3Icon }] = await Promise.all([load(), import("./tupadr3-icons")]);
  const entry = entries[name];
  return entry === undefined ? null : regenerateTupadr3Icon(target.set, name, entry);
}

/** Loads one item (and, for an icon, its set's index and bucket). Failures count as "not available". */
export function loadTupadr3(target: Tupadr3Target): Promise<void> {
  const key = targetKey(target);
  if (texts.has(key)) return Promise.resolve();
  let load = pending.get(key);
  if (!load) {
    load = loadText(target)
      .catch(() => null)
      .then((text) => {
        texts.set(key, text);
      })
      .finally(() => pending.delete(key));
    pending.set(key, load);
  }
  return load;
}
