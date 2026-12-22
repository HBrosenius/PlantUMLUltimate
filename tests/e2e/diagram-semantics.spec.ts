import type { Page } from "@playwright/test";
import { expect, test } from "./coverage";
import { prepareEditor, setSource, waitForDiagramRender } from "./editor-helpers";

/**
 * Audit A1: each rendered diagram is a named group, each element is one focus target, and each relationship's name
 * says what it joins. Run on the chooser's starter diagram of every kind.
 */
const KINDS: {
  kind: string;
  chooser: RegExp;
  name: string;
  stops: number;
  relationships: string[];
}[] = [
  {
    kind: "gantt",
    chooser: /Gantt diagram/,
    name: "Gantt diagram, 5 elements, 4 relationships",
    // Five bars and four dependencies. The day cells ("highlight") are counted by the Gantt keyboard work, not here.
    stops: 9,
    relationships: ["Select dependency from Architecture to Backend", "Select dependency from Frontend to Testing"],
  },
  {
    kind: "sequence",
    chooser: /Sequence diagram/,
    name: "Sequence diagram, 2 elements, 2 relationships",
    stops: 4,
    relationships: ["Drag message Request from User to System", "Drag message Response from System to User"],
  },
  {
    kind: "usecase",
    chooser: /Use Case diagram/,
    name: "Use case diagram, 5 elements, 3 relationships",
    stops: 8,
    relationships: [
      "Select association relationship from Customer to Browse products",
      "Select include relationship from Place order to Process payment",
    ],
  },
  {
    kind: "class",
    chooser: /Class diagram/,
    name: "Class diagram, 4 elements, 2 relationships",
    stops: 6,
    relationships: [
      "Select composition relationship from Order to OrderLine",
      "Select dependency relationship from OrderRepository to Order",
    ],
  },
  {
    kind: "component",
    chooser: /Component diagram/,
    name: "Component diagram, 5 elements, 3 relationships",
    stops: 8,
    relationships: [
      "Select association relationship from Web application to Order service",
      "Select dependency relationship from Order service to Order events",
    ],
  },
  { kind: "activity", chooser: /Activity diagram/, name: "Activity diagram, 11 elements", stops: 7, relationships: [] },
  {
    kind: "wbs",
    chooser: /WBS diagram/,
    name: "WBS diagram, 2 elements, 0 relationships",
    stops: 2,
    relationships: [],
  },
  { kind: "mindmap", chooser: /Mindmap/, name: "Mindmap, 12 elements", stops: 12, relationships: [] },
  {
    kind: "c4",
    chooser: /C4 diagram/,
    name: "C4 diagram, 6 elements, 4 relationships",
    stops: 10,
    relationships: ["Select relationship from Customer to Web app", "Select relationship from API to Database"],
  },
  {
    kind: "state",
    chooser: /State diagram/,
    name: "State diagram, 4 elements, 4 relationships",
    stops: 8,
    relationships: ["Select transition from Idle to Working", "Select transition from Working to Idle"],
  },
];

/** Every focus target, whether or not it currently holds the diagram's tab stop. */
async function focusTargets(page: Page) {
  return page.evaluate(() => {
    const svg = document.querySelector(".diagram svg")!;
    return [...svg.querySelectorAll("[tabindex]")]
      .map((element) => element.getAttribute("aria-label") ?? "")
      .filter((label) => !/highlight/i.test(label));
  });
}

async function createDiagram(page: Page, chooser: RegExp) {
  await page.getByRole("button", { name: "New diagram tab" }).click();
  const picker = page.getByRole("dialog", { name: "Choose a diagram type" });
  await picker.getByRole("button", { name: chooser }).click();
  await picker.getByRole("button", { name: "Create diagram", exact: true }).click();
  await waitForDiagramRender(page);
  await expect(page.locator(".diagram svg").first()).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await prepareEditor(page);
});

for (const { kind, chooser, name, stops, relationships } of KINDS) {
  test(`${kind}: the diagram is a named group with one focus target per element and named relationships`, async ({
    page,
  }) => {
    await createDiagram(page, chooser);
    const group = page.locator(".diagram svg").first();
    await expect(group).toHaveAttribute("role", "group");
    await expect(group).toHaveAttribute("aria-label", name);
    await expect(page.getByRole("group", { name, exact: true })).toHaveCount(1);

    await expect.poll(async () => (await focusTargets(page)).length).toBe(stops);
    // Only one of them is in the Tab order (the arrow keys reach the rest); Gantt keeps a stop per task.
    if (kind !== "gantt") await expect(page.locator('.diagram svg [tabindex="0"]')).toHaveCount(1);
    const labels = await focusTargets(page);
    // The same name twice would be one element reachable twice (a participant's head and foot boxes aside, which
    // the sequence kind folds into one stop).
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels.filter((label) => /^Connect from /.test(label))).toEqual([]);
    for (const relationship of relationships) expect(labels).toContain(relationship);
  });
}

test("wbs: an arrow is named with the labels of the nodes it joins", async ({ page }) => {
  await createDiagram(page, /WBS diagram/);
  await setSource(
    page,
    "@startwbs\n*(project) Project\n**(plan) Plan work\n**(deliver) Deliver work\nplan -> deliver #Blue\n@endwbs",
  );
  await expect(page.locator(".diagram svg").first()).toHaveAttribute(
    "aria-label",
    "WBS diagram, 3 elements, 1 relationship",
  );
  await expect(page.getByRole("button", { name: "Select WBS arrow from Plan work to Deliver work" })).toHaveCount(1);
});

test("class: Enter on the single focus target of a class selects it", async ({ page }) => {
  await createDiagram(page, /Class diagram/);
  const target = page.locator('.diagram [aria-label="Select class Order"]');
  await expect(target).toHaveCount(1);
  await target.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("complementary", { name: "Class object inspector" })).toBeVisible();
});
