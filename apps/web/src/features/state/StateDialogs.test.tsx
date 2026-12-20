// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseState } from "@plantuml-studio/diagram-state";
import {
  AddStateHistoryDialog,
  AddStateNodeDialog,
  AddStateNoteDialog,
  AddStateTransitionDialog,
} from "./StateDialogs";

afterEach(cleanup);

const SOURCE = `@startuml
[*] --> Idle
Idle --> Working : start
state Review {
  [*] --> Checking
}
@enduml`;
const document = parseState(SOURCE);
const pick = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("AddStateHistoryDialog", () => {
  const setup = (initialDeep = false, result?: string) => {
    const onAdd = vi.fn((..._args: unknown[]) => result);
    const onClose = vi.fn();
    render(<AddStateHistoryDialog initialDeep={initialDeep} document={document} onAdd={onAdd} onClose={onClose} />);
    return { onAdd, onClose };
  };

  it("is a named dialog that defaults to a non-composite source and the first composite", () => {
    setup();
    expect(screen.getByRole("dialog", { name: "Add state history" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Add history" })).toBeInTheDocument();
    expect(screen.getByLabelText("From")).not.toHaveValue("Review");
    expect(screen.getByLabelText("Resume into")).toHaveValue("Review");
  });

  it("submits the shallow history with a trimmed-or-omitted label", () => {
    const { onAdd } = setup();
    pick("From", "Working");
    fireEvent.click(screen.getByRole("button", { name: "Add history" }));
    expect(onAdd).toHaveBeenCalledWith({ from: "Working", compositeId: "Review", deep: false });
    pick("Label", "resume");
    fireEvent.click(screen.getByRole("button", { name: "Add history" }));
    expect(onAdd).toHaveBeenLastCalledWith({ from: "Working", compositeId: "Review", deep: false, label: "resume" });
  });

  it("switches to deep history, retitling the dialog and button", () => {
    const { onAdd } = setup(false);
    pick("History", "deep");
    expect(screen.getByRole("heading", { name: "Add deep history" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add deep history" }));
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ deep: true }));
  });

  it("starts deep when asked to and shows a refusal", () => {
    setup(true, "No such state");
    expect(screen.getByLabelText("History")).toHaveValue("deep");
    fireEvent.click(screen.getByRole("button", { name: "Add deep history" }));
    expect(screen.getByRole("alert")).toHaveTextContent("No such state");
  });

  it("closes with Cancel, and a backdrop press but not a press in the form", () => {
    const { onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.mouseDown(screen.getByRole("dialog"));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.mouseDown(globalThis.document.querySelector(".modal-backdrop")!);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("disables Add when there is no composite to resume into", () => {
    render(
      <AddStateHistoryDialog
        initialDeep={false}
        document={parseState("@startuml\n[*] --> A\n@enduml")}
        onAdd={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Add history" })).toBeDisabled();
  });
});

describe("AddStateTransitionDialog scope and validation", () => {
  const setup = (props: { initialFrom?: string; initialTo?: string } = {}, result?: string) => {
    const onAdd = vi.fn((..._args: unknown[]) => result);
    render(<AddStateTransitionDialog document={document} onAdd={onAdd} onClose={vi.fn()} {...props} />);
    return onAdd;
  };

  it("blocks a transition from [*] to [*] and says why", () => {
    setup({ initialFrom: "[*]", initialTo: "[*]" });
    expect(screen.getByRole("alert")).toHaveTextContent("can't be on both sides");
    expect(screen.getByRole("button", { name: "Add transition" })).toBeDisabled();
  });

  it("submits label, direction and line style, omitting empty ones", () => {
    const onAdd = setup();
    fireEvent.click(screen.getByRole("button", { name: "Add transition" }));
    expect(onAdd.mock.calls[0]![0]).toEqual({ from: expect.any(String), to: expect.any(String) });
    pick("Label", "go");
    pick("Direction", "down");
    pick("Line style", "dashed");
    fireEvent.click(screen.getByRole("button", { name: "Add transition" }));
    expect(onAdd.mock.calls[1]![0]).toMatchObject({ label: "go", direction: "down", lineStyle: "dashed" });
  });

  it("moves ends that are out of scope to the first state of the new scope", () => {
    setup({ initialFrom: "Idle", initialTo: "Working" });
    pick("Place in", "Review");
    expect(screen.getByLabelText("From")).toHaveValue("Checking");
    expect(screen.getByLabelText("To")).toHaveValue("Checking");
  });

  it("keeps [*] when the scope changes and shows a refusal", () => {
    const onAdd = setup({ initialFrom: "[*]", initialTo: "Idle" }, "Refused");
    pick("Place in", "top");
    expect(screen.getByLabelText("From")).toHaveValue("[*]");
    fireEvent.click(screen.getByRole("button", { name: "Add transition" }));
    expect(onAdd).toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Refused");
  });
});

describe("AddStateNoteDialog scope and validation", () => {
  it("keeps the target when it is in the new scope and resets it otherwise", () => {
    const onAdd = vi.fn((..._args: unknown[]) => undefined);
    render(<AddStateNoteDialog document={document} onAdd={onAdd} onClose={vi.fn()} />);
    pick("Attach to", "Idle");
    pick("Place in", "top");
    expect(screen.getByLabelText("Attach to")).toHaveValue("Idle");
    pick("Place in", "Review");
    expect(screen.getByLabelText("Attach to")).toHaveValue("Checking");
  });

  it("needs text before it can be added, and reports a refusal", () => {
    const onAdd = vi.fn(() => "Nope");
    render(<AddStateNoteDialog document={document} onAdd={onAdd} onClose={vi.fn()} />);
    const add = screen.getByRole("button", { name: "Add note" });
    expect(add).toBeDisabled();
    pick("Text", "  ");
    expect(add).toBeDisabled();
    pick("Text", "remember");
    pick("Placement", "left");
    fireEvent.click(add);
    expect(onAdd).toHaveBeenCalledWith({ targetId: expect.any(String), placement: "left", text: "remember" });
    expect(screen.getByRole("alert")).toHaveTextContent("Nope");
  });
});

describe("AddStateNodeDialog other kinds", () => {
  it("starts an entry point inside the first composite and disables Add without one", () => {
    const onAdd = vi.fn((..._args: unknown[]) => undefined);
    const { unmount } = render(
      <AddStateNodeDialog initialKind="entryPoint" document={document} onAdd={onAdd} onClose={vi.fn()} />,
    );
    expect(screen.getByLabelText("Place in")).toHaveValue("Review");
    unmount();
    render(
      <AddStateNodeDialog
        initialKind="entryPoint"
        document={parseState("@startuml\n[*] --> A\n@enduml")}
        onAdd={onAdd}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Add entry point" })).toBeDisabled();
  });

  it("picks a composite when switching a plain state to a port, and shows refusals", () => {
    const onAdd = vi.fn(() => "Taken");
    render(<AddStateNodeDialog initialKind="state" document={document} onAdd={onAdd} onClose={vi.fn()} />);
    pick("Type", "exitPoint");
    expect(screen.getByLabelText("Place in")).toHaveValue("Review");
    pick("Name", "out");
    fireEvent.click(screen.getByRole("button", { name: "Add exit point" }));
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ name: "out", kind: "exitPoint", parentId: "Review" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Taken");
  });

  it("keeps a hand-typed name when the label changes, and sends the description", () => {
    const onAdd = vi.fn((..._args: unknown[]) => undefined);
    render(<AddStateNodeDialog initialKind="composite" document={document} onAdd={onAdd} onClose={vi.fn()} />);
    pick("Name", "Mine");
    pick("Label", "Something");
    pick("Description", "line one");
    expect(screen.getByLabelText("Name")).toHaveValue("Mine");
    fireEvent.click(screen.getByRole("button", { name: "Add composite state" }));
    expect(onAdd).toHaveBeenCalledWith({
      name: "Mine",
      kind: "composite",
      label: "Something",
      description: "line one",
    });
  });

  it("closes with Cancel", () => {
    const onClose = vi.fn();
    render(<AddStateNodeDialog initialKind="state" document={document} onAdd={vi.fn()} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
