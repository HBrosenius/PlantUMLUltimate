// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { atlasContext, buildFontAtlas, fontFamily, METRIC_FIELDS, withoutSpriteData } from "./font-atlas";

describe("withoutSpriteData", () => {
  it("drops grayscale sprite rows and SVG sprite markup but keeps the diagram text", () => {
    const source = [
      "@startuml",
      "sprite $a [4x2/16] {",
      "0F0F",
      "F0F0",
      "}",
      'sprite $b <svg viewBox="0 0 4 4">',
      '<circle cx="2" cy="2" r="2"/>',
      "</svg>",
      'rectangle "<$a> hello" as R',
      "@enduml",
    ].join("\n");
    const text = withoutSpriteData(source);
    expect(text).toContain('rectangle "<$a> hello" as R');
    expect(text).not.toMatch(/0F0F|F0F0|circle|viewBox/);
  });

  it("leaves sources without sprites untouched", () => {
    const source = "@startuml\nA -> B\n@enduml";
    expect(withoutSpriteData(source)).toBe(source);
  });
});

describe("fontFamily", () => {
  it("normalises quotes, case and the Java logical family names", () => {
    expect(fontFamily(` "Fira Code" `)).toBe("fira code");
    expect(fontFamily("SansSerif")).toBe("sans-serif");
    expect(fontFamily("'Monospaced'")).toBe("monospace");
  });
});

/** A measurer whose width is predictable: half the pixel size per character. */
function fakeContext() {
  const measured: string[] = [];
  const context = {
    font: "",
    measureText: vi.fn((text: string) => {
      measured.push(`${context.font}|${text}`);
      const size = Number(/(\d+)px/.exec(context.font)![1]);
      const width = (text.length * size) / 2;
      return {
        width,
        actualBoundingBoxLeft: 0,
        actualBoundingBoxRight: width,
        actualBoundingBoxAscent: size * 0.7,
        actualBoundingBoxDescent: size * 0.2,
        fontBoundingBoxAscent: 0,
        fontBoundingBoxDescent: 0,
      };
    }),
  };
  return { context, measured };
}

describe("buildFontAtlas", () => {
  let fake: ReturnType<typeof fakeContext>;
  let fonts: { addEventListener: ReturnType<typeof vi.fn>; removeEventListener: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    // A new FontFaceSet per test also resets the module's measurement cache.
    fonts = { addEventListener: vi.fn(), removeEventListener: vi.fn() };
    fake = fakeContext();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(fake.context as never);
    Object.defineProperty(document, "fonts", { value: fonts, configurable: true });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    delete (document as unknown as { fonts?: unknown }).fonts;
  });

  const SOURCE = ["@startgantt", "title Plan", "[Build] lasts 3 days", "-- Phase --", "@endgantt"].join("\n");

  it("measures every text in every font variant and lays the metrics out font by font", async () => {
    const atlas = await buildFontAtlas(SOURCE);
    expect(atlas.fonts).toHaveLength(3 * 7 * 2 * 2);
    expect(atlas.metrics).toHaveLength(atlas.fonts.length * atlas.texts.length * METRIC_FIELDS);
    expect(atlas.texts).toEqual(
      expect.arrayContaining(["A", "Build", "Plan", "Phase", "42", `January ${new Date().getFullYear()}`]),
    );
    const textIndex = atlas.texts.indexOf("Build");
    const fontIndex = atlas.fonts.findIndex((f) => f.family === "sans-serif" && f.size === 12 && !f.bold && !f.italic);
    const offset = (fontIndex * atlas.texts.length + textIndex) * METRIC_FIELDS;
    expect([...atlas.metrics.subarray(offset, offset + METRIC_FIELDS)]).toEqual([30, 0, 30, 8, 2, 10, 2]);
  });

  it("builds the font string with italic and bold prefixes", async () => {
    await buildFontAtlas("x");
    const fontsUsed = new Set(fake.measured.map((m) => m.split("|")[0]));
    expect(fontsUsed).toContain("italic bold 24px monospace");
    expect(fontsUsed).toContain("10px sans-serif");
  });

  it("adds the font families named in the source, capped at five", async () => {
    const atlas = await buildFontAtlas(
      'skinparam defaultFontName "Fira Code"\nskinparam titleFontName Georgia\nskinparam FooFontName Extra\nskinparam BarFontName Overflow',
    );
    const families = [...new Set(atlas.fonts.map((f) => f.family))];
    expect(families).toEqual(["sans-serif", "serif", "monospace", "fira code", "georgia"]);
  });

  it("includes the years that dates in the source mention", async () => {
    const atlas = await buildFontAtlas("2031-05-04");
    expect(atlas.texts).toContain("March 2031");
  });

  it("reuses measurements between builds", async () => {
    await buildFontAtlas("reuse me");
    const before = fake.context.measureText.mock.calls.length;
    await buildFontAtlas("reuse me");
    expect(fake.context.measureText.mock.calls.length).toBe(before);
  });

  it("drops cached measurements when the page's fonts finish loading", async () => {
    await buildFontAtlas("fonts load");
    const listener = fonts.addEventListener.mock.calls.at(-1)?.[1] as (() => void) | undefined;
    expect(fonts.addEventListener).toHaveBeenCalledWith("loadingdone", expect.any(Function));
    listener?.();
    const before = fake.context.measureText.mock.calls.length;
    await buildFontAtlas("fonts load");
    expect(fake.context.measureText.mock.calls.length).toBeGreaterThan(before);
  });

  it("falls back to estimated font metrics and the width when the browser reports none", async () => {
    fake.context.measureText.mockImplementation(() => ({ width: 7.4 }) as never);
    const atlas = await buildFontAtlas("x");
    const font = atlas.fonts.findIndex((f) => f.size === 10 && f.family === "sans-serif" && !f.bold && !f.italic);
    const offset = (font * atlas.texts.length + atlas.texts.indexOf("x")) * METRIC_FIELDS;
    expect([...atlas.metrics.subarray(offset, offset + METRIC_FIELDS)]).toEqual([7, 0, 7, 0, 0, 8, 2]);
  });

  it("stops with an abort error when cancelled", async () => {
    await expect(buildFontAtlas("x", () => true)).rejects.toMatchObject({ name: "AbortError" });
  });

  it("fails clearly when text measurement is unavailable", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    await expect(buildFontAtlas("x")).rejects.toThrow("Text measurement is unavailable");
  });

  it("does not measure sprite pixel rows as words", async () => {
    const atlas = await buildFontAtlas("sprite $a [2x2/16] {\nFFFF9999\n}\nrectangle R");
    expect(atlas.texts).not.toContain("FFFF9999");
    expect(atlas.texts).toContain("rectangle");
  });
});

describe("atlasContext", () => {
  const atlas = {
    texts: ["?", "a", "ab"],
    fonts: [
      { family: "sans-serif", size: 12, bold: false, italic: false },
      { family: "sans-serif", size: 12, bold: true, italic: false },
      { family: "serif", size: 12, bold: false, italic: false },
    ],
    // Per font, per text: width, left, right, ascent, descent, fontAscent, fontDescent.
    metrics: new Float32Array([
      6, 0, 6, 8, 2, 9, 3, /* ? */ 5, 0, 5, 7, 1, 9, 3, /* a */ 11, 0, 11, 7, 2, 9, 3 /* ab */, 12, 0, 12, 9, 2, 10, 3,
      10, 0, 10, 8, 1, 10, 3, 22, 0, 22, 8, 2, 10, 3, 8, 0, 8, 8, 2, 9, 3, 7, 0, 7, 7, 1, 9, 3, 15, 0, 15, 7, 2, 9, 3,
    ]),
  };

  it("returns the stored metrics for an exact text", () => {
    const context = atlasContext(atlas);
    context.font = "12px sans-serif";
    expect(context.measureText("ab")).toEqual({
      width: 11,
      actualBoundingBoxLeft: 0,
      actualBoundingBoxRight: 11,
      actualBoundingBoxAscent: 7,
      actualBoundingBoxDescent: 2,
      fontBoundingBoxAscent: 9,
      fontBoundingBoxDescent: 3,
    });
  });

  it("scales metrics from the nearest measured size", () => {
    const context = atlasContext(atlas);
    context.font = "24px sans-serif";
    expect(context.measureText("ab").width).toBe(22);
    expect(context.measureText("ab").actualBoundingBoxAscent).toBe(14);
  });

  it("selects bold, italic and other families from the font string", () => {
    const context = atlasContext(atlas);
    context.font = "bold 12px sans-serif";
    expect(context.measureText("a").width).toBe(10);
    context.font = "700 12px sans-serif";
    expect(context.measureText("a").width).toBe(10);
    context.font = '12px "Serif"';
    expect(context.measureText("a").width).toBe(7);
  });

  it("falls back to 12px of the family, then to sans-serif, when the size or family is unknown", () => {
    const context = atlasContext(atlas);
    context.font = "13px serif";
    expect(context.measureText("a").width).toBe(Math.round(7 * (13 / 12)));
    context.font = "12px unknown-family";
    expect(context.measureText("a").width).toBe(5);
    context.font = "italic 12px sans-serif";
    expect(() => context.measureText("a")).toThrow();
  });

  it("sums the characters of an unmeasured text and substitutes ? for unknown ones", () => {
    const context = atlasContext(atlas);
    context.font = "12px sans-serif";
    const metrics = context.measureText("a?z");
    expect(metrics.width).toBe(5 + 6 + 6);
    expect(metrics.actualBoundingBoxRight).toBe(metrics.width);
    expect(metrics.actualBoundingBoxAscent).toBe(8);
    expect(metrics.fontBoundingBoxDescent).toBe(3);
  });

  it("refuses absurd sizes and over-long text", () => {
    const context = atlasContext(atlas);
    context.font = "600px sans-serif";
    expect(() => context.measureText("a")).toThrow("rendering limits");
    context.font = "0px sans-serif";
    expect(() => context.measureText("a")).toThrow("rendering limits");
    context.font = "12px sans-serif";
    expect(() => context.measureText("a".repeat(10_001))).toThrow("rendering limits");
  });

  it("defaults to 10px sans-serif when the font string has no size", () => {
    const context = atlasContext(atlas);
    context.font = "inherit";
    expect(context.measureText("a").width).toBe(Math.round(5 * (10 / 12)));
  });
});
