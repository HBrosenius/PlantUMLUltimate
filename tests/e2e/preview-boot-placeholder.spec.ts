import { expect, test } from "./coverage";

const kinds = {
  gantt: "@startgantt\n[First render] lasts 2 days\n@endgantt",
  sequence: "@startuml\nAlice -> Bob: First render\n@enduml",
  wbs: "@startwbs\n* First render\n@endwbs",
};

for (const [kind, source] of Object.entries(kinds)) {
  test(`${kind} shows a placeholder while the engine boots and replaces it with the diagram`, async ({ page }) => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/__renderer_assets__/plantuml.js", async (route) => {
      await held;
      await route.continue();
    });
    await page.addInitScript(
      ({ kind, source }) => {
        localStorage.setItem(
          "plantuml-studio.workspace.recovery.v6",
          JSON.stringify({
            version: 8,
            documents: [
              {
                id: "A",
                diagramKind: kind,
                source,
                fileName: "Boot.pumlu",
                historyId: "A",
                dirty: true,
                zoom: 1,
                cursor: { line: 1, column: 1 },
                revision: 0,
              },
            ],
            activeDocumentId: "A",
            viewMode: "split",
            splitPercent: 50,
            theme: "light",
            advancedMode: true,
            defaultDiagramTheme: "",
            onboarded: true,
          }),
        );
      },
      { kind, source },
    );
    await page.goto("/");
    const placeholder = page.getByTestId("preview-boot-placeholder");
    await expect(placeholder).toBeVisible({ timeout: 20_000 });
    // The existing polite notice carries the message; the placeholder adds no live region of its own.
    await expect(page.locator(".render-notice.rendering[role='status']")).toContainText("Starting the diagram engine");
    await expect(placeholder).toHaveAttribute("aria-hidden", "true");
    await expect(page.locator(".diagram svg")).toHaveCount(0);
    release();
    await expect(page.locator(".diagram svg")).toContainText("First render", { timeout: 45_000 });
    await expect(placeholder).toHaveCount(0);
  });
}
