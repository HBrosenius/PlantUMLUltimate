import { expect, test } from "@playwright/test";

// The web app manifest's shortcuts open /?new=<kind>; the app must act on it, then clean the address.
for (const [kind, label] of [
  ["gantt", "Gantt"],
  ["sequence", "Sequence"],
] as const) {
  test(`the ?new=${kind} install shortcut starts a ${label} diagram and leaves the address clean`, async ({ page }) => {
    await page.goto(`/?new=${kind}`);
    const onboarding = page.getByRole("dialog", { name: "Welcome to PlantUML Ultimate" });
    if (await onboarding.isVisible({ timeout: 3000 }).catch(() => false)) {
      await onboarding.getByRole("button", { name: "Get started" }).click();
    }
    await expect(page.locator(".statusbar")).toContainText(label);
    await expect(page.getByRole("dialog", { name: "Choose a diagram type" })).toHaveCount(0);
    expect(new URL(page.url()).search).toBe("");
  });
}
