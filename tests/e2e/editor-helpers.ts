import { expect, type Locator, type Page } from "@playwright/test";

export const source = (body: string) => `@startgantt\nProject starts 2026-09-01\n${body}\n@endgantt`;

export async function prepareEditor(page: Page) {
  await page.goto("/");
  const onboarding = page.getByRole("dialog", { name: "Welcome to PlantUML Ultimate" });
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await Promise.race([onboarding.waitFor({ state: "visible" }), chooser.waitFor({ state: "visible" })]);
  if (await onboarding.isVisible()) {
    // Tests need the Code view, which basic mode hides; opt into advanced mode during onboarding.
    await onboarding.getByRole("radio", { name: "Diagram + code" }).check();
    await onboarding.getByRole("button", { name: "Get started" }).click();
  }
  await expect(chooser).toBeVisible();
  await chooser.getByRole("button", { name: "Gantt diagram" }).click();
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
  if ((page.viewportSize()?.width ?? 1280) <= 600)
    await page
      .getByRole("navigation", { name: "View mode" })
      .getByRole("button", { name: "Code", exact: true })
      .click();
  await expect(page.locator(".cm-content")).toBeVisible();
  await expect(page.locator(".statusbar")).toContainText("Autosaved in this browser");
  const closeInspector = page.getByRole("button", { name: "Close project inspector" });
  if (await closeInspector.isVisible()) await closeInspector.click();
}

export async function readEditorSource(page: Page) {
  return page.evaluate(async () => {
    const modulePath = "/node_modules/.vite/deps/@codemirror_view.js";
    const { EditorView } = await import(modulePath);
    return EditorView.findFromDOM(document.querySelector(".cm-editor"))?.state.doc.toString() ?? "";
  });
}

/** The text selected in the source editor, whether or not the editor has focus. */
export async function readEditorSelection(page: Page) {
  return page.evaluate(async () => {
    const modulePath = "/node_modules/.vite/deps/@codemirror_view.js";
    const { EditorView } = await import(modulePath);
    const state = EditorView.findFromDOM(document.querySelector(".cm-editor"))?.state;
    return state?.sliceDoc(state.selection.main.from, state.selection.main.to) ?? "";
  });
}

export async function fillSource(page: Page, value: string, _visibleText?: string) {
  value = value.replace(/\r\n?/g, "\n");
  const editor = page.locator(".cm-content");
  for (let attempt = 0; attempt < 3; attempt += 1) {
    // Insert through CodeMirror's keyboard input path. WebKit's contenteditable fill can add a trailing line.
    await editor.focus();
    await editor.press("ControlOrMeta+a");
    await page.keyboard.insertText(value);
    try {
      await expect.poll(() => readEditorSource(page), { timeout: 2_000 }).toBe(value.replace(/\r\n/g, "\n"));
      return;
    } catch {
      // CodeMirror can reject a synthetic replacement while it is reconciling a previous transaction.
    }
  }
  await expect.poll(() => readEditorSource(page)).toBe(value.replace(/\r\n/g, "\n"));
}

/**
 * Opens the source fix suggestions with Ctrl/Cmd+. once they exist for the current source. The editor refreshes its
 * quick fixes in a transition after a keystroke and renders the picker only when it has fixes for the exact source,
 * so a shortcut sent straight after typing is ignored (and a following Enter would then type a newline instead).
 */
export async function openSourceFixes(page: Page, editor: Locator) {
  await expect(page.locator("details.source-fixes")).toBeAttached({ timeout: 45_000 });
  await editor.press("ControlOrMeta+.");
}

export async function setSource(page: Page, value: string) {
  await fillSource(page, value);
  await waitForDiagramRender(page);
  // A cold renderer may spend 15s starting and up to 30s rendering before
  // reporting its own bounded failure, particularly on WebKit.
  await expect(page.locator(".diagram svg")).toBeVisible({ timeout: 45_000 });
  await expect(page.locator(".diagram svg")).not.toContainText("Syntax Error");
}

/**
 * setSource for specs that measure the diagram and then drag in it. The default template's first automatic fit can
 * still land after the new source has rendered (slow on a loaded CI runner and under coverage instrumentation), and
 * then the bars move and rescale under a pointer that was aimed at the old geometry.
 */
export async function setSourceAndFit(page: Page, value: string) {
  await setSource(page, value);
  await waitForInitialFit(page);
}

export async function waitForDiagramRender(page: Page) {
  // Idle can still describe the retained SVG during the next render debounce.
  await expect(page.locator(".statusbar")).toContainText("Preview up to date", { timeout: 45_000 });
  await expect(page.locator(".preview[data-render-status]")).toHaveAttribute("data-render-status", "idle", {
    timeout: 45_000,
  });
  // Initial fitting commits after the SVG render; measure drag targets after that layout update.
  await settleDiagramZoom(page);
}

/** Waits two frames and for every running diagram animation (the zoom transition) to finish. */
export async function settleDiagramZoom(page: Page) {
  await page.evaluate(async () => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    await Promise.all(
      [...document.querySelectorAll(".diagram")].flatMap((diagram) =>
        diagram.getAnimations().map((animation) => animation.finished.catch(() => undefined)),
      ),
    );
  });
}

/**
 * Closes the document navigator and waits for the diagram to stop moving. The wider pane refits an automatically
 * fitted diagram a few frames later, with a zoom transition. A right-click aimed before it ends presses on a bar
 * but opens its context menu on the empty space the bar has just left.
 */
export async function closeDocumentNavigator(page: Page) {
  await page.getByRole("button", { name: "Close document navigator" }).click();
  await waitForDiagramRender(page);
  // The refit starts after the resize is observed, so no animation can be running yet: wait for the diagram to
  // hold still over several frames.
  await page.evaluate(async () => {
    let previous = "";
    for (let stillFrames = 0; stillFrames < 5;) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const diagram = document.querySelector(".diagram");
      const { x, y, width, height } = diagram?.getBoundingClientRect() ?? new DOMRect();
      const current = `${x} ${y} ${width} ${height}`;
      stillFrames = diagram && current === previous && !diagram.getAnimations().length ? stillFrames + 1 : 0;
      previous = current;
    }
  });
}

/**
 * Waits for the first automatic fit of the open document. The default template and any later source arrive as
 * separate SVGs, and the fit lands a few frames after the first: measuring a drag target before that point
 * measures a diagram that is about to move. The app sets data-initial-fit on the viewport when the fit has landed.
 */
export async function waitForInitialFit(page: Page) {
  await expect(page.locator(".preview-viewport[data-initial-fit='done']")).toHaveCount(1, { timeout: 45_000 });
  await settleDiagramZoom(page);
}

/**
 * Zoom is in natural-size units, so small diagrams render small and open inspectors do not shrink the diagram.
 * Fit before pointer interactions that need targets large enough and inside the visible pane.
 */
export async function fitDiagram(page: Page) {
  await page.getByRole("button", { name: "Fit diagram", exact: true }).click();
  await settleDiagramZoom(page);
}

export async function openRibbonGroup(page: Page, category: "Edit" | "Insert" | "Plan" | "View", label: string) {
  await page.getByRole("tab", { name: category, exact: true }).click();
  const summary = page.locator(".ribbon-group > summary").filter({ hasText: label });
  if (
    (await summary.isVisible()) &&
    !(await summary.evaluate((node) => (node.parentElement as HTMLDetailsElement).open))
  )
    await summary.click();
}

export async function openAddDialog(page: Page, item: "Task…" | "Milestone…" | "Divider…") {
  await openRibbonGroup(page, "Insert", "Insert elements");
  await page.getByRole("button", { name: item, exact: true }).click();
}

export async function linkedDiagramMenu(page: Page) {
  await openRibbonGroup(page, "Plan", "Linked diagrams");
  return page.getByRole("group", { name: "Linked diagrams", exact: true });
}

export async function pointInText(page: Page, lineIndex: number, needle: string) {
  return page
    .locator(".cm-content .cm-line")
    .nth(lineIndex)
    .evaluate((line, searched) => {
      const fullText = line.textContent ?? "";
      const target = fullText.indexOf(searched);
      if (target < 0) throw new Error(`Could not find ${searched}`);
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      let offset = target + Math.max(1, Math.floor(searched.length / 2));
      let node: Node | null = walker.nextNode();
      while (node) {
        const length = node.textContent?.length ?? 0;
        if (offset <= length) {
          const range = document.createRange();
          range.setStart(node, offset);
          range.setEnd(node, Math.min(length, offset + 1));
          const rect = range.getBoundingClientRect();
          return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        }
        offset -= length;
        node = walker.nextNode();
      }
      throw new Error(`Could not locate ${searched}`);
    }, needle);
}

/** Opens the preview toolbar's "More view options" menu and returns it. */
export async function openPreviewMenu(page: Page) {
  const trigger = page.locator(".preview-tools").getByRole("button", { name: "More view options", exact: true });
  await expect(trigger).toBeVisible();
  if ((await trigger.getAttribute("aria-expanded")) !== "true") await trigger.click();
  const menu = page.getByRole("menu", { name: "More view options" });
  await expect(menu).toBeVisible();
  return menu;
}

/** Runs a command from the preview toolbar's More menu (Ask AI…, Show selected, Go to today…). */
export async function clickPreviewMenuItem(page: Page, name: string | RegExp) {
  const menu = await openPreviewMenu(page);
  await menu.locator('[role^="menuitem"]', { hasText: name }).click();
}

export async function openDiagramOptions(page: Page) {
  const panel = page.locator(".gantt-options");
  if (await panel.isVisible()) return;
  const menu = await openPreviewMenu(page);
  await menu.getByRole("menuitemcheckbox", { name: /^Diagram options/ }).click();
  await expect(panel).toBeVisible();
}
