import type { Page } from "@playwright/test";
import { expect, test } from "./coverage";
import { prepareEditor, readEditorSource, setSource, waitForDiagramRender } from "./editor-helpers";

/** Audit A1: a rendered diagram is one Tab stop and the arrow keys move between its elements. */
const KINDS: { kind: string; chooser: RegExp; reorder?: { source: string; from: string; after: RegExp } }[] = [
  {
    kind: "class",
    chooser: /Class diagram/,
    reorder: {
      source: "@startuml\nclass Alpha\nclass Beta\n@enduml",
      from: "Select class Alpha",
      after: /class Beta[\s\S]*class Alpha/,
    },
  },
  { kind: "component", chooser: /Component diagram/ },
  {
    kind: "usecase",
    chooser: /Use Case diagram/,
    reorder: {
      source: "@startuml\nusecase Alpha\nusecase Beta\n@enduml",
      from: "Select usecase Alpha",
      after: /usecase Beta[\s\S]*usecase Alpha/,
    },
  },
  { kind: "sequence", chooser: /Sequence diagram/ },
  {
    kind: "activity",
    chooser: /Activity diagram/,
    reorder: {
      source: "@startuml\nstart\n:Alpha;\n:Beta;\nstop\n@enduml",
      from: "Select action Alpha",
      after: /:Beta;[\s\S]*:Alpha;/,
    },
  },
  { kind: "state", chooser: /State diagram/ },
  { kind: "c4", chooser: /C4 diagram/ },
  {
    kind: "wbs",
    chooser: /WBS diagram/,
    reorder: {
      source: "@startwbs\n* Root\n** Alpha\n** Beta\n@endwbs",
      from: "Select WBS node Alpha",
      after: /\*\* Beta[\s\S]*\*\* Alpha/,
    },
  },
];

const ELEMENTS = ".diagram svg [tabindex], .diagram svg a[href]";

async function createDiagram(page: Page, chooser: RegExp) {
  await page.getByRole("button", { name: "New diagram tab" }).click();
  const picker = page.getByRole("dialog", { name: "Choose a diagram type" });
  await picker.getByRole("button", { name: chooser }).click();
  await picker.getByRole("button", { name: "Create diagram", exact: true }).click();
  await waitForDiagramRender(page);
  await expect(page.locator(".diagram svg").first()).toBeVisible();
}

const stops = (page: Page) => page.locator('.diagram svg [tabindex="0"]');

/** The position of the focused element among the diagram's elements, or -1 when the focus is elsewhere. */
const focusedIndex = (page: Page) =>
  page.evaluate(
    (selector) => [...document.querySelectorAll(selector)].indexOf(document.activeElement as Element),
    ELEMENTS,
  );

/** Puts the focus into the diagram the way a keyboard user does, through the skip link. */
async function enterDiagram(page: Page) {
  const link = page.getByRole("link", { name: "Skip to diagram" });
  await link.focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => focusedIndex(page)).toBeGreaterThanOrEqual(0);
}

test.beforeEach(async ({ page }) => {
  await prepareEditor(page);
});

for (const { kind, chooser, reorder } of KINDS) {
  test(`${kind}: one tab stop, arrows reach every element, Enter selects`, async ({ page }) => {
    await createDiagram(page, chooser);
    const count = await page.locator(ELEMENTS).count();
    expect(count).toBeGreaterThan(1);
    await expect(stops(page)).toHaveCount(1);
    await expect(page.locator(".diagram svg").first()).toHaveAccessibleDescription(
      "Use the arrow keys to move between elements",
    );

    await enterDiagram(page);
    const start = await focusedIndex(page);
    await expect(stops(page)).toBeFocused();
    // Tab and Shift+Tab leave the diagram, and come back to the same stop.
    await page.keyboard.press("Tab");
    expect(await focusedIndex(page)).toBe(-1);
    await page.keyboard.press("Shift+Tab");
    expect(await focusedIndex(page)).toBe(start);
    await page.keyboard.press("Shift+Tab");
    expect(await focusedIndex(page)).toBe(-1);
    await page.keyboard.press("Tab");
    expect(await focusedIndex(page)).toBe(start);

    // Walk every arrow from every element that can be reached.
    const seen = new Set([start]);
    for (const from of seen) {
      for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]) {
        await page.locator(ELEMENTS).nth(from).focus();
        await page.keyboard.press(key);
        const next = await focusedIndex(page);
        expect(next).toBeGreaterThanOrEqual(0);
        seen.add(next);
      }
    }
    expect(seen.size).toBe(count);
    await page.keyboard.press("End");
    const last = await focusedIndex(page);
    await page.keyboard.press("Home");
    expect(await focusedIndex(page)).not.toBe(last);
    await expect(stops(page)).toHaveCount(1);
    await expect(stops(page)).toBeFocused();
    // Moving selects nothing.
    await expect(page.locator("aside.task-inspector:visible")).toHaveCount(0);

    const label = await stops(page).getAttribute("aria-label");
    await page.keyboard.press("Enter");
    await expect(page.locator("aside.task-inspector:visible").first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("aside.task-inspector:visible")).toHaveCount(0);
    await expect(stops(page)).toHaveAttribute("aria-label", label!);
    await expect(stops(page)).toBeFocused();
  });

  test(`${kind}: typing keeps the focus in the editor and leaves one tab stop`, async ({ page }) => {
    await createDiagram(page, chooser);
    await enterDiagram(page);
    const editor = page.locator(".workspace .cm-content");
    await editor.click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("' note");
    await waitForDiagramRender(page);
    await expect(editor).toBeFocused();
    await expect(stops(page)).toHaveCount(1);
  });

  if (reorder)
    test(`${kind}: Alt+arrows still reorder`, async ({ page }) => {
      await createDiagram(page, chooser);
      await setSource(page, reorder.source);
      await waitForDiagramRender(page);
      const target = page.locator(`.diagram [aria-label="${reorder.from}"]`);
      await target.focus();
      await page.keyboard.press("Alt+ArrowDown");
      await expect.poll(() => readEditorSource(page)).toMatch(reorder.after);
    });
}

test("mindmap: one tab stop, and its own arrow keys still move through the tree", async ({ page }) => {
  await createDiagram(page, /Mindmap/);
  await expect(stops(page)).toHaveCount(1);
  await enterDiagram(page);
  const start = await focusedIndex(page);
  // Every arrow, with or without a node that way, leaves the focus on the node that holds the tab stop.
  const visited = new Set([start]);
  for (const key of ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"]) {
    await page.keyboard.press(key);
    await expect(stops(page)).toBeFocused();
    visited.add(await focusedIndex(page));
  }
  expect(visited.size).toBeGreaterThan(1);
  const last = await focusedIndex(page);
  await page.keyboard.press("Tab");
  expect(await focusedIndex(page)).toBe(-1);
  await page.keyboard.press("Shift+Tab");
  expect(await focusedIndex(page)).toBe(last);
});

test("class: C then an arrow and Enter connects", async ({ page }) => {
  await createDiagram(page, /Class diagram/);
  await setSource(page, "@startuml\nclass Alpha\nclass Beta\n@enduml");
  await waitForDiagramRender(page);
  await page.locator('.diagram [aria-label="Select class Alpha"]').focus();
  await page.keyboard.press("c");
  // C selects the source, which reveals it in the editor; the way back lands on that element, and arrows pick the target.
  await expect(page.locator(".workspace .cm-content")).toBeFocused();
  await enterDiagram(page);
  await expect(page.locator('.diagram [aria-label="Select class Alpha"]')).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator('.diagram [aria-label="Select class Beta"]')).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(() => readEditorSource(page)).toMatch(/Alpha\b.*(-|\.).*\bBeta/);
});

test("a zoomed diagram scrolls the focused element into its preview without moving the page", async ({ page }) => {
  await createDiagram(page, /Class diagram/);
  const zoomIn = page.getByRole("button", { name: "Zoom in" });
  for (let step = 0; step < 12; step += 1) if (await zoomIn.isEnabled()) await zoomIn.click();
  await enterDiagram(page);
  for (const key of ["End", "Home", "End"]) {
    await page.keyboard.press(key);
    const shown = await page.evaluate(() => {
      const element = document.activeElement!;
      const box = element.getBoundingClientRect();
      const view = element.closest(".preview-viewport")!.getBoundingClientRect();
      // At least the middle of the element, as an element can be larger than the pane.
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      return x >= view.left && x <= view.right && y >= view.top && y <= view.bottom && window.scrollY === 0;
    });
    expect(shown).toBe(true);
  }
});
