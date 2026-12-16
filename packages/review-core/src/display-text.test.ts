import { describe, expect, it } from "vitest";
import { escapeMarkdown } from "./review-markdown";
import { sanitizeDisplayText } from "./display-text";

describe("sanitizeDisplayText", () => {
  it("makes bidi overrides, isolates and marks visible", () => {
    expect(sanitizeDisplayText("docs/gnp.\u202Epuml")).toBe("docs/gnp.<U+202E>puml");
    expect(sanitizeDisplayText("a\u2066b\u2069c\u200Ed\u200Fe\u061Cf")).toBe(
      "a<U+2066>b<U+2069>c<U+200E>d<U+200F>e<U+061C>f",
    );
  });

  it("replaces C0 and C1 controls, including the 8-bit CSI", () => {
    expect(sanitizeDisplayText("x\u009B31my\u001B[0m\u007F\u0080\u009F")).toBe(
      "x\uFFFD31my\uFFFD[0m\uFFFD\uFFFD\uFFFD",
    );
    expect(sanitizeDisplayText("a\nb\tc")).toBe("a\uFFFDb\uFFFDc");
    expect(sanitizeDisplayText("a\nb\tc", { keepLineBreaks: true })).toBe("a\nb\tc");
  });

  it("makes separators and zero-width characters visible", () => {
    expect(sanitizeDisplayText("a\u2028b\u2029c\u200Bd\u2060e\uFEFF")).toBe(
      "a<U+2028>b<U+2029>c<U+200B>d<U+2060>e<U+FEFF>",
    );
  });

  it("leaves ordinary Hebrew, Arabic, Persian and emoji text intact", () => {
    for (const text of ["שלום עולם", "مرحبا بالعالم", "می‌خواهم", "👨‍👩‍👧 family", "日本語 ✓ é"]) {
      expect(sanitizeDisplayText(text)).toBe(text);
    }
  });

  it("is applied before Markdown escaping", () => {
    expect(escapeMarkdown("a\u202Eb\u009B")).toBe("a&lt;U\\+202E&gt;b\uFFFD");
  });
});
