import { expect, test, type Page } from "./coverage";
import { prepareEditor, fillSource, setSource, waitForDiagramRender } from "./editor-helpers";

async function openDiagramOfKind(page: Page, kind: RegExp, source: string) {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab" }).click();
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await chooser.getByRole("button", { name: kind }).click();
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
  await setSource(page, source);
  await waitForDiagramRender(page);
}

const gantt = `@startgantt
Project starts 2026-12-14
[Research] as [research] lasts 5 days
[Design] as [design] lasts 5 days
[Build] as [build] lasts 5 days
[research] -> [design]
[design] -> [build]
@endgantt`;

const activeTag = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement;
    return {
      task: active?.closest("[data-task-id]")?.getAttribute("data-task-id") ?? null,
      date: active?.getAttribute("data-timeline-date") ?? null,
      header: active?.getAttribute("data-timeline-header") ?? null,
      editor: Boolean(active?.closest(".cm-editor")),
      inspector: Boolean(active?.closest("aside.task-inspector")),
      body: active === document.body,
    };
  });

test("the Gantt date strips are one tab stop each and the first bar is a few Tabs away", async ({ page }) => {
  await prepareEditor(page);
  await fillSource(page, gantt);
  const bar = page.locator('[data-task-id="research"][role="button"]').first();
  await expect(bar).toBeVisible();
  const stops = await page.locator(".diagram svg").evaluate((svg) => ({
    header: svg.querySelectorAll('[data-timeline-header="top"][tabindex="0"]').length,
    footer: svg.querySelectorAll('[data-timeline-header="bottom"][tabindex="0"]').length,
    dates: svg.querySelectorAll("[data-timeline-date]").length,
  }));
  expect(stops.dates).toBeGreaterThan(20);
  expect(stops.header).toBe(1);
  expect(stops.footer).toBe(1);
  // From the toolbar control just before the diagram, the first bar comes within a handful of Tab presses.
  await page.getByRole("button", { name: "Zoom in", exact: true }).focus();
  let presses = 0;
  while (presses < 40 && (await activeTag(page)).task !== "research") {
    await page.keyboard.press("Tab");
    presses += 1;
  }
  expect(presses).toBeLessThanOrEqual(12);
  // The footer strip comes after every task bar in tab order.
  const footerAfterBars = await page.locator(".diagram svg").evaluate((svg) => {
    const footer = svg.querySelector('[data-timeline-header="bottom"][tabindex="0"]')!;
    return [...svg.querySelectorAll("g.interaction-task[tabindex]")].every((task) =>
      Boolean(task.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING),
    );
  });
  expect(footerAfterBars).toBe(true);
});

test("arrow keys, Home and End move along a Gantt date strip and Enter still highlights", async ({ page }) => {
  await prepareEditor(page);
  await fillSource(page, gantt);
  const first = page.locator('[data-timeline-header="top"][data-timeline-date]').first();
  await first.focus();
  const startDate = (await activeTag(page)).date!;
  await page.keyboard.press("ArrowRight");
  const second = await activeTag(page);
  expect(second.header).toBe("top");
  expect(second.date).not.toBe(startDate);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowLeft");
  expect((await activeTag(page)).date).toBe(second.date);
  await page.keyboard.press("End");
  const last = await activeTag(page);
  expect(last.date! > second.date!).toBe(true);
  await page.keyboard.press("Home");
  expect((await activeTag(page)).date).toBe(startDate);
  // The roving stop follows focus: leaving and coming back lands on the day last used.
  await page.keyboard.press("ArrowRight");
  const moved = (await activeTag(page)).date;
  await page.locator('[data-task-id="research"][role="button"]').first().focus();
  await page.keyboard.press("Shift+Tab");
  expect((await activeTag(page)).date).toBe(moved);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: moved! })).toBeVisible();
});

test("Gantt bars are toggle buttons that report whether they are selected", async ({ page }) => {
  await prepareEditor(page);
  await fillSource(page, gantt);
  const bar = page.locator('[data-task-id="design"][role="button"]').first();
  const other = page.locator('[data-task-id="build"][role="button"]').first();
  await expect(bar).toHaveAttribute("aria-pressed", "false");
  await bar.press("Enter");
  await expect(bar).toHaveAttribute("aria-pressed", "true");
  await expect(other).toHaveAttribute("aria-pressed", "false");
});

test("Enter on a Gantt bar moves focus to the inspector and Escape returns it to the bar", async ({ page }) => {
  await prepareEditor(page);
  await fillSource(page, gantt);
  const bar = page.locator('[data-task-id="design"][role="button"]').first();
  await bar.focus();
  await page.keyboard.press("Enter");
  const inspector = page.getByRole("complementary", { name: "Task inspector", exact: true });
  await expect(inspector).toBeVisible();
  await expect.poll(() => activeTag(page)).toMatchObject({ inspector: true, editor: false });
  await page.keyboard.press("Escape");
  await expect(inspector).toBeHidden();
  await expect.poll(() => activeTag(page)).toMatchObject({ task: "design" });
});

test("a pointer click on a Gantt bar keeps focus out of the inspector heading", async ({ page }) => {
  await prepareEditor(page);
  await fillSource(page, gantt);
  await page.locator('[data-task-id="design"] .bar').first().click();
  await expect(page.getByRole("complementary", { name: "Task inspector", exact: true })).toBeVisible();
  expect((await activeTag(page)).inspector).toBe(false);
});

const classSource = `@startuml
class Order
class Customer
Customer --> Order : places
@enduml`;

test("Enter on a class moves focus to the inspector and Escape returns it", async ({ page }) => {
  await openDiagramOfKind(page, /Class diagram/, classSource);
  const order = page.locator('[data-class-object-type="entity"][data-class-object-id="order"][tabindex]').first();
  await order.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("aside.task-inspector").first()).toBeVisible();
  await expect.poll(() => activeTag(page)).toMatchObject({ inspector: true, editor: false });
  await page.keyboard.press("Escape");
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.closest("[data-class-object-id]") !== null))
    .toBe(true);
});

const useCaseSource = `@startuml
actor Admin
usecase "Place order" as order
Admin --> order : manages
@enduml`;

test("Enter on a use case relationship keeps focus in the page, in the inspector", async ({ page }) => {
  await openDiagramOfKind(page, /Use Case diagram/, useCaseSource);
  const arrow = page.locator('.usecase-relationship-hit[data-usecase-object-id="relationship-0"]').first();
  await arrow.focus();
  await page.keyboard.press("Enter");
  const inspector = page.getByRole("complementary", { name: "Use Case relationship inspector" });
  await expect(inspector).toBeVisible();
  await expect.poll(() => activeTag(page)).toMatchObject({ inspector: true, body: false });
  await page.keyboard.press("Escape");
  await expect(inspector).toBeHidden();
  await expect.poll(() => activeTag(page)).toMatchObject({ body: false, editor: false });
});

/** Selects an element with Enter and expects focus to land on an h2 inside the inspector that opened. */
async function expectHeadingFocus(page: Page, inspectorName: string | RegExp) {
  const inspector = page.getByRole("complementary", { name: inspectorName });
  await expect(inspector).toBeVisible();
  await expect(inspector.getByRole("heading", { level: 2 })).toHaveCount(1);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const active = document.activeElement;
        return { tag: active?.tagName, inInspector: Boolean(active?.closest("aside.task-inspector")) };
      }),
    )
    .toEqual({ tag: "H2", inInspector: true });
}

const headingKinds: {
  name: string;
  open: (page: Page) => Promise<void>;
  element: (page: Page) => ReturnType<Page["locator"]>;
  inspector: string;
}[] = [
  {
    name: "Gantt",
    open: (page) => fillSource(page, gantt),
    element: (page) => page.locator('[data-task-id="design"][role="button"]').first(),
    inspector: "Task inspector",
  },
  {
    name: "Class",
    open: (page) => openDiagramOfKind(page, /Class diagram/, classSource),
    element: (page) =>
      page.locator('[data-class-object-type="entity"][data-class-object-id="order"][tabindex]').first(),
    inspector: "Class object inspector",
  },
  {
    name: "Use Case",
    open: (page) => openDiagramOfKind(page, /Use Case diagram/, useCaseSource),
    element: (page) => page.locator('.usecase-relationship-hit[data-usecase-object-id="relationship-0"]').first(),
    inspector: "Use Case relationship inspector",
  },
  {
    name: "State",
    open: (page) => openDiagramOfKind(page, /State diagram/, "@startuml\n[*] --> Idle\nIdle --> Busy : go\n@enduml"),
    element: (page) => page.locator('.state-semantic-hit[data-state-object-id="state:Busy"]').first(),
    inspector: "State inspector",
  },
  {
    name: "Activity",
    open: (page) => openDiagramOfKind(page, /Activity diagram/, "@startuml\n:Receive order;\n:Review order;\n@enduml"),
    element: (page) => page.getByRole("button", { name: "Select action Review order" }),
    inspector: "Activity action inspector",
  },
];

for (const kind of headingKinds) {
  test(`the ${kind.name} inspector has an h2 and keyboard selection focuses it`, async ({ page }) => {
    test.setTimeout(120_000);
    if (kind.name === "Gantt") await prepareEditor(page);
    await kind.open(page);
    await kind.element(page).press("Enter");
    await expectHeadingFocus(page, kind.inspector);
  });
}
