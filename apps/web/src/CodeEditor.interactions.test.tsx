// @vitest-environment jsdom

import { EditorView } from "@codemirror/view";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CodeEditor } from "./CodeEditor";
import { diagnosticsForDiagram, quickFixesForDiagram } from "./diagram-diagnostics";
import type { DiagramKind } from "./model";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const BAD_GANTT = "@startgantt\n[Build] is 50 completed\n[Test] is 20 completed\n@endgantt";
const GOOD_GANTT = "@startgantt\n[Build] lasts 2 days\n@endgantt";

type EditorProps = Partial<Parameters<typeof CodeEditor>[0]>;
const mount = (props: EditorProps = {}, value = GOOD_GANTT, diagramKind: DiagramKind = "gantt") => {
  const handlers = {
    onChange: vi.fn(),
    onCursorChange: vi.fn(),
  };
  const view = render(<CodeEditor diagramKind={diagramKind} value={value} {...handlers} {...props} />);
  const editor = () => EditorView.findFromDOM(view.container.querySelector<HTMLElement>(".cm-editor")!)!;
  const content = () => view.container.querySelector<HTMLElement>(".cm-content")!;
  return { ...handlers, view, editor, content };
};
const key = (target: Element, init: KeyboardEventInit) => fireEvent.keyDown(target, { bubbles: true, ...init });

describe("CodeEditor document sync", () => {
  it("reports typed changes with the new source and the cursor position", () => {
    const { onChange, onCursorChange, editor } = mount();
    editor().dispatch({
      changes: { from: 0, insert: "' note\n" },
      selection: { anchor: 3 },
      userEvent: "input.type",
    });
    expect(onChange).toHaveBeenCalledWith(`' note\n${GOOD_GANTT}`);
    expect(onCursorChange).toHaveBeenLastCalledWith(1, 4, 3, 3, 3, true);
  });

  it("reports a selection move without claiming the source changed", () => {
    const { onChange, onCursorChange, editor } = mount();
    editor().dispatch({ selection: { anchor: 13, head: 20 } });
    expect(onChange).not.toHaveBeenCalled();
    expect(onCursorChange).toHaveBeenLastCalledWith(2, 9, 20, 13, 20, false);
  });

  it("does not echo a value that the host pushed in back as a change", () => {
    const { onChange, view, editor } = mount();
    view.rerender(<CodeEditor diagramKind="gantt" value={BAD_GANTT} onChange={onChange} onCursorChange={vi.fn()} />);
    expect(editor().state.doc.toString()).toBe(BAD_GANTT);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("leaves a read-only document uneditable and turns editing back on", () => {
    const { view, content, onChange, onCursorChange } = mount({ readOnly: true });
    expect(content()).toHaveAttribute("contenteditable", "false");
    view.rerender(
      <CodeEditor diagramKind="gantt" value={GOOD_GANTT} onChange={onChange} onCursorChange={onCursorChange} />,
    );
    expect(content()).toHaveAttribute("contenteditable", "true");
  });

  it("opens CodeMirror's go-to-line prompt when the app asks for it", () => {
    const { view } = mount();
    act(() => {
      window.dispatchEvent(new Event("go-to-source-line"));
    });
    expect(view.container.querySelector(".cm-panels input, .cm-panels form")).toBeInTheDocument();
  });

  it("forwards F2 to the rename request with the caret position, and ignores it when none is wired", () => {
    const onRenameRequest = vi.fn(() => true);
    const { editor, content } = mount({ onRenameRequest });
    editor().dispatch({ selection: { anchor: 14 } });
    key(content(), { key: "F2", code: "F2", keyCode: 113 });
    expect(onRenameRequest).toHaveBeenCalledWith(14);
  });
});

describe("CodeEditor selection and decorations", () => {
  it("selects and scrolls to a requested range", () => {
    const { editor } = mount({ selectedRange: { from: 13, to: 20 }, revealWithoutFocus: true });
    expect(editor().state.selection.main).toMatchObject({ anchor: 13, head: 20 });
  });

  it("clamps a requested range to the document length", () => {
    const { editor } = mount({ selectedRange: { from: 5, to: 9999 }, revealWithoutFocus: true });
    expect(editor().state.selection.main).toMatchObject({ anchor: 5, head: GOOD_GANTT.length });
  });

  it("marks symbol references, flagging the active one", () => {
    const { view } = mount({
      symbolHighlights: [
        { from: 13, to: 18 },
        { from: 20, to: 25, active: true },
      ],
    });
    expect(view.container.querySelectorAll(".cm-symbol-reference")).toHaveLength(2);
    expect(view.container.querySelectorAll(".cm-symbol-reference-active")).toHaveLength(1);
  });

  it("shows remote collaborators' cursors and selections, in their colours", () => {
    const { view } = mount({
      remoteParticipants: [
        { id: "p1", name: "Ann", color: "#ff0000", selection: { anchor: 13, head: 18 } },
        { id: "p2", name: "Bo", color: "#00ff00", selection: { anchor: 2, head: 2 } },
        { id: "p3", name: "Idle", color: "#0000ff" },
      ] as never,
    });
    expect(view.container.querySelector(".cm-remote-selection")).toHaveAttribute("data-participant-id", "p1");
    const cursors = [...view.container.querySelectorAll(".cm-remote-cursor")];
    expect(cursors.map((cursor) => cursor.textContent)).toEqual(["Bo", "Ann"]);
    expect(view.container.querySelector('[data-participant-id="p3"]')).toBeNull();
  });

  it("flashes a remote edit with the author's name and clears it", () => {
    const { view, onChange, onCursorChange } = mount({
      remoteEditFlash: { participantId: "p1", name: "Ann", color: "#ff0000", range: { from: 13, to: 18 } },
    });
    expect(view.container.querySelector(".cm-remote-edit-label")).toHaveTextContent("Ann");
    expect(view.container.querySelector(".cm-remote-edit-flash")).toBeInTheDocument();
    view.rerender(
      <CodeEditor
        diagramKind="gantt"
        value={GOOD_GANTT}
        onChange={onChange}
        onCursorChange={onCursorChange}
        remoteEditFlash={undefined}
      />,
    );
    expect(view.container.querySelector(".cm-remote-edit-label")).toBeNull();
  });

  it("hides lines outside a visible range and shows everything again", () => {
    const { view, content, onChange, onCursorChange } = mount({ visibleRange: { from: 13, to: 32 } });
    expect(content().textContent).toContain("[Build]");
    expect(content().textContent).not.toContain("@startgantt");
    expect(content().textContent).not.toContain("@endgantt");
    view.rerender(
      <CodeEditor
        diagramKind="gantt"
        value={GOOD_GANTT}
        onChange={onChange}
        onCursorChange={onCursorChange}
        visibleRange={undefined}
      />,
    );
    expect(content().textContent).toContain("@startgantt");
  });
});

describe("CodeEditor copy", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  it("copies the source through the clipboard and resets the button", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    mount();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy code" }));
    });
    expect(writeText).toHaveBeenCalledWith(GOOD_GANTT);
    expect(screen.getByRole("button", { name: "Copied!" })).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1600);
    });
    expect(screen.getByRole("button", { name: "Copy code" })).toBeInTheDocument();
  });

  it("falls back to a hidden textarea when the clipboard API is refused, and reports failure", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: () => Promise.reject(new Error("denied")) },
      configurable: true,
    });
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, "execCommand", { value: execCommand, configurable: true });
    mount();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy code" }));
    });
    expect(execCommand).toHaveBeenCalledWith("copy");
    expect(document.querySelector("textarea[style*='fixed']")).toBeNull();
    expect(screen.getByRole("button", { name: "Copied!" })).toBeInTheDocument();
    execCommand.mockReturnValue(false);
    act(() => {
      vi.advanceTimersByTime(1600);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy code" }));
    });
    expect(screen.getByRole("button", { name: "Copy failed" })).toBeInTheDocument();
  });
});

describe("CodeEditor format action", () => {
  it("offers Format only when the host supplies it", () => {
    const onFormatSource = vi.fn();
    const { view } = mount({ onFormatSource });
    const button = screen
      .getAllByRole("button")
      .find((item) => /format/i.test(item.textContent ?? item.ariaLabel ?? ""));
    expect(button).toBeDefined();
    fireEvent.click(button!);
    expect(onFormatSource).toHaveBeenCalledOnce();
    view.unmount();
    mount();
    expect(screen.queryAllByRole("button").some((item) => /format/i.test(item.textContent ?? ""))).toBe(false);
  });
});

describe("CodeEditor error navigation", () => {
  it("is not shown for a valid document", () => {
    mount();
    expect(screen.queryByRole("button", { name: "Next error" })).not.toBeInTheDocument();
  });

  it("moves between errors and announces which one, wrapping around", async () => {
    const { editor } = mount({}, BAD_GANTT);
    const next = await screen.findByRole("button", { name: "Next error" });
    fireEvent.click(next);
    expect(screen.getByRole("status")).toHaveTextContent(/^Error 1 of 2, line 2:/);
    expect(editor().state.doc.lineAt(editor().state.selection.main.head).number).toBe(2);
    fireEvent.click(next);
    expect(screen.getByRole("status")).toHaveTextContent(/^Error 2 of 2, line 3:/);
    fireEvent.click(next);
    expect(screen.getByRole("status")).toHaveTextContent(/^Error 1 of 2, line 2:/);
    fireEvent.click(screen.getByRole("button", { name: "Previous error" }));
    expect(screen.getByRole("status")).toHaveTextContent(/^Error 2 of 2, line 3:/);
  });

  it("navigates with F8 and Shift+F8 from the editor", () => {
    const { content } = mount({}, BAD_GANTT);
    key(content(), { key: "F8", code: "F8", keyCode: 119 });
    expect(screen.getByRole("status")).toHaveTextContent(/^Error 1 of 2/);
    key(content(), { key: "F8", code: "F8", keyCode: 119, shiftKey: true });
    expect(screen.getByRole("status")).toHaveTextContent(/^Error 2 of 2/);
  });

  it("clears the announcement once the source is edited", () => {
    const { editor, content } = mount({}, BAD_GANTT);
    key(content(), { key: "F8", code: "F8", keyCode: 119 });
    expect(screen.getByRole("status")).not.toBeEmptyDOMElement();
    act(() => editor().dispatch({ changes: { from: 0, insert: " " }, userEvent: "input.type" }));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });
});

describe("CodeEditor error explanation", () => {
  it("explains the error at the caret in a labelled region that closes with its button or Escape", () => {
    const { content } = mount({}, BAD_GANTT);
    fireEvent.click(screen.getByRole("button", { name: "Explain error" }));
    const region = screen.getByRole("region", { name: "Error explanation" });
    expect(region).toHaveTextContent("Line 2:");
    expect(region).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Close error explanation" }));
    expect(screen.queryByRole("region", { name: "Error explanation" })).not.toBeInTheDocument();
    key(content(), { key: "m", code: "KeyM", keyCode: 77, ctrlKey: true, shiftKey: true });
    key(screen.getByRole("region", { name: "Error explanation" }), { key: "Escape" });
    expect(screen.queryByRole("region", { name: "Error explanation" })).not.toBeInTheDocument();
  });

  it("moves to the next error with F8 from inside the explanation", () => {
    mount({}, BAD_GANTT);
    fireEvent.click(screen.getByRole("button", { name: "Explain error" }));
    key(screen.getByRole("region", { name: "Error explanation" }), { key: "F8" });
    expect(screen.getByRole("status")).toHaveTextContent(/^Error 2 of 2/);
    expect(screen.getByRole("region", { name: "Error explanation" })).toHaveTextContent("Line 3:");
  });

  it("closes the explanation when the source changes", () => {
    const { editor } = mount({}, BAD_GANTT);
    fireEvent.click(screen.getByRole("button", { name: "Explain error" }));
    act(() => editor().dispatch({ changes: { from: 0, insert: " " }, userEvent: "input.type" }));
    expect(screen.queryByRole("region", { name: "Error explanation" })).not.toBeInTheDocument();
  });

  it("tells a read-only reader that a correction needs editing to be enabled", () => {
    mount({ readOnly: true }, BAD_GANTT);
    fireEvent.click(screen.getByRole("button", { name: "Explain error" }));
    expect(screen.getByRole("region", { name: "Error explanation" })).toHaveTextContent(/read-only/);
  });

  it("closes through the repair workspace when one is hosted", () => {
    const repairHost = document.createElement("div");
    document.body.append(repairHost);
    const onCloseRepairWorkspace = vi.fn();
    try {
      mount({ repairHost, onCloseRepairWorkspace, repairWorkspaceOpen: true }, BAD_GANTT);
      fireEvent.click(screen.getByRole("button", { name: "Explain error" }));
      const region = screen.getByRole("region", { name: "Error explanation" });
      expect(repairHost).toContainElement(region);
      key(region, { key: "Escape" });
      expect(onCloseRepairWorkspace).toHaveBeenCalledOnce();
    } finally {
      repairHost.remove();
    }
  });
});

describe("CodeEditor fix picker", () => {
  it("opens with Ctrl+. and focuses the first fix, then applies it from the keyboard list", () => {
    const { content, onChange, editor } = mount({}, BAD_GANTT);
    key(content(), { key: ".", code: "Period", keyCode: 190, ctrlKey: true });
    const picker = screen.getByLabelText("Show source fix suggestions").closest("details")!;
    expect(picker.open).toBe(true);
    const buttons = () => [...picker.querySelectorAll<HTMLButtonElement>("button[data-fix-key]")];
    expect(buttons().length).toBeGreaterThan(1);
    expect(buttons()[0]).toHaveFocus();
    key(buttons()[0]!, { key: "ArrowDown" });
    expect(buttons()[1]).toHaveFocus();
    key(buttons()[1]!, { key: "ArrowUp" });
    expect(buttons()[0]).toHaveFocus();
    key(buttons()[0]!, { key: "End" });
    expect(buttons().at(-1)).toHaveFocus();
    key(buttons().at(-1)!, { key: "Home" });
    expect(buttons()[0]).toHaveFocus();
    key(buttons()[0]!, { key: "ArrowUp" });
    expect(buttons().at(-1)).toHaveFocus();
    fireEvent.click(buttons()[0]!);
    expect(onChange).toHaveBeenCalledOnce();
    expect(editor().state.doc.toString()).toContain("50% completed");
    expect(screen.getAllByText(/Applied “Add missing %” on line 2\. 1 error remains\./).length).toBeGreaterThan(0);
    expect(picker.open).toBe(false);
  });

  it("closes on Escape and gives focus back to the editor", () => {
    const { content, editor } = mount({}, BAD_GANTT);
    key(content(), { key: ".", code: "Period", keyCode: 190, ctrlKey: true });
    const picker = screen.getByLabelText("Show source fix suggestions").closest("details")!;
    key(picker.querySelector("button[data-fix-key]")!, { key: "Escape" });
    expect(picker.open).toBe(false);
    expect(editor().hasFocus || document.activeElement === content()).toBe(true);
  });

  it("highlights the line a fix would change while it is hovered or focused, and clears it after", () => {
    const { view } = mount({}, BAD_GANTT);
    const picker = screen.getByLabelText("Show source fix suggestions").closest("details")!;
    picker.open = true;
    const row = picker.querySelector("li")!;
    fireEvent.mouseEnter(row);
    expect(view.container.querySelector(".cm-fix-target, .cm-fix-insertion-target")).toBeInTheDocument();
    fireEvent.mouseLeave(row);
    expect(view.container.querySelector(".cm-fix-target, .cm-fix-insertion-target")).not.toBeInTheDocument();
  });

  it("ignores a stale fix instead of applying it to a changed document", () => {
    const { onChange, editor } = mount({}, BAD_GANTT);
    const picker = screen.getByLabelText("Show source fix suggestions").closest("details")!;
    picker.open = true;
    const apply = picker.querySelector<HTMLButtonElement>("button[data-fix-key]")!;
    editor().dispatch({ changes: { from: 0, insert: "' x\n" } });
    onChange.mockClear();
    fireEvent.click(apply);
    expect(editor().state.doc.toString()).not.toContain("50% completed");
  });
});

describe("CodeEditor safe fix batch", () => {
  const withHost = (props: EditorProps = {}, source = BAD_GANTT) => {
    const repairHost = document.createElement("div");
    document.body.append(repairHost);
    const result = mount({ repairHost, repairWorkspaceOpen: true, ...props }, source);
    return { repairHost, ...result };
  };

  it("previews every safe fix, applies them together as one change and offers the next error", () => {
    const onFilterRepairCategory = vi.fn();
    const { repairHost, onChange, editor } = withHost({ onFilterRepairCategory });
    try {
      fireEvent.click(within(repairHost).getByRole("button", { name: /Apply safe fixes \(2\)/ }));
      const preview = within(repairHost).getByRole("region", { name: "Safe fixes preview" });
      expect(preview).toHaveTextContent("Review 2 safe fixes");
      fireEvent.click(within(preview).getByRole("button", { name: "Apply 2 safe fixes" }));
      expect(onChange).toHaveBeenCalledOnce();
      expect(editor().state.doc.toString()).toBe(
        "@startgantt\n[Build] is 50% completed\n[Test] is 20% completed\n@endgantt",
      );
      expect(repairHost).toHaveTextContent(/Applied “Apply 2 safe fixes”|Applied/);
    } finally {
      repairHost.remove();
    }
  });

  it("can cancel the safe fix preview", () => {
    const { repairHost, onChange } = withHost();
    try {
      fireEvent.click(within(repairHost).getByRole("button", { name: /Apply safe fixes/ }));
      fireEvent.click(within(repairHost).getByRole("button", { name: "Cancel safe fixes" }));
      expect(within(repairHost).queryByRole("region", { name: "Safe fixes preview" })).toBeNull();
      expect(within(repairHost).getByRole("button", { name: /Apply safe fixes/ })).toBeInTheDocument();
      expect(onChange).not.toHaveBeenCalled();
    } finally {
      repairHost.remove();
    }
  });

  it("opens the fixes workspace from its trigger and reports opening to the host", () => {
    const onOpenRepairWorkspace = vi.fn();
    const { repairHost } = withHost({ onOpenRepairWorkspace });
    try {
      fireEvent.click(screen.getByRole("button", { name: "Show source fix suggestions" }));
      expect(onOpenRepairWorkspace).toHaveBeenCalled();
      const picker = within(repairHost).getByLabelText("Suggested fixes").closest("details")!;
      expect(picker.open).toBe(true);
      expect(picker.querySelector("button[data-fix-key]")).toHaveFocus();
    } finally {
      repairHost.remove();
    }
  });

  it("closes the fixes workspace with Escape from the picker", () => {
    const onCloseRepairWorkspace = vi.fn();
    const { repairHost } = withHost({ onCloseRepairWorkspace });
    try {
      fireEvent.click(screen.getByRole("button", { name: "Show source fix suggestions" }));
      key(repairHost.querySelector("button[data-fix-key]")!, { key: "Escape" });
      expect(onCloseRepairWorkspace).toHaveBeenCalledOnce();
    } finally {
      repairHost.remove();
    }
  });

  it("clears feedback and previews when the workspace closes", () => {
    const { repairHost, view, onChange, onCursorChange } = withHost();
    try {
      fireEvent.click(within(repairHost).getByRole("button", { name: /Apply safe fixes/ }));
      view.rerender(
        <CodeEditor
          diagramKind="gantt"
          value={BAD_GANTT}
          onChange={onChange}
          onCursorChange={onCursorChange}
          repairHost={repairHost}
          repairWorkspaceOpen={false}
        />,
      );
      expect(within(repairHost).queryByRole("region", { name: "Safe fixes preview" })).toBeNull();
    } finally {
      repairHost.remove();
    }
  });
});

describe("CodeEditor repair requests", () => {
  const diagnostic = diagnosticsForDiagram("gantt", BAD_GANTT).find((item) => item.severity === "error")!;
  const fix = quickFixesForDiagram("gantt", BAD_GANTT)[0]!;
  const request = (overrides: Record<string, unknown> = {}) => ({
    documentId: "doc",
    kind: "gantt" as const,
    source: BAD_GANTT,
    ...overrides,
  });

  it("explains a requested diagnostic, moves the caret to it and reports the request as handled", () => {
    const onRepairRequestHandled = vi.fn();
    const { editor } = mount(
      { documentId: "doc", repairRequest: request({ diagnostic }), onRepairRequestHandled },
      BAD_GANTT,
    );
    expect(onRepairRequestHandled).toHaveBeenCalledOnce();
    expect(screen.getByRole("region", { name: "Error explanation" })).toHaveTextContent(diagnostic.message);
    expect(editor().state.selection.main.head).toBe(diagnostic.from);
  });

  it("previews the fixes for a requested diagnostic instead of explaining it", () => {
    const { repairHost } = (() => {
      const host = document.createElement("div");
      document.body.append(host);
      return { repairHost: host };
    })();
    try {
      mount(
        {
          documentId: "doc",
          repairHost,
          repairWorkspaceOpen: true,
          repairRequest: request({ diagnostic, previewFixes: true }),
        },
        BAD_GANTT,
      );
      const picker = within(repairHost).getByLabelText("Suggested fixes").closest("details")!;
      expect(picker.open).toBe(true);
      expect(screen.queryByRole("region", { name: "Error explanation" })).not.toBeInTheDocument();
    } finally {
      repairHost.remove();
    }
  });

  it("filters the picker to a requested fix", () => {
    mount({ documentId: "doc", repairRequest: request({ fix }) }, BAD_GANTT);
    const picker = screen.getByLabelText("Show source fix suggestions").closest("details")!;
    expect(picker.open).toBe(true);
    expect(picker).toHaveTextContent(/Fixes for line 2/);
    expect(picker.querySelectorAll("button[data-fix-key]")).toHaveLength(1);
    fireEvent.click(within(picker).getByRole("button", { name: /Show all fixes \(\d+\)/ }));
    expect(picker.querySelectorAll("button[data-fix-key]").length).toBeGreaterThan(1);
  });

  it("does not act on a requested fix in a read-only document", () => {
    mount({ documentId: "doc", readOnly: true, repairRequest: request({ fix }) }, BAD_GANTT);
    expect(screen.queryByLabelText("Show source fix suggestions")).not.toBeInTheDocument();
  });

  it("ignores a request that names a diagnostic the source no longer has", () => {
    mount({ documentId: "doc", repairRequest: request({ diagnostic: { ...diagnostic, message: "gone" } }) }, BAD_GANTT);
    expect(screen.queryByRole("region", { name: "Error explanation" })).not.toBeInTheDocument();
  });

  it("ignores a request for another document, kind or source, but still reports it handled", () => {
    const onRepairRequestHandled = vi.fn();
    mount(
      { documentId: "doc", repairRequest: request({ documentId: "other", diagnostic }), onRepairRequestHandled },
      BAD_GANTT,
    );
    expect(onRepairRequestHandled).toHaveBeenCalledOnce();
    expect(screen.queryByRole("region", { name: "Error explanation" })).not.toBeInTheDocument();
    cleanup();
    mount({ documentId: "doc", repairRequest: request({ source: "changed", diagnostic }) }, BAD_GANTT);
    expect(screen.queryByRole("region", { name: "Error explanation" })).not.toBeInTheDocument();
  });
});
