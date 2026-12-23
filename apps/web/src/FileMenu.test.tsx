// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FileMenu } from "./FileMenu";

type Props = ComponentProps<typeof FileMenu>;
const REQUIRED = [
  "onNew",
  "onOpen",
  "onSave",
  "onSaveAs",
  "onVersionHistory",
  "onBackup",
  "onRestore",
  "onExportSource",
  "onExportSvg",
  "onExportPng",
  "onExportPdf",
  "onExportSnapshot",
  "onCopyImage",
  "onCopyMarkdown",
  "onCopyConfluence",
] as const;
const OPTIONAL = [
  "onNewProject",
  "onOpenRecent",
  "onOpenGitHub",
  "onOpenGitLab",
  "onProposeNewOnGitHub",
  "onProposeNewOnGitLab",
  "onOpenProject",
  "onProjectConnections",
  "onSaveAsStarter",
  "onDocumentSettings",
  "onExportPreview",
  "onShareLink",
] as const;
const mocks = (names: readonly string[]) =>
  Object.fromEntries(names.map((name) => [name, vi.fn()])) as Record<string, ReturnType<typeof vi.fn>>;

let queued: FrameRequestCallback[] = [];
const flush = () => act(() => queued.splice(0).forEach((callback) => callback(0)));
beforeEach(() => {
  queued = [];
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => queued.push(callback));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const fileButton = () => screen.getByRole("button", { name: "File" });
const open = () => fireEvent.click(fileButton());
const submenu = (name: string) => fireEvent.click(screen.getByRole("menuitem", { name }));

function menu(extra: Partial<Props> = {}) {
  const callbacks = mocks([...REQUIRED, ...OPTIONAL]);
  const props = { canExport: true, projectName: "Roadmap", ...callbacks, ...extra } as unknown as Props;
  render(<FileMenu {...props} />);
  return callbacks;
}

describe("FileMenu", () => {
  const COMMANDS: Array<[path: string[], label: string, handler: string]> = [
    [["Document: Roadmap"], "Diagram connections", "onProjectConnections"],
    [["New"], "Diagram…", "onNew"],
    [["New"], "Document…", "onNewProject"],
    [["Open"], "Diagram…", "onOpen"],
    [["Open"], "Recent files & import…", "onOpenRecent"],
    [["Open"], "From GitHub…", "onOpenGitHub"],
    [["Open"], "From GitLab…", "onOpenGitLab"],
    [["Open"], "Document…", "onOpenProject"],
    [[], "Propose as new file on GitHub…", "onProposeNewOnGitHub"],
    [[], "Propose as new file on GitLab…", "onProposeNewOnGitLab"],
    [[], "Save", "onSave"],
    [[], "Save as…", "onSaveAs"],
    [[], "Save as starter…", "onSaveAsStarter"],
    [[], "Version history…", "onVersionHistory"],
    [[], "Document settings…", "onDocumentSettings"],
    [[], "Workspace backup…", "onBackup"],
    [[], "Workspace restore…", "onRestore"],
    [["Export"], "Export…", "onExportPreview"],
    [["Export"], "Link and embed…", "onShareLink"],
    [["Export"], "Source", "onExportSource"],
    [["Export"], "Quick download SVG", "onExportSvg"],
    [["Export"], "Quick download PNG", "onExportPng"],
    [["Export"], "Quick download PDF", "onExportPdf"],
    [["Export"], "Snapshot (HTML)", "onExportSnapshot"],
    [["Export"], "Copy image", "onCopyImage"],
    [["Export"], "Copy as Markdown", "onCopyMarkdown"],
    [["Export"], "Copy for Confluence", "onCopyConfluence"],
  ];

  it.each(COMMANDS)("%j %s runs its handler, closes the menu and returns focus to File", (path, label, handler) => {
    const callbacks = menu();
    open();
    for (const step of path) submenu(step);
    fireEvent.click(screen.getByRole("menuitem", { name: label }));
    expect(callbacks[handler]).toHaveBeenCalledTimes(1);
    const others = Object.entries(callbacks).filter(([name]) => name !== handler && callbacks[name]!.mock.calls.length);
    expect(others).toEqual([]);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(fileButton());
  });

  it("leaves out commands whose handlers are not provided", () => {
    menu(Object.fromEntries(OPTIONAL.map((name) => [name, undefined])) as Partial<Props>);
    open();
    expect(screen.queryByRole("menuitem", { name: /^Document:/ })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: /Propose as new file/ })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Save as starter…" })).toBeNull();
    submenu("New");
    expect(screen.queryByRole("menuitem", { name: "Document…" })).toBeNull();
    submenu("Open");
    expect(screen.queryByRole("menuitem", { name: /From Git/ })).toBeNull();
    submenu("Export");
    expect(screen.queryByRole("menuitem", { name: "Link and embed…" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Export…" })).toBeNull();
  });

  it("opens only one submenu at a time and reports it as expanded", () => {
    menu();
    open();
    const newItem = screen.getByRole("menuitem", { name: "New" });
    expect(newItem.getAttribute("aria-expanded")).toBe("false");
    submenu("New");
    expect(screen.getByRole("menu", { name: "New" })).toBeTruthy();
    expect(newItem.getAttribute("aria-expanded")).toBe("true");
    submenu("Open");
    expect(screen.queryByRole("menu", { name: "New" })).toBeNull();
    expect(screen.getByRole("menu", { name: "Open" })).toBeTruthy();
    fireEvent.pointerEnter(screen.getByRole("menuitem", { name: "Export" }).parentElement!);
    expect(screen.getByRole("menu", { name: "Export" })).toBeTruthy();
    fireEvent.pointerEnter(screen.getByRole("menuitem", { name: /^Document:/ }).parentElement!);
    expect(screen.getByRole("menu", { name: "Document" })).toBeTruthy();
    fireEvent.pointerEnter(screen.getByRole("menuitem", { name: "New" }).parentElement!);
    expect(screen.getByRole("menu", { name: "New" })).toBeTruthy();
    fireEvent.pointerEnter(screen.getByRole("menuitem", { name: "Open" }).parentElement!);
    expect(screen.getByRole("menu", { name: "Open" })).toBeTruthy();
  });

  it("closes the menu again from the File button", () => {
    menu();
    open();
    expect(fileButton().getAttribute("aria-expanded")).toBe("true");
    open();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("disables saving while a save is in progress, with the reason", () => {
    const callbacks = menu({ saving: true });
    open();
    for (const name of ["Save", "Save as…"]) {
      const item = screen.getByRole("menuitem", {
        name: name === "Save" ? /^Save(Ctrl|$)/ : name,
      }) as HTMLButtonElement;
      expect(item.disabled).toBe(true);
      expect(item.title).toBe("Saving is in progress");
      fireEvent.click(item);
    }
    expect(callbacks.onSave).not.toHaveBeenCalled();
    expect(callbacks.onSaveAs).not.toHaveBeenCalled();
  });

  it("disables rendered-image exports until the preview has rendered", () => {
    menu({ canExport: false });
    open();
    submenu("Export");
    for (const name of [
      "Quick download SVG",
      "Quick download PNG",
      "Quick download PDF",
      "Snapshot (HTML)",
      "Copy image",
    ]) {
      const item = screen.getByRole("menuitem", { name }) as HTMLButtonElement;
      expect(item.disabled).toBe(true);
      expect(item.title).toMatch(/Wait for the current diagram preview/);
    }
    expect((screen.getByRole("menuitem", { name: "Source" }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole("menuitem", { name: "Copy as Markdown" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("does nothing for Document settings when no handler is given", () => {
    menu({ onDocumentSettings: undefined });
    open();
    fireEvent.click(screen.getByRole("menuitem", { name: "Document settings…" }));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("closes on Escape with focus restored, and on a press outside but not inside", () => {
    menu();
    open();
    fireEvent.pointerDown(screen.getByRole("menu"));
    expect(screen.getByRole("menu")).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
    open();
    fireEvent.keyDown(window, { key: "Escape" });
    flush();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(fileButton());
  });

  it("walks the items with the arrow keys, opens a submenu with ArrowRight and leaves it with ArrowLeft", () => {
    menu();
    fireEvent.keyDown(fileButton(), { key: "ArrowDown" });
    flush();
    const panel = screen.getByRole("menu", { name: "File" });
    const first = document.activeElement as HTMLElement;
    expect(first).toBe(screen.getAllByRole("menuitem")[0]);
    fireEvent.keyDown(panel, { key: "ArrowUp" });
    expect(document.activeElement).not.toBe(first);
    fireEvent.keyDown(panel, { key: "ArrowDown" });
    expect(document.activeElement).toBe(first);
    const newItem = screen.getByRole("menuitem", { name: "New" });
    newItem.focus();
    fireEvent.keyDown(panel, { key: "ArrowRight" });
    flush();
    expect(screen.getByRole("menu", { name: "New" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Diagram…" }));
    fireEvent.keyDown(screen.getByRole("menu", { name: "File" }), { key: "ArrowLeft" });
    expect(screen.queryByRole("menu", { name: "New" })).toBeNull();
    expect(document.activeElement).toBe(newItem);
    // ArrowRight on an item that is not a submenu does nothing.
    screen.getByRole("menuitem", { name: "Version history…" }).focus();
    expect(fireEvent.keyDown(panel, { key: "ArrowRight" })).toBe(true);
    // ArrowLeft outside a submenu does nothing.
    expect(fireEvent.keyDown(panel, { key: "ArrowLeft" })).toBe(true);
  });

  it("opens the Export submenu from its own ArrowRight handler", () => {
    menu();
    open();
    const exportItem = screen.getByRole("menuitem", { name: "Export" });
    exportItem.focus();
    fireEvent.keyDown(exportItem, { key: "ArrowRight" });
    flush();
    expect(screen.getByRole("menu", { name: "Export" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Export…" }));
  });
});

describe("Follow changes on disk", () => {
  const item = () => screen.getByRole("menuitemcheckbox", { name: "Follow changes on disk" });

  it("is shown only when the tab can follow its file", () => {
    menu();
    open();
    expect(screen.queryByRole("menuitemcheckbox")).toBeNull();
  });

  it("shows whether it is on, toggles, and is reachable with the arrow keys", () => {
    const onToggleFollow = vi.fn();
    menu({ following: true, onToggleFollow });
    open();
    expect(item().getAttribute("aria-checked")).toBe("true");
    screen.getByRole("menuitem", { name: "Save as…" }).focus();
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(item());
    fireEvent.click(item());
    expect(onToggleFollow).toHaveBeenCalledOnce();
  });
});
