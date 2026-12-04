import { expect, test, type Page } from "./coverage";
import { fillSource, openRibbonGroup, prepareEditor, readEditorSource } from "./editor-helpers";

/**
 * Insert → Icon… opens a searchable picker over the bundled Font Awesome 5 and Material icons. Choosing one adds
 * the includes and a macro line in one change, offline, and the diagram then renders the sprite.
 */
async function newComponentDiagram(page: Page) {
  await page.getByRole("button", { name: "New diagram tab", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Choose a diagram type" });
  await dialog.getByRole("button", { name: "Component diagram", exact: true }).click();
  await dialog.getByRole("button", { name: "Create diagram", exact: true }).click();
  await expect(dialog).toBeHidden();
}

const pngImageCount = (page: Page) =>
  page.evaluate(
    () =>
      [...document.querySelectorAll(".diagram svg image")].filter((image) =>
        (image.getAttribute("href") ?? image.getAttribute("xlink:href"))?.startsWith("data:image/png;base64,"),
      ).length,
  );

async function openPicker(page: Page) {
  await openRibbonGroup(page, "Insert", "Insert elements");
  await page.getByRole("button", { name: "Icon…", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Insert icon" });
  await expect(picker).toBeVisible();
  return picker;
}

test("the icon picker finds an icon, previews it and inserts the includes and macro", async ({ page }) => {
  test.setTimeout(120_000);
  const outside: string[] = [];
  page.on("request", (request) => {
    if (/^https?:/.test(request.url()) && !["127.0.0.1", "localhost"].includes(new URL(request.url()).hostname))
      outside.push(request.url());
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await prepareEditor(page);
  await newComponentDiagram(page);
  await fillSource(page, "@startuml\n[Web] --> [Api]\n@enduml");

  const picker = await openPicker(page);
  const search = picker.getByRole("combobox", { name: "Search icons" });
  await expect(search).toBeFocused();
  await expect(picker.getByRole("status")).toContainText(/Showing 60 of \d+ icons/);

  await search.fill("user");
  const option = picker.getByRole("option", { name: "user, Font Awesome 5 Free, CC BY 4.0", exact: true });
  await expect(option).toBeVisible();
  await expect(option.locator(".icon-picker-preview")).toHaveAttribute("data-ready", "true");
  const painted = await option
    .locator(".icon-picker-preview")
    .evaluate((node) => getComputedStyle(node).maskImage || getComputedStyle(node).webkitMaskImage);
  expect(painted).toContain("data:image/png;base64,");

  // The set filter and the separator-insensitive search.
  await picker.getByLabel("Icon set").selectOption("material");
  await expect(
    picker.getByRole("listbox", { name: "Icons" }).getByRole("option", { name: /Font Awesome 5/ }),
  ).toHaveCount(0);
  await search.fill("account circle");
  await expect(picker.getByRole("option", { name: /^account_circle, Material/ })).toBeVisible();
  await picker.getByLabel("Icon set").selectOption("devicons2");
  await search.fill("docker");
  await expect(picker.getByRole("option", { name: "docker, Devicon, MIT", exact: true })).toBeVisible();
  await picker.getByLabel("Icon set").selectOption("");
  await search.fill("user");

  // The first result is the exact name; Enter inserts it.
  await expect(
    picker.getByRole("listbox", { name: "Icons" }).getByRole("option", { selected: true }),
  ).toHaveAccessibleName("user, Font Awesome 5 Free, CC BY 4.0");
  await search.press("Enter");
  await expect(picker).toBeHidden();

  expect((await readEditorSource(page)).split("\n")).toEqual([
    "@startuml",
    "!include <tupadr3/common>",
    "!include <tupadr3/font-awesome-5/user>",
    "[Web] --> [Api]",
    'FA5_USER(user_icon, "User")',
    "@enduml",
  ]);
  await expect(page.locator(".diagram svg")).toContainText("User", { timeout: 60_000 });
  await expect.poll(() => pngImageCount(page), { timeout: 60_000 }).toBe(1);
  await expect(page.locator(".render-notice.error")).toHaveCount(0);

  // One undo takes the includes and the macro back together.
  await page.getByRole("button", { name: /^Undo/ }).first().click();
  await expect.poll(() => readEditorSource(page)).toBe("@startuml\n[Web] --> [Api]\n@enduml");

  expect(errors).toEqual([]);
  expect(outside).toEqual([]);
});

test("the icon picker inserts a Kubernetes sprite once and the diagram renders it offline", async ({ page }) => {
  test.setTimeout(120_000);
  const outside: string[] = [];
  page.on("request", (request) => {
    if (/^https?:/.test(request.url()) && !["127.0.0.1", "localhost"].includes(new URL(request.url()).hostname))
      outside.push(request.url());
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await prepareEditor(page);
  await newComponentDiagram(page);
  await fillSource(page, "@startuml\n[Web] --> [Api]\n@enduml");

  const picker = await openPicker(page);
  const search = picker.getByRole("combobox", { name: "Search icons" });
  await picker.getByLabel("Icon set").selectOption("kubernetes");
  await expect(picker.getByRole("status")).toContainText("Showing 33 of 33 icons.");
  // The label is searchable too: "service" finds the sprite named svc.
  await search.fill("service");
  const option = picker.getByRole("option", { name: "svc, Kubernetes icons, Apache 2.0", exact: true });
  await expect(option).toBeVisible();
  await expect(option.locator(".icon-picker-preview")).toHaveAttribute("data-ready", "true");
  await search.fill("pod");
  await expect(
    picker.getByRole("listbox", { name: "Icons" }).getByRole("option", { selected: true }),
  ).toHaveAccessibleName("pod, Kubernetes icons, Apache 2.0");
  await search.press("Enter");
  await expect(picker).toBeHidden();

  expect((await readEditorSource(page)).split("\n")).toEqual([
    "@startuml",
    "!include <kubernetes/k8s-sprites-unlabeled-25pct>",
    "[Web] --> [Api]",
    'rectangle "<$pod>\\nPod" as pod_icon',
    "@enduml",
  ]);
  await expect(page.locator(".diagram svg")).toContainText("Pod", { timeout: 60_000 });
  await expect.poll(() => pngImageCount(page), { timeout: 60_000 }).toBe(1);
  await expect(page.locator(".render-notice.error")).toHaveCount(0);

  // A second Kubernetes icon reuses the include.
  const again = await openPicker(page);
  await again.getByLabel("Icon set").selectOption("kubernetes");
  await again.getByRole("combobox", { name: "Search icons" }).fill("deploy");
  await again.getByRole("button", { name: "Insert deploy" }).click();
  await expect(again).toBeHidden();
  const lines = (await readEditorSource(page)).split("\n");
  expect(lines.filter((line) => line.startsWith("!include"))).toEqual([
    "!include <kubernetes/k8s-sprites-unlabeled-25pct>",
  ]);
  expect(lines).toContain('rectangle "<$deploy>\\nDeployment" as deploy_icon');
  await expect.poll(() => pngImageCount(page), { timeout: 60_000 }).toBe(2);

  expect(errors).toEqual([]);
  expect(outside).toEqual([]);
});

test("the icon picker inserts a Bootstrap icon with its include and the diagram draws it offline", async ({ page }) => {
  test.setTimeout(120_000);
  const outside: string[] = [];
  page.on("request", (request) => {
    if (/^https?:/.test(request.url()) && !["127.0.0.1", "localhost"].includes(new URL(request.url()).hostname))
      outside.push(request.url());
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await prepareEditor(page);
  await newComponentDiagram(page);
  await fillSource(page, "@startuml\n[Web] --> [Api]\n@enduml");

  const picker = await openPicker(page);
  const search = picker.getByRole("combobox", { name: "Search icons" });
  await picker.getByLabel("Icon set").selectOption("bootstrap");
  await expect(picker.getByRole("status")).toContainText(/Showing 60 of 1789 icons/);
  await search.fill("gear");
  await expect(picker.getByRole("status")).not.toContainText("Loading");
  await expect(picker.getByRole("option", { name: "gear, Bootstrap Icons, MIT", exact: true })).toHaveCount(0);
  await search.fill("person fill");
  const option = picker.getByRole("option", { name: "person-fill, Bootstrap Icons, MIT", exact: true });
  await expect(option).toBeVisible();
  await expect(option.locator(".icon-picker-preview")).toHaveAttribute("data-ready", "true");
  const painted = await option
    .locator(".icon-picker-preview")
    .evaluate((node) => getComputedStyle(node).maskImage || getComputedStyle(node).webkitMaskImage);
  expect(painted).toContain("data:image/svg+xml");
  await expect(option.locator(".icon-picker-macro")).toHaveText("<$bi-person-fill>");
  await search.press("Enter");
  await expect(picker).toBeHidden();

  expect((await readEditorSource(page)).split("\n")).toEqual([
    "@startuml",
    "!include <bootstrap/bootstrap>",
    "[Web] --> [Api]",
    'rectangle "<$bi-person-fill>\\nPerson fill" as person_fill_icon',
    "@enduml",
  ]);
  await expect(page.locator(".diagram svg")).toContainText("Person fill", { timeout: 60_000 });
  await expect(page.locator(".diagram svg g.entity path")).toHaveCount(1, { timeout: 60_000 });
  await expect(page.locator(".render-notice.error")).toHaveCount(0);

  // A second Bootstrap icon reuses the include.
  const again = await openPicker(page);
  await again.getByLabel("Icon set").selectOption("bootstrap");
  await again.getByRole("combobox", { name: "Search icons" }).fill("house");
  await again.getByRole("button", { name: "Insert house" }).click();
  await expect(again).toBeHidden();
  const lines = (await readEditorSource(page)).split("\n");
  expect(lines.filter((line) => line.startsWith("!include"))).toEqual(["!include <bootstrap/bootstrap>"]);
  expect(lines).toContain('rectangle "<$bi-house>\\nHouse" as house_icon');
  await expect(page.locator(".diagram svg g.entity path")).toHaveCount(2, { timeout: 60_000 });

  expect(errors).toEqual([]);
  expect(outside).toEqual([]);
});

test("the icon picker is keyboard operable and closes with Escape", async ({ page }) => {
  await prepareEditor(page);
  await newComponentDiagram(page);
  await fillSource(page, "@startuml\n[Web] --> [Api]\n@enduml");
  const picker = await openPicker(page);
  const search = picker.getByRole("combobox", { name: "Search icons" });
  await search.fill("circle");
  const first = await picker
    .getByRole("listbox", { name: "Icons" })
    .getByRole("option", { selected: true })
    .getAttribute("id");
  await search.press("ArrowDown");
  await expect(
    picker.getByRole("listbox", { name: "Icons" }).getByRole("option", { selected: true }),
  ).not.toHaveAttribute("id", first ?? "");
  await search.press("ArrowUp");
  await expect(picker.getByRole("listbox", { name: "Icons" }).getByRole("option", { selected: true })).toHaveAttribute(
    "id",
    first ?? "",
  );
  await search.press("Escape");
  await expect(picker).toBeHidden();
  expect(await readEditorSource(page)).toBe("@startuml\n[Web] --> [Api]\n@enduml");
});
