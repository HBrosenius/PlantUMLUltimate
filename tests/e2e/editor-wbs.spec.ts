import {
  openRibbonGroup,
  fitDiagram,
  pointInText,
  prepareEditor,
  setSource,
  waitForDiagramRender,
  waitForInitialFit,
} from "./editor-helpers";
import { expect, test } from "./coverage";

test.beforeEach(async ({ page }) => {
  await prepareEditor(page);
});

test("highlights, finds, and renames WBS node aliases", async ({ page }) => {
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "WBS diagram" })
    .click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "Create diagram", exact: true })
    .click();
  await setSource(
    page,
    "@startwbs\n*(project) Project\n**(plan) Plan\n**(deliver) Deliver\nplan -> deliver #Blue\n@endwbs",
  );

  const aliasReference = await pointInText(page, 4, "plan");
  await page.mouse.click(aliasReference.x, aliasReference.y);
  await expect(page.locator(".cm-symbol-reference")).toHaveCount(3);
  await expect(page.getByRole("complementary", { name: "WBS node inspector" })).toHaveCount(0);
  await page.mouse.click(aliasReference.x, aliasReference.y, { button: "right" });
  await page.getByRole("menuitem", { name: "Find references" }).click();
  const references = page.getByRole("complementary", { name: "References for plan" });
  await expect(references).toContainText("3 occurrences");
  await references.getByRole("button", { name: "Close references" }).click();

  await page.mouse.click(aliasReference.x, aliasReference.y, { button: "right" });
  await page.getByRole("menuitem", { name: "Rename…" }).click();
  const rename = page.getByRole("dialog", { name: "Rename WBS node alias" });
  await expect(rename).toContainText("2 semantic occurrences");
  await rename.getByLabel("New name").fill("planning");
  await rename.getByRole("button", { name: "Rename" }).click();
  await expect(page.locator(".cm-content")).toContainText("**(planning) Plan");
  await expect(page.locator(".cm-content")).toContainText("planning -> deliver #Blue");
});

test("creates and visually edits a WBS diagram", async ({ page, browserName }) => {
  test.skip(
    browserName === "webkit",
    "WebKit automation does not preserve SVG pointer identity across compound WBS drags",
  );
  test.setTimeout(60_000);
  await page.getByRole("button", { name: "New diagram tab" }).click();
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  const choice = chooser.getByRole("button", { name: "WBS diagram" });
  await expect(choice.getByText("Beta", { exact: true })).toHaveCount(0);
  await choice.click();
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
  await setSource(page, "@startwbs\n* Project\n** Discovery\n** Design\n** Delivery\n@endwbs");
  await expect(page.getByRole("region", { name: "WBS diagram preview" })).toBeVisible();
  await expect(page.locator(".cm-content")).toContainText("@startwbs");
  await expect(page.locator(".wbs-diagram svg")).toBeVisible({ timeout: 20_000 });
  const design = page.locator("[data-wbs-node-id]").filter({ hasText: "Design" }).first();
  await expect(design).toBeVisible();
  await design.focus();
  await page.keyboard.press("Enter");
  const inspector = page.getByRole("complementary", { name: "WBS node inspector" });
  await inspector.getByLabel("Label").fill("Experience design");
  await inspector.getByLabel("Label").blur();
  await expect(page.locator(".cm-content")).toContainText("** Experience design");
  await inspector.getByLabel("Background color", { exact: true }).fill("LightBlue");
  await inspector.getByLabel("Background color", { exact: true }).blur();
  await expect(page.locator(".cm-content")).toContainText("**[#LightBlue] Experience design");
  await inspector.getByLabel("Text color", { exact: true }).fill("DarkBlue");
  await inspector.getByLabel("Text color", { exact: true }).blur();
  await expect(page.locator(".cm-content")).toContainText("**[#LightBlue] <color:#DarkBlue>Experience design</color>");
  // Measure the nodes only once the preview for that edit has been installed; a box taken from the
  // previous SVG goes stale (or null) when the new one replaces it mid-drag.
  await waitForDiagramRender(page);
  const movedDesign = page.locator("text[data-wbs-node-id]", { hasText: "Experience design" }).first();
  const discovery = page.locator("text[data-wbs-node-id]", { hasText: "Discovery" }).first();
  const from = await movedDesign.boundingBox();
  const to = await discovery.boundingBox();
  expect(from).not.toBeNull();
  expect(to).not.toBeNull();
  await page.keyboard.down("Shift");
  await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2);
  await page.mouse.down();
  await page.mouse.move(to!.x + to!.width / 2, to!.y + to!.height / 2, { steps: 8 });
  await expect(page.locator(".wbs-drag-preview")).toContainText("Experience design");
  await expect(page.locator(".wbs-drag-preview")).toContainText("Place before Discovery");
  await expect(page.locator(".wbs-placement-before")).toBeVisible();
  await page.mouse.up();
  await page.keyboard.up("Shift");
  await expect
    .poll(() => page.locator(".cm-content").innerText())
    .toMatch(/\*\*\[#LightBlue\] <color:#DarkBlue>Experience design<\/color>[\s\S]*\*\* Discovery/);
  const wbsPreview = page.getByRole("region", { name: "WBS diagram preview" });
  await expect(wbsPreview).toHaveAttribute("data-render-status", "idle");
  // At natural size the tree is wider than the pane beside the inspector; fit so Delivery is in view.
  await fitDiagram(page);
  const delivery = page.locator("text[data-wbs-node-id]", { hasText: "Delivery" }).first();
  const newParent = page.locator("text[data-wbs-node-id]", { hasText: "Discovery" }).first();
  const deliveryBox = await delivery.boundingBox();
  const parentBox = await newParent.boundingBox();
  expect(deliveryBox).not.toBeNull();
  expect(parentBox).not.toBeNull();
  await page.mouse.move(deliveryBox!.x + deliveryBox!.width / 2, deliveryBox!.y + deliveryBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(parentBox!.x + parentBox!.width / 2, parentBox!.y + parentBox!.height / 2, { steps: 8 });
  await expect(page.locator(".wbs-drag-preview")).toContainText("Move inside Discovery");
  await expect(page.locator(".wbs-placement-inside")).toBeVisible();
  await page.mouse.up();
  await expect.poll(() => page.locator(".cm-content").innerText()).toMatch(/\*\* Discovery[\s\S]*\*\*\* Delivery/);
  await openRibbonGroup(page, "Insert", "Insert elements");
  await page.getByRole("button", { name: "WBS node…" }).click();
  const add = page.getByRole("dialog", { name: "Add WBS node" });
  await add.getByLabel("Label").fill("Operations");
  await add.getByLabel("Position").selectOption("child");
  await add.getByRole("button", { name: "Add node" }).click();
  await expect(page.locator(".cm-content")).toContainText("Operations");
  await expect(wbsPreview).toHaveAttribute("data-render-status", "idle");
  const connectionSource = page.locator("text[data-wbs-node-id]", { hasText: "Discovery" }).first();
  await connectionSource.focus();
  await page.keyboard.press("Enter");
  const connectHandle = page.locator('[aria-label="Drag to connect Discovery"]');
  await expect(connectHandle).toBeVisible();
  const connectFrom = await connectHandle.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  });
  const connectTo = await page
    .getByRole("button", { name: "Select WBS node Experience design" })
    .evaluate((element) => {
      const box = element.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    });
  await page.mouse.move(connectFrom.x, connectFrom.y);
  await page.mouse.down();
  await page.mouse.move(connectTo.x, connectTo.y, { steps: 8 });
  await expect(page.locator(".wbs-connection-preview")).toHaveCount(1);
  await page.mouse.up();
  await expect(page.locator(".cm-content")).toContainText("discovery -> experience_design");
  await expect(wbsPreview).toHaveAttribute("data-render-status", "idle");
  await expect(page.locator(".wbs-diagram svg")).not.toContainText("Syntax Error");
  const secondSource = page.locator("text[data-wbs-node-id]", { hasText: "Delivery" }).first();
  await secondSource.focus();
  await page.keyboard.press("Enter");
  const secondHandle = page.locator('[aria-label="Drag to connect Delivery"]');
  await expect(secondHandle).toHaveCount(1);
  const secondFrom = await secondHandle.boundingBox();
  const secondTo = await page.getByRole("button", { name: "Select WBS node Experience design" }).boundingBox();
  expect(secondFrom).not.toBeNull();
  expect(secondTo).not.toBeNull();
  await page.mouse.move(secondFrom!.x + secondFrom!.width / 2, secondFrom!.y + secondFrom!.height / 2);
  await page.mouse.down();
  await page.mouse.move(secondTo!.x + secondTo!.width / 2, secondTo!.y + secondTo!.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator(".cm-content")).toContainText("delivery -> experience_design");
  await expect(wbsPreview).toHaveAttribute("data-render-status", "idle");
  await expect(page.locator(".wbs-relationship-hit")).toHaveCount(2);
  const firstArrow = page.getByRole("button", { name: "Select WBS arrow from discovery to experience_design" });
  await firstArrow.focus();
  await page.keyboard.press("Enter");
  const arrowInspector = page.getByRole("complementary", { name: "WBS arrow inspector" });
  await expect(page.locator(".wbs-relationship-endpoint")).toHaveCount(2);
  const fromEndpoint = page.getByRole("button", { name: "Drag from end of WBS arrow" });
  const stationaryToX = await page.getByRole("button", { name: "Drag to end of WBS arrow" }).getAttribute("cx");
  const stationaryToY = await page.getByRole("button", { name: "Drag to end of WBS arrow" }).getAttribute("cy");
  const fromEndpointBox = await fromEndpoint.boundingBox();
  const operationsTarget = await page
    .locator("text[data-wbs-node-id]", { hasText: "Operations" })
    .first()
    .boundingBox();
  expect(fromEndpointBox).not.toBeNull();
  expect(operationsTarget).not.toBeNull();
  await page.mouse.move(
    fromEndpointBox!.x + fromEndpointBox!.width / 2,
    fromEndpointBox!.y + fromEndpointBox!.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    operationsTarget!.x + operationsTarget!.width / 2,
    operationsTarget!.y + operationsTarget!.height / 2,
    { steps: 8 },
  );
  await expect(page.locator(".wbs-connection-preview")).toHaveAttribute("x1", stationaryToX!);
  await expect(page.locator(".wbs-connection-preview")).toHaveAttribute("y1", stationaryToY!);
  await page.mouse.up();
  await expect(page.locator(".cm-content")).toContainText("operations -> experience_design");
  await expect(wbsPreview).toHaveAttribute("data-render-status", "idle");
  const toEndpoint = page.getByRole("button", { name: "Drag to end of WBS arrow" });
  const toEndpointBox = await toEndpoint.boundingBox();
  const deliveryTarget = await page.locator("text[data-wbs-node-id]", { hasText: "Delivery" }).first().boundingBox();
  expect(toEndpointBox).not.toBeNull();
  expect(deliveryTarget).not.toBeNull();
  await page.mouse.move(toEndpointBox!.x + toEndpointBox!.width / 2, toEndpointBox!.y + toEndpointBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(deliveryTarget!.x + deliveryTarget!.width / 2, deliveryTarget!.y + deliveryTarget!.height / 2, {
    steps: 8,
  });
  await page.mouse.up();
  await expect(page.locator(".cm-content")).toContainText("operations -> delivery");
  await expect(wbsPreview).toHaveAttribute("data-render-status", "idle");
  await expect(arrowInspector.getByRole("button", { name: "Apply" })).toHaveCount(0);
  await arrowInspector.getByLabel("Arrow color", { exact: true }).fill("DarkGreen");
  await arrowInspector.getByLabel("Arrow color", { exact: true }).press("Tab");
  await expect(page.locator(".cm-content")).toContainText("operations -> delivery #DarkGreen");
  await arrowInspector.getByRole("button", { name: "Delete arrow" }).click();
  await expect(page.locator(".cm-content")).not.toContainText("operations -> delivery");
  await expect(page.locator(".cm-content")).toContainText("delivery -> experience_design");
  await openRibbonGroup(page, "View", "Diagram settings");
  await page.getByRole("button", { name: "Diagram settings", exact: true }).click();
  const settings = page.getByRole("complementary", { name: "WBS settings" });
  await expect(settings.getByRole("button", { name: "Apply" })).toHaveCount(0);
  await settings.getByLabel("Diagram title").fill("Delivery breakdown");
  await settings.getByLabel("Diagram title").press("Enter");
  await expect(page.locator(".cm-content")).toContainText("title Delivery breakdown");
});

test("reorders a WBS branch and moves it from left to right with one drag", async ({ page }) => {
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "WBS diagram" })
    .click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "Create diagram", exact: true })
    .click();
  await setSource(page, "@startwbs\n* Project\n-- Research\n++ Delivery\n@endwbs");
  await waitForInitialFit(page);

  const research = page.locator("text[data-wbs-node-id]", { hasText: "Research" }).first();
  const delivery = page.locator("text[data-wbs-node-id]", { hasText: "Delivery" }).first();
  const researchId = await research.getAttribute("data-wbs-node-id");
  const deliveryId = await delivery.getAttribute("data-wbs-node-id");
  const from = await page.locator(`.wbs-node-hit[data-wbs-node-id="${researchId}"]`).boundingBox();
  const to = await page.locator(`.wbs-node-hit[data-wbs-node-id="${deliveryId}"]`).boundingBox();
  expect(from).not.toBeNull();
  expect(to).not.toBeNull();
  // Start in the hit area's padding rather than on the SVG text. WebKit otherwise
  // starts a native text selection and never delivers the pointer drag to React.
  await page.mouse.move(from!.x + 4, from!.y + from!.height / 2);
  await page.mouse.down();
  await page.mouse.move(to!.x + to!.width / 2, to!.y + 1, { steps: 8 });
  await expect(page.locator(".wbs-drag-preview")).toContainText("Place before Delivery on the right");
  await expect(page.locator(".wbs-placement-before")).toBeVisible();
  await page.mouse.up();

  await expect.poll(() => page.locator(".cm-content").innerText()).toMatch(/\+\+ Research[\s\S]*\+\+ Delivery/);
});

test("moves a WBS branch to the left by dropping in empty space beside the root", async ({ page }) => {
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "WBS diagram" })
    .click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "Create diagram", exact: true })
    .click();
  await setSource(page, "@startwbs\n* Project\n++ Research\n++ Delivery\n@endwbs");
  await waitForInitialFit(page);

  const research = page.locator("text[data-wbs-node-id]", { hasText: "Research" }).first();
  const root = page.locator("text[data-wbs-node-id]", { hasText: "Project" }).first();
  const svg = page.locator(".wbs-diagram svg");
  const researchId = await research.getAttribute("data-wbs-node-id");
  const rootId = await root.getAttribute("data-wbs-node-id");
  const from = await page.locator(`.wbs-node-hit[data-wbs-node-id="${researchId}"]`).boundingBox();
  const rootBox = await page.locator(`.wbs-node-hit[data-wbs-node-id="${rootId}"]`).boundingBox();
  const svgBox = await svg.boundingBox();
  expect(from).not.toBeNull();
  expect(rootBox).not.toBeNull();
  expect(svgBox).not.toBeNull();
  await page.mouse.move(from!.x + 4, from!.y + from!.height / 2);
  await page.mouse.down();
  await page.mouse.move(svgBox!.x + 8, rootBox!.y + rootBox!.height / 2, { steps: 8 });
  await expect(page.locator(".wbs-drag-preview")).toContainText(
    /Move (?:to the left side of Project|inside Project on the left)/,
  );
  await expect(page.locator(".wbs-placement-side, .wbs-placement-inside")).toBeVisible();
  await page.mouse.up();

  await expect(page.locator(".cm-content")).toContainText("-- Research");
});

test("edits and clears a WBS node link", async ({ page }) => {
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "WBS diagram" })
    .click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "Create diagram", exact: true })
    .click();
  await setSource(page, "@startwbs\n* Project\n** Plan\n@endwbs");
  const plan = page.locator("[data-wbs-node-id]").filter({ hasText: "Plan" }).first();
  await plan.focus();
  await page.keyboard.press("Enter");
  const inspector = page.getByRole("complementary", { name: "WBS node inspector" });
  await inspector.getByLabel("Link URL").fill("https://example.com/plan");
  await inspector.getByLabel("Link URL").blur();
  await expect(page.locator(".cm-content")).toContainText("[[https://example.com/plan Plan]]");
  await expect(page.locator(".wbs-diagram svg")).not.toContainText("Syntax Error");

  await plan.focus();
  await page.keyboard.press("Enter");
  await expect(inspector.getByLabel("Link URL")).toHaveValue("https://example.com/plan");
  await inspector.getByLabel("Link URL").fill("");
  await inspector.getByLabel("Link URL").blur();
  await expect(page.locator(".cm-content")).toContainText("** Plan");
  await expect(page.locator(".cm-content")).not.toContainText("[[");
});

test("edits and clears a WBS node icon", async ({ page }) => {
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "WBS diagram" })
    .click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "Create diagram", exact: true })
    .click();
  await setSource(page, "@startwbs\n* Project\n** Plan\n@endwbs");
  const plan = page.locator("[data-wbs-node-id]").filter({ hasText: "Plan" }).first();
  await plan.focus();
  await page.keyboard.press("Enter");
  const inspector = page.getByRole("complementary", { name: "WBS node inspector" });
  await inspector.getByLabel("Icon", { exact: true }).fill("&home");
  await inspector.getByLabel("Icon", { exact: true }).blur();
  await expect(page.locator(".cm-content")).toContainText("<&home> Plan");
  await waitForDiagramRender(page);
  await expect(page.locator(".render-error")).toHaveCount(0);
  await expect(page.locator(".wbs-diagram svg")).not.toContainText("Syntax Error");

  await plan.focus();
  await page.keyboard.press("Enter");
  await expect(inspector.getByLabel("Icon", { exact: true })).toHaveValue("&home");
  await inspector.getByLabel("Icon", { exact: true }).fill("");
  await inspector.getByLabel("Icon", { exact: true }).blur();
  await expect(page.locator(".cm-content")).toContainText("** Plan");
  await expect(page.locator(".cm-content")).not.toContainText("<&home>");
  await inspector.getByRole("button", { name: "Undo last change", exact: true }).click();
  await expect(page.locator(".cm-content")).toContainText("<&home> Plan");
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(page.locator(".cm-content")).toContainText("** Plan");
  await expect(page.locator(".cm-content")).not.toContainText("<&home>");
});

test("has no Stereotype field, and preserves an existing stereotype set via source", async ({ page }) => {
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "WBS diagram" })
    .click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "Create diagram", exact: true })
    .click();
  await setSource(page, "@startwbs\n* Project\n** Plan <<phase>>\n@endwbs");
  const plan = page.locator("[data-wbs-node-id]").filter({ hasText: "Plan" }).first();
  await plan.focus();
  await page.keyboard.press("Enter");
  const inspector = page.getByRole("complementary", { name: "WBS node inspector" });
  await expect(inspector.getByLabel("Stereotype")).toHaveCount(0);
  await inspector.getByLabel("Label").fill("Planning");
  await inspector.getByLabel("Label").blur();
  await expect(page.locator(".cm-content")).toContainText("** Planning <<phase>>");
});

test("picks a built-in icon from the searchable gallery instead of typing it", async ({ page }) => {
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "WBS diagram" })
    .click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "Create diagram", exact: true })
    .click();
  await setSource(page, "@startwbs\n* Project\n** Plan\n@endwbs");
  const plan = page.locator("[data-wbs-node-id]").filter({ hasText: "Plan" }).first();
  await plan.focus();
  await page.keyboard.press("Enter");
  const inspector = page.getByRole("complementary", { name: "WBS node inspector" });
  await inspector.getByRole("button", { name: "Choose a built-in icon from a gallery" }).click();
  const gallery = inspector.locator(".icon-field-panel");
  await gallery.getByPlaceholder("Search icons…").fill("beaker");
  await gallery.getByRole("button", { name: "beaker", exact: true }).click();
  await expect(inspector.getByLabel("Icon", { exact: true })).toHaveValue("&beaker");
  await expect(page.locator(".cm-content")).toContainText("<&beaker> Plan");
  await expect(page.locator(".wbs-diagram svg")).not.toContainText("Syntax Error");
});

test("edits a WBS node label into and out of a multiline shape", async ({ page }) => {
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "WBS diagram" })
    .click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "Create diagram", exact: true })
    .click();
  await setSource(page, "@startwbs\n* Project\n** Plan\n@endwbs");
  const plan = page.locator("[data-wbs-node-id]").filter({ hasText: "Plan" }).first();
  await plan.focus();
  await page.keyboard.press("Enter");
  const inspector = page.getByRole("complementary", { name: "WBS node inspector" });
  await inspector.getByLabel("Label").fill("Line one\nLine two");
  await inspector.getByLabel("Label").blur();
  await expect(page.locator(".cm-content")).toContainText("**: Line one");
  await expect(page.locator(".cm-content")).toContainText("Line two;");
  await expect(page.locator(".wbs-diagram svg")).not.toContainText("Syntax Error");

  const replan = page.locator("[data-wbs-node-id]").filter({ hasText: "Line one" }).first();
  await replan.focus();
  await page.keyboard.press("Enter");
  await expect(inspector.getByLabel("Label")).toHaveValue("Line one\nLine two");
  await inspector.getByLabel("Label").fill("Plan");
  await inspector.getByLabel("Label").blur();
  await expect(page.locator(".cm-content")).toContainText("** Plan");
  await expect(page.locator(".cm-content")).not.toContainText("Line two;");
});

test("reorders and connects WBS nodes with the keyboard", async ({ page }) => {
  await page.getByRole("button", { name: "New diagram tab" }).click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "WBS diagram" })
    .click();
  await page
    .getByRole("dialog", { name: "Choose a diagram type" })
    .getByRole("button", { name: "Create diagram", exact: true })
    .click();
  await setSource(page, "@startwbs\n*(root) Project\n**(plan) Plan\n**(build) Build\n@endwbs");
  const build = page.getByRole("button", { name: "Select WBS node Build" });
  await build.focus();
  await page.keyboard.press("Alt+ArrowUp");
  await expect
    .poll(async () => {
      const text = await page.locator(".cm-content").innerText();
      return text.indexOf("**(build) Build") < text.indexOf("**(plan) Plan");
    })
    .toBe(true);

  const reorderedBuild = page.getByRole("button", { name: "Select WBS node Build" });
  await waitForDiagramRender(page);
  await expect(reorderedBuild).toBeFocused();
  await reorderedBuild.press("c");
  await expect(page.getByText("Choose a target and press Enter · Esc cancels")).toBeVisible();
  const plan = page.getByRole("button", { name: "Select WBS node Plan" });
  await plan.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".cm-content")).toContainText("build -> plan");
  await expect(page.getByRole("button", { name: "Select WBS node Plan" })).toBeFocused();
  await expect(page.locator(".wbs-diagram").locator("..")).not.toHaveClass(/stale-preview/);
});
