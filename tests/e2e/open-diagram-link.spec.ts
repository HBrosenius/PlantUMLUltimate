import { deflateSync } from "node:zlib";
import { expect, test, type Page } from "./coverage";
import { deflateRaw } from "../../apps/web/src/render/deflate";
import { prepareEditor, readEditorSource } from "./editor-helpers";

const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_";
function plantumlCode(text: string): string {
  const bytes = deflateRaw(new TextEncoder().encode(text));
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const [a, b, c] = [bytes[i]!, bytes[i + 1] ?? 0, bytes[i + 2] ?? 0];
    out += [a >> 2, ((a & 3) << 4) | (b >> 4), ((b & 15) << 2) | (c >> 6), c & 63].map((n) => ALPHABET[n]).join("");
  }
  return out;
}
const body = "Alice -> Bob : from a link";
const expected = `@startuml\n${body}\n@enduml`;
const tabs = (page: Page) => page.locator(".document-tab > button:first-child");

async function openWork(page: Page) {
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Open", exact: true }).hover();
  await page
    .getByRole("menu", { name: "Open", exact: true })
    .getByRole("menuitem", { name: "Recent files & import…", exact: true })
    .click();
  return page.getByRole("dialog", { name: "Open existing work" });
}

test("decodes plantuml.com and Kroki links pasted into the Open dialog", async ({ page }) => {
  await prepareEditor(page);
  const count = await tabs(page).count();
  const links = [
    { url: `https://www.plantuml.com/plantuml/svg/${plantumlCode(body)}`, service: "plantuml.com" },
    {
      url: `https://kroki.io/plantuml/svg/${deflateSync(Buffer.from(body), { level: 9 }).toString("base64url")}`,
      service: "Kroki",
    },
  ];
  for (const [index, link] of links.entries()) {
    const dialog = await openWork(page);
    const field = dialog.locator("textarea");
    await field.fill(link.url);
    await expect(dialog.getByRole("status")).toContainText(`Detected a ${link.service} link`);
    await expect(dialog.getByRole("status")).toContainText("not fetched or sent anywhere");
    await expect(field).toHaveValue(`${expected}\n`);
    await dialog.getByRole("button", { name: "Import source", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(tabs(page)).toHaveCount(count + index + 1);
    await expect.poll(async () => (await readEditorSource(page)).trim()).toBe(expected);
  }
});

test("offers, but does not force, opening a link pasted into an empty editor", async ({ page }) => {
  await prepareEditor(page);
  const count = await tabs(page).count();
  const editor = page.locator(".cm-content").first();
  await editor.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Delete");
  const url = `https://www.planttext.com/?text=${plantumlCode(body)}`;
  await editor.evaluate((element, text) => {
    const data = new DataTransfer();
    data.setData("text/plain", text);
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
    // Firefox ignores clipboardData in the constructor.
    Object.defineProperty(event, "clipboardData", { value: data });
    element.dispatchEvent(event);
  }, url);
  const offer = page.locator(".paste-link-offer");
  await expect(offer).toContainText("not fetched or sent anywhere");
  // The paste itself is untouched: the link text lands in the editor and no tab opened yet.
  await expect.poll(() => readEditorSource(page)).toContain("planttext.com");
  await expect(tabs(page)).toHaveCount(count);
  await offer.getByRole("button", { name: "Open the diagram from this link" }).click();
  await expect(tabs(page)).toHaveCount(count + 1);
  await expect.poll(async () => (await readEditorSource(page)).trim()).toBe(expected);
  await expect(offer).toBeHidden();
});
