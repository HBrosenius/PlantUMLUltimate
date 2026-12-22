// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import type {
  ActivityArrow,
  ActivityControl,
  ActivityDocument,
  ActivityNode,
  ActivityNote,
  ActivityPartition,
} from "@plantuml-studio/diagram-activity";
import { afterEach, describe, expect, it, vi } from "vitest";

const requestAiEditDialog = vi.hoisted(() => vi.fn());
vi.mock("./features/ai-edits/ai-edit-bridge", () => ({ requestAiEditDialog }));

import {
  ActivityActionInspector,
  ActivityArrowInspector,
  ActivityControlInspector,
  ActivityNoteInspector,
  ActivityPartitionInspector,
  ActivityTerminalInspector,
  AddActivityActionDialog,
  AddActivityArrowDialog,
  AddActivityNoteDialog,
  AddActivityPartitionDialog,
  AddActivityStructureDialog,
  AddActivityTerminalDialog,
} from "./ActivityEditors";

afterEach(() => {
  cleanup();
  requestAiEditDialog.mockClear();
});

const range = (from: number, to: number) => ({ from, to });
const partitions: ActivityPartition[] = [
  { id: "p1", label: "Customer", sourceRange: range(0, 100), openRange: range(0, 5), closeRange: range(95, 100) },
  {
    id: "p2",
    label: "Inner",
    parentId: "p1",
    sourceRange: range(10, 50),
    openRange: range(10, 15),
    closeRange: range(45, 50),
  },
  { id: "p3", label: "Other", sourceRange: range(200, 300), openRange: range(200, 205), closeRange: range(295, 300) },
];
const action = (overrides: Partial<ActivityNode> = {}): ActivityNode => ({
  id: "a1",
  kind: "action",
  label: "Pay",
  sourceRange: range(20, 30),
  ...overrides,
});
const control = (overrides: Partial<ActivityControl> = {}): ActivityControl => ({
  id: "c1",
  kind: "if",
  condition: "ok?",
  sourceRange: range(40, 60),
  ...overrides,
});
const doc: ActivityDocument = {
  nodes: [action(), action({ id: "t1", kind: "stop", label: "" })],
  controls: [control(), control({ id: "c2", kind: "else", condition: undefined as never, label: "" })],
  partitions,
  notes: [],
  arrows: [],
  unknown: [],
  diagnostics: [],
};
const empty: ActivityDocument = { ...doc, nodes: [], controls: [], partitions: [] };
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const closeMocks = () => ({ onClose: vi.fn(), onDelete: vi.fn() });

describe("AddActivityActionDialog", () => {
  it("submits text with only the optional fields that were filled", () => {
    const onAdd = vi.fn();
    render(<AddActivityActionDialog document={doc} onAdd={onAdd} onClose={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Add Activity action" })).toHaveAttribute("aria-modal", "true");
    type("Text", "Ship it");
    fireEvent.click(screen.getByRole("button", { name: "Add action" }));
    expect(onAdd).toHaveBeenLastCalledWith({ label: "Ship it" });
    type("Partition", "p1");
    type("Stereotype", "task");
    type("Color", "#Red");
    fireEvent.click(screen.getByRole("button", { name: "Add action" }));
    expect(onAdd).toHaveBeenLastCalledWith({ label: "Ship it", color: "#Red", stereotype: "task", partitionId: "p1" });
  });

  it("closes with Cancel and a backdrop press but not an inside press", () => {
    const onClose = vi.fn();
    render(<AddActivityActionDialog document={doc} onAdd={vi.fn()} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.mouseDown(screen.getByRole("dialog"));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.mouseDown(document.querySelector(".modal-backdrop")!);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("does not submit empty text", () => {
    const onAdd = vi.fn();
    render(<AddActivityActionDialog document={doc} onAdd={onAdd} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Add action" }));
    expect(onAdd).not.toHaveBeenCalled();
  });
});

describe("AddActivityStructureDialog", () => {
  it("adds a decision with its condition by default", () => {
    const onAdd = vi.fn();
    render(<AddActivityStructureDialog document={doc} onAdd={onAdd} onClose={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Add Activity flow structure" })).toBeInTheDocument();
    type("Condition", "Paid?");
    type("First action", "Ship");
    type("Partition", "p3");
    fireEvent.click(screen.getByRole("button", { name: "Add structure" }));
    expect(onAdd).toHaveBeenCalledWith({ kind: "if", actionLabel: "Ship", condition: "Paid?", partitionId: "p3" });
  });

  it("drops the condition for fork and split", () => {
    const onAdd = vi.fn();
    render(<AddActivityStructureDialog document={doc} onAdd={onAdd} onClose={vi.fn()} />);
    for (const kind of ["fork", "split"] as const) {
      type("Structure", kind);
      expect(screen.queryByLabelText("Condition")).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Add structure" }));
      expect(onAdd).toHaveBeenLastCalledWith({ kind, actionLabel: "New action" });
    }
    type("Structure", "switch");
    expect(screen.getByLabelText("Condition")).toBeInTheDocument();
  });

  it("closes with Cancel", () => {
    const onClose = vi.fn();
    render(<AddActivityStructureDialog document={empty} onAdd={vi.fn()} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("AddActivityTerminalDialog", () => {
  it("defaults to stop and submits the chosen terminal", () => {
    const onAdd = vi.fn();
    const onClose = vi.fn();
    render(<AddActivityTerminalDialog onAdd={onAdd} onClose={onClose} />);
    expect(screen.getByRole("dialog", { name: "Add Activity terminal" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add terminal" }));
    expect(onAdd).toHaveBeenLastCalledWith("stop");
    type("Terminal", "kill");
    fireEvent.click(screen.getByRole("button", { name: "Add terminal" }));
    expect(onAdd).toHaveBeenLastCalledWith("kill");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("AddActivityArrowDialog", () => {
  it("defaults to placing after the last element and labels conditions by their text", () => {
    const onAdd = vi.fn();
    render(<AddActivityArrowDialog document={doc} onAdd={onAdd} onClose={vi.fn()} />);
    expect(screen.getByLabelText("Place after")).toHaveValue("c2");
    expect(screen.getByRole("option", { name: "ok?" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "else" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add arrow" }));
    expect(onAdd).toHaveBeenLastCalledWith({ targetId: "c2", lineStyle: "solid" });
    type("Place after", "a1");
    type("Label", "yes");
    type("Line style", "dashed");
    type("Color", "#Blue");
    fireEvent.click(screen.getByRole("button", { name: "Add arrow" }));
    expect(onAdd).toHaveBeenLastCalledWith({ targetId: "a1", lineStyle: "dashed", label: "yes", color: "#Blue" });
  });

  it("closes with Cancel", () => {
    const onClose = vi.fn();
    render(<AddActivityArrowDialog document={empty} onAdd={vi.fn()} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("AddActivityPartitionDialog", () => {
  it("submits a name with optional colour and parent", () => {
    const onAdd = vi.fn();
    render(<AddActivityPartitionDialog document={doc} onAdd={onAdd} onClose={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Add Activity partition" })).toBeInTheDocument();
    type("Name", "Ops");
    fireEvent.click(screen.getByRole("button", { name: "Add partition" }));
    expect(onAdd).toHaveBeenLastCalledWith({ label: "Ops" });
    type("Parent partition", "p1");
    type("Color", "#Gold");
    fireEvent.click(screen.getByRole("button", { name: "Add partition" }));
    expect(onAdd).toHaveBeenLastCalledWith({ label: "Ops", color: "#Gold", parentId: "p1" });
  });

  it("closes with Cancel", () => {
    const onClose = vi.fn();
    render(<AddActivityPartitionDialog document={doc} onAdd={vi.fn()} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("AddActivityNoteDialog", () => {
  it("attaches to the last action or control by default", () => {
    const onAdd = vi.fn();
    render(<AddActivityNoteDialog document={doc} onAdd={onAdd} onClose={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Add Activity note" })).toBeInTheDocument();
    expect(screen.getByLabelText("Attached to")).toHaveValue("c2");
    expect(screen.queryByRole("option", { name: "stop" })).not.toBeInTheDocument();
    type("Text", "remember");
    type("Position", "top");
    type("Color", "#Yellow");
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    expect(onAdd).toHaveBeenCalledWith({ text: "remember", placement: "top", color: "#Yellow", targetId: "c2" });
  });

  it("makes a floating note without a target", () => {
    const onAdd = vi.fn();
    render(<AddActivityNoteDialog document={doc} onAdd={onAdd} onClose={vi.fn()} />);
    fireEvent.click(screen.getByLabelText("Floating note"));
    expect(screen.getByLabelText("Attached to")).toBeDisabled();
    type("Text", "free");
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    expect(onAdd).toHaveBeenCalledWith({ text: "free", placement: "right", floating: true });
  });

  it("omits the target when the diagram has nothing to attach to", () => {
    const onAdd = vi.fn();
    render(<AddActivityNoteDialog document={empty} onAdd={onAdd} onClose={vi.fn()} />);
    type("Text", "lonely");
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    expect(onAdd).toHaveBeenCalledWith({ text: "lonely", placement: "right" });
  });

  it("closes with Cancel", () => {
    const onClose = vi.fn();
    render(<AddActivityNoteDialog document={doc} onAdd={vi.fn()} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("ActivityControlInspector", () => {
  const setup = (item: ActivityControl) => {
    const onChange = vi.fn();
    const mocks = closeMocks();
    const view = render(<ActivityControlInspector item={item} onChange={onChange} {...mocks} />);
    return { onChange, view, ...mocks };
  };

  it("edits condition and branch label for an if and commits on blur", () => {
    const { onChange } = setup(control({ label: "yes" }));
    expect(screen.getByRole("complementary", { name: "Activity control inspector" })).toBeInTheDocument();
    expect(screen.getByLabelText("Type")).toHaveValue("if");
    const condition = screen.getByLabelText("Condition");
    fireEvent.change(condition, { target: { value: "paid?" } });
    fireEvent.blur(condition);
    expect(onChange).toHaveBeenLastCalledWith({ condition: "paid?", label: "yes" });
    const branch = screen.getByLabelText("Branch label");
    fireEvent.change(branch, { target: { value: "no" } });
    fireEvent.blur(branch);
    expect(onChange).toHaveBeenLastCalledWith({ condition: "paid?", label: "no" });
  });

  it("edits the exit label of a repeat loop only", () => {
    const { onChange } = setup(control({ kind: "repeat-while", exitLabel: "no" }));
    const exit = screen.getByLabelText("Exit label");
    expect(exit).toHaveValue("no");
    fireEvent.change(exit, { target: { value: "done" } });
    fireEvent.blur(exit);
    expect(onChange).toHaveBeenLastCalledWith({ condition: "ok?", exitLabel: "done" });
    cleanup();
    setup(control({ kind: "while" }));
    expect(screen.queryByLabelText("Exit label")).not.toBeInTheDocument();
  });

  it("only shows the fields a control kind supports", () => {
    setup(control({ kind: "fork" }));
    expect(screen.queryByLabelText("Condition")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Branch label")).not.toBeInTheDocument();
    cleanup();
    setup(control({ kind: "else" }));
    expect(screen.queryByLabelText("Condition")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Branch label")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete flow structure" })).not.toBeInTheDocument();
  });

  it("offers deleting block structures and shows kinds readably", () => {
    const { onDelete, onClose } = setup(control({ kind: "repeat-while" }));
    expect(screen.getByLabelText("Type")).toHaveValue("repeat while");
    cleanup();
    const second = setup(control({ kind: "while" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete flow structure" }));
    expect(second.onDelete).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Close Activity control inspector" }));
    expect(second.onClose).toHaveBeenCalledOnce();
    expect(onDelete).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("asks AI about its own source range", () => {
    setup(control());
    fireEvent.click(screen.getByRole("button", { name: "Ask AI to change this…" }));
    expect(requestAiEditDialog).toHaveBeenCalledWith(range(40, 60));
  });

  it("resets the form when another control is selected", () => {
    const { view, onChange } = setup(control());
    view.rerender(
      <ActivityControlInspector
        item={control({ id: "c9", condition: "other?" })}
        onChange={onChange}
        {...closeMocks()}
      />,
    );
    expect(screen.getByLabelText("Condition")).toHaveValue("other?");
  });
});

describe("ActivityTerminalInspector", () => {
  it("shows the terminal kind and offers delete, close and AI", () => {
    const mocks = closeMocks();
    render(<ActivityTerminalInspector item={action({ kind: "stop" })} {...mocks} />);
    expect(screen.getByRole("complementary", { name: "Activity terminal inspector" })).toBeInTheDocument();
    expect(screen.getByLabelText("Type")).toHaveValue("stop");
    fireEvent.click(screen.getByRole("button", { name: "Ask AI to change this…" }));
    expect(requestAiEditDialog).toHaveBeenCalledWith(range(20, 30));
    fireEvent.click(screen.getByRole("button", { name: "Delete terminal" }));
    fireEvent.click(screen.getByRole("button", { name: "Close Activity terminal inspector" }));
    expect(mocks.onDelete).toHaveBeenCalledOnce();
    expect(mocks.onClose).toHaveBeenCalledOnce();
  });
});

describe("ActivityArrowInspector", () => {
  const arrow = (overrides: Partial<ActivityArrow> = {}): ActivityArrow => ({
    id: "ar1",
    sourceRange: range(70, 80),
    ...overrides,
  });
  const setup = (item = arrow()) => {
    const onChange = vi.fn();
    const mocks = closeMocks();
    render(<ActivityArrowInspector item={item} onChange={onChange} {...mocks} />);
    return { onChange, ...mocks };
  };

  it("defaults to a solid line and applies a line style at once", () => {
    const { onChange } = setup();
    expect(screen.getByRole("complementary", { name: "Activity arrow inspector" })).toBeInTheDocument();
    expect(screen.getByLabelText("Line style")).toHaveValue("solid");
    type("Line style", "bold");
    expect(onChange).toHaveBeenLastCalledWith({ lineStyle: "bold" });
  });

  it("commits label and colour on blur", () => {
    const { onChange } = setup(arrow({ label: "x", color: "#Red", lineStyle: "dotted" }));
    const label = screen.getByLabelText("Label");
    fireEvent.change(label, { target: { value: "y" } });
    fireEvent.blur(label);
    expect(onChange).toHaveBeenLastCalledWith({ label: "y", color: "#Red", lineStyle: "dotted" });
    const color = screen.getByLabelText("Color");
    fireEvent.change(color, { target: { value: "#Blue" } });
    fireEvent.blur(color);
    expect(onChange).toHaveBeenLastCalledWith({ label: "y", color: "#Blue", lineStyle: "dotted" });
  });

  it("asks AI, deletes and closes", () => {
    const { onDelete, onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Ask AI to change this…" }));
    expect(requestAiEditDialog).toHaveBeenCalledWith(range(70, 80));
    fireEvent.click(screen.getByRole("button", { name: "Delete explicit arrow" }));
    fireEvent.click(screen.getByRole("button", { name: "Close Activity arrow inspector" }));
    expect(onDelete).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("ActivityActionInspector", () => {
  const setup = (item = action({ partitionId: "p1", color: "#Red", stereotype: "task" })) => {
    const onChange = vi.fn();
    const onPartitionChange = vi.fn();
    const mocks = closeMocks();
    render(
      <ActivityActionInspector
        item={item}
        document={doc}
        onChange={onChange}
        onPartitionChange={onPartitionChange}
        {...mocks}
      />,
    );
    return { onChange, onPartitionChange, ...mocks };
  };

  it("shows the action and commits text and stereotype on blur", () => {
    const { onChange } = setup();
    expect(screen.getByRole("complementary", { name: "Activity action inspector" })).toBeInTheDocument();
    expect(screen.getByLabelText("Text")).toHaveValue("Pay");
    expect(screen.getByLabelText("Partition")).toHaveValue("p1");
    const text = screen.getByLabelText("Text");
    fireEvent.change(text, { target: { value: "Refund" } });
    fireEvent.blur(text);
    expect(onChange).toHaveBeenLastCalledWith({
      label: "Refund",
      color: "#Red",
      stereotype: "task",
      partitionId: "p1",
    });
    const stereotype = screen.getByLabelText("Stereotype");
    fireEvent.change(stereotype, { target: { value: "x" } });
    fireEvent.blur(stereotype);
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ stereotype: "x" }));
    const color = screen.getByLabelText("Color");
    fireEvent.change(color, { target: { value: "#Green" } });
    fireEvent.blur(color);
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ color: "#Green" }));
  });

  it("flags empty text as invalid and explains it", () => {
    setup();
    const text = screen.getByLabelText("Text");
    fireEvent.change(text, { target: { value: " " } });
    expect(text).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toHaveTextContent("Enter action text.");
  });

  it("moves the action between partitions through its own callback", () => {
    const { onPartitionChange, onChange } = setup();
    type("Partition", "p3");
    expect(onPartitionChange).toHaveBeenLastCalledWith("p3");
    type("Partition", "");
    expect(onPartitionChange).toHaveBeenLastCalledWith(undefined);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("asks AI, deletes and closes", () => {
    const { onDelete, onClose } = setup(action());
    fireEvent.click(screen.getByRole("button", { name: "Ask AI to change this…" }));
    expect(requestAiEditDialog).toHaveBeenCalledWith(range(20, 30));
    fireEvent.click(screen.getByRole("button", { name: "Delete action" }));
    fireEvent.click(screen.getByRole("button", { name: "Close Activity action inspector" }));
    expect(onDelete).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("ActivityPartitionInspector", () => {
  const setup = (item = partitions[0]!) => {
    const onChange = vi.fn();
    const onParentChange = vi.fn();
    const mocks = closeMocks();
    render(
      <ActivityPartitionInspector
        item={item}
        document={doc}
        onChange={onChange}
        onParentChange={onParentChange}
        {...mocks}
      />,
    );
    return { onChange, onParentChange, ...mocks };
  };

  it("does not offer itself or its nested partitions as parent", () => {
    setup(partitions[0]!);
    const options = within(screen.getByLabelText("Parent partition")).getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(["No parent", "Other"]);
  });

  it("commits a renamed partition and colour on blur and reports a new parent immediately", () => {
    const { onChange, onParentChange } = setup(partitions[1]!);
    expect(screen.getByLabelText("Parent partition")).toHaveValue("p1");
    const name = screen.getByLabelText("Name");
    fireEvent.change(name, { target: { value: "Deeper" } });
    fireEvent.blur(name);
    expect(onChange).toHaveBeenLastCalledWith({ label: "Deeper", parentId: "p1" });
    const color = screen.getByLabelText("Color");
    fireEvent.change(color, { target: { value: "#Pink" } });
    fireEvent.blur(color);
    expect(onChange).toHaveBeenLastCalledWith({ label: "Deeper", parentId: "p1", color: "#Pink" });
    type("Parent partition", "");
    expect(onParentChange).toHaveBeenLastCalledWith(undefined);
  });

  it("flags an empty name", () => {
    setup();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "" } });
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a partition name.");
  });

  it("asks AI, deletes and closes", () => {
    const { onDelete, onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Ask AI to change this…" }));
    expect(requestAiEditDialog).toHaveBeenCalledWith(range(0, 100));
    fireEvent.click(screen.getByRole("button", { name: "Delete partition" }));
    fireEvent.click(screen.getByRole("button", { name: "Close Activity partition inspector" }));
    expect(onDelete).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("ActivityNoteInspector", () => {
  const note = (overrides: Partial<ActivityNote> = {}): ActivityNote => ({
    id: "n1",
    text: "hello",
    placement: "right",
    targetId: "a1",
    sourceRange: range(90, 99),
    ...overrides,
  });
  const setup = (item = note()) => {
    const onChange = vi.fn();
    const mocks = closeMocks();
    render(<ActivityNoteInspector item={item} document={doc} onChange={onChange} {...mocks} />);
    return { onChange, ...mocks };
  };

  it("shows the note and applies placement, target and floating changes at once", () => {
    const { onChange } = setup();
    expect(screen.getByRole("complementary", { name: "Activity note inspector" })).toBeInTheDocument();
    expect(screen.getByLabelText("Attached to")).toHaveValue("a1");
    type("Position", "left");
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ placement: "left", targetId: "a1" }));
    type("Attached to", "c1");
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ targetId: "c1" }));
    fireEvent.click(screen.getByLabelText("Floating note"));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ floating: true }));
    expect(screen.getByLabelText("Attached to")).toBeDisabled();
  });

  it("commits text and colour on blur", () => {
    const { onChange } = setup(note({ color: "#Red" }));
    const text = screen.getByLabelText("Text");
    fireEvent.change(text, { target: { value: "bye" } });
    fireEvent.blur(text);
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ text: "bye", color: "#Red" }));
    const color = screen.getByLabelText("Color");
    fireEvent.change(color, { target: { value: "#Blue" } });
    fireEvent.blur(color);
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ color: "#Blue" }));
  });

  it("falls back to the last element when the note has no target", () => {
    setup(note({ targetId: undefined as never }));
    expect(screen.getByLabelText("Attached to")).toHaveValue("c2");
  });

  it("asks AI, deletes and closes", () => {
    const { onDelete, onClose } = setup(note({ floating: true }));
    expect(screen.getByLabelText("Floating note")).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Ask AI to change this…" }));
    expect(requestAiEditDialog).toHaveBeenCalledWith(range(90, 99));
    fireEvent.click(screen.getByRole("button", { name: "Delete note" }));
    fireEvent.click(screen.getByRole("button", { name: "Close Activity note inspector" }));
    expect(onDelete).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });
});
