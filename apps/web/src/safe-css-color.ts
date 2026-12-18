/** Colour used whenever a peer-supplied or stored colour fails validation. */
export const FALLBACK_CSS_COLOR = "#64748b";

const HEX_COLOR = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const NUMBER = String.raw`\d{1,3}(?:\.\d{1,3})?`;
const FUNCTIONAL_COLOR = new RegExp(
  String.raw`^(?:rgba?\(\s*${NUMBER}%?\s*,\s*${NUMBER}%?\s*,\s*${NUMBER}%?\s*(?:,\s*[01]?(?:\.\d{1,3})?\s*)?\)` +
    String.raw`|hsla?\(\s*${NUMBER}(?:deg)?\s*,\s*${NUMBER}%\s*,\s*${NUMBER}%\s*(?:,\s*[01]?(?:\.\d{1,3})?\s*)?\))$`,
  "i",
);

/**
 * Returns the colour unchanged when it is a strict hex (#rgb, #rgba, #rrggbb, #rrggbbaa) or comma-separated
 * rgb()/rgba()/hsl()/hsla() with numeric arguments; otherwise undefined. Peer and stored colours reach `style`
 * attributes and CSS custom properties, which DOMPurify does not validate, so nothing else may pass.
 */
export function safeCssColor(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 64) return undefined;
  return HEX_COLOR.test(value) || FUNCTIONAL_COLOR.test(value) ? value : undefined;
}

export function colorOrFallback(value: unknown): string {
  return safeCssColor(value) ?? FALLBACK_CSS_COLOR;
}

/** Stored version authors originate from remote peers; keep only a strictly valid author colour. */
export function withSafeAuthorColor<T extends { author?: { color: string } | undefined }>(version: T): T {
  const author = version.author;
  return author && typeof author === "object"
    ? { ...version, author: { ...author, color: colorOrFallback(author.color) } }
    : version;
}
