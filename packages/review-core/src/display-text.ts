/**
 * One rule for text from a diagram or a file path that is about to be shown: terminal output, the HTML report and the
 * Markdown comment all use it. Controls and invisible characters that could spoof or hide content are made visible.
 * Ordinary right-to-left text (Hebrew, Arabic, Persian) has no such characters and stays intact; U+200C and U+200D
 * stay too, since emoji sequences and several scripts need them.
 */

/** Bidi overrides, embeddings, isolates and marks (Trojan Source), line/paragraph separators, zero-width and invisible-operator characters, BOM. */
const INVISIBLE = /[\u061C\u200B\u200E\u200F\u2028\u2029\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/;

export interface DisplayTextOptions {
  /** Keep `\n` and `\t` (the HTML report wraps multi-line text itself). Default: they are replaced like other controls. */
  keepLineBreaks?: boolean;
}

/** Replaces C0 and C1 controls with U+FFFD and invisible/bidi characters with a visible `<U+XXXX>` marker. */
export function sanitizeDisplayText(text: string, options: DisplayTextOptions = {}): string {
  let out = "";
  for (const character of text) {
    const code = character.codePointAt(0)!;
    if (options.keepLineBreaks && (code === 10 || code === 9)) out += character;
    else if (code < 32 || (code >= 127 && code <= 159)) out += "\uFFFD";
    else if (INVISIBLE.test(character)) out += `<U+${code.toString(16).toUpperCase().padStart(4, "0")}>`;
    else out += character;
  }
  return out;
}
