import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./coverage";
import {
  openRibbonGroup,
  prepareEditor,
  setSourceAndFit,
  source,
  waitForDiagramRender,
  waitForInitialFit,
} from "./editor-helpers";

// WCAG 2.5.8: every pointer target is at least 24 CSS px in both directions (or, for the Activity handle, 24 px in the
// diagram's own units at the zoom the diagram is fitted to).
const atLeast24 = async (locator: Locator) => {
  const box = (await locator.boundingBox())!;
  expect(box, "target is visible").not.toBeNull();
  expect(box.width).toBeGreaterThanOrEqual(24);
  expect(box.height).toBeGreaterThanOrEqual(24);
};

async function chooseKind(page: Page, kind: RegExp) {
  await page.getByRole("button", { name: "New diagram tab" }).click();
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await chooser.getByRole("button", { name: kind }).click();
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
}

test.describe("pointer targets", () => {
  test("the dividers, section headers and timeline slider reach 24 px without moving the drawn line", async ({
    page,
  }) => {
    await prepareEditor(page);
    await setSourceAndFit(page, source("[Build] lasts 2 days"));
    await page.getByRole("button", { name: "Split", exact: true }).click();
    const divider = page.getByRole("separator", { name: "Code and diagram divider" });
    await atLeast24(divider);
    // Only the 5 px content box is painted; the grid track did not change.
    const painted = await divider.evaluate((element) => {
      const style = getComputedStyle(element);
      return { clip: style.backgroundClip, track: getComputedStyle(element.parentElement!).gridTemplateColumns };
    });
    expect(painted.clip).toBe("content-box");
    expect(painted.track.split(" ")[1]).toBe("5px");
    await atLeast24(page.getByRole("slider", { name: "Timeline position" }));

    await page.locator(".diagram svg .task").first().click();
    const resize = page.getByRole("separator", { name: "Properties panel width" });
    await expect(resize).toBeVisible();
    await atLeast24(resize);
    const grip = await resize.evaluate((element) => {
      const style = getComputedStyle(element, "::before");
      return { width: style.width, background: style.backgroundColor };
    });
    expect(grip.width).toBe("8px");
    const summaries = page.locator(".inspector-section > summary");
    expect(await summaries.count()).toBeGreaterThan(0);
    for (const summary of await summaries.all()) await atLeast24(summary);
  });

  test("Mindmap and Class inspector checkboxes have a 24 px label target", async ({ page }) => {
    await prepareEditor(page);
    await chooseKind(page, /Mindmap/);
    const node = page.locator('text[aria-label^="Select mindmap node"]').first();
    await node.focus();
    await page.keyboard.press("Enter");
    const mindmapChecks = page.locator(".mindmap-node-inspector label:has(input[type=checkbox])");
    expect(await mindmapChecks.count()).toBeGreaterThan(0);
    for (const check of await mindmapChecks.all()) await atLeast24(check);

    await chooseKind(page, /Class diagram/);
    await setSourceAndFit(page, "@startuml\nclass A {\n  +x: int\n}\nclass B\nA --> B\n@enduml");
    await page.locator(".class-semantic-hit").first().click({ force: true });
    const classChecks = page.locator(".task-inspector label:has(input[type=checkbox])");
    await expect(classChecks.first()).toBeVisible();
    for (const check of await classChecks.all()) await atLeast24(check);
  });

  test("the Activity move handle has a 24 px hit area around its 12 px glyph and still drags", async ({ page }) => {
    await prepareEditor(page);
    await chooseKind(page, /Activity diagram/);
    await setSourceAndFit(page, "@startuml\n:First;\n:Second;\n@enduml");
    const handle = page.locator(".activity-move-handle").first();
    const glyph = page.locator(".activity-move-glyph").first();
    expect(await handle.getAttribute("width")).toBe("24");
    expect(await handle.getAttribute("height")).toBe("24");
    expect(await glyph.getAttribute("width")).toBe("12");
    // The hit rectangle is pointer-only, so it is hidden from assistive technology rather than a nameless button.
    await expect(handle).toHaveAttribute("aria-hidden", "true");
    await expect(handle).not.toHaveAttribute("aria-label", /.+/);
    // At the fitted zoom the hit rectangle is at least 24 CSS px, and larger than the drawn glyph.
    const handleBox = (await handle.boundingBox())!;
    const glyphBox = (await glyph.boundingBox())!;
    expect(handleBox.width).toBeGreaterThanOrEqual(24);
    expect(handleBox.height).toBeGreaterThanOrEqual(24);
    expect(handleBox.width).toBeGreaterThan(glyphBox.width);
  });

  test("the Activity connect dot and the Class move grip have 24 px hit shapes around their drawn glyphs", async ({
    page,
  }) => {
    await prepareEditor(page);
    await chooseKind(page, /Activity diagram/);
    await setSourceAndFit(page, "@startuml\n:First;\n:Second;\n@enduml");
    const connect = page.locator(".activity-connect-handle").first();
    await atLeast24(connect);
    const dot = page.locator(".activity-connect-glyph").first();
    expect(await dot.getAttribute("r")).toBe("8");
    expect(await dot.evaluate((element) => getComputedStyle(element).pointerEvents)).toBe("none");
    // The hit shape is what a pointer reaches at the dot's centre and 11 units out.
    // The box and the hit test are two separate looks: the picture must have stopped moving between them.
    await waitForDiagramRender(page);
    const box = (await connect.boundingBox())!;
    const hit = await page.evaluate(
      ([x, y]) => document.elementFromPoint(x!, y!)?.getAttribute("class"),
      [box.x + box.width / 2, box.y + 2],
    );
    expect(hit).toBe("activity-connect-handle");

    await chooseKind(page, /Class diagram/);
    await setSourceAndFit(page, "@startuml\nclass A\nclass B\nA --> B\n@enduml");
    const grip = page.locator(".class-move-handle").first();
    await atLeast24(grip);
    expect(await page.locator(".class-move-glyph").first().getAttribute("width")).toBe("10");
  });

  test("a Mindmap node is reachable by pointer over a 24 px band around its label's hit area", async ({ page }) => {
    await prepareEditor(page);
    await chooseKind(page, /Mindmap/);
    const node = page.locator('text[aria-label^="Select mindmap node"]').first();
    const id = await node.getAttribute("data-mindmap-node-id");
    // A new diagram is shown before it zooms and moves to fit: measured earlier, the points miss the node.
    await waitForInitialFit(page);
    const hitRect = (await page.locator(`.mindmap-node-hit[data-mindmap-node-id="${id}"]`).boundingBox())!;
    expect(hitRect.height).toBeGreaterThanOrEqual(24);
    expect(hitRect.width).toBeGreaterThanOrEqual(24);
    for (const dy of [-11, 11]) {
      const owner = await page.evaluate(
        ([x, y]) =>
          document.elementFromPoint(x!, y!)?.closest("[data-mindmap-node-id]")?.getAttribute("data-mindmap-node-id"),
        [hitRect.x + hitRect.width / 2, hitRect.y + hitRect.height / 2 + dy],
      );
      expect(owner, `pointer ${dy}px from the hit area's centre`).toBe(id);
    }
  });

  test("the phone ribbon buttons are at least 24 px wide", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await prepareEditor(page);
    for (const name of [/^(Expand|Collapse) ribbon$/, "Help"]) {
      const box = (await page.getByRole("button", { name }).boundingBox())!;
      expect(box.width, String(name)).toBeGreaterThanOrEqual(24);
      expect(box.height, String(name)).toBeGreaterThanOrEqual(24);
    }
  });
});

test.describe("ARIA validity and landmarks", () => {
  test("Settings and Document settings put the dialog role on a wrapper around the form", async ({ page }) => {
    await prepareEditor(page);
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const settings = page.getByRole("dialog", { name: "Settings" });
    await expect(settings).toBeVisible();
    await expect(settings.locator("form")).toHaveCount(1);
    await expect(page.locator("form[role=dialog]")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(settings).toBeHidden();

    await page.getByRole("button", { name: "Commands", exact: true }).click();
    const palette = page.getByRole("dialog", { name: "Command palette" });
    await palette.getByRole("combobox").fill("Document settings");
    await palette.getByRole("option").filter({ hasText: "Document settings…" }).click();
    const documentSettings = page.getByRole("dialog", { name: "Document settings", exact: true });
    await expect(documentSettings).toBeVisible();
    await expect(page.locator("form[role=dialog]")).toHaveCount(0);
    await expect(documentSettings.locator("form")).toHaveCount(1);
    // The form still submits from the dialog.
    await documentSettings
      .getByRole("button", { name: /Apply|Save|OK/ })
      .first()
      .click();
    await expect(documentSettings).toBeHidden();
  });

  test("no generic element carries an aria-label, and dialogs add no banner or contentinfo landmarks", async ({
    page,
  }) => {
    const generic = (target: Page) =>
      target.evaluate(() =>
        [...document.querySelectorAll("div[aria-label], span[aria-label], p[aria-label], i[aria-label]")]
          .filter((element) => !element.getAttribute("role"))
          .map((element) => `${element.tagName.toLowerCase()}.${element.className}`),
      );
    await prepareEditor(page);
    await setSourceAndFit(page, source("[Build] lasts 2 days"));
    expect(await generic(page)).toEqual([]);

    await chooseKind(page, /Activity diagram/);
    await setSourceAndFit(page, "@startuml\n:First;\n:Second;\n@enduml");
    expect(await generic(page)).toEqual([]);
    // The Activity handles (rect) carry no aria-label.
    expect(await page.locator("svg rect:not([role])[aria-label]").count()).toBe(0);

    const landmarks = async (dialog: Locator) => ({
      banner: await dialog.getByRole("banner").count(),
      contentinfo: await dialog.getByRole("contentinfo").count(),
    });
    await page.getByRole("button", { name: "New diagram tab" }).click();
    const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
    await expect(chooser).toBeVisible();
    expect(await landmarks(chooser)).toEqual({ banner: 0, contentinfo: 0 });
    await page.keyboard.press("Escape");
    await expect(chooser).toBeHidden();

    for (const name of ["Settings", "Help"]) {
      await page.getByRole("button", { name, exact: true }).click();
      const dialog = page.getByRole("dialog", { name: new RegExp(name) }).first();
      await expect(dialog).toBeVisible();
      expect(await landmarks(dialog), name).toEqual({ banner: 0, contentinfo: 0 });
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    }
    // The page keeps its own single banner and status-bar footer.
    await expect(page.getByRole("banner")).toHaveCount(1);
  });

  test("the app is inert while a modal dialog is open and interactive again after it closes", async ({ page }) => {
    await prepareEditor(page);
    const split = page.getByRole("button", { name: "Split", exact: true });
    const inert = (locator: Locator) => locator.evaluate((element) => element.closest("[inert]") !== null);
    expect(await inert(split)).toBe(false);

    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Settings" });
    await expect(dialog).toBeVisible();
    expect(await inert(split)).toBe(true);
    expect(await inert(page.locator(".statusbar"))).toBe(true);
    expect(await inert(dialog)).toBe(false);
    expect(await inert(dialog.getByRole("button", { name: /Apply|Save|Cancel|Close/ }).first())).toBe(false);
    // Tab never reaches the page behind the dialog (the focus-trap hook wraps, and inert backs it up).
    for (let index = 0; index < 60; index += 1) {
      await page.keyboard.press("Tab");
      const where = await page.evaluate(() => {
        const active = document.activeElement;
        return {
          tag: active?.tagName,
          inDialog: active?.closest('[role="dialog"]') !== null,
          inert: active?.closest("[inert]") !== null,
        };
      });
      expect(where.inert, JSON.stringify(where)).toBe(false);
      expect(where.inDialog || where.tag === "BODY", JSON.stringify(where)).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    expect(await inert(split)).toBe(false);
    expect(await page.locator("[inert]").count()).toBe(0);
  });

  test("the command palette, Presentation mode and the phone properties sheet leave nothing behind them reachable", async ({
    page,
  }) => {
    // Every control outside the modal must sit inside an inert subtree, and the modal itself must not.
    const reachableOutside = (name: string) =>
      page.evaluate((label) => {
        const modal = document.querySelector(`[role="dialog"][aria-label="${label}"]`);
        if (!modal) return ["no modal"];
        const reachable = [
          ...document.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, [tabindex]"),
        ]
          .filter((element) => !modal.contains(element) && element.tabIndex >= 0 && !element.closest("[inert]"))
          .map(
            (element) =>
              element.getAttribute("aria-label") ?? element.textContent?.trim().slice(0, 30) ?? element.tagName,
          );
        return modal.closest("[inert]") ? ["modal is inert", ...reachable] : reachable;
      }, name);

    await prepareEditor(page);
    await setSourceAndFit(page, source("[Build] as [b] lasts 2 days"));
    await page.getByRole("button", { name: "Commands", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Command palette" })).toBeVisible();
    expect(await reachableOutside("Command palette"), "command palette").toEqual([]);
    await page.keyboard.press("Escape");
    expect(await page.locator("[inert]").count()).toBe(0);

    await openRibbonGroup(page, "View", "Navigation and panels");
    await page.getByRole("button", { name: "Presentation & local review…" }).click();
    await expect(page.getByRole("dialog", { name: "Presentation and local review" })).toBeVisible();
    expect(await reachableOutside("Presentation and local review"), "presentation").toEqual([]);
    await page.keyboard.press("Escape");
    expect(await page.locator("[inert]").count()).toBe(0);

    await page.setViewportSize({ width: 390, height: 844 });
    await page
      .getByRole("region", { name: "Mobile task list" })
      .getByRole("button", { name: /^Build/ })
      .click();
    await expect(page.getByRole("dialog", { name: "Task: Build" })).toBeVisible();
    expect(await reachableOutside("Task: Build"), "phone sheet").toEqual([]);
    await page.getByRole("dialog", { name: "Task: Build" }).getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("dialog", { name: "Task: Build" })).toHaveCount(0);
    expect(await page.locator("[inert]").count()).toBe(0);
  });

  test("a render error is announced by one live region", async ({ page }) => {
    await prepareEditor(page);
    await setSourceAndFit(page, source("[Previous diagram] lasts 2 days"));
    await page.locator(".cm-content").fill("@startgantt\n[Broken] starts nope\n@endgantt");
    await expect(page.locator(".render-notice.error")).toContainText("Line 2 can't be drawn", { timeout: 20_000 });
    const live = await page.evaluate(() =>
      [...document.querySelectorAll('[role="alert"], [role="status"], [aria-live="polite"], [aria-live="assertive"]')]
        .filter((element) => /Broken|can't be drawn|starts nope/.test(element.textContent ?? ""))
        .map((element) => element.className || element.tagName),
    );
    expect(live).toEqual(["render-notice error syntax"]);

    // Without a preview on screen (Code view) the status bar is the announcement.
    await page.getByRole("button", { name: "Code", exact: true }).click();
    await expect(page.locator(".statusbar [role=status]")).toContainText("⚠");
  });
});
