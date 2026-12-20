// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import userEvent from "@testing-library/user-event";
import type { SequenceFragment, SequenceStructure } from "@plantuml-studio/diagram-sequence";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SequenceStructureInspector } from "./SequenceStructureInspector";

afterEach(cleanup);

const fragment: SequenceFragment = {
  id: "fragment-1",
  kind: "alt",
  label: "ok",
  branches: [{ label: "first" }, { label: "second" }, { label: "third" }],
  sourceRange: { from: 0, to: 10 },
};

const renderInspector = () => {
  const onApply = vi.fn();
  render(
    <SequenceStructureInspector
      structure={fragment}
      participants={["A", "B"]}
      anchors={[]}
      onApply={onApply}
      onDelete={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  return onApply;
};

const branchLabels = () =>
  [...document.querySelectorAll<HTMLInputElement>(".sequence-branch-row input[aria-label$='label']")].map(
    (input) => input.value,
  );

describe("FragmentForm branch reordering", () => {
  it("keeps focus on the moved branch so repeated Enter keeps moving it", async () => {
    const user = userEvent.setup();
    const onApply = renderInspector();
    screen.getByRole("button", { name: "Move branch 4 up" }).focus();
    await user.keyboard("{Enter}");
    expect(branchLabels()).toEqual(["first", "third", "second"]);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Move branch 3 up" }));

    await user.keyboard("{Enter}");
    expect(branchLabels()).toEqual(["third", "first", "second"]);
    // Up is now disabled at the top, so focus falls back to the moved row's Move down button.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Move branch 2 down" }));

    fireEvent.submit(document.querySelector("form")!);
    expect(onApply).toHaveBeenCalledWith(
      expect.objectContaining({
        branches: [
          { label: "third", originalIndex: 2 },
          { label: "first", originalIndex: 0 },
          { label: "second", originalIndex: 1 },
        ],
      }),
    );
  });

  it("preserves the branch origin when its color changes", () => {
    const onApply = renderInspector();
    fireEvent.change(screen.getByRole("combobox", { name: "Branch 3 color" }), { target: { value: "#Pink" } });
    fireEvent.submit(document.querySelector("form")!);
    expect(onApply.mock.calls[0]![0].branches[1]).toEqual({ label: "second", originalIndex: 1, color: "#Pink" });
  });
});

const r = { from: 0, to: 1 };
const mount = (structure: unknown, anchors: string[] = ["start", "end"]) => {
  const onApply = vi.fn();
  const onDelete = vi.fn();
  const onClose = vi.fn();
  const view = render(
    <SequenceStructureInspector
      structure={structure as SequenceStructure}
      participants={["A", "B", "C"]}
      anchors={anchors}
      onApply={onApply}
      onDelete={onDelete}
      onClose={onClose}
    />,
  );
  return { onApply, onDelete, onClose, view };
};
const field = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const blur = (label: string) => fireEvent.blur(screen.getByLabelText(label));

describe("SequenceStructureInspector chrome", () => {
  it("is a named panel that closes and deletes", () => {
    const { onClose, onDelete } = mount({ id: "separator-1", kind: "separator", label: "x", sourceRange: r });
    expect(screen.getByRole("complementary", { name: "Sequence structure inspector" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    fireEvent.click(screen.getByRole("button", { name: "Close Sequence structure inspector" }));
    expect(onDelete).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("timeline structures", () => {
  it("applies a separator label on blur, and only once per change", () => {
    const { onApply } = mount({ id: "separator-1", kind: "separator", label: "old", sourceRange: r });
    blur("Label");
    expect(onApply).not.toHaveBeenCalled();
    field("Label", "new");
    blur("Label");
    blur("Label");
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenCalledWith({ kind: "separator", label: "new" });
  });

  it("applies on Enter in a single-line field", () => {
    const { onApply } = mount({ id: "delay-1", kind: "delay", label: "wait", sourceRange: r });
    field("Label", "longer");
    fireEvent.keyDown(screen.getByLabelText("Label"), { key: "Enter" });
    expect(onApply).toHaveBeenCalledWith({ kind: "delay", label: "longer" });
  });

  it("edits a space in pixels and holds back a non-numeric value with a reason", () => {
    const { onApply } = mount({ id: "space-1", kind: "space", label: "20", sourceRange: r });
    field("Pixels", "45");
    blur("Pixels");
    expect(onApply).toHaveBeenCalledWith({ kind: "space", pixels: 45 });
    const pixels = screen.getByLabelText("Pixels");
    fireEvent.change(pixels, { target: { value: "1234567" } });
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a whole number of pixels.");
    fireEvent.blur(pixels);
    expect(onApply).toHaveBeenCalledTimes(1);
  });
});

describe("duration structure", () => {
  const duration = { id: "duration-1", fromAnchor: "start", toAnchor: "end", arrow: "<->", label: "t", sourceRange: r };

  it("applies edits to anchors, arrow and label", () => {
    const { onApply } = mount(duration);
    field("Start anchor", "mid");
    blur("Start anchor");
    expect(onApply).toHaveBeenLastCalledWith({
      kind: "duration",
      fromAnchor: "mid",
      toAnchor: "end",
      arrow: "<->",
      label: "t",
    });
    field("End anchor", "late");
    blur("End anchor");
    field("Arrow", "<-->");
    blur("Arrow");
    field("Label", "latency");
    blur("Label");
    expect(onApply).toHaveBeenLastCalledWith({
      kind: "duration",
      fromAnchor: "mid",
      toAnchor: "late",
      arrow: "<-->",
      label: "latency",
    });
  });

  it("holds back a draft with a missing anchor or arrow and says why", () => {
    const { onApply } = mount(duration);
    field("Start anchor", " ");
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a start and an end anchor.");
    blur("Start anchor");
    field("Start anchor", "start");
    field("Arrow", "");
    expect(screen.getByRole("alert")).toHaveTextContent("Enter an arrow.");
    blur("Arrow");
    expect(onApply).not.toHaveBeenCalled();
  });
});

describe("creation structure", () => {
  const creation = { id: "creation-1", participantKind: "actor", participant: "Bob", sourceRange: r };

  it("applies a kind choice immediately and a renamed participant on blur", () => {
    const { onApply } = mount(creation);
    field("Participant type", "database");
    expect(onApply).toHaveBeenLastCalledWith({ kind: "create", participantKind: "database", participant: "Bob" });
    field("Name", "Store");
    blur("Name");
    expect(onApply).toHaveBeenLastCalledWith({ kind: "create", participantKind: "database", participant: "Store" });
  });

  it("holds back an empty name", () => {
    const { onApply } = mount(creation);
    const name = screen.getByLabelText("Name");
    fireEvent.change(name, { target: { value: "" } });
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a participant name.");
    fireEvent.blur(name);
    expect(onApply).not.toHaveBeenCalled();
  });
});

describe("reference structure", () => {
  const reference = {
    id: "reference-1",
    participants: ["A", "B"],
    text: "see",
    multiline: false,
    color: "#Red",
    sourceRange: r,
  };

  it("applies participant choices immediately", () => {
    const { onApply } = mount(reference);
    field("First participant", "C");
    expect(onApply).toHaveBeenLastCalledWith({
      kind: "reference",
      participants: ["C", "B"],
      text: "see",
      multiline: false,
      color: "#Red",
    });
    field("Second participant", "");
    expect(onApply).toHaveBeenLastCalledWith(expect.objectContaining({ participants: ["C"] }));
  });

  it("flags multi-line text and drops an emptied colour", () => {
    const { onApply } = mount(reference);
    field("Text", "one\ntwo");
    blur("Text");
    expect(onApply).toHaveBeenLastCalledWith(expect.objectContaining({ text: "one\ntwo", multiline: true }));
    field("Color", "");
    blur("Color");
    expect(onApply.mock.calls.at(-1)![0]).not.toHaveProperty("color");
  });
});

describe("box structure", () => {
  const box = { id: "box-1", label: "Backend", color: "#Blue", participants: ["A"], sourceRange: r };

  it("toggles participants at once and edits label and colour on blur", () => {
    const { onApply } = mount(box);
    expect(screen.getByRole("checkbox", { name: "A" })).toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: "B" }));
    expect(onApply).toHaveBeenLastCalledWith({
      kind: "box",
      label: "Backend",
      participants: ["A", "B"],
      color: "#Blue",
    });
    fireEvent.click(screen.getByRole("checkbox", { name: "A" }));
    expect(onApply).toHaveBeenLastCalledWith(expect.objectContaining({ participants: ["B"] }));
    field("Label", "Front");
    blur("Label");
    expect(onApply).toHaveBeenLastCalledWith(expect.objectContaining({ label: "Front" }));
    field("Color", "");
    blur("Color");
    expect(onApply.mock.calls.at(-1)![0]).not.toHaveProperty("color");
  });
});

describe("autonumber structure", () => {
  it("shows parameters without the inc prefix and hides them for stop", () => {
    const { onApply } = mount({ id: "autonumber-1", command: "increment", value: "inc A", sourceRange: r });
    expect(screen.getByLabelText("Parameters")).toHaveValue("A");
    field("Parameters", "B");
    blur("Parameters");
    expect(onApply).toHaveBeenLastCalledWith({ kind: "autonumber", command: "increment", value: "B" });
    field("Command", "stop");
    expect(screen.queryByLabelText("Parameters")).not.toBeInTheDocument();
    expect(onApply).toHaveBeenLastCalledWith(expect.objectContaining({ command: "stop" }));
  });

  it("omits an empty value", () => {
    const { onApply } = mount({ id: "autonumber-2", command: "start", value: "10", sourceRange: r });
    field("Parameters", "");
    blur("Parameters");
    expect(onApply).toHaveBeenLastCalledWith({ kind: "autonumber", command: "start" });
  });
});

describe("activation structure", () => {
  it("applies action and participant choices, and shows colour only for activate", () => {
    const { onApply } = mount({
      id: "activation-1",
      kind: "activate",
      participant: "A",
      color: "#Gold",
      sourceRange: r,
    });
    field("Participant", "B");
    expect(onApply).toHaveBeenLastCalledWith({
      kind: "activation",
      action: "activate",
      participant: "B",
      color: "#Gold",
    });
    field("Color", "#Pink");
    blur("Color");
    expect(onApply).toHaveBeenLastCalledWith(expect.objectContaining({ color: "#Pink" }));
    field("Action", "destroy");
    expect(screen.queryByLabelText("Color")).not.toBeInTheDocument();
    expect(onApply.mock.calls.at(-1)![0]).not.toHaveProperty("color");
  });
});

describe("note structure", () => {
  const note = {
    id: "note-1",
    placement: "over",
    participants: ["A", "B"],
    text: "hi",
    shape: "note",
    aligned: false,
    sourceRange: r,
  };

  it("applies choices at once and text on blur", () => {
    const { onApply } = mount(note);
    field("Shape", "rnote");
    expect(onApply).toHaveBeenLastCalledWith(expect.objectContaining({ shape: "rnote", participants: ["A", "B"] }));
    fireEvent.click(screen.getByLabelText("Align with previous note"));
    expect(onApply).toHaveBeenLastCalledWith(expect.objectContaining({ aligned: true }));
    field("Second participant", "C");
    expect(onApply).toHaveBeenLastCalledWith(expect.objectContaining({ participants: ["A", "C"] }));
    field("Text", "bye");
    blur("Text");
    expect(onApply).toHaveBeenLastCalledWith(expect.objectContaining({ text: "bye" }));
  });

  it("changes which participant fields are shown with the placement", () => {
    const { onApply } = mount(note);
    field("Placement", "left of");
    expect(screen.queryByLabelText("Second participant")).not.toBeInTheDocument();
    expect(onApply).toHaveBeenLastCalledWith(expect.objectContaining({ participants: ["A"] }));
    field("Placement", "across");
    expect(screen.queryByLabelText("Participant")).not.toBeInTheDocument();
    expect(onApply).toHaveBeenLastCalledWith(expect.objectContaining({ participants: [] }));
  });
});

describe("fragment structure", () => {
  const alt = (overrides: Partial<SequenceFragment> = {}): SequenceFragment => ({
    id: "fragment-9",
    kind: "alt",
    label: "ok",
    branches: [{ label: "first", originalIndex: 0 } as never],
    sourceRange: r,
    ...overrides,
  });

  it("applies a type change, label, colours on blur", () => {
    const { onApply } = mount(alt());
    field("Label", "fine");
    blur("Label");
    expect(onApply).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: "fragment", fragmentKind: "alt", label: "fine" }),
    );
    field("Header color", "#Gold");
    blur("Header color");
    field("Background color", "#Blue");
    blur("Background color");
    expect(onApply).toHaveBeenLastCalledWith(
      expect.objectContaining({ headerColor: "#Gold", backgroundColor: "#Blue" }),
    );
    field("Fragment type", "loop");
    expect(screen.queryByText("Alternative branches")).not.toBeInTheDocument();
    expect(onApply.mock.calls.at(-1)![0]).not.toHaveProperty("branches");
  });

  it("shows a secondary label only for group", () => {
    const { onApply } = mount(alt({ kind: "group", secondaryLabel: "extra" }));
    field("Secondary label", "more");
    blur("Secondary label");
    expect(onApply).toHaveBeenLastCalledWith(
      expect.objectContaining({ fragmentKind: "group", secondaryLabel: "more" }),
    );
  });

  it("adds, edits, uncolours and removes branches", () => {
    const { onApply } = mount(alt());
    fireEvent.click(screen.getByRole("button", { name: "Add branch" }));
    expect(onApply.mock.calls.at(-1)![0].branches).toEqual([
      { label: "first", originalIndex: 0 },
      { label: "alternative" },
    ]);
    field("Branch 3 label", "else");
    blur("Branch 3 label");
    expect(onApply.mock.calls.at(-1)![0].branches[1]).toEqual({ label: "else" });
    field("Branch 2 color", "#Pink");
    blur("Branch 2 color");
    expect(onApply.mock.calls.at(-1)![0].branches[0]).toEqual({ label: "first", originalIndex: 0, color: "#Pink" });
    field("Branch 2 color", "");
    blur("Branch 2 color");
    expect(onApply.mock.calls.at(-1)![0].branches[0]).toEqual({ label: "first", originalIndex: 0 });
    fireEvent.click(screen.getByRole("button", { name: "Remove branch 2" }));
    expect(onApply.mock.calls.at(-1)![0].branches).toEqual([{ label: "else" }]);
  });

  it("disables moving the first branch up and the last down", () => {
    mount(alt({ branches: [{ label: "a" }, { label: "b" }] as never }));
    expect(screen.getByRole("button", { name: "Move branch 2 up" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move branch 3 down" })).toBeDisabled();
  });

  it("keeps the draft when the source echoes its own edit back, taking new branch numbers", () => {
    const { view, onApply } = mount(alt());
    fireEvent.click(screen.getByRole("button", { name: "Add branch" }));
    view.rerender(
      <SequenceStructureInspector
        structure={alt({
          branches: [
            { label: "first", originalIndex: 0 },
            { label: "alternative", originalIndex: 1 },
          ] as never,
        })}
        participants={["A", "B", "C"]}
        anchors={[]}
        onApply={onApply}
        onDelete={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(branchLabels()).toEqual(["first", "alternative"]);
  });

  it("resets the draft when a different edit arrives from the source", () => {
    const { view, onApply } = mount(alt());
    view.rerender(
      <SequenceStructureInspector
        structure={alt({ label: "from the editor" })}
        participants={["A"]}
        anchors={[]}
        onApply={onApply}
        onDelete={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByLabelText("Label")).toHaveValue("from the editor");
  });
});
