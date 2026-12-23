import { createHash } from "node:crypto";
import { expect, test, type Page } from "./coverage";
import { prepareEditor, readEditorSource, setSource } from "./editor-helpers";
import { addGitLabToken, TOKEN as GITLAB_TOKEN } from "./gitlab-mock";

// Every GitHub and GitLab call is answered here: no real host is contacted and no real token is used.
const TOKEN = "github_pat_e2e_fake_token";
const FLOW = "@startuml\nAlice -> Bob : flow\n@enduml\n";
const DEPLOY = "@startuml\nBob -> Carol : deploy\n@enduml\n";
const FLOW_EDITED = "@startuml\nAlice -> Bob : flow changed\n@enduml\n";
const DEPLOY_EDITED = "@startuml\nBob -> Carol : deploy changed\n@enduml\n";
const tabs = (page: Page) => page.locator(".document-tab > button:first-child");

const blobId = (text: string) =>
  createHash("sha1")
    .update(`blob ${Buffer.byteLength(text)}\0${text}`)
    .digest("hex");
const base64 = (text: string) => Buffer.from(text, "utf8").toString("base64");
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "*",
};

/** A repository whose files a test can change "upstream" by assigning to `files`. */
function repository() {
  const state = {
    commit: "1".repeat(40),
    files: { "docs/flow.puml": FLOW, "docs/deploy.puml": DEPLOY, "README.md": "text" } as Record<string, string>,
  };
  return state;
}

async function mockGitHub(page: Page) {
  const state = repository();
  const snapshots = new Map([[state.commit, state.files]]);
  const push = (files: Record<string, string>) => {
    state.commit = String(snapshots.size + 1).repeat(40);
    state.files = { ...state.files, ...files };
    snapshots.set(state.commit, state.files);
  };
  await page.route("https://api.github.com/**", async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    expect(request.headers()["authorization"]).toBe(`Bearer ${TOKEN}`);
    const url = new URL(request.url());
    const reply = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: "application/json", headers: cors, body: JSON.stringify(body) });
    const base = "/repos/octo-e2e/diagrams";
    const pull = { number: 12, html_url: "https://github.com/octo-e2e/diagrams/pull/12", state: "open" };
    if (request.method() === "POST" && url.pathname === `${base}/git/refs`) return reply({}, 201);
    if (request.method() === "PUT" && url.pathname.startsWith(`${base}/contents/`))
      return reply({ content: { sha: "f".repeat(40) } });
    if (request.method() === "POST" && url.pathname === `${base}/pulls`) return reply(pull, 201);
    if (url.pathname === `${base}/pulls/12`) return reply(pull);
    if (url.pathname === "/user") return reply({ login: "octo-e2e" });
    if (url.pathname === "/user/repos")
      return reply([
        { full_name: "octo-e2e/diagrams", name: "diagrams", owner: { login: "octo-e2e" }, default_branch: "main" },
      ]);
    if (url.pathname === `${base}/branches`) return reply([{ name: "main" }]);
    if (url.pathname === `${base}/git/ref/heads/main`) return reply({ object: { sha: state.commit } });
    if (url.pathname.startsWith(`${base}/git/blobs/`)) {
      const sha = url.pathname.split("/").pop();
      const text = [...snapshots.values()].flatMap(Object.values).find((value) => blobId(value) === sha);
      return text === undefined
        ? reply({ message: "Not Found" }, 404)
        : reply({ sha, encoding: "base64", content: base64(text) });
    }
    if (url.pathname.startsWith(`${base}/git/trees/`)) {
      const files = snapshots.get(url.pathname.split("/").pop()!);
      if (!files) return reply({ message: "Not Found" }, 404);
      return reply({
        truncated: false,
        tree: Object.entries(files).map(([path, text]) => ({
          path,
          type: "blob",
          mode: "100644",
          sha: blobId(text),
          size: text.length,
        })),
      });
    }
    if (url.pathname.startsWith(`${base}/contents/`)) {
      const path = decodeURIComponent(url.pathname.slice(`${base}/contents/`.length));
      const text = (snapshots.get(url.searchParams.get("ref")!) ?? state.files)[path];
      if (text === undefined) return reply({ message: "Not Found" }, 404);
      return reply({
        type: "file",
        name: path.split("/").pop(),
        path,
        sha: blobId(text),
        size: text.length,
        encoding: "base64",
        content: base64(text),
      });
    }
    return reply({ message: "Not Found" }, 404);
  });
  return { state, push };
}

async function addGitHubToken(page: Page) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await settings.getByRole("button", { name: "GitHub", exact: true }).click();
  await settings.getByLabel("GitHub token").fill(TOKEN);
  await settings.getByRole("button", { name: "Test connection" }).click();
  await expect(settings.getByRole("status")).toContainText("Connected as octo-e2e");
  await settings.getByRole("button", { name: "Cancel", exact: true }).click();
}

async function openFromMenu(page: Page, host: "GitHub" | "GitLab", repositoryName: string) {
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "Open", exact: true }).click();
  await page.getByRole("menuitem", { name: `Repository from ${host}…`, exact: true }).click();
  const dialog = page.getByRole("dialog", { name: `Open repository from ${host}` });
  await dialog.getByRole("combobox", { name: /^(Repository|Project)$/ }).selectOption(repositoryName);
  await dialog.getByRole("button", { name: "Open repository" }).click();
  await expect(dialog).toBeHidden();
}

const panel = (page: Page) => page.getByRole("complementary", { name: "Repository" });
const file = (page: Page, name: string) => panel(page).getByRole("treeitem", { name: new RegExp(name) });

async function openFile(page: Page, name: string, source: string) {
  await file(page, name).click();
  await expect(tabs(page).last()).toContainText(name);
  await expect.poll(() => readEditorSource(page)).toBe(source);
}

const closeTab = (page: Page, name: string) => page.getByRole("button", { name: `Close ${name}`, exact: true }).click();

/** Opens the repository, edits both files and closes the first one. */
async function editTwo(page: Page) {
  await openFromMenu(page, "GitHub", "octo-e2e/diagrams");
  await expect(panel(page)).toContainText("2 files · 0 changes");
  await openFile(page, "flow.puml", FLOW);
  await setSource(page, FLOW_EDITED);
  await openFile(page, "deploy.puml", DEPLOY);
  await setSource(page, DEPLOY_EDITED);
  await expect(panel(page)).toContainText("2 changes");
  // Closing a changed file asks nothing: the workspace keeps it.
  await closeTab(page, "flow.puml");
  await expect(panel(page)).toContainText("changed, closed");
  await expect(page.locator(".statusbar")).toContainText("Your change is kept");
}

test("open a repository, edit two files, close one and reload: both changes are there", async ({ page }) => {
  await mockGitHub(page);
  await prepareEditor(page);
  await addGitHubToken(page);
  await editTwo(page);
  await page.reload();

  // The token was for the session only: the changes are shown without it.
  await expect(panel(page)).toContainText("The files are not listed");
  await expect(panel(page)).toContainText("2 changes");
  await expect(file(page, "flow.puml")).toContainText("changed");
  await expect(file(page, "deploy.puml")).toContainText("changed");
  await file(page, "flow.puml").click();
  await expect.poll(() => readEditorSource(page)).toBe(FLOW_EDITED);
  await expect(page.getByTestId("github-origin")).toContainText("octo-e2e/diagrams · main · docs/flow.puml");
  await file(page, "deploy.puml").click();
  await expect.poll(() => readEditorSource(page)).toBe(DEPLOY_EDITED);
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  expect(stored).not.toContain(TOKEN);
  expect(stored).not.toContain("README.md");

  await addGitHubToken(page);
  await expect(panel(page)).toContainText("2 files · 2 changes");
});

test("discard returns to the version from GitHub, and closing the repository keeps open tabs", async ({ page }) => {
  await mockGitHub(page);
  await prepareEditor(page);
  await addGitHubToken(page);
  await editTwo(page);
  page.on("dialog", (dialog) => void dialog.accept());
  await panel(page).getByRole("button", { name: "Discard change to docs/flow.puml" }).click();
  await expect(panel(page)).toContainText("1 change");
  await panel(page).getByRole("button", { name: "Discard change to docs/deploy.puml" }).click();
  await expect.poll(() => readEditorSource(page)).toBe(DEPLOY);
  await expect(panel(page)).toContainText("0 changes");
  const count = await tabs(page).count();
  await panel(page).getByRole("button", { name: "Close repository" }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(tabs(page)).toHaveCount(count);
  await expect(page.getByTestId("github-origin")).toBeVisible();
});

test("refresh keeps the change to a file that also changed on GitHub and offers the newer version", async ({
  page,
}) => {
  const github = await mockGitHub(page);
  await prepareEditor(page);
  await addGitHubToken(page);
  await openFromMenu(page, "GitHub", "octo-e2e/diagrams");
  await openFile(page, "deploy.puml", DEPLOY);
  await openFile(page, "flow.puml", FLOW);
  await setSource(page, FLOW_EDITED);
  const theirs = "@startuml\nBob -> Carol : theirs\n@enduml\n";
  github.push({ "docs/flow.puml": "@startuml\nA -> B : theirs\n@enduml\n", "docs/deploy.puml": theirs });
  await panel(page).getByRole("button", { name: "Refresh" }).click();
  await expect(file(page, "flow.puml")).toContainText("changed here and on GitHub");
  await expect(file(page, "deploy.puml")).toContainText("newer version available");
  await expect.poll(() => readEditorSource(page)).toBe(FLOW_EDITED);
  await panel(page).getByRole("button", { name: "Update docs/deploy.puml" }).click();
  await expect.poll(() => readEditorSource(page)).toBe(theirs);
  await expect(file(page, "deploy.puml")).not.toContainText("newer version");
  await expect(panel(page)).toContainText("1 change");
});

test("Propose change still works for a file opened from the panel", async ({ page }) => {
  await mockGitHub(page);
  await prepareEditor(page);
  await addGitHubToken(page);
  await openFromMenu(page, "GitHub", "octo-e2e/diagrams");
  await openFile(page, "flow.puml", FLOW);
  await setSource(page, FLOW_EDITED);
  await page.getByTestId("github-origin").getByRole("button", { name: "Propose change…" }).click();
  const dialog = page.getByRole("dialog", { name: "Propose change on GitHub" });
  await dialog.getByRole("button", { name: "Open pull request" }).click();
  await expect(dialog.getByRole("status")).toContainText("Opened pull request #12");
  await dialog.getByRole("button", { name: /^(Close|Done)$/ }).click();
  // Still a change: the branch that was opened does not have it yet.
  await expect(panel(page)).toContainText("proposed in PR #12");
});

test("on a phone the panel is a full sheet that steps aside for the file", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await mockGitHub(page);
  await prepareEditor(page);
  await addGitHubToken(page);
  await page.getByRole("button", { name: "Commands" }).click();
  await page
    .getByRole("dialog", { name: /command/i })
    .getByRole("combobox")
    .fill("Open repository from GitHub");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Open repository from GitHub" });
  await dialog.getByRole("combobox", { name: "Repository" }).selectOption("octo-e2e/diagrams");
  await dialog.getByRole("button", { name: "Open repository" }).click();
  await expect(panel(page)).toBeVisible();
  const box = (await panel(page).boundingBox())!;
  expect(box.x).toBe(0);
  expect(box.width).toBe(375);

  // The tree works from the keyboard.
  await file(page, "docs").focus();
  await page.keyboard.press("ArrowDown");
  await expect(file(page, "deploy.puml")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(panel(page)).toHaveCount(0);
  await expect.poll(() => readEditorSource(page)).toBe(DEPLOY);
  const show = page.getByRole("button", { name: "Show repository (0 changes)" });
  await show.click();
  await expect(panel(page)).toBeFocused();
  await panel(page).getByRole("button", { name: "Hide repository panel" }).click();
  await expect(show).toBeFocused();
});

/** gitlab.com with the two files; `push` changes them "upstream". */
async function mockGitLab(page: Page) {
  const state = repository();
  const snapshots = new Map([[state.commit, state.files]]);
  const push = (files: Record<string, string>) => {
    state.commit = String(snapshots.size + 1).repeat(40);
    state.files = { ...state.files, ...files };
    snapshots.set(state.commit, state.files);
  };
  await page.route("https://gitlab.com/**", async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    expect(request.headers()["authorization"]).toBe(`Bearer ${GITLAB_TOKEN}`);
    const url = new URL(request.url());
    const reply = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: "application/json", headers: cors, body: JSON.stringify(body) });
    const project = "/api/v4/projects/group%2Fdiagrams";
    if (url.pathname === "/api/v4/user") return reply({ username: "gl-e2e", name: "GL E2E" });
    if (url.pathname === "/api/v4/projects")
      return reply([
        {
          path_with_namespace: "group/diagrams",
          default_branch: "main",
          visibility: "private",
          web_url: "https://gitlab.com/group/diagrams",
        },
      ]);
    if (url.pathname === project) return reply({ default_branch: "main" });
    if (url.pathname === `${project}/repository/branches`) return reply([{ name: "main" }]);
    if (url.pathname === `${project}/repository/branches/main`)
      return reply({ name: "main", commit: { id: state.commit } });
    const files = snapshots.get(url.searchParams.get("ref") ?? state.commit) ?? {};
    if (url.pathname === `${project}/repository/tree`)
      return reply(
        Object.entries(files).map(([path, text]) => ({ path, type: "blob", mode: "100644", id: blobId(text) })),
      );
    if (url.pathname.startsWith(`${project}/repository/blobs/`)) {
      const sha = url.pathname.split("/").at(-2);
      const text = [...snapshots.values()].flatMap(Object.values).find((value) => blobId(value) === sha);
      return route.fulfill({ status: text === undefined ? 404 : 200, headers: cors, body: text ?? "" });
    }
    if (url.pathname.startsWith(`${project}/repository/files/`)) {
      const path = decodeURIComponent(url.pathname.slice(`${project}/repository/files/`.length));
      const text = files[path];
      if (text === undefined) return reply({ message: "404 Not Found" }, 404);
      return reply({
        file_name: path.split("/").pop(),
        file_path: path,
        size: text.length,
        encoding: "base64",
        content: base64(text),
        blob_id: blobId(text),
        last_commit_id: state.commit,
      });
    }
    return reply({ message: "404 Not Found" }, 404);
  });
  return { state, push };
}

/** Opens the GitLab project, edits flow.puml and then deploy.puml. */
async function editTwoOnGitLab(page: Page) {
  const gitlab = await mockGitLab(page);
  await prepareEditor(page);
  await addGitLabToken(page);
  await openFromMenu(page, "GitLab", "group/diagrams");
  await openFile(page, "flow.puml", FLOW);
  await expect(page.getByTestId("github-origin")).toContainText("GitLab · group/diagrams · main · docs/flow.puml");
  await setSource(page, FLOW_EDITED);
  await expect(file(page, "flow.puml")).toContainText("changed");
  await openFile(page, "deploy.puml", DEPLOY);
  await setSource(page, DEPLOY_EDITED);
  await expect(panel(page)).toContainText("2 changes");
  return gitlab;
}

test("GitLab: open, edit two files, close one and reload: both changes are there", async ({ page }) => {
  await editTwoOnGitLab(page);
  await closeTab(page, "flow.puml");
  await expect(panel(page)).toContainText("changed, closed");

  await page.reload();
  await expect(panel(page)).toContainText("2 changes");
  await expect(panel(page)).toContainText("The files are not listed");
  await file(page, "flow.puml").click();
  await expect.poll(() => readEditorSource(page)).toBe(FLOW_EDITED);
  await addGitLabToken(page);
  await expect(panel(page)).toContainText("2 files · 2 changes");
});

test("GitLab: refresh with an upstream change, discard and update", async ({ page }) => {
  const gitlab = await editTwoOnGitLab(page);
  await file(page, "flow.puml").click();
  await expect.poll(() => readEditorSource(page)).toBe(FLOW_EDITED);

  gitlab.push({ "docs/flow.puml": "@startuml\nA -> B : theirs\n@enduml\n" });
  await panel(page).getByRole("button", { name: "Refresh" }).click();
  await expect(file(page, "flow.puml")).toContainText("changed here and on GitLab");
  await expect.poll(() => readEditorSource(page)).toBe(FLOW_EDITED);

  page.on("dialog", (dialog) => void dialog.accept());
  await panel(page).getByRole("button", { name: "Discard change to docs/flow.puml" }).click();
  // Back to the version it started from; the newer one on GitLab is then offered.
  await expect.poll(() => readEditorSource(page)).toBe(FLOW);
  await expect(panel(page)).toContainText("1 change");
  await panel(page).getByRole("button", { name: "Update docs/flow.puml" }).click();
  await expect.poll(() => readEditorSource(page)).toBe("@startuml\nA -> B : theirs\n@enduml\n");
});

/** Opens the repository and flow.puml, with the caret at the end of its source. */
async function openFlow(page: Page) {
  await mockGitHub(page);
  await prepareEditor(page);
  await addGitHubToken(page);
  await openFromMenu(page, "GitHub", "octo-e2e/diagrams");
  await openFile(page, "flow.puml", FLOW);
  await page.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
}

/** The change kept after the tab was closed, opened again from the panel. */
async function expectKept(page: Page, words: string) {
  await expect(panel(page)).toContainText("changed, closed");
  await file(page, "flow.puml").click();
  await expect.poll(() => readEditorSource(page)).toBe(`${FLOW}${words}`);
}

const closeFlow = {
  "the close button": (page: Page) => closeTab(page, "flow.puml"),
  "the keyboard shortcut": (page: Page) => page.keyboard.press("ControlOrMeta+w"),
  "Close other tabs": async (page: Page) => {
    await tabs(page).first().click({ button: "right" });
    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("menuitem", { name: "Close other tabs" }).click();
  },
};

for (const [how, close] of Object.entries(closeFlow)) {
  test(`typing and closing at once with ${how} keeps the last characters`, async ({ page }) => {
    await openFlow(page);
    await page.keyboard.type("zz last words");
    await close(page);
    await expectKept(page, "zz last words");
  });
}

test("closing the only tab and reloading at once keeps the change", async ({ page }) => {
  await openFlow(page);
  for (const name of await tabs(page).allInnerTexts())
    if (!name.includes("flow.puml")) {
      await tabs(page).first().click({ button: "right" });
      await page.getByRole("menuitem", { name: "Close", exact: true }).click();
    }
  await expect(tabs(page)).toHaveCount(1);
  await page.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("zz last words");
  await closeTab(page, "flow.puml");
  await page.reload();
  // With no tab left the app asks for a new diagram first.
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await chooser.getByRole("button", { name: "Gantt diagram" }).click();
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
  await expectKept(page, "zz last words");
});

// A keystroke and the shortcut in one task: React has not yet rendered the typed text when the tab closes.
test("a shortcut that follows a keystroke before it is rendered keeps it", async ({ page }) => {
  await openFlow(page);
  await page.keyboard.type("zz last word");
  await page.evaluate(async () => {
    document.execCommand("insertText", false, "s");
    await Promise.resolve();
    const init = { key: "w", ctrlKey: true, bubbles: true, cancelable: true };
    document.querySelector(".cm-content")!.dispatchEvent(new KeyboardEvent("keydown", init));
  });
  await expectKept(page, "zz last words");
});

// IndexedDB is then the only copy: the recovery journal and the shared copy cannot be written.
test("with localStorage full, a reload still has the changes", async ({ page }) => {
  await mockGitHub(page);
  await prepareEditor(page);
  await addGitHubToken(page);
  const free = await page.evaluate(() => {
    let size = 1_000_000;
    for (let index = 0; size >= 1;) {
      try {
        localStorage.setItem(`filler-${index}`, "x".repeat(size));
        index += 1;
      } catch {
        size = Math.floor(size / 2);
      }
    }
    try {
      localStorage.setItem("probe", "x".repeat(200));
      return true;
    } catch {
      return false;
    }
  });
  expect(free).toBe(false);
  await editTwo(page);
  await expect(page.locator(".statusbar")).toContainText("Autosaved in this browser");
  // The IndexedDB save follows the last change after a moment.
  await page.waitForTimeout(1_500);
  await page.reload();
  await expect(panel(page)).toContainText("2 changes");
  await file(page, "flow.puml").click();
  await expect.poll(() => readEditorSource(page)).toBe(FLOW_EDITED);
  await file(page, "deploy.puml").click();
  await expect.poll(() => readEditorSource(page)).toBe(DEPLOY_EDITED);
});
