import { readFileSync } from "node:fs";
import { expect, test, type Page } from "./coverage";
import { fillSource, prepareEditor, readEditorSource, waitForDiagramRender } from "./editor-helpers";

/**
 * `!include <tupadr3/...>` resolves from the bundled icon sets, offline: the include expander regenerates the
 * icon file from lazy chunks, the engine draws it as a PNG sprite, and everything else stays blocked.
 */
async function newDiagram(page: Page, kindButton: string) {
  await page.getByRole("button", { name: "New diagram tab", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Choose a diagram type" });
  await dialog.getByRole("button", { name: kindButton, exact: true }).click();
  await dialog.getByRole("button", { name: "Create diagram", exact: true }).click();
  await expect(dialog).toBeHidden();
}

const pngImageCount = (page: Page) =>
  page.evaluate(
    () =>
      [...document.querySelectorAll(".diagram svg image")].filter((image) =>
        (image.getAttribute("href") ?? image.getAttribute("xlink:href"))?.startsWith("data:image/png;base64,"),
      ).length,
  );

const includesSummary = (page: Page) => page.locator(".includes-details > summary");

const componentIcons = [
  "@startuml",
  "!include <tupadr3/common>",
  "!include <tupadr3/font-awesome-5/user>",
  "!include <tupadr3/material/home>",
  'FA5_USER(u, "User")',
  'MATERIAL_HOME(h, "Home")',
  "u --> h : lives in",
  "@enduml",
].join("\n");

function watchRequests(page: Page) {
  const hosts: string[] = [];
  page.on("request", (request) => {
    if (/^https?:/.test(request.url())) hosts.push(new URL(request.url()).hostname);
  });
  return () => hosts.filter((host) => host !== "127.0.0.1" && host !== "localhost");
}

test("common and two icons render as PNG sprites in a component diagram, offline", async ({ page }) => {
  test.setTimeout(120_000);
  const outside = watchRequests(page);
  await prepareEditor(page);
  await newDiagram(page, "Component diagram");
  await fillSource(page, componentIcons);
  await expect.poll(() => pngImageCount(page), { timeout: 60_000 }).toBe(2);
  await expect(page.locator(".diagram svg")).toContainText("User");
  await expect(page.locator(".diagram svg")).toContainText("Home");
  await expect(page.locator(".render-notice.error")).toHaveCount(0);
  await includesSummary(page).click();
  const list = page.getByRole("list", { name: "Includes" });
  await expect(list).toContainText("<tupadr3/common>");
  await expect(list).toContainText("<tupadr3/font-awesome-5/user>");
  expect(outside()).toEqual([]);
});

test("a Devicons and a Devicon icon render as PNG sprites, offline", async ({ page }) => {
  test.setTimeout(120_000);
  const outside = watchRequests(page);
  await prepareEditor(page);
  await newDiagram(page, "Component diagram");
  await fillSource(
    page,
    [
      "@startuml",
      "!include <tupadr3/common>",
      "!include <tupadr3/devicons/git>",
      "!include <tupadr3/devicons2/docker>",
      'DEV_GIT(g, "Source")',
      'DEV2_DOCKER(d, "Container")',
      "g --> d : builds",
      "@enduml",
    ].join("\n"),
  );
  await expect.poll(() => pngImageCount(page), { timeout: 60_000 }).toBe(2);
  await expect(page.locator(".diagram svg")).toContainText("Source");
  await expect(page.locator(".diagram svg")).toContainText("Container");
  await expect(page.locator(".render-notice.error")).toHaveCount(0);
  await includesSummary(page).click();
  const list = page.getByRole("list", { name: "Includes" });
  await expect(list).toContainText("<tupadr3/devicons/git>");
  await expect(list).toContainText("<tupadr3/devicons2/docker>");
  expect(outside()).toEqual([]);
});

test("Kubernetes sprites render as PNG images, offline, and the cloud vendor sets stay blocked", async ({ page }) => {
  test.setTimeout(120_000);
  const outside = watchRequests(page);
  await prepareEditor(page);
  await newDiagram(page, "Component diagram");
  await fillSource(
    page,
    [
      "@startuml",
      "!include <kubernetes/k8s-sprites-unlabeled-25pct>",
      'rectangle "<$pod>\\nOrders pod" as orders',
      'rectangle "<$svc>\\nOrders service" as service',
      "service --> orders",
      "@enduml",
    ].join("\n"),
  );
  await expect.poll(() => pngImageCount(page), { timeout: 60_000 }).toBe(2);
  await expect(page.locator(".diagram svg")).toContainText("Orders pod");
  await expect(page.locator(".render-notice.error")).toHaveCount(0);
  await includesSummary(page).click();
  await expect(page.getByRole("list", { name: "Includes" })).toContainText("<kubernetes/k8s-sprites-unlabeled-25pct>");
  expect(outside()).toEqual([]);

  await fillSource(page, ["@startuml", "!include <awslib14/AWSCommon>", "component A", "@enduml"].join("\n"));
  await expect(includesSummary(page)).toContainText("1 not loaded", { timeout: 60_000 });
  await expect(page.getByRole("list", { name: "Includes" })).toContainText("isn't bundled with PlantUML Ultimate");
  expect(outside()).toEqual([]);
});

test("completion inside !include <kubernetes/ lists the bundled files", async ({ page }) => {
  await prepareEditor(page);
  await newDiagram(page, "Component diagram");
  await fillSource(page, "@startuml\n\n@enduml");
  await page.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Home");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.type("!include <kubernetes/");
  await page.keyboard.press("Control+Space");
  const tooltip = page.locator(".cm-tooltip-autocomplete");
  await expect(tooltip).toContainText("k8s-sprites-unlabeled-25pct");
  await expect(tooltip).toContainText("k8s-skinparam");
  await tooltip.locator(".cm-completionLabel", { hasText: /^k8s-skinparam$/ }).click();
  await expect.poll(() => readEditorSource(page)).toContain("!include <kubernetes/k8s-skinparam>");
});

test("an icon works as a C4 $sprite", async ({ page }) => {
  test.setTimeout(120_000);
  await prepareEditor(page);
  await newDiagram(page, "C4 diagram");
  await fillSource(
    page,
    [
      "@startuml",
      "!include <C4/C4_Container>",
      "!include <tupadr3/common>",
      "!include <tupadr3/font-awesome-5/database>",
      'ContainerDb(db, "Orders", "PostgreSQL", $sprite="database")',
      "@enduml",
    ].join("\n"),
  );
  await expect.poll(() => pngImageCount(page), { timeout: 60_000 }).toBe(1);
  await expect(page.locator(".diagram svg")).toContainText("Orders");
});

test("unknown icons and unbundled sets stay blocked, and nothing is fetched", async ({ page }) => {
  test.setTimeout(120_000);
  const outside = watchRequests(page);
  await prepareEditor(page);
  await newDiagram(page, "Component diagram");
  await fillSource(
    page,
    [
      "@startuml",
      "!include <tupadr3/font-awesome-6/user>",
      "!include <tupadr3/font-awesome-5/no_such_icon>",
      "component A",
      "@enduml",
    ].join("\n"),
  );
  await expect(page.locator(".diagram svg")).toContainText("A", { timeout: 60_000 });
  await expect(includesSummary(page)).toContainText("2 not loaded");
  await includesSummary(page).click();
  const list = page.getByRole("list", { name: "Includes" });
  await expect(list).toContainText("isn't bundled with PlantUML Ultimate");
  await expect(list).toContainText("Blocked");
  expect(await pngImageCount(page)).toBe(0);
  expect(outside()).toEqual([]);
});

test("completion inside !include <tupadr3/ offers the sets, then icon names with their licence", async ({ page }) => {
  await prepareEditor(page);
  await newDiagram(page, "Component diagram");
  await fillSource(page, "@startuml\n\n@enduml");
  await page.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Home");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.type("!include <tupadr3/");
  // Opened explicitly: completion while typing can miss a fast typist in Firefox.
  await page.keyboard.press("Control+Space");
  const tooltip = page.locator(".cm-tooltip-autocomplete");
  await expect(tooltip).toContainText("common");
  await expect(tooltip).toContainText("font-awesome-5");
  await expect(tooltip).toContainText("material");
  await expect(tooltip).toContainText("devicons2");
  await page.keyboard.type("font-awesome-5/");
  await page.keyboard.press("Control+Space");
  // The set's names load asynchronously; typing on before they arrive can leave Firefox with no list.
  await expect(tooltip).toContainText("Font Awesome 5 Free, CC BY 4.0", { timeout: 15_000 });
  await page.keyboard.type("use");
  await expect(tooltip.locator(".cm-completionLabel", { hasText: /^user$/ })).toBeVisible({ timeout: 15_000 });
  await expect(tooltip).toContainText("Font Awesome 5 Free, CC BY 4.0");
  await tooltip.locator(".cm-completionLabel", { hasText: /^user$/ }).click();
  await expect.poll(() => readEditorSource(page)).toContain("!include <tupadr3/font-awesome-5/user>");
});

test("SVG export of an icon diagram carries the sprites as data:image/png only", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await prepareEditor(page);
  await newDiagram(page, "Component diagram");
  await fillSource(page, componentIcons);
  await expect.poll(() => pngImageCount(page), { timeout: 60_000 }).toBe(2);
  await waitForDiagramRender(page);
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Export", exact: true }).click();
  const menu = page.getByRole("menu", { name: "Export" });
  const download = page.waitForEvent("download");
  await menu.getByRole("menuitem", { name: "Quick download SVG" }).click();
  const file = testInfo.outputPath("icons.svg");
  await (await download).saveAs(file);
  const svg = readFileSync(file, "utf8");
  const images = [...svg.matchAll(/<image\b[^>]*>/g)].map(
    (match) => /\s(?:xlink:)?href="([^"]*)"/.exec(match[0])?.[1] ?? "",
  );
  expect(images).toHaveLength(2);
  for (const href of images) expect(href).toMatch(/^data:image\/png;base64,/);
  expect(svg).not.toMatch(/(?:href|src)="(?:https?:|\/\/|file:|blob:)/i);
});

test("Help describes the icon libraries and Help search finds them", async ({ page }) => {
  await prepareEditor(page);
  await page.getByRole("button", { name: "Help", exact: true }).click();
  const help = page.getByRole("dialog", { name: "PlantUML Ultimate Help" });
  await help.getByRole("searchbox", { name: "Search Help" }).fill("font-awesome-5");
  await expect(help.getByRole("heading", { name: "Icon libraries" })).toBeVisible();
  await expect(help.getByText(/FA5_USER\(alias/).first()).toBeVisible();
});
