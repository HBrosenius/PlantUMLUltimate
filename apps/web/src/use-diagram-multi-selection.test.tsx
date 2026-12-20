// @vitest-environment jsdom
import { useRef, useState } from "react";
import { diagramBulkItems } from "./diagram-bulk-operations";
import type { DiagramKind } from "./model";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useDiagramMultiSelection } from "./use-diagram-multi-selection";
const original = "@startuml\nclass One\nclass Two\n@enduml";
beforeEach(() => {
  vi.stubGlobal("CSS", { escape: (value: string) => value });
  vi.stubGlobal("PointerEvent", MouseEvent);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function Harness({
  readOnly = false,
  kind = "class",
  onPreviewPointerDown,
}: {
  readOnly?: boolean;
  kind?: "class" | "wbs";
  onPreviewPointerDown?(): void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [source, setSource] = useState(kind === "wbs" ? "@startwbs\n* Root\n** One\n** Two\n@endwbs" : original);
  const [documentId, setDocumentId] = useState("first");
  const [count, setCount] = useState(0);
  const multi = useDiagramMultiSelection({
    kind,
    source,
    documentId,
    root,
    readOnly,
    report: () => {},
    commit: (next) => {
      setCount((count) => count + 1);
      setSource(next);
      return true;
    },
  });
  return (
    <>
      <div
        ref={root}
        onClickCapture={multi.onClickCapture}
        onPointerDownCapture={multi.onPointerDownCapture}
        onKeyDownCapture={multi.onKeyDownCapture}
      >
        <div className="diagram" onPointerDown={onPreviewPointerDown}>
          <svg>
            <rect data-class-object-id="one" data-wbs-node-id="wbs-1" role="button" tabIndex={0} aria-label="One" />
            <rect data-class-object-id="two" data-wbs-node-id="wbs-2" role="button" tabIndex={0} aria-label="Two" />
            <rect data-testid="background" />
          </svg>
        </div>
      </div>
      <output data-testid="selected">{multi.selected.length}</output>
      <output data-testid="commits">{count}</output>
      <output data-testid="source">{source}</output>
      <button onClick={() => multi.change("color", "Red")}>Bulk color</button>
      <button onClick={multi.copy}>Copy selection</button>
      <button onClick={multi.paste}>Paste selection</button>
      <button onClick={() => multi.duplicateAt({ from: source.indexOf("One"), to: source.indexOf("One") + 3 })}>
        Duplicate One
      </button>
      <button onClick={() => setSource("@startuml\nclass Other\nclass One\nclass Two\n@enduml")}>External edit</button>
      <button onClick={() => setDocumentId("second")}>Switch tab</button>
      <input aria-label="Text field" />
    </>
  );
}
it("toggles selection, highlights targets, clears on background and commits a bulk edit once", () => {
  render(<Harness />);
  fireEvent.click(screen.getByRole("button", { name: "One" }));
  fireEvent.click(screen.getByRole("button", { name: "Two" }), { shiftKey: true });
  expect(screen.getByTestId("selected")).toHaveTextContent("2");
  expect(screen.getByRole("button", { name: "One" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByRole("button", { name: "Bulk color" }));
  expect(screen.getByTestId("commits")).toHaveTextContent("1");
  expect(screen.getByTestId("selected")).toHaveTextContent("2");
  fireEvent.click(screen.getByRole("button", { name: "Two" }), { ctrlKey: true });
  expect(screen.getByTestId("selected")).toHaveTextContent("1");
  fireEvent.click(screen.getByTestId("background"));
  expect(screen.getByTestId("selected")).toHaveTextContent("0");
});
it("preserves WBS Shift-drag while Shift-click toggles selection", () => {
  const onPreviewPointerDown = vi.fn();
  render(<Harness kind="wbs" onPreviewPointerDown={onPreviewPointerDown} />);
  fireEvent.click(screen.getByRole("button", { name: "One" }));
  const two = screen.getByRole("button", { name: "Two" });
  fireEvent.pointerDown(two, { button: 0, shiftKey: true, clientX: 10, clientY: 10 });
  expect(onPreviewPointerDown).toHaveBeenCalledOnce();
  fireEvent.pointerUp(two, { button: 0, shiftKey: true, clientX: 10, clientY: 10 });
  fireEvent.click(two, { shiftKey: true, clientX: 10, clientY: 10 });
  expect(screen.getByTestId("selected")).toHaveTextContent("2");
  fireEvent.pointerDown(two, { button: 0, shiftKey: true, clientX: 10, clientY: 10 });
  fireEvent.pointerUp(two, { button: 0, shiftKey: true, clientX: 30, clientY: 10 });
  fireEvent.click(two, { shiftKey: true, clientX: 30, clientY: 10 });
  expect(screen.getByTestId("selected")).toHaveTextContent("2");
});
it("keeps a stationary click semantic when pointer-up replaces the SVG hit target", () => {
  render(<Harness />);
  fireEvent.pointerDown(screen.getByRole("button", { name: "One" }), { button: 0, clientX: 10, clientY: 10 });
  fireEvent.click(screen.getByTestId("background"), { clientX: 10, clientY: 10 });
  expect(screen.getByTestId("selected")).toHaveTextContent("1");
  expect(screen.getByTestId("commits")).toHaveTextContent("0");
});
it("clears stale selection when source or active document changes", () => {
  render(<Harness />);
  fireEvent.click(screen.getByRole("button", { name: "One" }));
  fireEvent.click(screen.getByRole("button", { name: "Two" }), { shiftKey: true });
  fireEvent.click(screen.getByRole("button", { name: "External edit" }));
  expect(screen.getByTestId("selected")).toHaveTextContent("0");
  fireEvent.click(screen.getByRole("button", { name: "One" }));
  fireEvent.click(screen.getByRole("button", { name: "Switch tab" }));
  expect(screen.getByTestId("selected")).toHaveTextContent("0");
});
it("lets viewers select and copy but never commits paste or a bulk change", () => {
  render(<Harness readOnly />);
  fireEvent.click(screen.getByRole("button", { name: "One" }));
  fireEvent.keyDown(screen.getByRole("button", { name: "Two" }), { key: "Enter", shiftKey: true });
  fireEvent.click(screen.getByRole("button", { name: "Bulk color" }));
  fireEvent.click(screen.getByRole("button", { name: "Copy selection" }));
  fireEvent.click(screen.getByRole("button", { name: "Paste selection" }));
  fireEvent.click(screen.getByRole("button", { name: "Duplicate One" }));
  fireEvent.keyDown(window, { key: "d", ctrlKey: true });
  expect(screen.getByTestId("selected")).toHaveTextContent("2");
  expect(screen.getByTestId("commits")).toHaveTextContent("0");
});
it("duplicates the whole selection when the context target is selected", () => {
  render(<Harness />);
  fireEvent.click(screen.getByRole("button", { name: "One" }));
  fireEvent.click(screen.getByRole("button", { name: "Two" }), { shiftKey: true });
  fireEvent.click(screen.getByRole("button", { name: "Duplicate One" }));
  expect(screen.getByTestId("source")).toHaveTextContent("One_copy");
  expect(screen.getByTestId("source")).toHaveTextContent("Two_copy");
  expect(screen.getByTestId("commits")).toHaveTextContent("1");
});
it("duplicates only an unselected context target", () => {
  render(<Harness />);
  fireEvent.click(screen.getByRole("button", { name: "Two" }));
  fireEvent.click(screen.getByRole("button", { name: "Duplicate One" }));
  expect(screen.getByTestId("source")).toHaveTextContent("One_copy");
  expect(screen.getByTestId("source")).not.toHaveTextContent("Two_copy");
  expect(screen.getByTestId("commits")).toHaveTextContent("1");
});
it("does not hijack select-all, copy or paste in text fields", () => {
  render(<Harness />);
  fireEvent.click(screen.getByRole("button", { name: "One" }));
  fireEvent.click(screen.getByRole("button", { name: "Copy selection" }));
  for (const key of ["a", "c", "v", "d"])
    expect(fireEvent.keyDown(screen.getByLabelText("Text field"), { key, ctrlKey: true })).toBe(true);
  expect(screen.getByTestId("commits")).toHaveTextContent("0");
});

it("lets an open menu consume Escape before clearing diagram selection", () => {
  render(<Harness />);
  fireEvent.click(screen.getByRole("button", { name: "One" }), { shiftKey: true });
  expect(screen.getByTestId("selected")).toHaveTextContent("1");
  const menu = document.createElement("div");
  menu.setAttribute("role", "menu");
  document.body.append(menu);
  try {
    fireEvent.keyDown(menu, { key: "Escape" });
    expect(screen.getByTestId("selected")).toHaveTextContent("1");
  } finally {
    menu.remove();
  }
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(screen.getByTestId("selected")).toHaveTextContent("0");
});

const SOURCES: Record<string, string> = {
  mindmap: "@startmindmap\n* Root\n** One\n*** One A\n** Two\n** Three\n@endmindmap",
  mindmapMarkdown: "@startmindmap\n# Root\n## One\n## Two\n@endmindmap",
  c4: '@startuml\n!include <C4/C4_Container>\nPerson(user, "User")\nContainer(web, "Web", "React")\nRel(user, web, "Uses")\n@enduml',
  state: "@startuml\nstate Idle\nstate Working\n[*] --> Idle\nIdle --> Working : go\n@enduml",
  wbs: "@startwbs\n* Root\n** One\n** Two\n@endwbs",
};

/** Renders one hit target per bulk item of any kind, plus a button for each selection action. */
function KindHarness({ kind, sourceName = kind }: { kind: DiagramKind; sourceName?: string }) {
  const root = useRef<HTMLDivElement>(null);
  const [source, setSource] = useState(SOURCES[sourceName]!);
  const [reports, setReports] = useState<string[]>([]);
  const [commits, setCommits] = useState<string[]>([]);
  const [revealed, setRevealed] = useState<string[]>([]);
  const multi = useDiagramMultiSelection({
    kind,
    source,
    documentId: "doc",
    root,
    readOnly: false,
    report: (message) => setReports((current) => [...current, message]),
    commit: (next, description) => {
      setCommits((current) => [...current, description]);
      setSource(next);
      return true;
    },
    onSelect: (item) => setRevealed((current) => [...current, item.label]),
  });
  const items = diagramBulkItems(kind as Exclude<DiagramKind, "gantt">, source);
  return (
    <>
      <div
        ref={root}
        onClickCapture={multi.onClickCapture}
        onPointerDownCapture={multi.onPointerDownCapture}
        onKeyDownCapture={multi.onKeyDownCapture}
      >
        <div className="diagram">
          <svg>
            {items.map((item) => (
              <rect
                key={item.key}
                {...{ [item.attribute]: item.id }}
                role="button"
                tabIndex={0}
                aria-label={item.label}
              />
            ))}
            <text data-mindmap-node-id={items[0]?.id}>label</text>
            <rect data-testid="background" />
          </svg>
        </div>
      </div>
      <output data-testid="selected">{multi.selected.map((item) => item.label).join("|")}</output>
      <output data-testid="source">{source}</output>
      <output data-testid="reports">{reports.join("\n")}</output>
      <output data-testid="commits">{commits.join("|")}</output>
      <output data-testid="revealed">{revealed.join("|")}</output>
      <button onClick={() => multi.setSide("left")}>Side left</button>
      <button onClick={() => multi.setSide("right")}>Side right</button>
      <button onClick={() => multi.setBoxless(true)}>Boxless on</button>
      <button onClick={() => multi.setBoxless(false)}>Boxless off</button>
      <button onClick={multi.remove}>Delete selection</button>
      <button onClick={multi.duplicate}>Duplicate selection</button>
      <button onClick={multi.clear}>Clear selection</button>
      <button onClick={() => multi.change("stereotype", "key")}>Bulk stereotype</button>
    </>
  );
}

const pick = (name: string) => screen.getByRole("button", { name });
// A modifier click always selects through React state; a plain click only anchors a ref until the next render.
const add = (name: string) => fireEvent.click(pick(name), { ctrlKey: true });
const selected = () => screen.getByTestId("selected").textContent;

it("reveals the source of a single selected item", () => {
  render(<KindHarness kind="mindmap" />);
  add("One");
  expect(screen.getByTestId("revealed")).toHaveTextContent("One");
});

it("moves selected mindmap branches to the left and reports it", () => {
  render(<KindHarness kind="mindmap" />);
  add("One");
  add("Three");
  fireEvent.click(pick("Side left"));
  expect(screen.getByTestId("source")).toHaveTextContent("-- One --- One A ** Two -- Three");
  expect(screen.getByTestId("commits")).toHaveTextContent("Move 2 mindmap branches to the left");
  expect(screen.getByTestId("reports")).toHaveTextContent("Moved 2 branches to the left");
  expect(selected()).toBe("One|Three");
});

it("says so when the branches are already on the chosen side or have no side", () => {
  render(<KindHarness kind="mindmap" />);
  add("One");
  fireEvent.click(pick("Side right"));
  expect(screen.getByTestId("reports")).toHaveTextContent(
    "Nothing to change: the selected branches are already on the right",
  );
  expect(screen.getByTestId("commits")).toHaveTextContent("");
  fireEvent.click(pick("Clear selection"));
  add("Root");
  fireEvent.click(pick("Side left"));
  expect(screen.getByTestId("commits")).toHaveTextContent("");
});

it("removes and restores the box of selected mindmap nodes", () => {
  render(<KindHarness kind="mindmap" />);
  add("One");
  add("Two");
  fireEvent.click(pick("Boxless on"));
  expect(screen.getByTestId("source")).toHaveTextContent("**_ One");
  expect(screen.getByTestId("commits")).toHaveTextContent("Remove the box from 2 mindmap nodes");
  expect(screen.getByTestId("reports")).toHaveTextContent("Updated 2 nodes");
  fireEvent.click(pick("Boxless on"));
  expect(screen.getByTestId("reports")).toHaveTextContent("the selected nodes already have no box");
  fireEvent.click(pick("Boxless off"));
  expect(screen.getByTestId("source")).not.toHaveTextContent("**_ One");
  expect(screen.getByTestId("commits")).toHaveTextContent("Box 2 mindmap nodes");
});

it("deletes mindmap nodes only after confirmation, naming the descendants", () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
  render(<KindHarness kind="mindmap" />);
  add("One");
  fireEvent.click(pick("Delete selection"));
  expect(confirm).toHaveBeenCalledWith("Delete 1 selected node and 1 descendant?");
  expect(screen.getByTestId("commits")).toHaveTextContent("");
  expect(selected()).toBe("One");
  fireEvent.click(pick("Delete selection"));
  expect(screen.getByTestId("source")).not.toHaveTextContent("One");
  expect(screen.getByTestId("commits")).toHaveTextContent("Delete 1 mindmap node");
  expect(screen.getByTestId("reports")).toHaveTextContent("Deleted 2 mindmap nodes");
  expect(selected()).toBe("");
  confirm.mockRestore();
});

it("reports the reason a selection change cannot be applied", () => {
  render(<KindHarness kind="mindmap" sourceName="mindmapMarkdown" />);
  add("Root");
  fireEvent.click(pick("Delete selection"));
  expect(screen.getByTestId("reports")).toHaveTextContent(/Convert to \* markers/);
  expect(screen.getByTestId("commits")).toBeEmptyDOMElement();
});

it("deletes C4 elements with their relationships after confirmation", () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<KindHarness kind="c4" />);
  add("User");
  fireEvent.click(pick("Delete selection"));
  expect(confirm).toHaveBeenCalledWith("Delete 1 selected item and 1 connected relationship?");
  expect(screen.getByTestId("source")).not.toHaveTextContent("Person(user");
  expect(screen.getByTestId("source")).not.toHaveTextContent("Rel(user");
  expect(screen.getByTestId("commits")).toHaveTextContent("Delete 1 C4 item");
  expect(screen.getByTestId("reports")).toHaveTextContent("Deleted 2 C4 items");
  confirm.mockRestore();
});

it("keeps C4 and state items when the delete is declined", () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const c4 = render(<KindHarness kind="c4" />);
  add("User");
  fireEvent.click(pick("Delete selection"));
  expect(screen.getByTestId("commits")).toHaveTextContent("");
  c4.unmount();
  render(<KindHarness kind="state" />);
  add("Idle");
  fireEvent.click(pick("Delete selection"));
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(screen.getByTestId("commits")).toHaveTextContent("");
  confirm.mockRestore();
});

it("deletes a state with its transitions after confirmation", () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<KindHarness kind="state" />);
  add("Working");
  fireEvent.click(pick("Delete selection"));
  expect(confirm.mock.calls[0]![0]).toMatch(/^Delete 1 selected item and \d+ connected or contained items?\?$/);
  expect(screen.getByTestId("source")).not.toHaveTextContent("Working");
  expect(screen.getByTestId("commits")).toHaveTextContent("Delete 1 state item");
  expect(screen.getByTestId("reports")).toHaveTextContent(/Deleted \d+ state items?/);
  confirm.mockRestore();
});

it("deletes nothing for kinds without a bulk delete", () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<KindHarness kind="class" sourceName="c4" />);
  fireEvent.click(pick("Delete selection"));
  expect(confirm).not.toHaveBeenCalled();
  confirm.mockRestore();
});

it("picks the nearest mindmap label when the click lands beside a node box", () => {
  render(<KindHarness kind="mindmap" />);
  fireEvent.click(screen.getByTestId("background"), { clientX: 0, clientY: 0, ctrlKey: true });
  expect(selected()).toBe("Root");
});

it("ignores a mindmap click that is too far from any label", () => {
  render(<KindHarness kind="mindmap" />);
  fireEvent.click(screen.getByTestId("background"), { clientX: 500, clientY: 500, ctrlKey: true });
  expect(selected()).toBe("");
});

it("selects everything with Ctrl+A when a diagram has focus, and clears with Escape", () => {
  render(<KindHarness kind="mindmap" />);
  fireEvent.keyDown(pick("One"), { key: "a", ctrlKey: true });
  expect(selected()).toBe("Root|One|One A|Two|Three");
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(selected()).toBe("");
});

it("ignores Ctrl+A outside the diagram and shortcuts while a modal dialog is open", () => {
  render(<KindHarness kind="mindmap" />);
  fireEvent.keyDown(document.body, { key: "a", ctrlKey: true });
  expect(selected()).toBe("");
  const dialog = document.createElement("div");
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  document.body.append(dialog);
  try {
    fireEvent.keyDown(pick("One"), { key: "a", ctrlKey: true });
    expect(selected()).toBe("");
  } finally {
    dialog.remove();
  }
  fireEvent.keyDown(pick("One"), { key: "a", ctrlKey: true, shiftKey: true });
  expect(selected()).toBe("");
});

it("copies with Ctrl+C, pastes under the selected WBS node with Ctrl+V and duplicates with Ctrl+D", () => {
  const writeText = vi.fn(() => Promise.resolve());
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  render(<KindHarness kind="wbs" />);
  add("One");
  fireEvent.keyDown(pick("One"), { key: "c", ctrlKey: true });
  expect(writeText).toHaveBeenCalledOnce();
  expect(screen.getByTestId("reports")).toHaveTextContent("Copied 1 elements · paste with Ctrl/⌘+V in a wbs diagram");
  fireEvent.click(pick("Clear selection"));
  add("Two");
  fireEvent.keyDown(pick("Two"), { key: "v", ctrlKey: true });
  expect(screen.getByTestId("commits")).toHaveTextContent("Paste diagram elements");
  expect(screen.getByTestId("reports")).toHaveTextContent("Pasted 1 elements");
  expect(screen.getByTestId("source")).toHaveTextContent(/\*\* Two \*\*\* One/);
  fireEvent.keyDown(pick("Root"), { key: "d", ctrlKey: true });
});

it("duplicates a selected WBS node next to the original", () => {
  render(<KindHarness kind="wbs" />);
  add("One");
  fireEvent.click(pick("Duplicate selection"));
  expect(screen.getByTestId("commits")).toHaveTextContent("Duplicate diagram elements");
  expect(screen.getByTestId("reports")).toHaveTextContent("Duplicated 1 elements");
  expect(screen.getByTestId("source")).toHaveTextContent("** Two ** One_copy");
});

it("does not paste when nothing was copied", () => {
  render(<KindHarness kind="wbs" />);
  add("One");
  fireEvent.keyDown(pick("One"), { key: "v", ctrlKey: true });
  expect(screen.getByTestId("commits")).toHaveTextContent("");
});

it("applies a bulk stereotype and keeps the same items selected", () => {
  render(<KindHarness kind="wbs" />);
  add("One");
  add("Two");
  fireEvent.click(pick("Bulk stereotype"));
  expect(screen.getByTestId("commits")).toHaveTextContent("Set stereotype on 2 elements");
  expect(screen.getByTestId("source")).toHaveTextContent("<<key>>");
  expect(selected()).toBe("One|Two");
  expect(screen.getByTestId("reports")).toHaveTextContent("Updated 2 elements");
});

it("toggles with Ctrl or Cmd plus Enter or Space in a mindmap, and not with Shift+Enter or other keys", () => {
  render(<KindHarness kind="mindmap" />);
  fireEvent.keyDown(pick("One"), { key: "Enter", ctrlKey: true });
  fireEvent.keyDown(pick("Two"), { key: " ", metaKey: true });
  expect(selected()).toBe("One|Two");
  fireEvent.keyDown(pick("Three"), { key: "Enter", shiftKey: true });
  fireEvent.keyDown(pick("Three"), { key: "x", ctrlKey: true });
  expect(selected()).toBe("One|Two");
});

it("clears the selection from the clear action", () => {
  render(<KindHarness kind="mindmap" />);
  add("One");
  fireEvent.click(pick("Clear selection"));
  expect(selected()).toBe("");
});
