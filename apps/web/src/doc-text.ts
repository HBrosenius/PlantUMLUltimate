import type { Text } from "@codemirror/state";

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
