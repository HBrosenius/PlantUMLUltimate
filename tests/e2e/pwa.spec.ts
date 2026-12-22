import { encodeDocument, hashSource } from "@plantuml-studio/document-format";
import type { Page } from "@playwright/test";
import { expect, test } from "./coverage";

/** Delivers a file the moment the app registers its launch consumer: the earliest a queued launch can arrive. */
async function launchOnStart(page: Page, name: string, bytes: Uint8Array) {
  await page.addInitScript(
    ({ name, bytes }) => {
      const getFile = async () => new File([Uint8Array.from(bytes)], name, { lastModified: 1 });
      let delivered = false;
      Object.defineProperty(window, "launchQueue", {
        configurable: true,
        value: {
          setConsumer: (consumer: (params: { files: unknown[] }) => void) => {
            if (delivered) return;
            delivered = true;
            consumer({ files: [{ name, getFile }] });
          },
        },
      });
    },
    { name, bytes: Array.from(bytes) },
  );
}

test("opens a PlantUML file delivered by the installed app launch queue", async ({ page }) => {
  test.skip(!process.env.PWA_E2E, "Requires the production preview server");
  await page.addInitScript(() => {
    const launchWindow = window as Window & {
      testLaunchConsumer?: (params: { files: unknown[] }) => void;
      launchQueue?: { setConsumer(consumer: (params: { files: unknown[] }) => void): void };
    };
    Object.defineProperty(launchWindow, "launchQueue", {
      configurable: true,
      value: {
        setConsumer: (consumer: (params: { files: unknown[] }) => void) => {
          launchWindow.testLaunchConsumer = consumer;
        },
      },
    });
  });
  await page.goto("/");
  await expect(page.getByRole("dialog", { name: "Choose a diagram type" })).toBeVisible();
  await page.waitForFunction(() =>
    Boolean((window as Window & { testLaunchConsumer?: (params: { files: unknown[] }) => void }).testLaunchConsumer),
  );
  await page.evaluate(() => {
    const launchWindow = window as Window & {
      testLaunchConsumer?: (params: { files: unknown[] }) => void;
    };
    launchWindow.testLaunchConsumer!({
      files: [
        {
          name: "launched.plantuml",
          getFile: async () => ({
            name: "launched.plantuml",
            text: async () => "@startuml\nAlice -> Bob: Opened from Windows\n@enduml",
            arrayBuffer: async () =>
              new TextEncoder().encode("@startuml\nAlice -> Bob: Opened from Windows\n@enduml").buffer,
            lastModified: 1,
            size: 55,
          }),
          createWritable: async () => ({ write: async () => undefined, close: async () => undefined }),
        },
      ],
    });
  });
  await expect(page.locator('.document-tab > button[title*="File: launched.plantuml"]')).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Choose a diagram type" })).toBeHidden();
  await expect(page.locator(".cm-content")).toContainText("Opened from Windows");
  await expect(page.locator(".cm-content")).toBeVisible();
});

test("shows a native file launched with the app instead of the start screen", async ({ page }) => {
  test.skip(!process.env.PWA_E2E, "Requires the production preview server");
  const source = "@startuml\nAlice -> Bob: Native\n@enduml";
  const { bytes } = await encodeDocument(
    {
      schemaVersion: 1,
      documentId: "00000000-0000-4000-8000-0000000000e1",
      savedAt: "2026-01-01T00:00:00.000Z",
      current: { source, sourceHash: await hashSource(source), diagramKind: "sequence" },
      settings: { resourceCapacities: {} },
      historyPolicy: { maxVersions: 10, maxLogicalBytes: 1024 * 1024 },
      versions: [],
      contents: [],
    },
    { compression: "none" },
  );
  await launchOnStart(page, "launched.pumlu", bytes);
  await page.goto("/");
  await expect(page.locator("footer.statusbar")).toContainText("Opened launched");
  await expect(page.getByRole("dialog", { name: "Choose a diagram type" })).toBeHidden();
});

test("keeps the start screen, with the reason on the page, when a launched file cannot be opened", async ({ page }) => {
  test.skip(!process.env.PWA_E2E, "Requires the production preview server");
  await launchOnStart(page, "broken.pumlu", new TextEncoder().encode("PUMLUDOCbroken"));
  await page.goto("/");
  const startScreen = page.getByRole("dialog", { name: "Choose a diagram type" });
  await expect(startScreen).toBeVisible();
  const failure = page.getByTestId("mermaid-failure");
  await expect(failure).toContainText("broken.pumlu: Unsupported envelope version");
  const dismiss = failure.getByRole("button", { name: "Dismiss" });
  await expect(dismiss).toBeFocused();
  await expect(page.locator("footer.statusbar")).not.toContainText("Unsupported envelope version");
  // A real click: it fails if the start screen or its backdrop covers the panel.
  await dismiss.click();
  await expect(failure).toHaveCount(0);
  await expect(startScreen).toBeVisible();
});

test("converts a Mermaid file delivered by the installed app launch queue", async ({ page }) => {
  test.skip(!process.env.PWA_E2E, "Requires the production preview server");
  await page.addInitScript(() => {
    const launchWindow = window as Window & {
      testLaunchConsumer?: (params: { files: unknown[] }) => void;
      launchQueue?: { setConsumer(consumer: (params: { files: unknown[] }) => void): void };
    };
    Object.defineProperty(launchWindow, "launchQueue", {
      configurable: true,
      value: {
        setConsumer: (consumer: (params: { files: unknown[] }) => void) => {
          launchWindow.testLaunchConsumer = consumer;
        },
      },
    });
  });
  await page.goto("/");
  await expect(page.getByRole("dialog", { name: "Choose a diagram type" })).toBeVisible();
  await page.waitForFunction(() =>
    Boolean((window as Window & { testLaunchConsumer?: (params: { files: unknown[] }) => void }).testLaunchConsumer),
  );
  await page.evaluate(() => {
    const launchWindow = window as Window & {
      testLaunchConsumer?: (params: { files: unknown[] }) => void;
    };
    launchWindow.testLaunchConsumer!({
      files: [
        {
          name: "launched.mmd",
          getFile: async () => ({
            name: "launched.mmd",
            text: async () => "sequenceDiagram\n  Alice->>Bob: Opened from Windows",
            arrayBuffer: async () =>
              new TextEncoder().encode("sequenceDiagram\n  Alice->>Bob: Opened from Windows").buffer,
            lastModified: 1,
            size: 46,
          }),
          createWritable: async () => ({ write: async () => undefined, close: async () => undefined }),
        },
      ],
    });
  });
  const tab = page.locator(".document-tab > button.active");
  await expect(tab).toContainText("launched");
  // No file behind the tab: the Mermaid file's handle was not kept, so saving cannot overwrite it.
  await expect(tab).toHaveAttribute("title", /New separate file; not saved to a file/);
  await expect(page.locator(".cm-content")).toContainText("Opened from Windows");
  await expect(page.locator(".cm-content")).toContainText("@startuml");
  await expect(page.getByTestId("mermaid-report")).toContainText("launched.puml");
  await expect(page.getByRole("dialog", { name: "Choose a diagram type" })).toBeHidden();
});

test("does not offer installation from an installed app window", async ({ page }) => {
  test.skip(!process.env.PWA_E2E, "Requires the production preview server");
  await page.addInitScript(() => {
    const browserMatchMedia = window.matchMedia.bind(window);
    window.matchMedia = (query) =>
      query === "(display-mode: standalone)" ? ({ matches: true } as MediaQueryList) : browserMatchMedia(query);
  });
  await page.goto("/");
  await expect(page.locator("header.toolbar")).toContainText("PlantUML Ultimate");
  await page.evaluate(() => {
    const prompt = new Event("beforeinstallprompt", { cancelable: true });
    Object.assign(prompt, {
      prompt: () => Promise.resolve(),
      userChoice: Promise.resolve({ outcome: "dismissed" }),
    });
    window.dispatchEvent(prompt);
  });
  await expect(page.getByRole("button", { name: "Install app" })).toHaveCount(0);
});

test("starts its production renderer and cached offline shell", async ({ page, context, browserName }) => {
  test.skip(!process.env.PWA_E2E, "Requires the production preview server");
  const dismissOnboarding = async () => {
    const onboarding = page.getByRole("dialog", { name: "Choose a diagram type" });
    await onboarding
      .waitFor({ state: "visible", timeout: 2_000 })
      .then(() => onboarding.getByRole("button", { name: "Cancel" }).click())
      .catch(() => undefined);
  };
  await page.goto("/");
  await dismissOnboarding();
  await page.waitForFunction(async () => {
    const registration = await navigator.serviceWorker.ready;
    return Boolean(registration.active);
  });
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await expect(page.locator("header.toolbar")).toContainText("PlantUML Ultimate");
  await expect(page.locator(".diagram svg")).toBeVisible();
  if (browserName === "webkit") return;

  // The worker installs only the shell; the engine, worker and dialog chunks are cached when first used under
  // its control. The first load above ran before it controlled the page, so use them once more before going offline.
  await page.reload();
  await dismissOnboarding();
  await expect(page.locator(".diagram svg")).toBeVisible();
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Version history…", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Version history", exact: true })).toBeVisible();
  await expect
    .poll(async () => {
      const cached = await page.evaluate(async () =>
        (
          await Promise.all(
            (await caches.keys()).map(async (key) =>
              (await (await caches.open(key)).keys()).map((request) => new URL(request.url).pathname),
            ),
          )
        ).flat(),
      );
      return ["/assets/plantuml-", "/assets/VersionHistoryDialog-"].every((prefix) =>
        cached.some((path) => path.startsWith(prefix)),
      );
    })
    .toBe(true);

  // A static guide visit must not overwrite the editor's offline HTML cache.
  const guide = await context.newPage();
  await guide.goto("/guide/");
  await expect(guide.getByRole("heading", { name: "Create PlantUML diagrams in your browser" })).toBeVisible();
  await guide.close();

  await context.setOffline(true);
  await page.reload();
  await dismissOnboarding();
  await expect(page.getByRole("note", { name: "App environment" })).toContainText("Local development");
  await expect(page.getByRole("note", { name: "App environment" })).toContainText(new URL(page.url()).origin);
  await expect(page).toHaveTitle("PlantUML Ultimate — Local");
  await expect(page.locator("header.toolbar")).toContainText("PlantUML Ultimate");
  await expect(page.locator(".diagram svg")).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(page.locator(".connection-offline")).toContainText("Offline");
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Version history…", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Version history", exact: true })).toBeVisible();
});
