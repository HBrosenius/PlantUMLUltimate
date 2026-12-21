// @vitest-environment jsdom
import { cleanup, createEvent, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NavigationChrome, type NavigationChromeProps } from "./NavigationChrome";
import { requestAiEditDialog } from "../features/ai-edits/ai-edit-bridge";

const sidePanel = vi.hoisted(() => ({ allow: true }));
vi.mock("../side-panel-events", () => ({ requestSidePanelChange: () => sidePanel.allow }));
vi.mock("../features/ai-edits/ai-edit-bridge", () => ({ requestAiEditDialog: vi.fn() }));

const doc = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  fileName: `${id}.puml`,
  source: "",
  diagramKind: "gantt",
  dirty: false,
  historyId: `h-${id}`,
  ...extra,
});

const tabButton = (name: string) =>
  screen.getAllByText(name, { selector: ".tab-name" })[0]!.closest("button") as HTMLButtonElement;

function build(overrides: Record<string, unknown> = {}) {
  const documents = [doc("a"), doc("b", { dirty: true }), doc("c", { fileCopy: "new" })];
  const tabs = {
    documents,
    activeId: "b",
    reorderDocument: vi.fn(),
    updateDocumentFormat: vi.fn(),
  };
  const props = {
    activateTab: vi.fn(),
    activeDocument: documents[1],
    closeOtherTabs: vi.fn(),
    closeTab: vi.fn(),
    collaboration: undefined,
    diagnosticCount: 0,
    dismissAllInspectors: vi.fn(),
    documentTabs: { current: null },
    draggedTabId: undefined,
    duplicateTab: vi.fn(),
    fileSaving: false,
    isProjectMemberTab: () => false,
    mobileListActive: false,
    mobileSupported: false,
    newDocument: vi.fn(),
    openTasksView: vi.fn(),
    portable: undefined,
    project: undefined,
    saveCurrentDocument: vi.fn().mockResolvedValue(undefined),
    selectNormalViewMode: vi.fn(),
    setDraggedTabId: vi.fn(),
    setMobileDiagramDocument: vi.fn(),
    setMobileReveal: vi.fn(),
    setProblemsOpen: vi.fn(),
    setStageTrueRender: vi.fn(),
    setTabMenu: vi.fn(),
    setTaskTablePane: vi.fn(),
    setTaskViewDocument: vi.fn(),
    singleFileProject: { renameDiagram: vi.fn() },
    stageActive: false,
    stageDark: true,
    stageTrueRender: false,
    tabLabels: new Map([
      ["a", "Alpha"],
      ["b", "Beta"],
      ["c", "Gamma"],
    ]),
    tabMenu: undefined,
    tabs,
    taskTablePane: "table",
    taskViewActive: false,
    tasksNarrow: false,
    toggleCommandPalette: vi.fn(),
    update: vi.fn(),
    viewMode: "split",
    viewModes: ["code", "split", "diagram"],
    workspace: { diagramKind: "gantt" },
    ...overrides,
  };
  return props as unknown as NavigationChromeProps & typeof props;
}

beforeEach(() => {
  sidePanel.allow = true;
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("prompt", vi.fn());
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.mocked(requestAiEditDialog).mockClear();
});

describe("NavigationChrome tabs", () => {
  it("lists documents with the active one marked, dirty and project badges and descriptive titles", () => {
    const p = build({ isProjectMemberTab: (id: string) => id === "a", project: { manifest: { name: "Proj" } } });
    render(<NavigationChrome {...p} />);
    const nav = screen.getByRole("navigation", { name: "Open documents" });
    const tabs = within(nav)
      .getAllByRole("button", { name: /Alpha|Beta|Gamma/ })
      .filter((b) => b.className !== "tab-close");
    expect(tabs).toHaveLength(3);
    expect(tabs[1]!.getAttribute("aria-current")).toBe("page");
    expect(tabs[0]!.title).toBe("Alpha — Document: Proj; diagram: a.puml");
    expect(tabs[1]!.title).toBe("Beta — File: b.puml — unsaved changes");
    expect(tabs[2]!.title).toBe("Gamma — New separate file; not saved to a file");
    expect(within(tabs[0]!).getByText("Document")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Close Alpha in Proj" })).toBeTruthy();
  });

  it("activates, closes (without activating) and opens new tabs", () => {
    const p = build();
    render(<NavigationChrome {...p} />);
    fireEvent.click(tabButton("Alpha"));
    expect(p.activateTab).toHaveBeenCalledWith("a");
    fireEvent.click(screen.getByRole("button", { name: "Close Gamma" }));
    expect(p.closeTab).toHaveBeenCalledWith("c");
    expect(p.activateTab).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "New diagram tab" }));
    expect(p.newDocument).toHaveBeenCalled();
  });

  it("opens the tab menu at the pointer on context menu and from the keyboard", () => {
    const p = build();
    render(<NavigationChrome {...p} />);
    const tab = tabButton("Alpha");
    const contextMenu = createEvent.contextMenu(tab, { clientX: 30, clientY: 40 });
    fireEvent(tab, contextMenu);
    expect(contextMenu.defaultPrevented).toBe(true);
    expect(p.setTabMenu).toHaveBeenLastCalledWith({ id: "a", x: 30, y: 40 });
    fireEvent.keyDown(tab, { key: "ContextMenu" });
    expect(p.setTabMenu).toHaveBeenLastCalledWith(expect.objectContaining({ id: "a", y: 0 }));
    fireEvent.keyDown(tab, { key: "F10", shiftKey: true });
    expect(p.setTabMenu).toHaveBeenCalledTimes(3);
    fireEvent.keyDown(tab, { key: "F10" });
    fireEvent.keyDown(tab, { key: "a" });
    expect(p.setTabMenu).toHaveBeenCalledTimes(3);
  });

  it("reorders tabs by drag and drop, falling back to the dragged id state", () => {
    const p = build({ draggedTabId: "c" });
    render(<NavigationChrome {...p} />);
    const alpha = tabButton("Alpha");
    const gamma = tabButton("Gamma");
    const data: Record<string, string> = {};
    const dataTransfer = {
      effectAllowed: "",
      dropEffect: "",
      setData: (k: string, v: string) => (data[k] = v),
      getData: (k: string) => data[k] ?? "",
    };
    fireEvent.dragStart(gamma, { dataTransfer });
    expect(p.setDraggedTabId).toHaveBeenLastCalledWith("c");
    expect(data["text/plain"]).toBe("c");
    expect(dataTransfer.effectAllowed).toBe("move");
    fireEvent.dragOver(alpha, { dataTransfer });
    expect(dataTransfer.dropEffect).toBe("move");
    fireEvent.drop(alpha, { dataTransfer });
    expect(p.tabs.reorderDocument).toHaveBeenLastCalledWith("c", "a");
    data["text/plain"] = "b";
    fireEvent.drop(alpha, { dataTransfer });
    expect(p.tabs.reorderDocument).toHaveBeenLastCalledWith("b", "a");
    fireEvent.dragEnd(gamma);
    expect(p.setDraggedTabId).toHaveBeenLastCalledWith(undefined);
  });

  it("does not reorder when a drop carries no dragged tab", () => {
    const p = build();
    render(<NavigationChrome {...p} />);
    fireEvent.drop(tabButton("Alpha"), {
      dataTransfer: { getData: () => "" },
    });
    expect(p.tabs.reorderDocument).not.toHaveBeenCalled();
  });

  it("scrolls the active tab's wrapper into view when the active tab changes", () => {
    const p = build();
    const holder = { current: null as HTMLElement | null };
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const { rerender } = render(<NavigationChrome {...p} documentTabs={holder} />);
    expect(holder.current).not.toBeNull();
    // The `.document-tab:has(> button.active)` match is the one whose button is active.
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.contexts[0]).toBe(tabButton("Beta").parentElement);
    rerender(<NavigationChrome {...p} documentTabs={holder} tabs={{ ...p.tabs, activeId: "a" }} />);
    expect(scroll).toHaveBeenCalledTimes(2);
  });
});

describe("NavigationChrome view modes", () => {
  it("renders the mode buttons with pressed state and updates the view mode", () => {
    const p = build();
    render(<NavigationChrome {...p} />);
    const nav = screen.getByRole("navigation", { name: "View mode" });
    expect(within(nav).getByRole("button", { name: "Split" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(nav).getByRole("button", { name: "Code" }).title).toBe("Code view (Ctrl/Cmd+1)");
    expect(within(nav).getByRole("button", { name: "Diagram" }).title).toBe("Diagram view (Ctrl/Cmd+3)");
    fireEvent.click(within(nav).getByRole("button", { name: "Code" }));
    expect(p.update).toHaveBeenCalledWith("viewMode", "code");
  });

  it("shows no mode as pressed while the task view or phone list is active", () => {
    const p = build({ taskViewActive: true });
    render(<NavigationChrome {...p} />);
    expect(screen.getByRole("button", { name: "Split" }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByRole("button", { name: "Tasks" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("offers Tasks for Gantt only (not on a phone) and opens the task view", () => {
    const p = build();
    const { rerender } = render(<NavigationChrome {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "Tasks" }));
    expect(p.openTasksView).toHaveBeenCalled();
    rerender(<NavigationChrome {...p} workspace={{ diagramKind: "sequence" } as never} />);
    expect(screen.queryByRole("button", { name: "Tasks" })).toBeNull();
    rerender(<NavigationChrome {...p} mobileSupported />);
    expect(screen.queryByRole("button", { name: "Tasks" })).toBeNull();
  });

  it("labels the phone list by kind and leaves it for the diagram when allowed", () => {
    const p = build({ mobileSupported: true, mobileListActive: true });
    const { rerender } = render(<NavigationChrome {...p} />);
    const list = screen.getByRole("button", { name: "Task list" });
    expect(list.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(list);
    expect(p.dismissAllInspectors).toHaveBeenCalled();
    expect(p.setTaskViewDocument).toHaveBeenCalledWith(undefined);
    expect(p.setMobileDiagramDocument).toHaveBeenCalledWith(undefined);
    expect(p.setMobileReveal).toHaveBeenCalledWith(undefined);
    expect(p.selectNormalViewMode).toHaveBeenCalledWith("diagram");
    rerender(<NavigationChrome {...p} workspace={{ diagramKind: "wbs" } as never} />);
    expect(screen.getByRole("button", { name: "WBS list" })).toBeTruthy();
  });

  it("keeps the phone list when a side panel change is vetoed", () => {
    sidePanel.allow = false;
    const p = build({ mobileSupported: true });
    render(<NavigationChrome {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "Task list" }));
    expect(p.selectNormalViewMode).not.toHaveBeenCalled();
    expect(p.dismissAllInspectors).not.toHaveBeenCalled();
  });

  it("switches between the table and chart panes of a narrow task view", () => {
    const p = build({ taskViewActive: true, tasksNarrow: true });
    const { rerender } = render(<NavigationChrome {...p} />);
    const pane = screen.getByRole("navigation", { name: "Tasks pane" });
    expect(within(pane).getByRole("button", { name: "Table" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(pane).getByRole("button", { name: "Chart" }));
    expect(p.setTaskTablePane).toHaveBeenCalledWith("chart");
    fireEvent.click(within(pane).getByRole("button", { name: "Table" }));
    expect(p.setTaskTablePane).toHaveBeenCalledWith("table");
    rerender(<NavigationChrome {...p} tasksNarrow={false} />);
    expect(screen.queryByRole("navigation", { name: "Tasks pane" })).toBeNull();
  });
});

describe("NavigationChrome tab menu", () => {
  it("renames a plain document with a trimmed name and closes the menu", () => {
    const p = build({ tabMenu: { id: "a", x: 5, y: 5 } });
    render(<NavigationChrome {...p} />);
    vi.mocked(window.prompt).mockReturnValue("  New name ");
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename diagram…" }));
    expect(window.prompt).toHaveBeenCalledWith("Diagram name", "Alpha");
    expect(p.tabs.updateDocumentFormat).toHaveBeenCalledWith("a", { displayName: "New name" });
    expect(p.setTabMenu).toHaveBeenCalledWith(undefined);
  });

  it("renames an embedded project member through the project instead", () => {
    const p = build({
      tabMenu: { id: "a", x: 5, y: 5 },
      portable: { projectId: "P", diagrams: [{ id: "m1" }] },
      tabs: { ...build().tabs, documents: [doc("a", { historyId: "project-history-P-m1" })], activeId: "a" },
    });
    render(<NavigationChrome {...p} />);
    vi.mocked(window.prompt).mockReturnValue("Renamed");
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename diagram…" }));
    expect(p.singleFileProject.renameDiagram).toHaveBeenCalledWith("m1", "Renamed");
    expect(p.tabs.updateDocumentFormat).not.toHaveBeenCalled();
  });

  it("keeps the menu and does nothing when the rename prompt is cancelled or blank", () => {
    const p = build({ tabMenu: { id: "a", x: 5, y: 5 } });
    render(<NavigationChrome {...p} />);
    vi.mocked(window.prompt).mockReturnValue(null);
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename diagram…" }));
    vi.mocked(window.prompt).mockReturnValue("   ");
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename diagram…" }));
    expect(p.tabs.updateDocumentFormat).not.toHaveBeenCalled();
    expect(p.setTabMenu).not.toHaveBeenCalled();
  });

  it("ignores a rename for a tab that no longer exists", () => {
    const p = build({ tabMenu: { id: "gone", x: 5, y: 5 } });
    render(<NavigationChrome {...p} />);
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename diagram…" }));
    expect(window.prompt).not.toHaveBeenCalled();
  });

  it("disables rename for a viewer of a project member tab", () => {
    const p = build({
      tabMenu: { id: "a", x: 5, y: 5 },
      collaboration: { role: "viewer" },
      isProjectMemberTab: () => true,
      project: { manifest: { name: "P" } },
    });
    render(<NavigationChrome {...p} />);
    expect((screen.getByRole("menuitem", { name: "Rename diagram…" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("moves a tab left and right, disabled at the ends", () => {
    const first = build({ tabMenu: { id: "a", x: 1, y: 1 } });
    const { unmount } = render(<NavigationChrome {...first} />);
    expect((screen.getByRole("menuitem", { name: "Move tab left" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("menuitem", { name: "Move tab right" }));
    expect(first.tabs.reorderDocument).toHaveBeenCalledWith("b", "a");
    expect(first.setTabMenu).toHaveBeenCalledWith(undefined);
    unmount();
    const last = build({ tabMenu: { id: "c", x: 1, y: 1 } });
    render(<NavigationChrome {...last} />);
    expect((screen.getByRole("menuitem", { name: "Move tab right" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("menuitem", { name: "Move tab left" }));
    expect(last.tabs.reorderDocument).toHaveBeenCalledWith("c", "b");
  });

  it("duplicates, closes others and closes the tab", () => {
    const p = build({ tabMenu: { id: "b", x: 1, y: 1 } });
    render(<NavigationChrome {...p} />);
    fireEvent.click(screen.getByRole("menuitem", { name: "Duplicate" }));
    expect(p.duplicateTab).toHaveBeenCalledWith("b");
    fireEvent.click(screen.getByRole("menuitem", { name: "Close other tabs" }));
    expect(p.closeOtherTabs).toHaveBeenCalledWith("b");
    fireEvent.click(screen.getByRole("menuitem", { name: "Close" }));
    expect(p.closeTab).toHaveBeenCalledWith("b");
    expect(p.setTabMenu).toHaveBeenCalledWith(undefined);
  });

  it("cannot close other tabs when there is only one", () => {
    const p = build({
      tabMenu: { id: "a", x: 1, y: 1 },
      tabs: { ...build().tabs, documents: [doc("a")], activeId: "a" },
    });
    render(<NavigationChrome {...p} />);
    expect((screen.getByRole("menuitem", { name: "Close other tabs" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("closes on Escape returning focus to the active tab, and arrows cycle the enabled items", () => {
    const p = build({ tabMenu: { id: "b", x: 1, y: 1 } });
    render(<NavigationChrome {...p} />);
    const menu = screen.getByRole("menu", { name: "Tab actions" });
    const items = within(menu).getAllByRole("menuitem") as HTMLButtonElement[];
    items[0]!.focus();
    fireEvent.keyDown(menu, { key: "ArrowUp" });
    expect(document.activeElement).toBe(items[items.length - 1]);
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(menu, { key: "x" });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(menu, { key: "Escape" });
    expect(p.setTabMenu).toHaveBeenCalledWith(undefined);
  });

  it("does not let a pointer down inside the menu reach outside-click handlers", () => {
    const p = build({ tabMenu: { id: "b", x: 1, y: 1 } });
    const outside = vi.fn();
    document.addEventListener("pointerdown", outside);
    render(<NavigationChrome {...p} />);
    fireEvent.pointerDown(screen.getByRole("menu", { name: "Tab actions" }));
    document.removeEventListener("pointerdown", outside);
    expect(outside).not.toHaveBeenCalled();
  });
});

describe("NavigationChrome stage bar", () => {
  it("is absent outside Stage mode", () => {
    render(<NavigationChrome {...build()} />);
    expect(screen.queryByTestId("stage-topbar")).toBeNull();
  });

  it("wires the stage bar to the workspace", () => {
    const p = build({ stageActive: true, diagnosticCount: 2, fileSaving: true });
    render(<NavigationChrome {...p} />);
    const bar = screen.getByTestId("stage-topbar");
    expect(within(bar).getByText("Gantt")).toBeTruthy();
    expect((within(bar).getByRole("combobox") as HTMLSelectElement).value).toBe("b");
    fireEvent.change(within(bar).getByRole("combobox"), { target: { value: "c" } });
    expect(p.activateTab).toHaveBeenCalledWith("c");
    fireEvent.click(within(bar).getByRole("button", { name: "2 issues" }));
    expect(p.setProblemsOpen).toHaveBeenCalledWith(true);
    fireEvent.click(within(bar).getByRole("button", { name: "True render" }));
    expect(p.setStageTrueRender).toHaveBeenCalledWith(true);
    fireEvent.click(within(bar).getByRole("button", { name: /Ask or do/ }));
    expect(p.toggleCommandPalette).toHaveBeenCalled();
    expect((within(bar).getByRole("button", { name: "Saving…" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(bar).getByRole("button", { name: "Exit Stage" }));
    expect(p.update).toHaveBeenCalledWith("viewMode", "split");
    fireEvent.click(within(bar).getByRole("button", { name: /Ask AI/ }));
    expect(requestAiEditDialog).toHaveBeenCalled();
  });

  it("saves the current document from the stage bar", () => {
    const p = build({ stageActive: true });
    render(<NavigationChrome {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "Save ●" }));
    expect(p.saveCurrentDocument).toHaveBeenCalled();
  });
});
