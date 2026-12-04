// The bundled Bootstrap Icons (see stdlib/bootstrap/README.md): `!include <bootstrap/bootstrap>` (or the versioned
// `<bootstrap1.13.1/bootstrap>`), then `<$bi-NAME>` sprites. Upstream is one 1 MB include file; here the include
// expands to the sprite blocks of the icons the diagram mentions, read from lazy per-bucket chunks, so a diagram
// that uses three icons loads one or two small buckets. The include expander is synchronous, so `resolveBootstrap`
// only answers from what `loadBootstrap` has loaded. Nothing is fetched at runtime.
import {
  bootstrapIncludeText,
  bootstrapPlaceholderBlock,
  bootstrapSpriteBlock,
  bootstrapSpriteNames,
  bootstrapTooDetailed,
  type BootstrapEntry,
} from "./bootstrap-icons";

const indexLoaders = import.meta.glob("./stdlib/bootstrap/index.json", { import: "default" }) as Record<
  string,
  () => Promise<Record<string, string>>
>;
const bucketLoaders = import.meta.glob("./stdlib/bootstrap/bucket-*.json", { import: "default" }) as Record<
  string,
  () => Promise<Record<string, BootstrapEntry>>
>;

/** The picker's set id, and what the user is told about the set. */
export const BOOTSTRAP_SET = "bootstrap";
export const BOOTSTRAP_CREDIT = "Bootstrap Icons, MIT";
/** The include the picker adds, and the one the stdlib documents. */
export const BOOTSTRAP_DEFAULT_INCLUDE = "bootstrap/bootstrap";
export const BOOTSTRAP_INCLUDE_NAMES: readonly string[] = ["bootstrap/bootstrap", "bootstrap1.13.1/bootstrap"];

const FILE_ID = "library:bootstrap/bootstrap";
export const bootstrapLabel = () => "<bootstrap/bootstrap>";

/** True when an angled include target (the text between `<` and `>`) is the Bootstrap Icons file. */
export function isBootstrapTarget(target: string): boolean {
  const lower = target.trim().toLowerCase();
  return BOOTSTRAP_INCLUDE_NAMES.includes(lower.endsWith(".puml") ? lower.slice(0, -".puml".length) : lower);
}

/** In the index file a bucket id followed by this mark says the icon is too detailed to draw (see `bootstrapTooDetailed`). */
export const BOOTSTRAP_DETAILED_MARK = "!";

let index: Record<string, string> | undefined;
let indexLoad: Promise<Record<string, string>> | undefined;
/** The icons the index marks as too detailed; the data test checks the marks against `bootstrapTooDetailed`. */
const detailed = new Set<string>();
const buckets = new Map<string, Record<string, BootstrapEntry>>();
/** Buckets (or the index, as "") that could not be loaded: the include then counts as not available. */
const failed = new Set<string>();
const bucketLoads = new Map<string, Promise<Record<string, BootstrapEntry> | undefined>>();

/** The icon names with the bucket each is in; read once from the lazy index chunk. */
export function loadBootstrapIndex(): Promise<Record<string, string>> {
  if (index) return Promise.resolve(index);
  if (!indexLoad) {
    const load = indexLoaders["./stdlib/bootstrap/index.json"];
    indexLoad = (load ? load() : Promise.resolve({})).then(
      (raw: Record<string, string>) => {
        const names: Record<string, string> = {};
        for (const [name, value] of Object.entries(raw)) {
          const marked = value.endsWith(BOOTSTRAP_DETAILED_MARK);
          names[name] = marked ? value.slice(0, -BOOTSTRAP_DETAILED_MARK.length) : value;
          if (marked) detailed.add(name);
        }
        index = names;
        return names;
      },
      (error: unknown) => {
        indexLoad = undefined;
        throw error;
      },
    );
  }
  return indexLoad;
}

function loadBucket(id: string): Promise<Record<string, BootstrapEntry> | undefined> {
  const known = buckets.get(id);
  if (known) return Promise.resolve(known);
  let load = bucketLoads.get(id);
  if (!load) {
    const loader = bucketLoaders[`./stdlib/bootstrap/bucket-${id}.json`];
    load = (loader ? loader() : Promise.resolve(undefined)).then(
      (entries) => {
        if (entries) buckets.set(id, entries);
        return entries;
      },
      () => {
        failed.add(id);
        return undefined;
      },
    );
    bucketLoads.set(id, load);
  }
  return load;
}

/**
 * The icon names the engine can draw, for the picker and completion. Reads only the index: update-bootstrap-stdlib.mjs
 * marks the icons over the path limit when it packs the data, and a unit test checks every mark against
 * `bootstrapTooDetailed`, the rule the include expansion applies at run time, so the two cannot drift.
 */
export async function loadBootstrapDrawable(): Promise<string[]> {
  const names = await loadBootstrapIndex();
  return Object.keys(names).filter((name) => !detailed.has(name));
}

/** The packed entry of one icon (name without `bi-`), for previews. Resolves to undefined for an unknown icon. */
export async function loadBootstrapEntry(name: string): Promise<BootstrapEntry | undefined> {
  const names = await loadBootstrapIndex();
  const bucket = Object.hasOwn(names, name) ? names[name] : undefined;
  return bucket ? (await loadBucket(bucket))?.[name] : undefined;
}

/** The icons the texts mention, in the index (sorted, so equal sets give equal text). Needs the index loaded. */
function usedIcons(texts: readonly string[]): string[] {
  const found = new Set<string>();
  for (const text of texts) bootstrapSpriteNames(text, found);
  return [...found].filter((name) => index !== undefined && Object.hasOwn(index, name)).sort();
}

/**
 * The text of `!include <bootstrap/bootstrap>` for diagrams whose source is `texts`: the sprite blocks of the icons
 * they mention. Undefined while the index or a needed bucket is not loaded yet, null when one could not be loaded.
 */
export function resolveBootstrap(texts: readonly string[]): BootstrapResolved | null | undefined {
  if (!index) return failed.has("") ? null : undefined;
  const blocks: string[] = [];
  const simplified: string[] = [];
  for (const name of usedIcons(texts)) {
    const entry = buckets.get(index[name]!)?.[name];
    if (entry === undefined) return failed.has(index[name]!) ? null : undefined;
    if (bootstrapTooDetailed(entry)) {
      simplified.push(`bi-${name}`);
      blocks.push(bootstrapPlaceholderBlock(name));
    } else blocks.push(bootstrapSpriteBlock(name, entry));
  }
  return { text: bootstrapIncludeText(blocks), simplified };
}

export interface BootstrapResolved {
  text: string;
  /** The sprites (`bi-NAME`) drawn as a placeholder square because their path is too long for the engine. */
  simplified: string[];
}

/** Loads the index and the buckets of the icons `texts` mention. Failures leave the text unresolved (not bundled). */
export async function loadBootstrap(texts: readonly string[]): Promise<void> {
  const names = await loadBootstrapIndex().catch(() => {
    failed.add("");
    return undefined;
  });
  if (!names) return;
  const needed = new Set(usedIcons(texts).map((name) => names[name]!));
  await Promise.all([...needed].map((id) => loadBucket(id)));
}

/** A stable key for what `resolveBootstrap(texts)` depends on, so a changed set of icons loads again. */
export function bootstrapLoadKey(texts: readonly string[]): string {
  return index ? `${FILE_ID}#${usedIcons(texts).join(",")}` : FILE_ID;
}

export const bootstrapFileId = () => FILE_ID;
