import type { Text } from "@codemirror/state";
import { minimalChange } from "./features/follow-file/follow-file";
import { followedDocuments } from "./features/follow-file/followed-documents";

export { isStaleEcho } from "./stale-echo";

const texts = new WeakMap<Text, string>();

/**
 * The text of an editor document. A CodeMirror document is immutable, so its string is built once per document
 * and reused by every comparison against the `value` prop (renders, effects, cursor moves) instead of being
 * allocated again each time.
 */
export function docText(doc: Text): string;
export function docText(doc: Text | undefined): string | undefined;
export function docText(doc: Text | undefined): string | undefined {
  if (!doc) return undefined;
  let text = texts.get(doc);
  if (text === undefined) {
    text = doc.toString();
    texts.set(doc, text);
  }
  return text;
}

/**
 * How the source editor takes a new value. A followed document keeps the cursor and scroll position when its file
 * is reloaded, so only the changed part is replaced; every other document is replaced whole.
 */
export function editorValueChange(documentId: string | undefined, before: string, value: string) {
  if (!documentId || !followedDocuments.has(documentId)) return { from: 0, to: before.length, insert: value };
  return minimalChange(before, value.replace(/\r\n?/g, "\n"));
}
