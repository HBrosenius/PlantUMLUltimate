import { auditScreenshot } from "./audit-screenshot";
import { expect, test } from "./coverage";
import { fillSource, prepareEditor, readEditorSource, waitForInitialFit } from "./editor-helpers";
test.use({ hasTouch: true });
const source =
  "@startgantt\n' Preserve this comment\nProject starts 2026-10-02\n[Build] as [b] on {Morgan:50%} lasts 2 days\n[Build] is 20% completed\n[Test] lasts 1 day\n[Test] starts at [b]'s end\n@endgantt";
async function phone(page: import("@playwright/test").Page) {
  await prepareEditor(page);
  await fillSource(page, source);
  await page.setViewportSize({ width: 390, height: 844 });
  return page.getByRole("region", { name: "Mobile task list" });
}
test("touch check-in stages progress/resources, fits a reduced viewport and supports undo/redo", async ({
  page,
}, info) => {
  const list = await phone(page);
  await expect(list).toBeVisible();
  await expect(page.locator(".cm-editor")).toHaveCount(0);
  if (info.project.name === "chromium") await auditScreenshot(page, "docs/audits/2026-10-10-a33/task-list-phone.png");
  await list.getByRole("button", { name: "Open task Build" }).tap();
  const sheet = page.getByRole("dialog", { name: "Task: Build" });
  await sheet.getByLabel("Progress (%)").fill("150");
  await expect(sheet.getByRole("button", { name: "Apply check-in" })).toBeDisabled();
  await sheet.getByLabel("Progress (%)").fill("60");
  await sheet.getByLabel("Name", { exact: true }).fill("Sam");
  await page.setViewportSize({ width: 390, height: 480 });
  await expect(sheet.getByRole("button", { name: "Apply check-in" })).toBeInViewport({ ratio: 1 });
  await expect(sheet.getByRole("button", { name: "Cancel" })).toBeInViewport({ ratio: 1 });
  if (info.project.name === "chromium")
    await auditScreenshot(page, "docs/audits/2026-10-10-a33/check-in-reduced-viewport.png");
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByLabel("Progress (%)")).toHaveValue("60");
  await expect(sheet.getByRole("button", { name: "Apply check-in" })).toBeInViewport({ ratio: 1 });
  await sheet.getByRole("button", { name: "Apply check-in" }).tap();
  await expect(sheet).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Code", exact: true }).tap();
  const edited = await readEditorSource(page);
  expect(edited).toContain("[Build] as [b] on {Sam:50%} lasts 2 days");
  expect(edited).toContain("60% completed");
  expect(edited).toContain("' Preserve this comment");
  expect(edited).toContain("[Test] starts at [b]'s end");
  await page.getByRole("button", { name: "Undo", exact: true }).tap();
  expect(await readEditorSource(page)).toBe(source);
  await page.getByRole("button", { name: "Redo", exact: true }).tap();
  expect(await readEditorSource(page)).toBe(edited);
  await page.getByRole("button", { name: "Task list", exact: true }).tap();
  await list.getByLabel("Task scope").selectOption("unassigned");
  await expect(list.getByRole("button", { name: "Open task Build" })).toHaveCount(0);
  await expect(list.getByRole("button", { name: "Open task Test" })).toBeVisible();
});
test("cancels check-in, reveals a task without opening its inspector and restores desktop layout", async ({ page }) => {
  const list = await phone(page);
  await list.getByRole("button", { name: "Open task Build" }).tap();
  let sheet = page.getByRole("dialog", { name: "Task: Build" });
  await sheet.getByLabel("Progress (%)").fill("90");
  await sheet.getByRole("button", { name: "Cancel" }).tap();
  await expect(list.getByRole("button", { name: "Open task Build" })).toBeFocused();
  await list.getByRole("button", { name: "Open task Build" }).tap();
  sheet = page.getByRole("dialog", { name: "Task: Build" });
  await sheet.getByRole("button", { name: "View on diagram" }).tap();
  await expect(page.locator(".diagram svg")).toBeVisible();
  await expect(page.locator(".task-inspector:visible")).toHaveCount(0);
  await page.getByRole("button", { name: "Task list", exact: true }).tap();
  await expect(list).toBeVisible();
  await page.getByRole("button", { name: "Code", exact: true }).tap();
  expect(await readEditorSource(page)).toBe(source);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByRole("button", { name: "Tasks", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Split", exact: true })).toHaveAttribute("aria-pressed", "true");
});
test("browses WBS hierarchy by touch and reveals a work package", async ({ page }, info) => {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "WBS diagram" })
    .click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "Create diagram", exact: true })
    .click();
  const wbs = "@startwbs\n*(root) Project\n**(build) Build\n***(test) Test\n@endwbs";
  await fillSource(page, wbs);
  await page.setViewportSize({ width: 390, height: 844 });
  const list = page.getByRole("region", { name: "Mobile WBS list" });
  await list.getByRole("button", { name: "Open work package Build" }).tap();
  await page.getByRole("dialog").getByRole("button", { name: "Test", exact: true }).tap();
  const sheet = page.getByRole("dialog", { name: "Work package: Test" });
  if (info.project.name === "chromium")
    await auditScreenshot(page, "docs/audits/2026-10-10-a33/wbs-properties-phone.png");
  await sheet.getByRole("button", { name: "Parent: Build" }).tap();
  await page
    .getByRole("dialog", { name: "Work package: Build" })
    .getByRole("button", { name: "View on diagram" })
    .tap();
  await expect(page.locator(".diagram svg")).toBeVisible();
  await expect(page.locator(".task-inspector:visible")).toHaveCount(0);
  await page.getByRole("button", { name: "WBS list", exact: true }).tap();
  await expect(list.getByRole("button", { name: "Open work package Test" })).toBeVisible();
  await page.getByRole("button", { name: "Code", exact: true }).tap();
  expect(await readEditorSource(page)).toBe(wbs);
});

test("supports dark appearance and keyboard navigation in the phone sheet", async ({ page }, info) => {
  const list = await phone(page);
  await page.getByRole("button", { name: "Settings" }).tap();
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await settings.getByRole("button", { name: "Appearance", exact: true }).tap();
  await settings.getByLabel("Theme", { exact: true }).selectOption("dark");
  await settings.getByRole("button", { name: "Apply", exact: true }).tap();
  await list.getByRole("button", { name: "Open task Build" }).focus();
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog", { name: "Task: Build" });
  await expect(sheet).toBeVisible();
  await expect(sheet).toHaveCSS("background-color", "rgb(25, 28, 35)");
  await sheet.getByRole("button", { name: "Cancel" }).focus();
  await page.keyboard.press("Shift+Tab");
  await expect(sheet.getByRole("button", { name: "Apply check-in" })).not.toBeFocused();
  await expect(sheet.getByRole("button", { name: "View on diagram" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(sheet.getByRole("button", { name: "Cancel" })).toBeFocused();
  if (info.project.name === "chromium") await auditScreenshot(page, "docs/audits/2026-10-10-a33/check-in-dark.png");
  await page.keyboard.press("Escape");
  await expect(list.getByRole("button", { name: "Open task Build" })).toBeFocused();
});

test("keeps sheet actions inside a zoomed visual viewport", async ({ page, context, browserName }) => {
  test.skip(browserName !== "chromium", "CDP page-scale control is Chromium-only");
  const list = await phone(page);
  await list.getByRole("button", { name: "Open task Build" }).tap();
  const sheet = page.getByRole("dialog", { name: "Task: Build" });
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1.25 });
  await expect
    .poll(() =>
      sheet.getByRole("button", { name: "View on diagram" }).evaluate((element) => {
        const bounds = element.getBoundingClientRect(),
          viewport = window.visualViewport!;
        return (
          bounds.left >= viewport.offsetLeft &&
          bounds.right <= viewport.offsetLeft + viewport.width + 1 &&
          bounds.bottom <= viewport.offsetTop + viewport.height + 1
        );
      }),
    )
    .toBe(true);
  await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
});

/** One phone-width inspector check per kind: the inspector is a bottom sheet and the selected shape stays visible. */
const SHEET_KINDS: { kind: string; chooser: RegExp; shape?: string }[] = [
  { kind: "sequence", chooser: /Sequence diagram/ },
  { kind: "c4", chooser: /C4 diagram/, shape: ".c4-semantic-hit" },
  { kind: "state", chooser: /State diagram/, shape: ".state-semantic-hit" },
  { kind: "mindmap", chooser: /Mindmap/, shape: "text[data-mindmap-node-id] >> nth=1" },
  { kind: "wbs", chooser: /WBS diagram/, shape: "text[data-wbs-node-id] >> nth=1" },
  { kind: "class", chooser: /Class diagram/, shape: '[data-class-object-type="entity"]' },
  { kind: "usecase", chooser: /Use Case diagram/ },
  { kind: "activity", chooser: /Activity diagram/ },
  { kind: "component", chooser: /Component diagram/, shape: "g.entity" },
];
async function openKind(page: import("@playwright/test").Page, chooser: RegExp) {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab" }).click();
  const picker = page.getByRole("dialog", { name: "Choose a diagram type" });
  await picker.getByRole("button", { name: chooser }).click();
  await picker.getByRole("button", { name: "Create diagram", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
}
for (const { kind, chooser, shape: selector = '.diagram [tabindex="0"]' } of SHEET_KINDS) {
  test(`shows the ${kind} inspector as a half-height bottom sheet below the selected shape`, async ({ page }) => {
    await openKind(page, chooser);
    await page
      .getByRole("navigation", { name: "View mode" })
      .getByRole("button", { name: "Diagram", exact: true })
      .tap();
    await waitForInitialFit(page);
    const shape = page.locator(selector).first();
    await expect(shape).toBeVisible();
    // WebKit reports SVG boxes in scaled diagrams wrongly through boundingBox(), so read the DOM rect.
    const rect = () =>
      shape.evaluate((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return { x, y, width, height };
      });
    const at = await rect();
    const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
    await page.mouse.click(x, y);
    const inspector = page.locator(".task-inspector:visible").first();
    await expect(inspector).toBeVisible();
    // The footer actions (Ask AI to change this…, Delete, Apply) stay reachable in the sheet.
    const askAi = inspector.getByRole("button").last();
    await askAi.scrollIntoViewIfNeeded();
    await expect(askAi).toBeInViewport({ ratio: 1 });
    const box = (await inspector.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(844 * 0.5 - 2);
    expect(box.y + box.height).toBeLessThanOrEqual(844);
    const previewTop = (await page.locator(".preview-viewport").boundingBox())!.y;
    // The preview scrolls the selected shape into the free upper half; it settles a frame after the sheet opens.
    await expect
      .poll(async () => {
        const target = await rect();
        return target.y >= previewTop && target.y + target.height <= box.y + 1;
      })
      .toBe(true);
  });
}

test("keeps the desktop and tablet inspector layout unchanged", async ({ page }) => {
  await openKind(page, /Sequence diagram/);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.locator('.diagram [tabindex="0"]').first().click();
  const inspector = page.locator(".task-inspector:visible").first();
  await expect(inspector).toBeVisible();
  let box = (await inspector.boundingBox())!;
  // A right-hand side panel that starts under the toolbar, not a bottom sheet.
  expect(box.x + box.width).toBeGreaterThan(1250);
  expect(box.width).toBeLessThan(620);
  expect(box.y).toBeLessThan(800 * 0.4);
  expect(box.height).toBeGreaterThan(800 * 0.5);
  await page.setViewportSize({ width: 768, height: 1024 });
  box = (await inspector.boundingBox())!;
  expect(box.width).toBeGreaterThan(760); // full width at <= 850px, as before
  expect(box.y).toBeLessThan(1024 * 0.4);
  expect(box.height).toBeGreaterThan(1024 * 0.5);
});
