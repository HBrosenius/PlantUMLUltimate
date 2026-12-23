/** The pure part of "Follow changes on disk": what a plain-text file holds and whether it may be written. */

export const FOLLOW_WRITE_DELAY_MS = 400;
export const FOLLOW_CHECK_INTERVAL_MS = 1_000;
export const FOLLOW_VERSION_INTERVAL_MS = 5 * 60_000;

const BOM = "\uFEFF";
const TEXT_LIMIT = 500_000;

export type DiskText = { text: string; bom: boolean };

/** Line endings are not content: the editor works with LF whatever the file uses. */
export function sameText(a: string, b: string): boolean {
  return a === b || a.replace(/\r\n?/g, "\n") === b.replace(/\r\n?/g, "\n");
}

export function lineEnding(text: string, fallback = ""): "\r\n" | "\n" {
  const sample = text.includes("\n") ? text : fallback;
  const crlf = sample.split("\r\n").length - 1;
  return crlf > 0 && crlf * 2 >= sample.split("\n").length - 1 ? "\r\n" : "\n";
}

export function withLineEnding(text: string, ending: "\r\n" | "\n"): string {
  return text.replace(/\r\n?|\n/g, ending);
}

/** Decodes like `Blob.text()`, but remembers a byte order mark so that writing can keep it. */
export function decodeDiskText(bytes: Uint8Array): DiskText {
  if (bytes.byteLength > TEXT_LIMIT) throw new Error(`File exceeds the ${TEXT_LIMIT / 1000} kB text limit`);
  const decoded = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  const bom = decoded.startsWith(BOM);
  return { text: bom ? decoded.slice(1) : decoded, bom };
}

export function encodeDiskText({ text, bom }: DiskText): Uint8Array {
  const bytes = new TextEncoder().encode(bom ? BOM + text : text);
  // Larger than this and the file could not be read back.
  if (bytes.byteLength > TEXT_LIMIT) throw new Error(`File exceeds the ${TEXT_LIMIT / 1000} kB text limit`);
  return bytes;
}

/**
 * `current`: the file already says what the editor says. `write`: the file is as last seen, so local edits may
 * replace it. `conflict`: somebody else changed it too, and only the user can decide.
 */
export function planWrite(lastSeen: string, disk: string, local: string): "current" | "write" | "conflict" {
  if (sameText(disk, local)) return "current";
  return sameText(disk, lastSeen) ? "write" : "conflict";
}

export function versionDue(previous: number | undefined, now: number): boolean {
  return previous === undefined || now - previous >= FOLLOW_VERSION_INTERVAL_MS;
}

/** The smallest single replacement that turns `before` into `after`, so a cursor outside it stays put. */
export function minimalChange(before: string, after: string): { from: number; to: number; insert: string } {
  const limit = Math.min(before.length, after.length);
  let from = 0;
  while (from < limit && before[from] === after[from]) from += 1;
  let end = 0;
  while (end < limit - from && before[before.length - 1 - end] === after[after.length - 1 - end]) end += 1;
  return { from, to: before.length - end, insert: after.slice(from, after.length - end) };
}
