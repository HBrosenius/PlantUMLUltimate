// Regenerates Bootstrap Icons sprite blocks from the packed buckets under stdlib/bootstrap/ (written by
// scripts/update-bootstrap-stdlib.mjs). Pure and synchronous: nothing here reads a file or the network.
//
// Upstream (the PlantUML stdlib's `bootstrap1.13.1/bootstrap.puml`) is one include file with a block per icon:
//   sprite bi-NAME <svg width="16" height="16">
//     <path d="..."/>
//   </svg>
// A bucket entry is the `d` of the icon's one plain path, or a list of elements: a plain path is its `d`, an
// evenodd path is its `d` after a `!`, any other element is its whole text (it starts with `<`).

// The limit lives in a JSON file so scripts/update-bootstrap-stdlib.mjs reads the same number when it marks icons.
import limits from "./bootstrap-limit.json";

/** One icon: the `d` of a single plain path, or its elements. */
export type BootstrapEntry = string | readonly string[];

/** The sprite name prefix: the icon `0-circle` is the sprite `bi-0-circle`, used as `<$bi-0-circle>`. */
export const BOOTSTRAP_SPRITE_PREFIX = "bi-";

const BUCKET_GROUPS = ["0a", "b", "c", "de", "f", "gh", "ik", "l", "mo", "p", "qr", "s", "tu", "vz"] as const;

export const BOOTSTRAP_BUCKETS: readonly string[] = BUCKET_GROUPS;

/** The bucket of an icon name (without `bi-`), by its first character. Must match scripts/update-bootstrap-stdlib.mjs. */
export function bootstrapBucket(name: string): string {
  const first = name.charAt(0);
  if (first >= "0" && first <= "9") return "0a";
  for (const group of BUCKET_GROUPS) {
    if (group.length === 1 ? first === group : first >= group.charAt(0) && first <= group.charAt(1)) return group;
  }
  return "0a";
}

function elementLine(element: string): string {
  if (element.startsWith("<")) return `  ${element}`;
  if (element.startsWith("!")) return `  <path fill-rule="evenodd" d="${element.slice(1)}"/>`;
  return `  <path d="${element}"/>`;
}

const elementsOf = (entry: BootstrapEntry): readonly string[] => (typeof entry === "string" ? [entry] : entry);

/**
 * The longest path data (characters of one `d`) the in-browser engine reliably draws. The engine's SVG sprite
 * reader recurses over the text of a path, and in a worker (where the renderer runs) Chromium's stack overflows
 * from about 700 characters ("Maximum call stack size exceeded", which fails the whole preview), while the same
 * path draws on the main thread and in other browsers. About one icon in seven has a longer path. Such an icon is
 * expanded as the placeholder below, and the include is marked with a warning that names it.
 */
export const BOOTSTRAP_MAX_PATH_CHARS: number = limits.maxPathChars;

/** A hollow square (outer clockwise, inner counter-clockwise, so the middle is a hole): stands in for a too detailed icon. */
const PLACEHOLDER: readonly string[] = ["M1 1h14v14H1z", "M2 2v12h12V2z"];

/** True when an icon has a path longer than `BOOTSTRAP_MAX_PATH_CHARS`. */
export function bootstrapTooDetailed(entry: BootstrapEntry): boolean {
  return elementsOf(entry).some((element) => {
    if (element.startsWith("<")) return false;
    return (element.startsWith("!") ? element.length - 1 : element.length) > BOOTSTRAP_MAX_PATH_CHARS;
  });
}

/** The exact upstream sprite block of an icon (name without `bi-`), ending with a newline. */
export function bootstrapSpriteBlock(name: string, entry: BootstrapEntry): string {
  return `sprite ${BOOTSTRAP_SPRITE_PREFIX}${name} <svg width="16" height="16">\n${elementsOf(entry).map(elementLine).join("\n")}\n</svg>\n`;
}

/** The placeholder sprite block of a too detailed icon (name without `bi-`). */
export function bootstrapPlaceholderBlock(name: string): string {
  return bootstrapSpriteBlock(name, PLACEHOLDER);
}

/** What `!include <bootstrap/bootstrap>` expands to for the given blocks: the upstream file's frame around them. */
export function bootstrapIncludeText(blocks: readonly string[]): string {
  return `@startuml\n\n${blocks.map((block) => `${block}\n`).join("")}@enduml\n`;
}

/** The icon as a standalone SVG document (16 x 16, black), for previews. */
export function bootstrapSvg(entry: BootstrapEntry): string {
  const inner = elementsOf(entry).map((element) => elementLine(element).trim());
  return `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="#000" viewBox="0 0 16 16">${inner.join("")}</svg>`;
}

const isNameChar = (char: string) => (char >= "a" && char <= "z") || (char >= "0" && char <= "9") || char === "-";

/**
 * The icon names (without `bi-`, lower case) that `text` refers to as `bi-NAME`, for example in `<$bi-gear,scale=2>`.
 * A linear scan with no regular expression. A name is read up to the first character that cannot be part of one,
 * and a trailing `-` is dropped. Not every result is an icon; the caller keeps the ones in the index.
 */
export function bootstrapSpriteNames(text: string, into: Set<string> = new Set()): Set<string> {
  const lower = text.toLowerCase();
  let from = 0;
  for (;;) {
    const at = lower.indexOf(BOOTSTRAP_SPRITE_PREFIX, from);
    if (at < 0) return into;
    const start = at + BOOTSTRAP_SPRITE_PREFIX.length;
    let end = start;
    while (end < lower.length && end - start < 80 && isNameChar(lower.charAt(end))) end++;
    while (end > start && lower.charAt(end - 1) === "-") end--;
    if (end > start) into.add(lower.slice(start, end));
    from = Math.max(end, at + 1);
  }
}
