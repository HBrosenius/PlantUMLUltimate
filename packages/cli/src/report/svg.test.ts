import { describe, expect, it } from "vitest";
import { embedSvg, svgProblem } from "./svg";

const wrap = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${inner}</svg>`;

describe("svgProblem", () => {
  it("accepts a plain drawing with internal references and inline images", () => {
    const svg = wrap(
      '<defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient></defs>' +
        '<rect fill="url(#g)" width="5" height="5"/><use href="#g"/>' +
        '<image href="data:image/png;base64,AAAA+/=="/><a xlink:href="#x"><text>hi</text></a>',
    );
    expect(svgProblem(svg)).toBeUndefined();
  });

  it.each([
    ["a script", wrap("<script>alert(1)</script>"), "<script>"],
    ["foreignObject", wrap("<foreignObject><div/></foreignObject>"), "<foreignobject>"],
    ["an event handler", wrap('<rect onclick="x()"/>'), "event handler"],
    ["onload on the root", '<svg onload="x()" xmlns="http://www.w3.org/2000/svg"></svg>', "event handler"],
    ["animation of an attribute", wrap('<set attributeName="href" to="javascript:x"/>'), "<set>"],
    ["an external image", wrap('<image href="https://evil.example/p.png"/>'), "leaves the picture"],
    ["an svg image (can carry scripts)", wrap('<image href="data:image/svg+xml;base64,AAAA"/>'), "leaves the picture"],
    ["an external use", wrap('<use xlink:href="https://evil.example/s.svg#a"/>'), "leaves the picture"],
    ["a javascript link", wrap('<a href="javascript:alert(1)"><text>x</text></a>'), "leaves the picture"],
    ["an external url()", wrap('<rect fill="url(https://evil.example/f)"/>'), "url()"],
    ["a url() spelled with CSS escapes", wrap('<rect style="fill:u\\72l(https://evil.example/f)"/>'), "url()"],
    ["a url() spelled with a hex CSS escape", wrap('<rect style="fill:\\75rl(https://evil.example/f)"/>'), "url()"],
    [
      "a url() spelled with a padded CSS escape",
      wrap('<rect style="fill:\\000075 rl(https://evil.example/f)"/>'),
      "url()",
    ],
    [
      "a url() spelled with a decimal reference",
      wrap('<rect style="fill:u&#114;l(https://evil.example/f)"/>'),
      "url()",
    ],
    ["a url() spelled with a hex reference", wrap('<rect style="fill:&#x75;rl(https://evil.example/f)"/>'), "url()"],
    [
      "a url() with an escaped backslash from a reference",
      wrap('<rect style="fill:u&#92;72 l(https://evil.example/f)"/>'),
      "url()",
    ],
    ["a url() with a quoted external target", wrap("<rect style=\"fill:url( 'http://evil.example/f')\"/>"), "url()"],
    ["not an svg", "<div>hi</div>", "not an SVG"],
    ["nothing", "", "empty"],
  ])("rejects %s", (_name, svg, reason) => {
    expect(svgProblem(svg)).toContain(reason);
  });

  it("is not fooled by case or odd spacing", () => {
    expect(svgProblem(wrap("<SCRIPT >x</SCRIPT>"))).toContain("script");
    expect(svgProblem(wrap('<rect  ONCLICK = "x()" />'))).toContain("event handler");
    expect(svgProblem(wrap("<rect onclick=x()/>"))).toContain("event handler");
  });

  it("accepts escaped or encoded local references and ordinary escapes", () => {
    expect(svgProblem(wrap('<rect style="fill:u\\72l(#g)" data-x="a&#38;b \\41 "/>'))).toBeUndefined();
  });

  it("takes linear time on escape and reference floods", () => {
    for (const unit of ["\\", "&#", "&#x", "\\0000"]) {
      const started = performance.now();
      svgProblem(wrap(`<g a="${unit.repeat(100_000)}"/>`));
      expect(performance.now() - started).toBeLessThan(2000);
    }
  });

  it("takes linear time on pathological input", () => {
    const hostile = wrap(`<g a="${"url(".repeat(50_000)}"/>` + "<".repeat(50_000));
    const started = performance.now();
    svgProblem(hostile);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe("embedSvg", () => {
  it("prefixes ids and every reference to them", () => {
    const svg = wrap(
      '<defs><clipPath id="c"><rect/></clipPath><filter id="f"/></defs><g id="a" clip-path="url(#c)" style="filter:url(#f)">' +
        '<use xlink:href="#a"/><text aria-labelledby="a c">t</text></g>',
    );
    const embedded = embedSvg(svg, "p1-");
    expect(embedded).toContain('id="p1-c"');
    expect(embedded).toContain('id="p1-a"');
    expect(embedded).toContain('clip-path="url(#p1-c)"');
    expect(embedded).toContain('style="filter:url(#p1-f)"');
    expect(embedded).toContain('xlink:href="#p1-a"');
    expect(embedded).toContain('aria-labelledby="p1-a p1-c"');
    expect(svgProblem(embedded)).toBeUndefined();
  });

  it("removes links to other documents but keeps the text", () => {
    const svg = wrap('<a xlink:href="https://example.com/x" target="_blank" id="l"><text>go</text></a>');
    const embedded = embedSvg(svg, "p-");
    expect(embedded).not.toContain("example.com");
    expect(embedded).not.toContain("target");
    expect(embedded).toContain("<text>go</text>");
    expect(embedded).toContain('id="p-l"');
    expect(svgProblem(embedded)).toBeUndefined();
  });

  it("leaves a picture without ids or links untouched", () => {
    const svg = wrap('<rect width="5" height="5" fill="#fff"/>');
    expect(embedSvg(svg, "p-")).toBe(svg);
  });
});
