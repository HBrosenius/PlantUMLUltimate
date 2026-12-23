import { readFileSync } from "node:fs";
import { expect, test } from "./coverage";
import { prepareEditor, setSource } from "./editor-helpers";

/** Every card and column must get its own box, whatever the text, the look or the theme. */
const fixture = (name: string) => readFileSync(`packages/diagram-kanban/fixtures/${name}.puml`, "utf8").trimEnd();
const themed =
  "@startwbs\n!theme hacker\n<style>\nwbsDiagram { .high { BackGroundColor #00FF00 } }\n</style>\ntitle Above\n* Test <<kanban>>\n** Test\n*** Test\n*** Test <<high>>\n** Test\n*** Test\nlegend\nTest\nendlegend\n@endwbs";

const BOARDS: Record<string, string> = {
  "duplicate texts": fixture("duplicate-texts"),
  "multi-line cards": fixture("multi-line"),
  "empty cards and labels": `${fixture("labels-colours").replace("@endwbs", "*** <<done>>\n*** <<done>>\n@endwbs")}`,
  "sub-items": fixture("sub-items"),
  "left-side nodes": fixture("sides"),
  "rich text and long words": fixture("rich-text"),
  "a theme, own style and repeats": themed,
  "cards without boxes": fixture("aliases-arrows"),
  "title and legend": fixture("kept-around"),
};

test.beforeEach(async ({ page }) => {
  await prepareEditor(page);
  await page.getByRole("button", { name: "New diagram tab" }).click();
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await chooser.getByRole("button", { name: "Kanban", exact: true }).click();
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
});

for (const [name, source] of Object.entries(BOARDS)) {
  test(`finds every item: ${name}`, async ({ page }) => {
    await setSource(page, source);
    const preview = page.getByRole("region", { name: "Kanban diagram preview" });
    await expect(preview.locator(".kanban-hit").first()).toBeAttached();
    const lines = source.replace(/^\/'[\s\S]*?'\/$/gm, "").split("\n");
    const columns = lines.filter((line) => /^(\*\*|\+\+|--)(?![*+-])/.test(line)).length;
    const cards = lines.filter((line) => /^(\*\*\*|\+\+\+|---)(?![*+-])/.test(line)).length;
    await expect(preview.locator('.kanban-hit[data-kanban="column"][tabindex]')).toHaveCount(columns);
    await expect(preview.locator('.kanban-hit[data-kanban="card"][tabindex]')).toHaveCount(cards);
    // Each named box holds the words of the item it is named after.
    const wrong = await preview.locator(".diagram svg").evaluate((svg) => {
      const words = [...svg.querySelectorAll("text")];
      return [...svg.querySelectorAll<SVGRectElement>(".kanban-hit[tabindex]")]
        .map((hit) => {
          const box = hit.getBBox();
          const inside = words
            .filter((text) => {
              const x = Number(text.getAttribute("x"));
              const y = Number(text.getAttribute("y"));
              return x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
            })
            .map((text) => text.textContent ?? "")
            .join("")
            .replace(/\s+/g, "");
          const label = hit.getAttribute("aria-label")!;
          const title = /^(?:Card|Column|Board title) (.*?)(?:, |$)/.exec(label)![1]!;
          const plain = title
            .replace(/\[\[\S+ ([^\]]*)\]\]/g, "$1")
            .split(/<[^<>]*>|\/\//)
            .join("")
            .replace(/\s+/g, "");
          return /\(no |notext/.test(plain) || inside.includes(plain.split(";")[0]!) ? "" : `${label} => ${inside}`;
        })
        .filter(Boolean);
    });
    expect(wrong).toEqual([]);
  });
}

// The engine draws hand-drawn boxes as polygons, which are not read: nothing can be pressed, and nothing wrongly.
test("finds nothing in a hand-drawn board", async ({ page }) => {
  await setSource(page, "@startwbs\n!option handwritten true\n* B <<kanban>>\n** To do\n*** Write notes\n@endwbs");
  const preview = page.getByRole("region", { name: "Kanban diagram preview" });
  await expect(preview.locator(".diagram svg polygon").first()).toBeAttached();
  await expect(preview.locator(".kanban-hit")).toHaveCount(0);
});
