import { expect, test } from "./coverage";
import { PLANTUML_THEMES } from "../../packages/review-core/src/plantuml-theme";
import { prepareEditor, setSource, source } from "./editor-helpers";

// Preserve every theme's assertions while allowing independent sharding.
for (const [index, theme] of PLANTUML_THEMES.entries()) {
  test(`keeps Gantt tasks interactive with bundled theme ${theme}`, async ({ page }) => {
    await prepareEditor(page);
    const label = `Theme task ${index}`;
    await setSource(page, source(`!theme ${theme}\n[${label}] starts 2026-09-01 and lasts 2 days\n[B] lasts 2 days`));
    const task = page.locator(`[data-task-id="${label.toLowerCase()}"]`);
    await expect(task).toBeVisible({ timeout: 3_000 });
    await task.locator(".bar").click();
    await expect(task).toHaveAttribute("data-selected", "true");
    await expect(task.locator("[data-dependency-handle]")).toHaveCount(2);
  });
}
