// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseSequence } from "@plantuml-studio/diagram-sequence";
import { SequenceMessageInspector } from "./SequenceMessageInspector";
import { SequenceParticipantInspector } from "./SequenceParticipantInspector";
import { SequenceSettingsInspector } from "./SequenceSettingsInspector";
import { SequenceStructureInspector } from "./SequenceStructureInspector";
import { parseSequenceSettings } from "./sequence-settings";

afterEach(cleanup);

const source = [
  "@startuml",
  "participant API",
  "participant DB",
  "API -> DB: Query",
  "note over API: Working",
  "alt ok",
  "DB --> API: Rows",
  "else failed",
  "DB --> API: Error",
  "end",
  "@enduml",
].join("\n");
const document = parseSequence(source);

const noBatchButtons = () => {
  expect(screen.queryByRole("button", { name: /^apply/i })).toBeNull();
  expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Reset" })).toBeNull();
};

describe("SequenceParticipantInspector", () => {
  const handlers = () => ({ onApply: vi.fn(), onDelete: vi.fn(), onClose: vi.fn() });

  it("applies the name once when the field is left and the shape at once", () => {
    const h = handlers();
    render(<SequenceParticipantInspector participant={document.participants[0]!} {...h} />);
    noBatchButtons();
    const name = screen.getByLabelText("Name");
    for (const text of ["S", "Se", "Service"]) fireEvent.change(name, { target: { value: text } });
    expect(h.onApply).not.toHaveBeenCalled();
    fireEvent.blur(name);
    fireEvent.blur(name);
    expect(h.onApply).toHaveBeenCalledTimes(1);
    expect(h.onApply.mock.calls[0]![0]).toMatchObject({ label: "Service" });
    expect(h.onApply.mock.calls[0]![1]).toMatchObject({ label: "API" });
    expect(h.onClose).not.toHaveBeenCalled();
  });

  it("offers Move left and Move right as the keyboard alternative to dragging, disabled at the ends", () => {
    const h = { ...handlers(), onMove: vi.fn() };
    const { rerender } = render(
      <SequenceParticipantInspector
        participant={document.participants[0]!}
        canMove={{ left: false, right: true }}
        {...h}
      />,
    );
    expect((screen.getByRole("button", { name: "Move left" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Move right" }));
    expect(h.onMove).toHaveBeenCalledWith(1);
    rerender(
      <SequenceParticipantInspector
        participant={document.participants[1]!}
        canMove={{ left: true, right: false }}
        {...h}
      />,
    );
    expect((screen.getByRole("button", { name: "Move right" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Move left" }));
    expect(h.onMove).toHaveBeenLastCalledWith(-1);
  });

  it("holds back an empty name and says why", () => {
    const h = handlers();
    render(<SequenceParticipantInspector participant={document.participants[0]!} {...h} />);
    const name = screen.getByLabelText("Name");
    fireEvent.change(name, { target: { value: " " } });
    fireEvent.blur(name);
    expect(h.onApply).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe("Enter a participant name.");
  });

  it("keeps the draft when the source echoes the applied edit back", () => {
    const h = handlers();
    const { rerender } = render(<SequenceParticipantInspector participant={document.participants[0]!} {...h} />);
    const alias = screen.getByLabelText("Alias");
    fireEvent.change(alias, { target: { value: "Svc" } });
    fireEvent.blur(alias);
    expect(h.onApply).toHaveBeenCalledTimes(1);
    rerender(<SequenceParticipantInspector participant={{ ...document.participants[0]!, alias: "Svc" }} {...h} />);
    expect((screen.getByLabelText("Alias") as HTMLInputElement).value).toBe("Svc");
    expect(h.onApply).toHaveBeenCalledTimes(1);
  });
});

describe("SequenceMessageInspector", () => {
  const handlers = () => ({ onApply: vi.fn(), onDelete: vi.fn(), onClose: vi.fn() });
  const message = document.messages[0]!;

  it("applies the text when the field is left, not per keystroke", () => {
    const h = handlers();
    render(<SequenceMessageInspector message={message} participants={["API", "DB"]} {...h} />);
    noBatchButtons();
    const text = screen.getByLabelText("Message text");
    for (const value of ["R", "Re", "Read"]) fireEvent.change(text, { target: { value } });
    expect(h.onApply).not.toHaveBeenCalled();
    fireEvent.blur(text);
    expect(h.onApply).toHaveBeenCalledTimes(1);
    expect(h.onApply.mock.calls[0]![0]).toMatchObject({ label: "Read" });
  });

  it("applies a picked arrow at once", () => {
    const h = handlers();
    render(<SequenceMessageInspector message={message} participants={["API", "DB"]} {...h} />);
    fireEvent.click(screen.getByRole("combobox", { name: "Arrow type" }));
    fireEvent.click(screen.getByRole("option", { name: /Dotted response/ }));
    expect(h.onApply).toHaveBeenCalledTimes(1);
    expect(h.onApply.mock.calls[0]![0]).toMatchObject({ arrow: "-->" });
  });

  it("does not apply a missing sender and shows the reason", () => {
    const h = handlers();
    render(<SequenceMessageInspector message={message} participants={["API", "DB"]} {...h} />);
    const from = screen.getByLabelText("From");
    fireEvent.change(from, { target: { value: "" } });
    fireEvent.blur(from);
    expect(h.onApply).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe("Choose or enter a sender.");
  });
});

describe("SequenceSettingsInspector", () => {
  const settings = parseSequenceSettings(source);

  it("applies a checkbox at once and a title when the field is left, and stays open", () => {
    const onApply = vi.fn();
    const onClose = vi.fn();
    render(<SequenceSettingsInspector settings={settings} onApply={onApply} onClose={onClose} />);
    noBatchButtons();
    fireEvent.click(screen.getByLabelText("Hide participant footers (footboxes)"));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply.mock.calls[0]![0]).toMatchObject({ hideFootbox: true });
    const title = screen.getByLabelText("Diagram title");
    for (const value of ["C", "Ch", "Checkout"]) fireEvent.change(title, { target: { value } });
    expect(onApply).toHaveBeenCalledTimes(1);
    fireEvent.blur(title);
    expect(onApply).toHaveBeenCalledTimes(2);
    expect(onApply.mock.calls[1]![0]).toMatchObject({ title: "Checkout", hideFootbox: true });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("does not apply an invalid number and shows the reason", () => {
    const onApply = vi.fn();
    render(<SequenceSettingsInspector settings={settings} onApply={onApply} onClose={vi.fn()} />);
    const width = screen.getByLabelText("Message wrap width");
    fireEvent.change(width, { target: { value: "-3" } });
    fireEvent.blur(width);
    expect(onApply).not.toHaveBeenCalled();
    expect(screen.getByText("Message wrap width must be a whole number.").getAttribute("role")).toBe("status");
  });
});

describe("SequenceStructureInspector", () => {
  const handlers = () => ({ onApply: vi.fn(), onDelete: vi.fn(), onClose: vi.fn() });
  const render_ = (structure: Parameters<typeof SequenceStructureInspector>[0]["structure"], h = handlers()) => {
    render(<SequenceStructureInspector structure={structure} participants={["API", "DB"]} anchors={[]} {...h} />);
    return h;
  };

  it("applies a note's choices at once and its text when the field is left", () => {
    const h = render_(document.notes[0]!);
    noBatchButtons();
    fireEvent.change(screen.getByLabelText("Shape"), { target: { value: "hnote" } });
    expect(h.onApply).toHaveBeenCalledTimes(1);
    expect(h.onApply.mock.calls[0]![0]).toMatchObject({ kind: "note", shape: "hnote", text: "Working" });
    const text = screen.getByLabelText("Text");
    for (const value of ["D", "Do", "Done"]) fireEvent.change(text, { target: { value } });
    expect(h.onApply).toHaveBeenCalledTimes(1);
    fireEvent.blur(text);
    expect(h.onApply).toHaveBeenCalledTimes(2);
    expect(h.onApply.mock.calls[1]![0]).toMatchObject({ text: "Done" });
  });

  it("applies a fragment label when the field is left and branch changes at once", () => {
    const fragment = document.fragments[0]!;
    const h = render_(fragment);
    const label = screen.getByLabelText("Label");
    fireEvent.change(label, { target: { value: "success" } });
    fireEvent.blur(label);
    expect(h.onApply).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Add branch" }));
    expect(h.onApply).toHaveBeenCalledTimes(2);
    const input = h.onApply.mock.calls[1]![0];
    expect(input.branches.map((branch: { label: string }) => branch.label)).toEqual(["failed", "alternative"]);
  });

  it("holds back a creation without a name and says why", () => {
    const creation = parseSequence("@startuml\ncreate control API\nAPI -> API\n@enduml").creations[0]!;
    const h = render_(creation);
    const name = screen.getByLabelText("Name");
    fireEvent.change(name, { target: { value: "" } });
    fireEvent.blur(name);
    expect(h.onApply).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe("Enter a participant name.");
  });
});
