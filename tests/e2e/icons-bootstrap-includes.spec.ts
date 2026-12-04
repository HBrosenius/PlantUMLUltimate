import { expect, test, type Page } from "./coverage";
import { fillSource, prepareEditor, readEditorSource } from "./editor-helpers";

/**
 * `!include <bootstrap/bootstrap>` resolves from the bundled, packed Bootstrap Icons, offline: the include
 * expander regenerates the sprite blocks of the icons the diagram names from lazy chunks, the engine draws them as
 * vector paths, and everything else stays blocked.
 */
async function newDiagram(page: Page, kindButton: string) {
  await page.getByRole("button", { name: "New diagram tab", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Choose a diagram type" });
  await dialog.getByRole("button", { name: kindButton, exact: true }).click();
  await dialog.getByRole("button", { name: "Create diagram", exact: true }).click();
  await expect(dialog).toBeHidden();
}

const includesSummary = (page: Page) => page.locator(".includes-details > summary");
const iconPaths = (page: Page) => page.locator(".diagram svg g.entity path");

function watchRequests(page: Page) {
  const hosts: string[] = [];
  page.on("request", (request) => {
    if (/^https?:/.test(request.url())) hosts.push(new URL(request.url()).hostname);
  });
  return () => hosts.filter((host) => host !== "127.0.0.1" && host !== "localhost");
}

test("Bootstrap icons render as vector sprites in a component diagram, offline", async ({ page }) => {
  test.setTimeout(120_000);
  const outside = watchRequests(page);
  await prepareEditor(page);
  await newDiagram(page, "Component diagram");
  await fillSource(
    page,
    [
      "@startuml",
      "!include <bootstrap/bootstrap>",
      'rectangle "<$bi-person-fill,scale=3>\\nUser" as u',
      'rectangle "<$bi-house,scale=3>\\nHome" as h',
      "u --> h : lives in",
      "@enduml",
    ].join("\n"),
  );
  await expect(page.locator(".diagram svg")).toContainText("User", { timeout: 60_000 });
  await expect(page.locator(".diagram svg")).toContainText("Home");
  await expect(iconPaths(page)).toHaveCount(2);
  await expect(page.locator(".render-notice.error")).toHaveCount(0);
  await includesSummary(page).click();
  await expect(page.getByRole("list", { name: "Includes" })).toContainText("<bootstrap/bootstrap>");
  expect(outside()).toEqual([]);

  // The versioned path from the stdlib works the same.
  await fillSource(
    page,
    ["@startuml", "!include <bootstrap1.13.1/bootstrap>", 'rectangle "<$bi-alarm>\\nAlarm" as a', "@enduml"].join("\n"),
  );
  await expect(page.locator(".diagram svg")).toContainText("Alarm", { timeout: 60_000 });
  await expect(iconPaths(page)).toHaveCount(2);
  expect(outside()).toEqual([]);
});

test("an icon with too long outline data is drawn as a hollow square and the include list says so", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await prepareEditor(page);
  await newDiagram(page, "Component diagram");
  await fillSource(
    page,
    ["@startuml", "!include <bootstrap/bootstrap>", 'rectangle "<$bi-gear>\\nSettings" as s', "@enduml"].join("\n"),
  );
  await expect(page.locator(".diagram svg")).toContainText("Settings", { timeout: 60_000 });
  await expect(page.locator(".render-notice.error")).toHaveCount(0);
  await expect(iconPaths(page)).toHaveCount(2);
  await includesSummary(page).click();
  await expect(page.getByRole("list", { name: "Includes" })).toContainText(
    "bi-gear is too detailed for the in-browser renderer",
  );
});

test("completion inside !include <bootstrap/ and <$bi- offers the file and the icon names", async ({ page }) => {
  await prepareEditor(page);
  await newDiagram(page, "Component diagram");
  await fillSource(page, "@startuml\n\n@enduml");
  await page.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+Home");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.type("!include <bootstrap/");
  await page.keyboard.press("Control+Space");
  const tooltip = page.locator(".cm-tooltip-autocomplete");
  await expect(tooltip).toContainText("bootstrap");
  await expect(tooltip).toContainText("Bootstrap Icons, MIT");
  await tooltip.locator(".cm-completionLabel", { hasText: /^bootstrap$/ }).click();
  await expect.poll(() => readEditorSource(page)).toContain("!include <bootstrap/bootstrap>");

  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type('rectangle "<$bi-hous');
  await page.keyboard.press("Control+Space");
  // The names load asynchronously; typing on before they arrive can leave Firefox with no list.
  await expect(tooltip).toContainText("house-fill", { timeout: 15_000 });
  await expect(tooltip).toContainText("Bootstrap Icons, MIT");
});

test("a misspelt Bootstrap include is suggested, and the other vendor sets stay blocked", async ({ page }) => {
  test.setTimeout(120_000);
  const outside = watchRequests(page);
  await prepareEditor(page);
  await newDiagram(page, "Component diagram");
  await fillSource(
    page,
    [
      "@startuml",
      "!include <boostrap/bootstrap>",
      "!include <azure/AzureCommon>",
      "!include <office/Concepts/user>",
      "component A",
      "@enduml",
    ].join("\n"),
  );
  await expect(page.locator(".diagram svg")).toContainText("A", { timeout: 60_000 });
  await expect(includesSummary(page)).toContainText("3 not loaded");
  await includesSummary(page).click();
  const list = page.getByRole("list", { name: "Includes" });
  await expect(list).toContainText("Did you mean <bootstrap/bootstrap>?");
  await expect(list).toContainText("Blocked");
  expect(outside()).toEqual([]);
});
