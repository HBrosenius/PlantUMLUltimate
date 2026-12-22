// @vitest-environment jsdom
import { Blob as NodeBlob } from "node:buffer";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentSnapshot, WorkspaceSnapshot } from "../../workspace-storage";
import { COPIED_MESSAGE, INCLUDES_WARNING, TOO_LONG_MESSAGE } from "./app-link-copy";
import { ENCRYPTED_WARNING, LINK_NOTE, REFUSED_MESSAGE } from "./AppLinkCopyDialog";
import { decodeAppLink, encodeAppLink } from "./app-link-format";
import { AppLinkHost, type AppLinkHostProps } from "./AppLinkHost";
import { requestAppLinkCopy, resetAppLinkForTests } from "./app-link-store";
import { BLOCKED_BY_DIALOG } from "./SharedDiagramDialog";

const renderer = vi.hoisted(() => ({ result: undefined as object | undefined, ids: [] as string[] }));
vi.mock("../../render/use-renderer", () => ({
  rendererLayoutEngineForDiagramKind: () => "native",
  useRenderer: (source: string, _enabled: boolean, _engine: string, id: string) => {
    renderer.ids.push(id);
    return { status: "idle", result: renderer.result && { source, ...renderer.result } };
  },
}));

const SOURCE = "@startuml\r\nAlice -> Bob : hi\r\n@enduml\r\n";
const written: string[] = [];
let clipboardRefuses = false;
class Item {
  constructor(public data: Record<string, Promise<Blob>>) {}
}

beforeEach(() => {
  resetAppLinkForTests();
  window.history.replaceState(null, "", "/");
  written.length = 0;
  clipboardRefuses = false;
  renderer.result = { svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><text>hi</text></svg>' };
  renderer.ids.length = 0;
  // jsdom's Blob cannot stream, which the decoder needs.
  vi.stubGlobal("Blob", NodeBlob);
  vi.stubGlobal("ClipboardItem", Item);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      write: async ([item]: Item[]) => {
        const blob = await item!.data["text/plain"]!;
        if (clipboardRefuses) throw new Error("refused");
        written.push(await blob.text());
      },
      writeText: async (text: string) => {
        if (clipboardRefuses) throw new Error("refused");
        written.push(text);
      },
    },
  });
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function host(document: Partial<DocumentSnapshot> = {}, source = SOURCE, extra: Partial<AppLinkHostProps> = {}) {
  const props: AppLinkHostProps = {
    activeDocument: { displayName: "Login flow", ...document } as DocumentSnapshot,
    workspace: { source, diagramKind: "sequence", fileName: "login.puml", theme: "dark" } as WorkspaceSnapshot,
    tabs: { activeId: "tab-1", addDocument: vi.fn(() => "tab-2") },
    newDocumentOpen: false,
    openDialog: vi.fn(),
    closeNewDocumentDialog: vi.fn(),
    notify: vi.fn(),
    ...extra,
  };
  render(<AppLinkHost {...props} />);
  return props;
}
const paste = (link: string) =>
  act(() => {
    window.history.replaceState(null, "", link.slice(link.indexOf("#")));
    window.dispatchEvent(new Event("hashchange"));
  });
const linkTo = (source = SOURCE, name = "Shared\u202e one") =>
  encodeAppLink("https://x.test/", { kind: "sequence", name, source })!;

describe("copying an app link", () => {
  it("copies a link to the active diagram and says what it holds", async () => {
    const props = host();
    act(requestAppLinkCopy);
    await waitFor(() => expect(props.notify).toHaveBeenCalledWith(COPIED_MESSAGE));
    expect(screen.queryByRole("dialog")).toBeNull();
    await expect(decodeAppLink(written[0]!.split("#diagram=")[1]!)).resolves.toEqual({
      kind: "sequence",
      name: "Login flow",
      source: SOURCE,
    });
  });

  it("uses writeText where ClipboardItem does not exist", async () => {
    vi.stubGlobal("ClipboardItem", undefined);
    const props = host({ displayName: undefined });
    act(requestAppLinkCopy);
    await waitFor(() => expect(props.notify).toHaveBeenCalledWith(COPIED_MESSAGE));
    await expect(decodeAppLink(written[0]!.split("#diagram=")[1]!)).resolves.toMatchObject({ name: "login" });
  });

  it("offers the link to copy by hand when the clipboard refuses", async () => {
    clipboardRefuses = true;
    const props = host();
    act(requestAppLinkCopy);
    expect(await screen.findByText(REFUSED_MESSAGE)).toBeTruthy();
    expect(screen.getByText(LINK_NOTE)).toBeTruthy();
    expect((screen.getByRole("textbox", { name: "App link" }) as HTMLInputElement).value).toContain("#diagram=1.");
    expect(props.notify).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("warns that included files are not in the link, but not for bundled ones", async () => {
    const props = host({}, "@startuml\n!include common.puml\nA -> B\n@enduml");
    act(requestAppLinkCopy);
    expect(await screen.findByText(INCLUDES_WARNING)).toBeTruthy();
    expect(written).toHaveLength(1);
    expect(props.notify).not.toHaveBeenCalled();
    cleanup();
    const bundled = host({}, "@startuml\n!theme cerulean\n!include <C4/C4_Container>\n@enduml");
    act(requestAppLinkCopy);
    await waitFor(() => expect(bundled.notify).toHaveBeenCalledWith(COPIED_MESSAGE));
  });

  const noise = (length: number) => {
    let seed = 7;
    return Array.from({ length }, () => String.fromCharCode(33 + ((seed = (seed * 48271) % 2147483647) % 90))).join("");
  };

  it("warns about a long link but copies it", async () => {
    host({}, noise(9_000));
    act(requestAppLinkCopy);
    expect(await screen.findByText(/characters long, and some chat and email apps may cut it/)).toBeTruthy();
    expect(written[0]!.length).toBeGreaterThan(8_000);
  });

  it("copies nothing when the link would be too long", async () => {
    const props = host({}, noise(40_000));
    act(requestAppLinkCopy);
    expect(await screen.findByText(TOO_LONG_MESSAGE)).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(written).toEqual([]);
    expect(props.notify).not.toHaveBeenCalled();
  });

  it("asks first for an encrypted document", async () => {
    const props = host({ encrypted: true });
    act(requestAppLinkCopy);
    expect(await screen.findByText(ENCRYPTED_WARNING)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(written).toEqual([]);
    act(requestAppLinkCopy);
    fireEvent.click(await screen.findByRole("button", { name: "Copy link" }));
    await waitFor(() => expect(props.notify).toHaveBeenCalledWith(COPIED_MESSAGE));
    expect(written).toHaveLength(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("the shared diagram view", () => {
  it("shows the diagram and changes nothing", async () => {
    const props = host();
    paste(linkTo());
    expect(await screen.findByText("Shared one")).toBeTruthy();
    expect((screen.getByRole("textbox", { name: "PlantUML source" }) as HTMLTextAreaElement).readOnly).toBe(true);
    expect(document.querySelector(".shared-diagram-canvas svg")).toBeTruthy();
    expect(document.querySelector(".app-link-layer")?.getAttribute("data-theme")).toBe("dark");
    expect(renderer.ids).toContain("app-link-viewer");
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByText("125%")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Copy source" }));
    expect(await screen.findByText("Source copied")).toBeTruthy();
    expect(written[0]).toBe(SOURCE);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(props.tabs.addDocument).not.toHaveBeenCalled();
    expect(props.closeNewDocumentDialog).not.toHaveBeenCalled();
    expect(props.openDialog).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
  });

  it("shows the error and the source of a diagram that cannot be drawn", async () => {
    renderer.result = { error: "Syntax Error?" };
    host();
    paste(linkTo());
    expect((await screen.findByRole("alert")).textContent).toBe("Syntax Error?");
    expect(screen.getByRole("textbox", { name: "PlantUML source" })).toBeTruthy();
  });

  it("adds one unsaved document on Edit a copy", async () => {
    const props = host();
    paste(linkTo());
    fireEvent.click(await screen.findByRole("button", { name: "Edit a copy" }));
    expect(props.tabs.addDocument).toHaveBeenCalledTimes(1);
    expect(props.tabs.addDocument).toHaveBeenCalledWith(
      expect.objectContaining({ diagramKind: "sequence", displayName: "Shared one", source: SOURCE, dirty: true }),
    );
    expect(props.closeNewDocumentDialog).toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("does not switch documents under another open dialog", async () => {
    const other = document.createElement("div");
    other.setAttribute("aria-modal", "true");
    document.body.append(other);
    const props = host();
    paste(linkTo());
    fireEvent.click(await screen.findByRole("button", { name: "Edit a copy" }));
    expect(screen.getByText(BLOCKED_BY_DIALOG)).toBeTruthy();
    expect(props.tabs.addDocument).not.toHaveBeenCalled();
    other.remove();
  });

  it("keeps a start screen with typed text, without letting it replace the copy", async () => {
    const start = document.createElement("div");
    start.className = "new-document-dialog";
    start.setAttribute("aria-modal", "true");
    start.innerHTML = '<input value="My plan">';
    document.body.append(start);
    const props = host({}, SOURCE, { newDocumentOpen: true });
    paste(linkTo());
    fireEvent.click(await screen.findByRole("button", { name: "Edit a copy" }));
    expect(props.closeNewDocumentDialog).not.toHaveBeenCalled();
    expect(props.openDialog).toHaveBeenCalledWith({ kind: "new-document", replaceActiveDocument: false });
    start.remove();
  });

  it("says why a damaged link opens nothing, and a later link replaces it", async () => {
    const props = host();
    paste("#diagram=1.abc");
    expect((await screen.findByRole("alert")).textContent).toContain("damaged or incomplete");
    expect(screen.queryByRole("button", { name: "Edit a copy" })).toBeNull();
    paste(linkTo(SOURCE, "Second"));
    expect(await screen.findByText("Second")).toBeTruthy();
    expect(props.tabs.addDocument).not.toHaveBeenCalled();
  });
});
