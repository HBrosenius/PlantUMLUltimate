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
