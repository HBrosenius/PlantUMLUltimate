// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { recolorSanitizedSvgForStage } from "./stage-recolor";

const tokens = { surface: "#191c23", ink: "#e7eaf0" };

describe("stage recolour entry point", () => {
  it("returns sanitised markup from the preview entry point", () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="#ffffff" onclick="alert(1)" width="4" height="4"/><script>alert(1)</script></svg>';
    const out = recolorSanitizedSvgForStage(svg, tokens);
    expect(out).toContain('fill="#191c23"');
    expect(out).not.toMatch(/onclick|<script/i);
  });
});
