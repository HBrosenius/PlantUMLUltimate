import { expect, test, type Page } from "./coverage";
import { prepareEditor, readEditorSource } from "./editor-helpers";

// B6 R7: the "Open in PlantUML Ultimate" link of a pull request comment. Every GitHub call is answered here: the real
// API is never contacted and no real token is used.
const TOKEN = "github_pat_e2e_fake_token";
const SOURCE = "@startuml\nAlice -> Bob : Grüße\n@enduml\n";
const LINK = "/#open=github&repo=octo-e2e%2Fdiagrams&ref=feature%2Fx&path=docs%2Fflow.puml";
const tabs = (page: Page) => page.locator(".document-tab > button:first-child");
const base64 = (text: string) => Buffer.from(text, "utf8").toString("base64");

async function mockGitHub(page: Page) {
  const seen: Array<{ path: string; ref: string | null; authorization: string | undefined }> = [];
  await page.route("https://api.github.com/**", async (route) => {
    const url = new URL(route.request().url());
    const headers = route.request().headers();
    seen.push({ path: url.pathname, ref: url.searchParams.get("ref"), authorization: headers["authorization"] });
    const reply = (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" },
        body: JSON.stringify(body),
      });
    if (route.request().method() === "OPTIONS")
      return route.fulfill({
        status: 204,
        headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" },
      });
    if (url.pathname === "/user") return reply({ login: "octo-e2e" });
    if (url.pathname === "/user/repos")
      return reply([
        {
          full_name: "octo-e2e/diagrams",
          name: "diagrams",
          owner: { login: "octo-e2e" },
          default_branch: "main",
          private: true,
        },
      ]);
    if (url.pathname === "/repos/octo-e2e/diagrams/contents/docs/flow.puml") {
      if (url.searchParams.get("ref") !== "feature/x") return reply({ message: "No commit found for the ref" }, 404);
      return reply({
        type: "file",
        name: "flow.puml",
        path: "docs/flow.puml",
        sha: "sha-feature",
        size: SOURCE.length,
        encoding: "base64",
        content: base64(SOURCE),
      });
    }
    return reply({ message: "Not Found" }, 404);
  });
  return seen;
}

async function saveToken(page: Page, remember: boolean) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await settings.getByRole("button", { name: "GitHub", exact: true }).click();
  await settings.getByLabel("GitHub token").fill(TOKEN);
  if (remember) await settings.getByRole("checkbox", { name: "Remember on this device" }).first().check();
  await settings.getByRole("button", { name: "Test connection" }).click();
  await expect(settings.getByRole("status")).toContainText("Connected as octo-e2e.");
  await settings.getByRole("button", { name: "Cancel", exact: true }).click();
}

/** A fresh page load of the link (a change of only the fragment would not reload the app). */
async function followLink(page: Page, link: string) {
  await page.goto("about:blank");
  await page.goto(link);
}

const linkDialog = (page: Page) => page.getByRole("dialog", { name: "Open from review link" });

test("opens the named file on the named branch with the saved token, and takes the link out of the address", async ({
  page,
}) => {
  const seen = await mockGitHub(page);
  await prepareEditor(page);
  await saveToken(page, true);
  seen.length = 0;
  await followLink(page, LINK);
  await expect(linkDialog(page)).toBeHidden();
  await expect(tabs(page).last()).toContainText("flow.puml");
  await tabs(page).last().click();
  await expect.poll(() => readEditorSource(page)).toBe(SOURCE);
  await expect(page.getByTestId("github-origin")).toContainText(
    "GitHub · octo-e2e/diagrams · feature/x · docs/flow.puml",
  );
  const reads = seen.filter((entry) => entry.path.endsWith("/docs/flow.puml"));
  expect(reads.length).toBeGreaterThan(0);
  expect(reads.every((entry) => entry.ref === "feature/x" && entry.authorization === `Bearer ${TOKEN}`)).toBe(true);
  // The address no longer holds the link, and nothing the app wrote to it holds a token.
  expect(new URL(page.url()).hash).toBe("");
  expect(page.url()).not.toContain(TOKEN);
});

test("without a token it offers the connect path, not an error, and opens the file once a token is saved", async ({
  page,
}) => {
  const seen = await mockGitHub(page);
  await prepareEditor(page);
  await followLink(page, LINK);
  const dialog = linkDialog(page);
  await expect(dialog).toContainText("connect GitHub");
  await expect(dialog).toContainText("feature/x");
  await expect(dialog).toContainText("docs/flow.puml");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  expect(seen).toEqual([]);
  await dialog.getByRole("button", { name: "Open Settings → GitHub" }).click();
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await expect(settings.getByRole("heading", { name: "GitHub" })).toBeVisible();
  await settings.getByLabel("GitHub token").fill(TOKEN);
  await settings.getByRole("button", { name: "Test connection" }).click();
  await expect(settings.getByRole("status")).toContainText("Connected as octo-e2e.");
  await settings.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(tabs(page).last()).toContainText("flow.puml");
  await tabs(page).last().click();
  await expect.poll(() => readEditorSource(page)).toBe(SOURCE);
});

test("a malformed link is refused with a clear message and fetches nothing", async ({ page }) => {
  const seen = await mockGitHub(page);
  await prepareEditor(page);
  await saveToken(page, true);
  seen.length = 0;
  const count = await tabs(page).count();
  await followLink(page, "/#open=github&repo=octo-e2e%2Fdiagrams&ref=main&path=..%2F..%2Fetc%2Fpasswd.puml");
  const dialog = linkDialog(page);
  await expect(dialog.getByRole("alert")).toContainText("file path in the link is not valid");
  await expect(dialog).toContainText("Nothing was opened");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  await expect(tabs(page)).toHaveCount(count);
  expect(seen.filter((entry) => entry.path.includes("/contents/"))).toEqual([]);
});

test("an unknown host in the link is refused", async ({ page }) => {
  const seen = await mockGitHub(page);
  await prepareEditor(page);
  await followLink(page, "/#open=bitbucket&repo=a%2Fb&ref=main&path=x.puml");
  await expect(linkDialog(page).getByRole("alert")).toContainText("does not know");
  expect(seen).toEqual([]);
});
