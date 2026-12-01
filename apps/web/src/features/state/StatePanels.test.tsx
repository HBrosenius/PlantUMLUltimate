// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseState } from "@plantuml-studio/diagram-state";
import { AddStateNodeDialog, AddStateNoteDialog, AddStateTransitionDialog } from "./StateDialogs";
import { StateNodeInspector, StateSettingsInspector, StateTransitionInspector } from "./StateInspectors";

const SOURCE = `@startuml
[*] --> Idle
Idle --> Working : start
state Review {
  [*] --> Checking
}
@enduml`;
const document = parseState(SOURCE);

afterEach(cleanup);

describe("state dialogs", () => {
  it("adds a state with a suggested name from the label, in the chosen composite", () => {
    const onAdd = vi.fn(() => undefined);
    render(<AddStateNodeDialog initialKind="state" document={document} onAdd={onAdd} onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText("Label"), { target: { value: "Waiting for review" } });
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("WaitingForReview");
    fireEvent.change(screen.getByLabelText("Place in"), { target: { value: "Review" } });
    fireEvent.click(screen.getByRole("button", { name: "Add state" }));
    expect(onAdd).toHaveBeenCalledWith({
      name: "WaitingForReview",
      kind: "state",
      label: "Waiting for review",
      parentId: "Review",
    });
  });

  it("offers every kind and drops the text fields for a choice", () => {
    render(<AddStateNodeDialog initialKind="choice" document={document} onAdd={() => undefined} onClose={() => {}} />);
    expect(screen.getByRole("heading", { name: "Add choice" })).toBeTruthy();
    expect(screen.queryByLabelText("Label")).toBeNull();
    expect(screen.queryByLabelText("Description")).toBeNull();
    expect([...(screen.getByLabelText("Type") as HTMLSelectElement).options].map((item) => item.text)).toEqual([
      "State",
      "Composite state",
      "Choice",
      "Fork",
      "Join",
      "Entry point",
      "Exit point",
    ]);
  });

  it("places an entry point in a composite and sends the region with it", () => {
    const regions = parseState("@startuml\nstate Review {\n  state A\n  --\n  state B\n}\n@enduml");
    const onAdd = vi.fn(() => undefined);
    render(<AddStateNodeDialog initialKind="entryPoint" document={regions} onAdd={onAdd} onClose={() => {}} />);
    const place = screen.getByLabelText("Place in") as HTMLSelectElement;
    expect([...place.options].map((item) => item.text)).toEqual(["Review, region 1", "Review, region 2"]);
    fireEvent.change(place, { target: { value: "Review#1" } });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "In1" } });
    fireEvent.click(screen.getByRole("button", { name: "Add entry point" }));
    expect(onAdd).toHaveBeenCalledWith({ name: "In1", kind: "entryPoint", parentId: "Review", regionIndex: 1 });
  });

  it("shows the reason a state was refused and stays open", () => {
    render(
      <AddStateNodeDialog
        initialKind="state"
        document={document}
        onAdd={() => "A state named Idle already exists."}
        onClose={() => {}}
      />,
    );
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Idle" } });
    fireEvent.click(screen.getByRole("button", { name: "Add state" }));
    expect(screen.getByRole("alert").textContent).toContain("already exists");
  });

  it("preselects [*] as the initial or final end and refuses it on both sides", () => {
    const onAdd = vi.fn(() => undefined);
    render(<AddStateTransitionDialog initialFrom="[*]" document={document} onAdd={onAdd} onClose={() => {}} />);
    expect((screen.getByLabelText("From") as HTMLSelectElement).value).toBe("[*]");
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "Working" } });
    fireEvent.change(screen.getByLabelText("Label"), { target: { value: "boot" } });
    fireEvent.click(screen.getByRole("button", { name: "Add transition" }));
    expect(onAdd).toHaveBeenCalledWith({ from: "[*]", to: "Working", label: "boot" });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "[*]" } });
    expect((screen.getByRole("button", { name: "Add transition" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("limits the ends to one composite's states with Place in", () => {
    render(<AddStateTransitionDialog document={document} onAdd={() => undefined} onClose={() => {}} />);
    const names = () => [...(screen.getByLabelText("From") as HTMLSelectElement).options].map((item) => item.value);
    expect(names()).toEqual(["[*]", "Idle", "Working", "Review", "Checking"]);
    fireEvent.change(screen.getByLabelText("Place in"), { target: { value: "Review" } });
    expect(names()).toEqual(["[*]", "Checking"]);
    fireEvent.change(screen.getByLabelText("Place in"), { target: { value: "top" } });
    expect(names()).toEqual(["[*]", "Idle", "Working", "Review"]);
  });

  it("adds a note to the chosen state", () => {
    const onAdd = vi.fn(() => undefined);
    render(<AddStateNoteDialog document={document} onAdd={onAdd} onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText("Attach to"), { target: { value: "Working" } });
    fireEvent.change(screen.getByLabelText("Placement"), { target: { value: "left" } });
    fireEvent.change(screen.getByLabelText("Text"), { target: { value: "slow" } });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    expect(onAdd).toHaveBeenCalledWith({ targetId: "Working", placement: "left", text: "slow" });
  });
});

describe("state inspectors", () => {
  it("edits a state's fields and gives the refusal back next to the field", () => {
    const onRename = vi.fn(() => "Names use letters, digits and underscores.");
    const onLabel = vi.fn(() => undefined);
    render(
      <StateNodeInspector
        state={document.states.find((item) => item.id === "Idle")!}
        document={document}
        onRename={onRename}
        onLabel={onLabel}
        onKind={() => undefined}
        onDescription={() => undefined}
        onMove={() => undefined}
        onMakeComposite={() => undefined}
        onAddRegion={() => undefined}
        onRemoveRegion={() => undefined}
        onDelete={() => {}}
        onClose={() => {}}
      />,
    );
    const name = screen.getByLabelText("Name");
    fireEvent.change(name, { target: { value: "bad name" } });
    fireEvent.blur(name);
    expect(onRename).toHaveBeenCalledWith("bad name");
    expect(screen.getByRole("alert").textContent).toContain("letters, digits");
    const label = screen.getByLabelText("Label");
    fireEvent.change(label, { target: { value: "Ready" } });
    fireEvent.blur(label);
    expect(onLabel).toHaveBeenCalledWith("Ready");
    // The composite Review can't hold itself, and Idle can be placed in it.
    const placed = screen.getByLabelText("Placed in") as HTMLSelectElement;
    expect([...placed.options].map((item) => item.value)).toEqual(["", "Review"]);
  });

  it("offers each region of a composite as a place and edits regions of a composite", () => {
    const regions = parseState("@startuml\nstate Review {\n  state A\n  --\n  state B\n}\nstate Idle\n@enduml");
    const onMove = vi.fn(() => undefined);
    const onAddRegion = vi.fn(() => undefined);
    const onRemoveRegion = vi.fn(() => "Region 2 of Review still has content.");
    const view = render(
      <StateNodeInspector
        state={regions.states.find((item) => item.id === "Idle")!}
        document={regions}
        onRename={() => undefined}
        onLabel={() => undefined}
        onKind={() => undefined}
        onDescription={() => undefined}
        onMove={onMove}
        onMakeComposite={() => undefined}
        onAddRegion={onAddRegion}
        onRemoveRegion={onRemoveRegion}
        onDelete={() => {}}
        onClose={() => {}}
      />,
    );
    const placed = screen.getByLabelText("Placed in") as HTMLSelectElement;
    expect([...placed.options].map((item) => item.textContent)).toEqual([
      "Top level",
      "Review, region 1",
      "Review, region 2",
    ]);
    fireEvent.change(placed, { target: { value: "Review#1" } });
    expect(onMove).toHaveBeenCalledWith("Review", 1);
    view.unmount();

    render(
      <StateNodeInspector
        state={regions.states.find((item) => item.id === "Review")!}
        document={regions}
        onRename={() => undefined}
        onLabel={() => undefined}
        onKind={() => undefined}
        onDescription={() => undefined}
        onMove={() => undefined}
        onMakeComposite={() => undefined}
        onAddRegion={onAddRegion}
        onRemoveRegion={onRemoveRegion}
        onDelete={() => {}}
        onClose={() => {}}
      />,
    );
    fireEvent.change(screen.getByLabelText("Region separator"), { target: { value: "||" } });
    fireEvent.click(screen.getByRole("button", { name: "Add region" }));
    expect(onAddRegion).toHaveBeenCalledWith("||");
    fireEvent.change(screen.getByLabelText("Region to remove"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Remove region" }));
    expect(onRemoveRegion).toHaveBeenCalledWith(1, false);
    expect(screen.getByRole("alert").textContent).toContain("still has content");
  });

  it("shows a [*] marker as read-only", () => {
    render(
      <StateNodeInspector
        state={document.states.find((item) => item.synthetic)!}
        document={document}
        onRename={() => undefined}
        onLabel={() => undefined}
        onKind={() => undefined}
        onDescription={() => undefined}
        onMove={() => undefined}
        onMakeComposite={() => undefined}
        onAddRegion={() => undefined}
        onRemoveRegion={() => undefined}
        onDelete={() => {}}
        onClose={() => {}}
      />,
    );
    expect(screen.getByRole("note").textContent).toContain("[*]");
    expect(screen.queryByLabelText("Name")).toBeNull();
  });

  it("writes a transition's direction and line style through one callback", () => {
    const onUpdate = vi.fn(() => undefined);
    render(
      <StateTransitionInspector
        transition={document.transitions[1]!}
        document={document}
        onUpdate={onUpdate}
        onReverse={() => undefined}
        onDelete={() => {}}
        onClose={() => {}}
      />,
    );
    fireEvent.change(screen.getByLabelText("Direction"), { target: { value: "left" } });
    expect(onUpdate).toHaveBeenLastCalledWith({ direction: "left" });
    fireEvent.change(screen.getByLabelText("Line style"), { target: { value: "dashed" } });
    expect(onUpdate).toHaveBeenLastCalledWith({ lineStyle: "dashed" });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "Review" } });
    expect(onUpdate).toHaveBeenLastCalledWith({ to: "Review" });
  });

  it("writes diagram settings", () => {
    const onApply = vi.fn(() => undefined);
    render(<StateSettingsInspector document={document} onApply={onApply} onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText("Direction"), { target: { value: "left-to-right" } });
    expect(onApply).toHaveBeenLastCalledWith({ direction: "left-to-right" });
    fireEvent.change(screen.getByLabelText("Empty descriptions"), { target: { value: "hide" } });
    expect(onApply).toHaveBeenLastCalledWith({ hideEmptyDescription: true });
    const title = screen.getByLabelText("Title");
    fireEvent.change(title, { target: { value: "Order" } });
    fireEvent.blur(title);
    expect(onApply).toHaveBeenLastCalledWith({ title: "Order" });
  });
});
