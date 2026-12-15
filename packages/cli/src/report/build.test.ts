import { describe, expect, it } from "vitest";
import { buildReportHtml, escapeHtml, REPORT_CSP, type ReportFileInput, type ReportInput } from "./build";

const SVG_A =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><defs><linearGradient id="g"/></defs><rect id="r" fill="url(#g)" width="20" height="20"/><text x="1" y="10">Alice</text></svg>';
const SVG_B = SVG_A.replace("Alice", "Bob");

const MALICIOUS =
  '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 20 20" onload="alert(1)">' +
  "<script>alert(2)</script>" +
  '<rect width="5" height="5" onclick="alert(3)"/>' +
  '<a xlink:href="https://evil.example/click"><text x="1" y="9">link</text></a>' +
  '<image href="https://evil.example/pixel.png" width="1" height="1"/>' +
  '<use xlink:href="https://evil.example/s.svg#a"/>' +
  '<foreignObject width="10" height="10"><iframe src="https://evil.example/f"></iframe></foreignObject>' +
  "</svg>";

function file(overrides: Partial<ReportFileInput> = {}): ReportFileInput {
  return {
    path: "docs/login.puml",
    status: "modified",
    kind: "sequence",
    review: {
      status: "reviewed",
      groups: [{ title: "Add message", detail: "d", changeKind: "added", confidence: "confirmed" }],
    },
    findings: [],
    before: { state: "svg", svg: SVG_A },
    after: { state: "svg", svg: SVG_B },
    ...overrides,
  };
}

function input(files: ReportFileInput[], more: Partial<ReportInput> = {}): ReportInput {
  return { base: "main", head: "feature", files, otherFindings: [], ...more };
}

// The app's sanitiser needs a DOM and is tested with the app (apps/web/src/headless/report-sanitizer.test.ts); here
// the sanitiser is a stand-in, so these tests also show that the page does not rely on it alone.
const build = (data: ReportInput) => buildReportHtml(data, { sanitize: (svg) => svg });

describe("report page", () => {
  it("shows bidi overrides and C1 controls in paths and labels as visible markers", async () => {
    const html = await build(
      input([
        file({
          path: "docs/\u202Egnp.puml",
          review: {
            status: "reviewed",
            groups: [{ title: "Add \u009Bmessage", detail: "ok שלום", changeKind: "added", confidence: "confirmed" }],
          },
        }),
      ]),
    );
    expect(html).not.toMatch(/[\u202E\u009B]/);
    expect(html).toContain("docs/&lt;U+202E&gt;gnp.puml");
    expect(html).toContain("Add \uFFFDmessage");
    expect(html).toContain("ok שלום");
  });

  it("is a self-contained page with the strict policy and no script", async () => {
    const html = await build(input([file()]));
    expect(html).toContain(`<meta http-equiv="Content-Security-Policy" content="${escapeHtml(REPORT_CSP)}">`);
    expect(REPORT_CSP).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'",
    );
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/\son\w+=/i);
    expect(html).not.toMatch(/<link\b|<iframe\b|@import|url\(\s*['"]?https?:/i);
    // The only URL in the file is the SVG namespace.
    const urls = html.match(/https?:\/\/[^\s"'<>)]+/g) ?? [];
    expect(new Set(urls)).toEqual(new Set(["http://www.w3.org/2000/svg"]));
  });

  it("shows both pictures with unique ids, and placeholders for missing sides", async () => {
    const html = await build(
      input([
        file(),
        file({
          path: "docs/new.puml",
          status: "added",
          before: { state: "absent" },
          review: { status: "not-applicable", reason: "added" },
        }),
        file({
          path: "docs/old.puml",
          status: "deleted",
          after: { state: "absent" },
          review: { status: "not-applicable", reason: "deleted" },
        }),
      ]),
    );
    expect(html).toContain("No before version");
    expect(html).toContain("No after version");
    expect(html.match(/<svg\b/g)).toHaveLength(4);
    const ids = [...html.matchAll(/\bid="(r\d+[ab]-[^"]+)"/g)].map((match) => match[1]!);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
    expect(html).toContain('fill="url(#r1b-g)"');
    expect(html).toContain('fill="url(#r1a-g)"');
  });

  it("shows a clear placeholder with the reason when a picture is not available", async () => {
    const html = await build(
      input([file({ after: { state: "placeholder", reason: "Rendering timed out after 30 seconds" } })]),
    );
    expect(html).toContain(
      '<div class="placeholder" role="note"><strong>Not rendered</strong>Rendering timed out after 30 seconds</div>',
    );
  });

  it("escapes every piece of text it prints", async () => {
    const evil = '<img src=x onerror="alert(1)">&"\'';
    const html = await build(
      input(
        [
          file({
            path: `docs/${evil}.puml`,
            oldPath: `docs/old${evil}.puml`,
            status: "renamed",
            review: {
              status: "reviewed",
              groups: [{ title: evil, detail: evil, changeKind: "added", confidence: "confirmed" }],
            },
            findings: [{ file: "x", severity: "error", code: evil, message: evil, line: 3 }],
            before: { state: "placeholder", reason: evil },
            after: { state: "absent" },
            notes: [evil],
          }),
        ],
        { base: evil, head: evil, otherFindings: [{ file: "m", severity: "warning", code: "c", message: evil }] },
      ),
    );
    expect(html).not.toContain("<img");
    expect(html).not.toContain('onerror="');
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&amp;&quot;&#39;");
  });

  it("calls the sanitiser for every picture, and embeds what it returns", async () => {
    const seen: string[] = [];
    const html = await buildReportHtml(input([file()]), {
      sanitize: (svg) => {
        seen.push(svg);
        return svg.replace("Alice", "Sanitised");
      },
    });
    expect(seen).toEqual([SVG_A, SVG_B]);
    expect(html).toContain("Sanitised");
    expect(html).not.toContain("Alice");
  });

  it("refuses a picture with a script, a handler or an outside reference, even if the sanitiser let it through", async () => {
    const html = await build(input([file({ before: { state: "svg", svg: MALICIOUS } })]));
    expect(html).not.toContain("evil.example");
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/onload|onclick/i);
    expect(html).toContain("The picture was left out");
  });

  it("leaves out a picture over the size limit", async () => {
    const html = await buildReportHtml(input([file()]), { sanitize: (svg) => svg, maxSvgChars: 50 });
    expect(html).toContain("larger than");
    expect(html).not.toContain("<svg");
  });

  it("gives the same bytes for the same input", async () => {
    const data = input([file(), file({ path: "docs/b.puml" })], { rendererNote: "no browser" });
    expect(await build(data)).toBe(await build(data));
    expect(await build(data)).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
  });

  it("says when nothing changed, and when the renderer is missing", async () => {
    const empty = await build(input([]));
    expect(empty).toContain("No PlantUML diagram changed");
    const missing = await build(
      input([file({ before: { state: "placeholder", reason: "no browser" } })], { rendererNote: "no browser" }),
    );
    expect(missing).toContain("Renderer unavailable");
  });

  it("lists findings with their severity and the other findings of the project", async () => {
    const html = await build(
      input(
        [
          file({
            findings: [
              { file: "docs/login.puml", severity: "error", code: "bad", message: "Broken", line: 4, column: 2 },
            ],
          }),
        ],
        {
          otherFindings: [
            { file: "project.pumlproject", severity: "warning", code: "gone", message: "Missing document" },
          ],
        },
      ),
    );
    expect(html).toContain("line 4:2: Broken");
    expect(html).toContain("Other findings");
    expect(html).toContain("Missing document");
    expect(html).toContain("<b>1</b> error");
  });
});
