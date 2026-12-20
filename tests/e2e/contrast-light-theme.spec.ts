import { expect, test, type Page } from "./coverage";
import { prepareEditor, fillSource, source } from "./editor-helpers";
import { textContrastFailures } from "./contrast";

// WCAG 1.4.3 / 1.4.11 (audit A8): computed colours, light and dark theme.
const ratio = (a: string, b: string) =>
  `(() => {
    const parse = (v) => { const c = document.createElement("canvas").getContext("2d"); c.fillStyle = v; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3); };
    const lin = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
    const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    const l1 = lum(parse(${JSON.stringify(a)})), l2 = lum(parse(${JSON.stringify(b)}));
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  })()`;

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} theme`, () => {
    test.use({ colorScheme });

    test("chooser Examples labels and the command palette selected row meet 4.5:1", async ({ page }) => {
      await page.goto("/");
      const onboarding = page.getByRole("dialog", { name: "Welcome to PlantUML Ultimate" });
      const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
      await Promise.race([onboarding.waitFor({ state: "visible" }), chooser.waitFor({ state: "visible" })]);
      if (await onboarding.isVisible()) {
        await onboarding.getByRole("radio", { name: "Diagram + code" }).check();
        await onboarding.getByRole("button", { name: "Get started" }).click();
      }
      await chooser.getByRole("tab", { name: "Examples" }).click();
      await expect(chooser.locator(".starter-example-kind").first()).toBeVisible();
      expect(await textContrastFailures(chooser)).toEqual([]);
      await chooser.getByRole("tab", { name: "Create" }).click();
      await chooser.getByRole("button", { name: "Gantt diagram" }).click();
      await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
      await expect(page.locator(".cm-content")).toBeVisible();

      await page.getByRole("button", { name: "Commands", exact: true }).click();
      const palette = page.getByRole("dialog", { name: "Command palette" });
      await expect(palette.locator("button.selected small").first()).toBeVisible();
      expect(await textContrastFailures(palette)).toEqual([]);
      await page.keyboard.press("Escape");
    });

    test("read-only task inspector fields meet 4.5:1", async ({ page }) => {
      await prepareEditor(page);
      await fillSource(page, source("[Build] starts 2026-09-01 and lasts 5 days"));
      await page.locator('[data-task-id="build"] .bar').click();
      const inspector = page.getByRole("complementary", { name: "Task inspector" });
      const derived = inspector.locator(".derived-schedule-field input").first();
      await expect(derived).toHaveAttribute("readonly", "");
      expect(await textContrastFailures(inspector)).toEqual([]);
    });

    test("Gantt closed-day header text and amber bars meet the contrast minimums on the white diagram", async ({
      page,
    }) => {
      await prepareEditor(page);
      await fillSource(
        page,
        source(
          "saturday are closed\nsunday are closed\n[Build] starts 2026-09-01 and lasts 5 days\n[Build] is colored in #f59e0b",
        ),
      );
      const closed = page.locator('.diagram svg text[fill="#989898"]').first();
      await expect(closed).toBeAttached({ timeout: 30_000 });
      const textColor = await closed.evaluate((element) => getComputedStyle(element).fill);
      expect(await page.evaluate(ratio(textColor, "#ffffff"))).toBeGreaterThanOrEqual(4.5);
      const bar = page.locator('.diagram svg rect[data-visual-task-id="build"][fill="#F59E0B"]').first();
      await expect(bar).toBeAttached();
      const outline = await bar.evaluate((element) => getComputedStyle(element).stroke);
      expect(await page.evaluate(ratio(outline, "#ffffff"))).toBeGreaterThanOrEqual(3);
    });
    test("version history Unclassified label, Gantt calendar legend and the unsaved-changes dot meet the minimums", async ({
      page,
    }) => {
      await prepareEditor(page);
      await fillSource(page, source("[A] lasts 2 days"));
      await fillSource(page, source("[A] lasts 3 days\ncustom unknown syntax"));
      // The unsaved dot is a non-text indicator: 3:1 against the tab it sits on.
      const dot = page.locator(".document-tab > button.active .dirty-dot.visible");
      await expect(dot).toBeVisible();
      const dotColors = await dot.evaluate((element) => {
        let background = "rgba(0, 0, 0, 0)";
        for (let el: Element | null = element; el; el = el.parentElement) {
          background = getComputedStyle(el).backgroundColor;
          if (background !== "rgba(0, 0, 0, 0)" && background !== "transparent") break;
        }
        return [getComputedStyle(element).color, background];
      });
      expect(await page.evaluate(ratio(dotColors[0]!, dotColors[1]!))).toBeGreaterThanOrEqual(3);

      expect(await textContrastFailures(page.locator(".calendar-legend"))).toEqual([]);

      await openHistory(page);
      const dialog = page.getByRole("dialog", { name: "Version history" });
      await dialog
        .getByRole("button", { name: /Compare|Review/ })
        .first()
        .click();
      await expect(dialog.getByText("Unclassified source change").first()).toBeVisible();
      expect(await textContrastFailures(dialog.locator(".semantic-review-group"))).toEqual([]);
    });
  });
}

test("Version history rows, including the selected one, meet 4.5:1 in the light theme", async ({ page }) => {
  await prepareEditor(page);
  await openHistory(page);
  const dialog = page.getByRole("dialog", { name: "Version history" });
  await expect(dialog.locator(".version-list-item.selected")).toBeVisible();
  expect(await textContrastFailures(dialog.locator(".version-list"))).toEqual([]);
});

async function openHistory(page: Page) {
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Version history…" }).click();
}
