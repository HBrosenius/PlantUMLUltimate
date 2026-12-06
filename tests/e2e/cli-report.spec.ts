import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "./coverage";
import { prepareEditor, setSource } from "./editor-helpers";
import { createFixtureRepo, type FixtureRepo } from "../../packages/cli/src/fixture-repo";
import { createRenderer, type Renderer } from "../../packages/cli/src/render/browser";
import { runReport } from "../../packages/cli/src/report/run";

/**
 * B6 R3: `plantuml-ultimate report` against the CLI's fixture repository, with the real headless Chromium. This
 * lives with the browser tests because they are what CI runs with browsers installed (the plain unit job has none).
 * Chromium only: the report is always drawn by Playwright's Chromium, whatever project runs this file.
 */
const root = fileURLToPath(new URL("../..", import.meta.url));
const cliBin = join(root, "packages", "cli", "bin", "plantuml-ultimate.mjs");

test.describe.configure({ mode: "serial" });
test.skip(
  ({ browserName }) => browserName !== "chromium",
  "The report is rendered by Chromium; one browser is enough.",
);

let repo: FixtureRepo;
let scratch: string;

test.beforeAll(() => {
  test.setTimeout(240_000);
  // Build the CLI and its render harness once, unless a build is already there.
  if (
    !existsSync(join(root, "packages", "cli", "dist", "cli.mjs")) ||
    !existsSync(join(root, "packages", "cli", "dist", "render", "headless.html"))
  ) {
    const built = spawnSync(process.execPath, [join(root, "packages", "cli", "scripts", "build.mjs")], {
      cwd: root,
      encoding: "utf8",
    });
    expect(built.status, built.stderr).toBe(0);
  }
  repo = createFixtureRepo();
  scratch = mkdtempSync(join(tmpdir(), "pu-report-"));
});
test.afterAll(() => {
  repo?.dispose();
  if (scratch) rmSync(scratch, { recursive: true, force: true });
});

function report(out: string) {
  return spawnSync(process.execPath, [cliBin, "report", "--base", "base", "--out", out], {
    cwd: repo.root,
    encoding: "utf8",
    timeout: 120_000,
  });
}

test("renders every changed diagram of the fixture repository into one offline page, the same bytes every time", async () => {
  test.setTimeout(240_000);
  const first = report("report.html");
  expect(first.status, first.stderr).toBe(0);
  const html = readFileSync(join(repo.root, "report.html"), "utf8");

  // One section per changed diagram; each has a picture, except the one with a deliberate syntax error.
  const sections = html.split('<section class="file" id="file-').slice(1);
  expect(sections).toHaveLength(14);
  const withoutPicture = sections
    .filter((section) => !section.includes("<svg"))
    .map((section) => /<code>([^<]+)<\/code>/.exec(section)![1]);
  expect(withoutPicture).toEqual(["docs/bad-class.puml"]);
  const broken = sections.find((section) => section.includes("docs/bad-class.puml"))!;
  expect(broken).toContain("Not rendered");
  expect(broken).toContain("No before version");
  // Added files show only the after side, deleted files only the before side.
  const removed = sections.find((section) => section.includes("<code>docs/removed.puml</code>"))!;
  expect(removed).toContain("No after version");
  expect(removed.match(/<svg\b/g)).toHaveLength(1);
  const sequence = sections.find((section) => section.includes("<code>docs/sequence.puml</code>"))!;
  expect(sequence.match(/<svg\b/g)).toHaveLength(2);
  expect(sequence).toContain("Add message");

  // Self-contained: strict policy, no script, no handler, no link or load of any kind.
  expect(html).toContain("default-src &#39;none&#39;; style-src &#39;unsafe-inline&#39;; img-src data:");
  expect(html).not.toMatch(/<script|<link\b|<iframe|<img\b|\son[a-z]+=/i);
  expect(new Set(html.match(/https?:\/\/[^\s"'<>)]+/g) ?? [])).toEqual(
    new Set(["http://www.w3.org/2000/svg", "http://www.w3.org/1999/xlink"]),
  );
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]!);
  // The engine itself repeats some ids inside one picture; what matters is that no id can collide between pictures.
  expect(ids.filter((id) => !/^(?:file-\d+(?:-title)?|other-title|r\d+[ab]-.+)$/.test(id))).toEqual([]);

  // Deterministic: a second run writes the same bytes.
  const second = report("again.html");
  expect(second.status, second.stderr).toBe(0);
  expect(readFileSync(join(repo.root, "again.html"), "utf8")).toBe(html);

  test
    .info()
    .annotations.push({ type: "report size", description: `${html.length} bytes for ${sections.length} diagrams` });
});

test("refuses to write the report outside the repository", async () => {
  const outside = join(scratch, "report.html");
  const refused = spawnSync(process.execPath, [cliBin, "report", "--base", "base", "--out", outside], {
    cwd: repo.root,
    encoding: "utf8",
  });
  expect(refused.status).toBe(2);
  expect(refused.stderr).toContain("outside the repository");
  expect(existsSync(outside)).toBe(false);
});

test("makes no network request while rendering, and never fetches an include", async () => {
  test.setTimeout(180_000);
  // A diagram that asks for a remote include is in the fixture; render it and everything else with a tracked page.
  const renderer: Renderer = await createRenderer();
  try {
    await runReport({ root: repo.root, base: "base", ignore: true, renderer });
    const direct = await renderer.render({
      source:
        "@startuml\n!include https://example.com/shared.puml\n!includeurl https://example.com/other.puml\nAlice -> Bob: hi\n@enduml\n",
      kind: "sequence",
    });
    expect(direct.ok).toBe(true);
    expect(direct.notes.join("\n")).toContain("never does");
    // Nothing left the harness: every request was answered from local files, and none was blocked.
    expect(renderer.blockedRequests()).toEqual([]);
    const requests = renderer.allRequests();
    expect(requests.length).toBeGreaterThan(3);
    for (const url of requests) expect(url.startsWith("https://plantuml-report.invalid/")).toBe(true);
  } finally {
    await renderer.close();
  }
});

test("passes every picture through the app's sanitiser", async () => {
  const renderer = await createRenderer();
  try {
    const dirty = await renderer.sanitize(
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" onload="alert(1)"><rect width="5" height="5" onclick="x()"/><script>alert(2)</script><image href="https://evil.example/p.png"/><foreignObject><div/></foreignObject></svg>',
    );
    expect(dirty).not.toMatch(/script|onload|onclick|evil\.example|foreignObject/i);
    expect(dirty).toContain("<rect");
  } finally {
    await renderer.close();
  }
});

/** The app adds interaction to what the engine draws: hit-test shapes, handles, `data-*` and ARIA attributes. */
test("draws the same pictures as the app's own preview", async ({ page }) => {
  test.setTimeout(240_000);
  await prepareEditor(page);
  const renderer = await createRenderer();
  const cases = [
    [
      "sequence",
      "Sequence diagram",
      "@startuml\nAlice -> Gateway: login(user, pass)\nGateway -> Backend: login(user, pass)\nBackend --> Alice: token\n@enduml\n",
    ],
    [
      "gantt",
      "Gantt diagram",
      "@startgantt\nProject starts 2026-03-02\n[Design] lasts 5 days\n[Build] lasts 5 days\n@endgantt\n",
    ],
    ["class", "Class diagram", "@startuml\nclass User {\n  +name: String\n}\nclass Order\nUser --> Order\n@enduml\n"],
    ["state", "State diagram", "@startuml\n[*] --> Idle\nIdle --> Running : start\nstate Running\n@enduml\n"],
  ] as const;
  try {
    for (const [kind, button, text] of cases) {
      await page.getByRole("button", { name: "New diagram tab", exact: true }).dispatchEvent("click");
      const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
      await chooser.getByRole("button", { name: button, exact: true }).click();
      await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
      await expect(page.locator(".cm-content")).toBeVisible();
      await setSource(page, text);
      await expect(page.locator(".diagram svg").first()).toContainText(/\S/);
      const appSvg = await page
        .locator(".diagram svg")
        .first()
        .evaluate((element) => element.outerHTML);
      const cli = await renderer.render({ source: text, kind });
      if (!cli.ok) throw new Error(`${kind}: ${cli.error}`);
      writeFileSync(join(scratch, `${kind}.svg`), cli.svg);

      const comparison = await page.evaluate(
        ([app, mine]) => {
          // Compare what is drawn: tag, presentation attributes and text. Ids, classes and the `data-*`,
          // `aria-*`, `role` and `tabindex` attributes the app adds for editing are left out of the key.
          const interactive = (name: string) => /^(?:data-|aria-|role$|tabindex$|class$|id$)/.test(name);
          // An overlay is an invisible hit shape (a rect, circle or path with no fill or stroke) or a shape the app
          // marks as a hit area, handle or selection.
          const overlay = (element: Element) =>
            /hit|handle|selected|semantic/.test(element.getAttribute("class") ?? "") ||
            (["rect", "circle", "ellipse", "path"].includes(element.localName) &&
              !element.hasAttribute("fill") &&
              !element.hasAttribute("stroke"));
          const entries = (svg: string) => {
            const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
            return [...doc.documentElement.querySelectorAll("*")]
              .map((element) => ({
                key: `${element.localName} ${[...element.attributes]
                  .filter((a) => !interactive(a.name))
                  .map((a) => `${a.name}=${a.value}`)
                  .sort()
                  .join(" ")} |${[...element.childNodes]
                  .filter((node) => node.nodeType === 3)
                  .map((node) => node.textContent)
                  .join("")}`,
                overlay: overlay(element),
                // A bare group draws nothing; the app wraps some pictures' parts in extra ones.
              }))
              .filter((entry) => entry.key !== "g  |");
          };
          const drawn = new Map<string, number>();
          for (const entry of entries(app)) if (!entry.overlay) drawn.set(entry.key, (drawn.get(entry.key) ?? 0) + 1);
          const missing: string[] = [];
          const mineEntries = entries(mine);
          for (const entry of mineEntries) {
            const left = drawn.get(entry.key) ?? 0;
            if (left === 0) missing.push(entry.key);
            else drawn.set(entry.key, left - 1);
          }
          const extra = [...drawn].reduce((total, [, count]) => total + count, 0);
          return {
            missing,
            extra,
            extraKeys: [...drawn].filter(([, c]) => c > 0).map(([k]) => k),
            mine: mineEntries.length,
          };
        },
        [appSvg, cli.svg],
      );
      // Every element the CLI drew is drawn identically in the app, and the app draws nothing else but its overlays.
      expect(comparison.mine, kind).toBeGreaterThan(5);
      expect(comparison.missing, `${kind}: drawn by the CLI but not by the app`).toEqual([]);
      expect(comparison.extraKeys, `${kind}: drawn by the app but not by the CLI`).toEqual([]);
    }
  } finally {
    await renderer.close();
  }
});
