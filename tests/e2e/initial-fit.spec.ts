import { expect, test } from "./coverage";
import type { Page } from "@playwright/test";

// A small starter must open filling its pane (what Fit gives), not as a stamp in a corner; the fit follows the pane
// until the user zooms, and only a zoom the user chose is remembered.

async function createSequence(page: Page) {
  await page.goto("/");
  const onboarding = page.getByRole("dialog", { name: "Welcome to PlantUML Ultimate" });
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await Promise.race([onboarding.waitFor({ state: "visible" }), chooser.waitFor({ state: "visible" })]);
  if (await onboarding.isVisible()) {
    await onboarding.getByRole("radio", { name: "Diagram + code" }).check();
    await onboarding.getByRole("button", { name: "Get started" }).click();
  }
  await chooser.getByRole("button", { name: "Sequence diagram", exact: true }).click();
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
  await showDiagram(page);
}

async function showDiagram(page: Page) {
  const diagram = page
    .getByRole("navigation", { name: "View mode" })
    .getByRole("button", { name: "Diagram", exact: true });
  if ((page.viewportSize()?.width ?? 1280) <= 600 && (await diagram.isVisible())) await diagram.click();
  await expect(page.locator(".diagram svg").first()).toBeVisible({ timeout: 45_000 });
}

const zoomButton = (page: Page) => page.getByRole("button", { name: /Reset zoom/ }).first();
const zoomPercent = async (page: Page) => parseInt((await zoomButton(page).textContent()) ?? "0", 10);

/** The zoom Fit would apply right now, measured by pressing Fit (which also marks the zoom as the user's). */
async function fitPercent(page: Page) {
  await page.getByRole("button", { name: "Fit diagram" }).first().click();
  const before = await zoomPercent(page);
  await expect.poll(() => zoomPercent(page)).toBe(before);
  return before;
}

/** Opening zoom is Fit's, capped at 200 % (INITIAL_FIT_MAX_ZOOM) so tiny starters stay diagram-sized. */
function expectOpenedAtFit(opened: number, fit: number) {
  const expected = Math.min(fit, 200);
  expect(Math.abs(opened - expected)).toBeLessThanOrEqual(Math.max(3, expected * 0.03));
}

// A phone pane narrow enough that the starter's Fit zoom is below the 200 % opening cap, so a refit shows.
const NARROW = { width: 300, height: 812 };

// The pane is hidden or still settling while the first renders arrive; wait for the zoom to stop moving.
async function settledZoom(page: Page) {
  let previous = -1;
  await expect
    .poll(async () => {
      const current = await zoomPercent(page);
      const stable = current === previous;
      previous = current;
      return stable;
    })
    .toBe(true);
  return zoomPercent(page);
}

for (const [name, size] of [
  ["desktop", { width: 1280, height: 800 }],
  ["phone", { width: 375, height: 812 }],
] as const) {
  test(`a small starter opens at Fit's zoom on ${name}`, async ({ page }) => {
    await page.setViewportSize(size);
    await createSequence(page);
    const opened = await settledZoom(page);
    // The old opening zoom stopped at 150 %.
    expect(opened).toBeGreaterThan(150);
    expectOpenedAtFit(opened, await fitPercent(page));
  });
}

test("a starter opened while the preview is hidden fits when the preview appears", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await createSequence(page);
  await page.getByRole("navigation", { name: "View mode" }).getByRole("button", { name: "Code", exact: true }).click();
  await expect(page.locator(".cm-content")).toBeVisible();
  await showDiagram(page);
  const opened = await settledZoom(page);
  expect(opened).toBeGreaterThan(150);
  expectOpenedAtFit(opened, await fitPercent(page));
});

test("a resize refits an untouched diagram but not one the user has zoomed", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await createSequence(page);
  const desktop = await settledZoom(page);
  await page.setViewportSize(NARROW);
  await showDiagram(page);
  // Untouched: the zoom follows the pane.
  await expect.poll(() => zoomPercent(page)).not.toBe(desktop);
  const phone = await settledZoom(page);
  // A refit follows the pane each way. Whether a scrollbar is showing at that moment shifts the pane by a few
  // pixels, so compare within 5 %.
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(async () => Math.abs((await zoomPercent(page)) - desktop) <= desktop * 0.05).toBe(true);
  await page.setViewportSize(NARROW);
  await expect.poll(async () => Math.abs((await zoomPercent(page)) - phone) <= phone * 0.05).toBe(true);
  // Touched: a zoom the user chose stays put through a resize.
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  const chosen = await zoomPercent(page);
  expect(chosen).toBeGreaterThan(phone);
  await page.setViewportSize({ width: 1280, height: 800 });
  // Asserts that nothing happens (no refit after a user-chosen zoom), so a short fixed wait is required.
  await page.waitForTimeout(600);
  expect(await zoomPercent(page)).toBe(chosen);
});

test("only a zoom the user chose is remembered across a reload", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await createSequence(page);
  const desktop = await settledZoom(page);
  // Untouched: reopening in a phone-sized pane fits that pane instead of restoring the desktop zoom.
  await expect(page.locator(".statusbar")).toContainText("Autosaved in this browser");
  await page.setViewportSize(NARROW);
  await expect.poll(() => zoomPercent(page)).not.toBe(desktop);
  await page.reload();
  await showDiagram(page);
  const reopened = await settledZoom(page);
  expect(reopened).not.toBe(desktop);
  expectOpenedAtFit(reopened, await fitPercent(page));
  // Touched: zoom out once, reload, and the chosen zoom is restored.
  await page.getByRole("button", { name: "Zoom out", exact: true }).click();
  const chosen = await zoomPercent(page);
  // Persistence is debounced; wait for the recovery copy to hold the chosen zoom before reloading.
  await expect
    .poll(() =>
      page.evaluate(
        (percent) =>
          Object.values(localStorage).some((value) =>
            [...value.matchAll(/"zoom":([0-9.]+)/g)].some((match) => Math.round(Number(match[1]) * 100) === percent),
          ),
        chosen,
      ),
    )
    .toBe(true);
  await page.reload();
  await showDiagram(page);
  await expect.poll(() => zoomPercent(page)).toBe(chosen);
});
