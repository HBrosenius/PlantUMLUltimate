// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useGlobalShortcuts, type useGlobalShortcutsInputs } from "./use-global-shortcuts";

function setup(overrides: Record<string, unknown> = {}) {
  const fns = {
    clearSelectedWbsNode: vi.fn(),
    clearSelectedWbsRelationship: vi.fn(),
    closeTab: vi.fn(),
    closeWbsSettings: vi.fn(),
    dismissAllInspectors: vi.fn(),
    newDocument: vi.fn(),
    openDialog: vi.fn(),
    openDocument: vi.fn(async () => {}),
    redo: vi.fn(),
    saveActiveProject: vi.fn(async () => {}),
    saveCurrentDocument: vi.fn(async () => {}),
    saveDocument: vi.fn(async () => {}),
    setStageLensExpanded: vi.fn(),
    toggleCommandPalette: vi.fn(),
    undo: vi.fn(),
    update: vi.fn(),
    copySelectedTasks: vi.fn(),
    pasteCopiedTasks: vi.fn(),
    duplicateSelectedTasks: vi.fn(),
  };
  const inputs = {
    ...fns,
    narrow: false,
    tabs: { activeId: "tab1" },
    taskClipboard: { current: undefined },
    taskShortcuts: {
      current: {
        selectedTaskIds: [] as string[],
        copySelectedTasks: fns.copySelectedTasks,
        pasteCopiedTasks: fns.pasteCopiedTasks,
        duplicateSelectedTasks: fns.duplicateSelectedTasks,
      },
    },
    usingSingleFileProject: false,
    viewModeRef: { current: "split" },
    workspace: { diagramKind: "gantt" },
    ...overrides,
  };
  const hook = renderHook(() => useGlobalShortcuts(inputs as unknown as useGlobalShortcutsInputs));
  return { ...fns, inputs, hook };
}

/** Dispatches a keydown on `target` and returns the event so callers can check preventDefault. */
function press(init: KeyboardEventInit, target: EventTarget = document.body) {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  act(() => void target.dispatchEvent(event));
  return event;
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("useGlobalShortcuts Escape and help", () => {
  it("dismisses inspectors and WBS selections on Escape", () => {
    const s = setup();
    press({ key: "Escape" });
    expect(s.dismissAllInspectors).toHaveBeenCalled();
    expect(s.clearSelectedWbsNode).toHaveBeenCalled();
    expect(s.clearSelectedWbsRelationship).toHaveBeenCalled();
    expect(s.closeWbsSettings).toHaveBeenCalled();
  });

  it.each([
    ["a modal is open", '<div role="dialog" aria-modal="true"></div>'],
    ["an icon panel is open", '<div class="icon-field-panel"></div>'],
    ["a colour panel is open", '<div class="color-field-panel"></div>'],
  ])("leaves Escape alone when %s", (_n, html) => {
    document.body.innerHTML = html;
    const s = setup();
    press({ key: "Escape" });
    expect(s.dismissAllInspectors).not.toHaveBeenCalled();
  });

  it("leaves Escape alone when someone already handled it", () => {
    const s = setup();
    const event = new KeyboardEvent("keydown", { key: "Escape", cancelable: true, bubbles: true });
    event.preventDefault();
    act(() => void document.body.dispatchEvent(event));
    expect(s.dismissAllInspectors).not.toHaveBeenCalled();
  });

  it("does nothing during a presentation", () => {
    document.body.innerHTML = '<div class="presentation-shell"></div>';
    const s = setup();
    press({ key: "Escape" });
    press({ key: "n", ctrlKey: true });
    expect(s.dismissAllInspectors).not.toHaveBeenCalled();
    expect(s.newDocument).not.toHaveBeenCalled();
  });

  it("opens help on ? unless a field is being edited or a modifier is held", () => {
    const s = setup();
    expect(press({ key: "?" }).defaultPrevented).toBe(true);
    expect(s.openDialog).toHaveBeenCalledWith({ kind: "help" });
    s.openDialog.mockClear();
    const input = document.createElement("input");
    document.body.append(input);
    press({ key: "?" }, input);
    press({ key: "?", ctrlKey: true });
    expect(s.openDialog).not.toHaveBeenCalled();
  });
});

describe("useGlobalShortcuts creation chords (Alt+key)", () => {
  it.each([
    ["gantt", "KeyT", { kind: "add-task" }],
    ["gantt", "KeyM", { kind: "add-milestone" }],
    ["gantt", "KeyD", { kind: "add-divider" }],
    ["sequence", "KeyP", { kind: "add-sequence-participant" }],
    ["sequence", "KeyM", { kind: "add-sequence-message" }],
    ["wbs", "KeyN", { kind: "add-wbs-node" }],
    ["mindmap", "KeyN", { kind: "add-mindmap-node" }],
  ])("%s: Alt+%s opens %j", (diagramKind, code, dialog) => {
    const s = setup({ workspace: { diagramKind } });
    expect(press({ code, key: "x", altKey: true }).defaultPrevented).toBe(true);
    expect(s.openDialog).toHaveBeenCalledWith(dialog);
  });

  it("ignores chords that do not belong to the diagram kind, repeats, shift, and text fields", () => {
    const s = setup({ workspace: { diagramKind: "class" } });
    press({ code: "KeyT", key: "t", altKey: true });
    const g = setup();
    press({ code: "KeyT", key: "t", altKey: true, repeat: true });
    press({ code: "KeyT", key: "t", altKey: true, shiftKey: true });
    press({ code: "KeyZ", key: "z", altKey: true });
    const input = document.createElement("input");
    document.body.append(input);
    press({ code: "KeyT", key: "t", altKey: true }, input);
    expect(s.openDialog).not.toHaveBeenCalled();
    expect(g.openDialog).not.toHaveBeenCalled();
  });

  it("still fires from inside the code editor but not from other editable content", () => {
    const s = setup();
    const editor = document.createElement("div");
    editor.className = "cm-editor";
    const content = document.createElement("div");
    // jsdom does not compute isContentEditable, so define it the way a browser reports it.
    Object.defineProperty(content, "isContentEditable", { value: true });
    editor.append(content);
    document.body.append(editor);
    press({ code: "KeyT", key: "t", altKey: true }, content);
    expect(s.openDialog).toHaveBeenCalledWith({ kind: "add-task" });
    s.openDialog.mockClear();
    const other = document.createElement("div");
    Object.defineProperty(other, "isContentEditable", { value: true });
    document.body.append(other);
    press({ code: "KeyT", key: "t", altKey: true }, other);
    expect(s.openDialog).not.toHaveBeenCalled();
  });

  it("does not create while a modal is open", () => {
    document.body.innerHTML = '<div role="dialog" aria-modal="true"></div>';
    const s = setup();
    press({ code: "KeyT", key: "t", altKey: true });
    expect(s.openDialog).not.toHaveBeenCalled();
  });
});

describe("useGlobalShortcuts document commands", () => {
  const ctrl = (key: string, extra: KeyboardEventInit = {}) => ({ key, ctrlKey: true, ...extra });

  it("ignores keys without Ctrl or Cmd", () => {
    const s = setup();
    press({ key: "n" });
    expect(s.newDocument).not.toHaveBeenCalled();
  });

  it("toggles the command palette on Ctrl+Shift+P", () => {
    const s = setup();
    press(ctrl("P", { shiftKey: true }));
    expect(s.toggleCommandPalette).toHaveBeenCalled();
  });

  it("runs new, save, open and close for Ctrl and Cmd alike", () => {
    const s = setup();
    press(ctrl("n"));
    press({ key: "s", metaKey: true });
    press(ctrl("o"));
    press(ctrl("w"));
    expect(s.newDocument).toHaveBeenCalled();
    expect(s.saveCurrentDocument).toHaveBeenCalled();
    expect(s.openDocument).toHaveBeenCalled();
    expect(s.closeTab).toHaveBeenCalledWith("tab1");
  });

  it("opens the outline on Ctrl+Shift+O", () => {
    const s = setup();
    press(ctrl("O", { shiftKey: true }));
    expect(s.openDialog).toHaveBeenCalledWith({ kind: "diagram-outline" });
    expect(s.openDocument).not.toHaveBeenCalled();
  });

  it("undoes, redoes with Shift+Z, and redoes with Y", () => {
    const s = setup();
    press(ctrl("z"));
    expect(s.undo).toHaveBeenCalledTimes(1);
    press(ctrl("z", { shiftKey: true }));
    press(ctrl("y"));
    expect(s.redo).toHaveBeenCalledTimes(2);
  });

  it("leaves native undo and redo alone inside text fields", () => {
    const s = setup();
    const area = document.createElement("textarea");
    document.body.append(area);
    expect(press(ctrl("z"), area).defaultPrevented).toBe(false);
    press(ctrl("y"), area);
    expect(s.undo).not.toHaveBeenCalled();
    expect(s.redo).not.toHaveBeenCalled();
  });

  it("blocks the browser's own file shortcuts, but runs nothing, while a modal is open", () => {
    document.body.innerHTML = '<div role="dialog" aria-modal="true"></div>';
    const s = setup();
    for (const key of ["s", "o", "n", "w"]) expect(press(ctrl(key)).defaultPrevented).toBe(true);
    expect(press(ctrl("z")).defaultPrevented).toBe(false);
    expect(s.saveCurrentDocument).not.toHaveBeenCalled();
    expect(s.newDocument).not.toHaveBeenCalled();
  });

  it("toggles the Stage lens with Ctrl+E only in Stage", () => {
    const s = setup();
    press(ctrl("e"));
    expect(s.setStageLensExpanded).not.toHaveBeenCalled();
    const stage = setup({ viewModeRef: { current: "stage" } });
    press(ctrl("e"));
    const updater = stage.setStageLensExpanded.mock.calls[0]![0] as (v: boolean) => boolean;
    expect(updater(false)).toBe(true);
    expect(updater(true)).toBe(false);
  });

  it.each([
    ["1", "code"],
    ["2", "split"],
    ["3", "diagram"],
    ["4", "stage"],
  ])("switches the view mode with Ctrl+%s", (key, mode) => {
    const s = setup();
    press(ctrl(key));
    expect(s.update).toHaveBeenCalledWith("viewMode", mode);
  });

  it("does not offer Stage on a narrow screen, and ignores other digits", () => {
    const s = setup({ narrow: true });
    expect(press(ctrl("4")).defaultPrevented).toBe(false);
    press(ctrl("5"));
    expect(s.update).not.toHaveBeenCalled();
  });
});

describe("useGlobalShortcuts Gantt task shortcuts", () => {
  const withSelection = (extra: Record<string, unknown> = {}) => {
    const s = setup(extra);
    (s.inputs.taskShortcuts.current as { selectedTaskIds: string[] }).selectedTaskIds = ["t1"];
    return s;
  };

  it("copies and duplicates the selected tasks", () => {
    const s = withSelection();
    expect(press({ key: "c", ctrlKey: true }).defaultPrevented).toBe(true);
    press({ key: "d", ctrlKey: true });
    expect(s.copySelectedTasks).toHaveBeenCalled();
    expect(s.duplicateSelectedTasks).toHaveBeenCalled();
  });

  it("pastes only when something was copied", () => {
    const s = setup();
    press({ key: "v", ctrlKey: true });
    expect(s.pasteCopiedTasks).not.toHaveBeenCalled();
    const t = setup({ taskClipboard: { current: "tasks" } });
    press({ key: "v", ctrlKey: true });
    expect(t.pasteCopiedTasks).toHaveBeenCalled();
  });

  it("does nothing without a selection, outside Gantt, or inside text fields", () => {
    const none = setup();
    press({ key: "c", ctrlKey: true });
    expect(none.copySelectedTasks).not.toHaveBeenCalled();
    const other = withSelection({ workspace: { diagramKind: "sequence" } });
    press({ key: "c", ctrlKey: true });
    expect(other.copySelectedTasks).not.toHaveBeenCalled();
    const typing = withSelection();
    const input = document.createElement("input");
    document.body.append(input);
    press({ key: "c", ctrlKey: true }, input);
    expect(typing.copySelectedTasks).not.toHaveBeenCalled();
  });

  it("lets Ctrl+Shift+D fall through rather than duplicating", () => {
    const s = withSelection();
    press({ key: "d", ctrlKey: true, shiftKey: true });
    expect(s.duplicateSelectedTasks).not.toHaveBeenCalled();
  });
});

describe("useGlobalShortcuts lifecycle", () => {
  it("removes the listener on unmount", () => {
    const s = setup();
    s.hook.unmount();
    press({ key: "n", ctrlKey: true });
    expect(s.newDocument).not.toHaveBeenCalled();
  });
});
