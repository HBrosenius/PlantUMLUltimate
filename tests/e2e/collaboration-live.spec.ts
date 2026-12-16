import { expect, test, type Browser, type Page } from "./coverage";
import * as Y from "yjs";

const sharedSource = "@startgantt\n[Secured edit] lasts 4 days\n@endgantt";

async function editorSource(page: Page) {
  return page.locator(".cm-content").evaluate((editor) =>
    [...editor.querySelectorAll(".cm-line")]
      .map((line) => {
        const copy = line.cloneNode(true) as HTMLElement;
        copy
          .querySelectorAll(".cm-remote-cursor, .cm-remote-cursor-label, .cm-remote-edit-label")
          .forEach((marker) => marker.remove());
        return copy.textContent ?? "";
      })
      .join("\n"),
  );
}

async function setEditorSource(page: Page, source: string) {
  const editor = page.locator(".cm-content");
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await editor.fill(source);
    if ((await editorSource(page)) === source) break;
    await editor.fill("");
  }
  await expect.poll(() => editorSource(page)).toBe(source);
}

async function createGantt(page: Page) {
  await page.goto("/");
  const onboarding = page.getByRole("dialog", { name: "Welcome to PlantUML Ultimate" });
  const chooser = page.getByRole("dialog", { name: "Choose a diagram type" });
  await Promise.race([onboarding.waitFor({ state: "visible" }), chooser.waitFor({ state: "visible" })]);
  if (await onboarding.isVisible()) {
    // Tests need the Code view, which basic mode hides; opt into advanced mode during onboarding.
    await onboarding.getByRole("radio", { name: "Diagram + code" }).check();
    await onboarding.getByRole("button", { name: "Get started" }).click();
  }
  await expect(chooser).toBeVisible();
  await chooser.getByRole("button", { name: "Gantt diagram" }).click();
  await chooser.getByRole("button", { name: "Create diagram", exact: true }).click();
  await expect(page.locator(".cm-content")).toBeVisible();
}

async function join(browser: Browser, link: string, name: string, role: "editor" | "viewer") {
  const context = await browser.newContext();
  const page = await context.newPage();
  const frames = {
    binarySent: 0,
    binaryReceived: 0,
    sentPayloads: [] as Uint8Array[],
    receivedPayloads: [] as Uint8Array[],
  };
  page.on("websocket", (socket) => {
    socket.on("framesent", (event) => {
      if (typeof event.payload !== "string") {
        frames.binarySent += 1;
        frames.sentPayloads.push(new Uint8Array(event.payload));
      }
    });
    socket.on("framereceived", (event) => {
      if (typeof event.payload !== "string") {
        frames.binaryReceived += 1;
        frames.receivedPayloads.push(new Uint8Array(event.payload));
      }
    });
  });
  await page.goto(link);
  const onboarding = page.getByRole("dialog", { name: "Welcome to PlantUML Ultimate" });
  const dialog = page.getByRole("dialog", { name: "Collaboration" });
  await Promise.race([onboarding.waitFor({ state: "visible" }), dialog.waitFor({ state: "visible" })]);
  if (await onboarding.isVisible()) {
    // Tests need the Code view, which basic mode hides; opt into advanced mode during onboarding.
    await onboarding.getByRole("radio", { name: "Diagram + code" }).check();
    await onboarding.getByRole("button", { name: "Get started" }).click();
  }
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Your name").fill(name);
  await dialog.getByRole("button", { name: `Join as ${role}` }).click();
  await expect(dialog).toContainText(role === "viewer" ? "Viewing only" : "Connected");
  return { context, page, frames };
}

function linkCredentials(link: string) {
  const fragment = new URLSearchParams(new URL(link).hash.slice(1));
  return {
    room: fragment.get("collaboration")!,
    endpoint: fragment.get("server")!,
    access: fragment.get("access")!,
  };
}

async function attemptSocket(page: Page, url: string, access: string, update?: number[]) {
  return page.evaluate(
    ({ socketUrl, accessToken, bytes }) =>
      new Promise<{ opened: boolean; code?: number; reason?: string }>((resolve) => {
        const socket = new WebSocket(socketUrl, ["plantuml-collaboration", `access.${accessToken}`]);
        socket.binaryType = "arraybuffer";
        let opened = false;
        const timer = window.setTimeout(() => {
          socket.close();
          resolve({ opened });
        }, 5_000);
        socket.onopen = () => {
          opened = true;
          if (bytes) socket.send(new Uint8Array(bytes));
        };
        socket.onerror = () => {
          if (!opened) {
            window.clearTimeout(timer);
            resolve({ opened: false });
          }
        };
        socket.onclose = (event) => {
          window.clearTimeout(timer);
          resolve({ opened, code: event.code, reason: event.reason });
        };
      }),
    { socketUrl: url, accessToken: access, bytes: update },
  );
}

test("enforces collaboration capabilities through the real Durable Object", async ({ page, browser }) => {
  const ownerFrames = { binaryReceived: 0, receivedPayloads: [] as Uint8Array[] };
  page.on("websocket", (socket) => {
    socket.on("framereceived", (event) => {
      if (typeof event.payload !== "string") {
        ownerFrames.binaryReceived += 1;
        ownerFrames.receivedPayloads.push(new Uint8Array(event.payload));
      }
    });
  });
  await createGantt(page);
  await page.getByRole("button", { name: "Collaborate" }).click();
  const ownerDialog = page.getByRole("dialog", { name: "Collaboration" });
  await ownerDialog.getByLabel("Your name").fill("Owner Alice");
  await ownerDialog.getByRole("button", { name: "Create private room" }).click();
  await expect(ownerDialog).toContainText("Connected");
  const editorLink = await ownerDialog.getByLabel("Editor link").inputValue();
  const viewerLink = await ownerDialog.getByLabel("Viewer link").inputValue();
  const editorCredentials = linkCredentials(editorLink);
  const viewerCredentials = linkCredentials(viewerLink);
  expect(editorCredentials.room).toBe(viewerCredentials.room);
  expect(editorCredentials.access).not.toBe(viewerCredentials.access);
  await ownerDialog.getByRole("button", { name: "Close", exact: true }).click();

  const editor = await join(browser, editorLink, "Editor Bob", "editor");
  const viewer = await join(browser, viewerLink, "Viewer Vera", "viewer");
  await expect(viewer.page.locator(".cm-content")).toHaveAttribute("contenteditable", "false");
  await expect(viewer.page.getByRole("button", { name: "Task…", exact: true })).toBeDisabled();

  await editor.page
    .getByRole("dialog", { name: "Collaboration" })
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await expect.poll(() => editor.frames.binarySent).toBeGreaterThan(0);
  const framesBeforeEdit = editor.frames.binarySent;
  const ownerFramesBeforeEdit = ownerFrames.binaryReceived;
  await setEditorSource(editor.page, sharedSource);
  await expect.poll(() => editor.frames.binarySent).toBeGreaterThan(framesBeforeEdit);
  const sentDocument = new Y.Doc();
  for (const update of editor.frames.receivedPayloads) Y.applyUpdate(sentDocument, update);
  Y.applyUpdate(sentDocument, editor.frames.sentPayloads.at(-1)!);
  expect(sentDocument.getText("source").toString()).toContain("Secured edit");
  const editPayload = editor.frames.sentPayloads.at(-1)!;
  await expect(editor.page.locator(".collaboration-status")).toHaveText("Live collaboration");
  await expect.poll(() => ownerFrames.binaryReceived).toBeGreaterThan(ownerFramesBeforeEdit);
  await expect
    .poll(() => ownerFrames.receivedPayloads.some((payload) => Buffer.from(payload).equals(Buffer.from(editPayload))))
    .toBe(true);
  await expect.poll(() => editorSource(page)).toBe(sharedSource);
  await expect.poll(() => editorSource(viewer.page)).toBe(sharedSource);

  const maliciousDocument = new Y.Doc();
  maliciousDocument.getText("source").insert(0, "viewer must not write");
  const maliciousUpdate = [...Y.encodeStateAsUpdate(maliciousDocument)];
  const viewerSocket = new URL(`${viewerCredentials.endpoint}/rooms/${viewerCredentials.room}`);
  viewerSocket.protocol = "ws:";
  await expect(
    attemptSocket(viewer.page, viewerSocket.toString(), viewerCredentials.access, maliciousUpdate),
  ).resolves.toMatchObject({
    opened: true,
    code: 1008,
    reason: "Read-only collaboration",
  });
  await expect.poll(() => editorSource(page)).not.toContain("viewer must not write");

  const invalidSocket = new URL(viewerSocket);
  await expect(attemptSocket(viewer.page, invalidSocket.toString(), "x".repeat(43))).resolves.toEqual({
    opened: true,
    code: 4003,
    reason: "Invalid room credential",
  });

  await editor.context.close();
  const reconnectedEditor = await join(browser, editorLink, "Editor Bob reconnected", "editor");
  await expect.poll(() => editorSource(reconnectedEditor.page)).toBe(sharedSource);

  await page.reload();
  const recoveredOwner = page.getByRole("dialog", { name: "Collaboration" });
  await recoveredOwner.getByRole("button", { name: "Join as editor" }).click();
  await expect(recoveredOwner).toContainText("Connected");
  await expect.poll(() => editorSource(page)).toBe(sharedSource);
  await page
    .getByRole("dialog", { name: "Collaboration" })
    .getByRole("button", { name: "Revoke link and create new" })
    .click();
  await page
    .getByRole("alertdialog", { name: "Revoke collaboration link" })
    .getByRole("button", { name: "Revoke and create new link" })
    .click();
  const rotatedDialog = page.getByRole("dialog", { name: "Collaboration" });
  await expect(rotatedDialog.getByLabel("Editor link")).not.toHaveValue(editorLink);
  await expect(rotatedDialog).toContainText("Connected");

  const revokedSocket = new URL(viewerSocket);
  await expect(attemptSocket(viewer.page, revokedSocket.toString(), editorCredentials.access)).resolves.toEqual({
    opened: true,
    code: 4001,
    reason: "Room revoked",
  });
  await expect(reconnectedEditor.page.locator(".collaboration-status")).toHaveText("Collaboration stopped");
  await expect(viewer.page.locator(".collaboration-status")).toHaveText("Collaboration stopped");

  await reconnectedEditor.context.close();
  await viewer.context.close();
});

test("shares a whole Document with independent navigation, management and offline edits", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await createGantt(page);
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "New", exact: true }).click();
  await page.getByRole("menu", { name: "New" }).getByRole("menuitem", { name: "Document…" }).click();
  const name = page.getByRole("dialog", { name: "New document" });
  await name.getByLabel("Name").fill("Shared delivery");
  await name.getByRole("button", { name: "Create document" }).click();
  const navigator = page.getByRole("complementary", { name: "Document navigator" });
  async function addDiagram(kind: string, title: string) {
    await navigator.getByRole("button", { name: "Add diagram", exact: true }).click();
    await navigator.getByLabel("Diagram type").selectOption(kind);
    await navigator.getByLabel("Diagram name").fill(title);
    await navigator.getByRole("button", { name: "Add to document" }).click();
  }
  await addDiagram("wbs", "Scope");
  await setEditorSource(page, "@startwbs\n* Scope\n** Build\n@endwbs");
  await addDiagram("gantt", "Schedule");
  await setEditorSource(page, "@startgantt\n[Build] lasts 2 days\n@endgantt");
  await page.getByRole("button", { name: "Collaborate", exact: true }).click();
  const room = page.getByRole("dialog", { name: "Collaboration" });
  await room.getByLabel("Your name").fill("Alice");
  await room.getByRole("button", { name: "Create private room" }).click();
  await expect(room).toContainText("Connected");
  const editorLink = await room.getByLabel("Editor link").inputValue();
  const viewerLink = await room.getByLabel("Viewer link").inputValue();
  await room.getByRole("button", { name: "Close", exact: true }).click();
  const editor = await join(browser, editorLink, "Bob", "editor");
  const viewer = await join(browser, viewerLink, "Vera", "viewer");
  try {
    for (const peer of [editor, viewer]) {
      await peer.page
        .getByRole("dialog", { name: "Collaboration" })
        .getByRole("button", { name: "Close", exact: true })
        .click();
      await expect(peer.page.getByRole("complementary", { name: "Document navigator" })).toContainText(
        "Shared delivery",
      );
    }
    const remoteNavigator = editor.page.getByRole("complementary", { name: "Document navigator" });
    await remoteNavigator.getByRole("button", { name: /^Scope wbs/ }).click();
    await expect.poll(() => editorSource(editor.page)).toContain("** Build");
    await expect.poll(() => editorSource(page)).toContain("[Build] lasts 2 days");
    const viewerNavigator = viewer.page.getByRole("complementary", { name: "Document navigator" });
    await viewerNavigator.getByRole("button", { name: /^Schedule gantt/ }).click();
    await expect(viewer.page.locator(".cm-content")).toHaveAttribute("contenteditable", "false");
    await expect(viewerNavigator.getByRole("button", { name: "Add diagram", exact: true })).toBeDisabled();
    await expect(viewerNavigator.getByRole("button", { name: "Delete Scope", exact: true })).toHaveCount(0);
    // Disconnected editors can edit different diagrams without replacing each other's content.
    await editor.context.setOffline(true);
    await editor.page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(editor.page.locator(".collaboration-status")).toContainText("offline");
    await setEditorSource(editor.page, "@startwbs\n* Scope\n** Build\n** Verify\n@endwbs");
    await setEditorSource(page, "@startgantt\n[Build] lasts 8 days\n@endgantt");
    await editor.context.setOffline(false);
    await editor.page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(editor.page.locator(".collaboration-status")).toHaveText("Live collaboration");
    await expect.poll(() => editorSource(page)).toContain("lasts 8 days");
    await expect.poll(() => editorSource(editor.page)).toBe("@startwbs\n* Scope\n** Build\n** Verify\n@endwbs");
    await expect.poll(() => editorSource(viewer.page)).toContain("lasts 8 days");
    await navigator.getByRole("button", { name: /^Scope wbs/ }).click();
    await expect.poll(() => editorSource(page)).toBe("@startwbs\n* Scope\n** Build\n** Verify\n@endwbs");
    await remoteNavigator.getByRole("button", { name: /^Schedule gantt/ }).click();
    await expect.poll(() => editorSource(editor.page)).toContain("lasts 8 days");
    // A remote rename and addition update the navigator without switching the owner's diagram.
    await remoteNavigator.getByRole("button", { name: "Rename Scope", exact: true }).click();
    const rename = editor.page.getByRole("dialog", { name: "Rename diagram" });
    await rename.getByLabel("Name").fill("Delivery scope");
    await rename.getByRole("button", { name: "Rename", exact: true }).click();
    await expect(navigator).toContainText("Delivery scope");
    await remoteNavigator.getByRole("button", { name: "Add diagram", exact: true }).click();
    await remoteNavigator.getByLabel("Diagram type").selectOption("component");
    await remoteNavigator.getByLabel("Diagram name").fill("Architecture");
    await remoteNavigator.getByRole("button", { name: "Add to document" }).click();
    await expect(navigator).toContainText("Architecture");
    await expect.poll(() => editorSource(page)).toBe("@startwbs\n* Scope\n** Build\n** Verify\n@endwbs");
    await page.getByRole("button", { name: /online/ }).click();
    await expect(room.getByRole("region", { name: "Connected participants" })).toContainText("Architecture");
  } finally {
    await editor.context.close();
    await viewer.context.close();
  }
});
