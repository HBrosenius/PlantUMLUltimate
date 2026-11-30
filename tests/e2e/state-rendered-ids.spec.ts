import { expect, test, type Page } from "./coverage";
import { prepareEditor, readEditorSource, setSource } from "./editor-helpers";

// There is no State kind yet (slice S2), so the state source is previewed in a Class tab: Class diagrams are laid
// out by Graphviz like State, and the preview shows the engine's SVG. What is checked is the engine's markup and
// the DOM-only resolver, not a state preview.
async function createClassTab(page: Page) {
  await page.getByRole("button", { name: "New diagram tab", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Choose a diagram type" });
  await dialog.getByRole("button", { name: /Class diagram/ }).click();
  await dialog.getByRole("button", { name: "Create diagram", exact: true }).click();
  await expect(dialog).toBeHidden();
}

/** Records what the state id resolver says about the shape under the next real click. */
async function recordNextClick(page: Page) {
  await page.evaluate(async () => {
    const modulePath = "/src/state-rendered-ids.ts";
    const { stateRenderedTarget } = await import(modulePath);
    const slot = window as unknown as { __stateClick?: unknown };
    slot.__stateClick = undefined;
    document.addEventListener(
      "click",
      (event) => {
        slot.__stateClick = stateRenderedTarget(event.target as Element) ?? null;
      },
      { capture: true, once: true },
    );
  });
}
const recorded = (page: Page) => page.evaluate(() => (window as unknown as { __stateClick?: unknown }).__stateClick);

test("clicking a rendered state diagram shape resolves to its source name, scope and transition", async ({ page }) => {
  test.setTimeout(90_000);
  await prepareEditor(page);
  await createClassTab(page);
  const lines = [
    "@startuml",
    "state Idle",
    "state Outer {",
    "  state Inner",
    "}",
    "[*] --> Idle",
    "Idle --> Inner : start",
    "@enduml",
  ];
  await setSource(page, lines.join("\n"));
  const svg = page.locator(".diagram svg").first();
  await expect(svg.locator('g.entity[data-qualified-name="Outer.Inner"]')).toHaveCount(1, { timeout: 45_000 });

  // The engine's own markup names the state; no label matching is involved.
  await recordNextClick(page);
  await svg.locator('g.entity[data-qualified-name="Idle"]').locator("rect, path").first().dispatchEvent("click");
  expect(await recorded(page)).toMatchObject({ kind: "state", name: "Idle", path: [], sourceLine: 1 });

  await recordNextClick(page);
  await svg.locator('g.entity[data-qualified-name="Outer.Inner"]').locator("rect, path").first().dispatchEvent("click");
  expect(await recorded(page)).toMatchObject({ kind: "state", name: "Inner", path: ["Outer"], sourceLine: 3 });

  await recordNextClick(page);
  await svg.locator("g.start_entity").first().locator("circle").first().dispatchEvent("click");
  expect(await recorded(page)).toMatchObject({ kind: "pseudo", pseudo: "initial", name: "[*]", path: [] });

  // The second transition of the source, Idle --> Inner. Its line is the line of the user's source.
  await recordNextClick(page);
  await svg.locator("g.link").nth(1).locator("path").first().dispatchEvent("click");
  expect(await recorded(page)).toMatchObject({
    kind: "transition",
    from: "Idle",
    to: "Inner",
    index: 1,
    pairIndex: 0,
    sourceLine: 6,
  });
  expect((await readEditorSource(page)).split("\n")[6]).toBe("Idle --> Inner : start");
});
