// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { buildReportHtml, type ReportFileInput } from "../../../../packages/cli/src/report/build";
import { sanitizeSvg } from "../render/sanitize-svg";

/**
 * `plantuml-ultimate report` (B6 R3) puts every picture through the app's own `sanitizeSvg`: in the render harness
 * (this same module, bundled) and again in the report builder. The builder is Node code and the sanitiser needs a
 * DOM, so this test, with the app's other DOM tests, joins the two: the real sanitiser inside the real builder.
 */
const MALICIOUS =
  '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 20 20" onload="alert(1)">' +
  "<script>alert(2)</script>" +
  '<rect width="5" height="5" onclick="alert(3)"/>' +
  '<a xlink:href="https://evil.example/click"><text x="1" y="9">link text</text></a>' +
  '<image href="https://evil.example/pixel.png" width="1" height="1"/>' +
  '<use xlink:href="https://evil.example/s.svg#a"/>' +
  '<foreignObject width="10" height="10"><iframe src="https://evil.example/f"></iframe></foreignObject>' +
  "</svg>";

const file = (svg: string): ReportFileInput => ({
  path: "docs/a.puml",
  status: "modified",
  kind: "sequence",
  review: { status: "reviewed", groups: [] },
  findings: [],
  before: { state: "svg", svg },
  after: { state: "svg", svg },
});

describe("the report page and the app's sanitiser", () => {
  it("leaves no script, handler, outside reference or foreign content in a hostile picture", async () => {
    const html = await buildReportHtml(
      { base: "main", head: "feature", files: [file(MALICIOUS)], otherFindings: [] },
      { sanitize: sanitizeSvg },
    );
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/onload|onclick/i);
    expect(html).not.toContain("evil.example");
    expect(html).not.toMatch(/foreignobject|<iframe/i);
    // The harmless part of the picture is still there, and it was embedded (not replaced by a placeholder).
    expect(html).toContain("link text");
    expect(html).toContain("<rect");
    expect(html).not.toContain("The picture was left out");
  });

  it("is idempotent on what the harness already sanitised, so the second pass changes nothing", () => {
    const clean =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><linearGradient id="g"/></defs><rect fill="url(#g)" width="5" height="5"/><text x="1" y="9">hi &amp; bye</text></svg>';
    const once = sanitizeSvg(clean);
    expect(sanitizeSvg(once)).toBe(once);
  });
});
