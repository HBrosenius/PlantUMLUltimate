// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  closeDocumentConfirmation,
  closeOtherDocumentsConfirmation,
  useDocumentTabLifecycle,
} from "./use-document-tab-lifecycle";
import type { DocumentSnapshot } from "./workspace-storage";

const doc = (id: string, dirty = false) => ({ id, dirty, fileName: `${id}.puml` }) as unknown as DocumentSnapshot;

function setup(documents: DocumentSnapshot[], activeId = documents[0]?.id ?? "a", selectedTaskId?: string) {
  const o = {
    tabs: {
      activeId,
      documents,
      activateDocument: vi.fn(),
      closeDocument: vi.fn(),
      duplicateDocument: vi.fn(() => "copy"),
      closeOtherDocuments: vi.fn(),
    },
    selectedTaskId,
    setSelectedTaskId: vi.fn(),
    resetTransientSelection: vi.fn(),
    removeHistory: vi.fn(),
    retainHistories: vi.fn(),
    releaseDocumentResources: vi.fn(),
    retainDocumentResources: vi.fn(),
    closeTabMenu: vi.fn(),
    openNewDocumentDialog: vi.fn(),
    setInteractionMessage: vi.fn(),
  };
  const hook = renderHook(() => useDocumentTabLifecycle(o));
  return { o, ...hook };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("confirmation messages", () => {
  it("only warns for dirty documents", () => {
    expect(closeDocumentConfirmation(doc("a"))).toBeUndefined();
    expect(closeDocumentConfirmation(doc("a", true))).toContain("a.puml");
  });
  it("counts other tabs and unsaved ones with correct plural", () => {
    expect(closeOtherDocumentsConfirmation([doc("a"), doc("b", true)], "a")).toBe(
      "Close 1 other tab? 1 contain unsaved changes.",
    );
    expect(closeOtherDocumentsConfirmation([doc("a"), doc("b", true), doc("c")], "a")).toContain("2 other tabs");
    expect(closeOtherDocumentsConfirmation([doc("a", true), doc("b")], "a")).toBeUndefined();
  });
});

describe("useDocumentTabLifecycle", () => {
  it("guards beforeunload only while a document is dirty", () => {
    const clean = setup([doc("a")]);
    const e1 = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(e1);
    expect(e1.defaultPrevented).toBe(false);
    clean.unmount();
    const dirty = setup([doc("a", true)]);
    const e2 = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(e2);
    expect(e2.defaultPrevented).toBe(true);
    dirty.unmount();
    const e3 = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(e3);
    expect(e3.defaultPrevented).toBe(false);
  });

  it("remembers the selected task per document when switching tabs", () => {
    const { o, result } = setup([doc("a"), doc("b")], "a", "task-1");
    act(() => result.current.activateTab("b"));
    expect(o.tabs.activateDocument).toHaveBeenCalledWith("b");
    expect(o.setSelectedTaskId).toHaveBeenLastCalledWith(undefined);
    expect(o.resetTransientSelection).toHaveBeenCalled();
    expect(o.setInteractionMessage).toHaveBeenCalledWith(undefined);
    act(() => result.current.activateTab("a"));
    expect(o.setSelectedTaskId).toHaveBeenLastCalledWith("task-1");
  });

  it("rememberSelectedTask stores and clears for the active tab", () => {
    const { o, result } = setup([doc("a"), doc("b")], "a");
    act(() => result.current.rememberSelectedTask("t9"));
    act(() => result.current.activateTab("b"));
    act(() => result.current.activateTab("a"));
    expect(o.setSelectedTaskId).toHaveBeenLastCalledWith("t9");
    act(() => result.current.rememberSelectedTask(undefined));
    act(() => result.current.activateTab("b"));
    act(() => result.current.activateTab("a"));
    expect(o.setSelectedTaskId).toHaveBeenLastCalledWith(undefined);
  });

  it("closeTab ignores unknown ids and respects a cancelled confirmation", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const { o, result } = setup([doc("a", true), doc("b")]);
    act(() => result.current.closeTab("zzz"));
    act(() => result.current.closeTab("a"));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(o.tabs.closeDocument).not.toHaveBeenCalled();
  });

  it("closeTab releases resources and opens the new-document dialog for the last tab", () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const { o, result } = setup([doc("a", true)]);
    act(() => result.current.closeTab("a"));
    expect(o.tabs.closeDocument).toHaveBeenCalledWith("a");
    expect(o.removeHistory).toHaveBeenCalledWith("a");
    expect(o.releaseDocumentResources).toHaveBeenCalledWith("a");
    expect(o.openNewDocumentDialog).toHaveBeenCalled();
  });

  it("closeTab on a clean non-last tab does not prompt or open the dialog", () => {
    const confirm = vi.spyOn(window, "confirm");
    const { o, result } = setup([doc("a"), doc("b")]);
    act(() => result.current.closeTab("b"));
    expect(confirm).not.toHaveBeenCalled();
    expect(o.openNewDocumentDialog).not.toHaveBeenCalled();
  });

  it("duplicateTab clears selection, closes the menu and announces", () => {
    const { o, result } = setup([doc("a")]);
    act(() => result.current.duplicateTab("a"));
    expect(o.tabs.duplicateDocument).toHaveBeenCalledWith("a");
    expect(o.closeTabMenu).toHaveBeenCalled();
    expect(o.setInteractionMessage).toHaveBeenCalledWith("Duplicated document");
  });

  it("closeOtherTabs confirms, retains the kept tab and forgets other selections", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
    const { o, result } = setup([doc("a"), doc("b", true)], "a", "t");
    act(() => result.current.closeOtherTabs("a"));
    expect(o.tabs.closeOtherDocuments).not.toHaveBeenCalled();
    act(() => result.current.closeOtherTabs("a"));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(o.tabs.closeOtherDocuments).toHaveBeenCalledWith("a");
    expect(o.retainHistories).toHaveBeenCalledWith(["a"]);
    expect(o.retainDocumentResources).toHaveBeenCalledWith("a");
    expect(o.closeTabMenu).toHaveBeenCalled();
  });
});
