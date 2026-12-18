/** An SVG in whichever form the preview's decoration chain currently holds it. */
export type SvgInput = string | Document;

/**
 * Parses the renderer's SVG once. The preview's decorations (overlay, legend, Jira and remote-edit markers, schedule
 * analysis, forecast) edit this document in place, so the SVG is not serialised and re-parsed between stages.
 * Returns undefined when the SVG isn't well-formed XML (or there is no DOM), so callers fall back to the string.
 */
export function parseSvgDocument(svg: string): Document | undefined {
  if (typeof DOMParser === "undefined") return undefined;
  const document = new DOMParser().parseFromString(svg, "image/svg+xml");
  return document.querySelector("parsererror") ? undefined : document;
}

export function serializeSvgDocument(document: Document): string {
  return new XMLSerializer().serializeToString(document.documentElement);
}

/**
 * Keeps a memoised SVG's identity while its content is unchanged. The preview used to pass strings, which compare by
 * value, so a recomputation that produced the same SVG didn't reinstall it; documents compare by identity, so the
 * previous one is reused when a native deep comparison says the new one is the same.
 */
export function reuseEqualSvg<T extends SvgInput | undefined>(previous: T | undefined, next: T): T {
  if (typeof next === "string" || typeof previous === "string" || !next || !previous) return next;
  return previous.documentElement.isEqualNode(next.documentElement) ? previous : next;
}
