import { expect, test } from "./coverage";
import { prepareEditor } from "./editor-helpers";

const SOURCE = "@startuml\nAlice -> Bob : todo\n@enduml\n";

type DiskWindow = Window & { __disk: { read(): string; write(text: string): void } };

test("follows a plain PlantUML file that another program also writes", async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript((source) => {
    let text = source;
    let modified = 1;
    const handle = {
      name: "board.puml",
      queryPermission: async () => "granted",
      requestPermission: async () => "granted",
      createWritable: async () => {
        let pending = "";
        return {
          write: async (data: string | Uint8Array) => {
            pending = typeof data === "string" ? data : new TextDecoder().decode(data);
          },
          close: async () => {
            text = pending;
            modified += 1;
          },
          abort: async () => undefined,
        };
      },
      getFile: async () => new File([text], "board.puml", { type: "text/plain", lastModified: modified }),
    };
    Object.assign(window, {
      showOpenFilePicker: async () => [handle],
      __disk: {
        read: () => text,
        write: (next: string) => {
          text = next;
          modified += 1;
        },
      },
    });
  }, SOURCE);
  await prepareEditor(page);

  const disk = () => page.evaluate(() => (window as unknown as DiskWindow).__disk.read());
  const writeOutside = (next: string) =>
    page.evaluate((value) => (window as unknown as DiskWindow).__disk.write(value), next);
  const fileMenu = () => page.getByRole("button", { name: "File", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "PlantUML source editor" });
  const addLine = async (line: string) => {
    await editor.getByText("@enduml").click();
    await page.keyboard.press("Home");
    await page.keyboard.type(`${line}\n`);
  };

  await fileMenu();
  await page.getByRole("menuitem", { name: "Open", exact: true }).click();
  await page.getByRole("menu", { name: "Open" }).getByRole("menuitem", { name: "Diagram…" }).click();
  await expect(editor).toContainText("Alice -> Bob : todo");

  await fileMenu();
  const follow = page.getByRole("menuitemcheckbox", { name: "Follow changes on disk" });
  await expect(follow).toHaveAttribute("aria-checked", "false");
  await follow.click();
  await fileMenu();
  await expect(follow).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");

  await addLine("Bob -> Alice : mine");
  await expect.poll(disk).toContain("Bob -> Alice : mine");
  await expect(page.getByText("Saved to board.puml · Following")).toBeVisible();

  // Zoom by hand, so that an automatic fit after the reload would be seen.
  const diagram = page.locator(".diagram").first();
  await expect(diagram.locator("svg")).toContainText("mine");
  const level = page.getByRole("button", { name: /^Reset zoom/ }).first();
  await page.getByRole("button", { name: "Zoom in" }).first().click();
  await page.getByRole("button", { name: "Zoom in" }).first().click();
  const zoom = await level.textContent();

  await writeOutside((await disk()).replace("@enduml", "Alice -> Carol : theirs\n@enduml"));
  await expect(editor).toContainText("Alice -> Carol : theirs");
  await expect(diagram.locator("svg")).toContainText("theirs");
  await expect(level).toHaveText(zoom!);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Both sides change before the app has written its edit.
  await editor.getByText("@enduml").click();
  await page.keyboard.press("Home");
  const outside = (await disk()).replace("@enduml", "Carol -> Bob : outside\n@enduml");
  await page.keyboard.insertText("Bob -> Carol : unsaved\n");
  await writeOutside(outside);
  await expect(page.getByRole("dialog")).toContainText("board.puml");
  expect(await disk()).toBe(outside);
});
