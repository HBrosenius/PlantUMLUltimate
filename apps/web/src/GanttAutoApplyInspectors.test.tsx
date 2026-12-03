// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseGantt } from "@plantuml-studio/diagram-gantt";
import { DividerInspector } from "./DividerInspector";
import { LegendInspector } from "./LegendInspector";
import { MilestoneInspector, type MilestoneInspectorValue } from "./MilestoneInspector";
import { VerticalSeparatorInspector } from "./VerticalSeparatorInspector";
import { editMilestoneSource } from "./milestone-edit";

afterEach(cleanup);

const source = [
  "@startgantt",
  "Project starts 2026-09-01",
  "[Build] lasts 2 days",
  "-- Phase two --",
  "[Launch] happens 2026-09-10",
  "Separator just at [Build]'s end",
  "@endgantt",
].join("\n");
const document = parseGantt(source).document;

const noButtons = () => {
  expect(screen.queryByRole("button", { name: /^apply/i })).toBeNull();
  expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
};

describe("DividerInspector", () => {
  it("applies the name once when the field is left, not per keystroke", () => {
    const onApply = vi.fn();
    render(<DividerInspector divider={document.dividers[0]!} onApply={onApply} onDelete={vi.fn()} onClose={vi.fn()} />);
    noButtons();
    const name = screen.getByLabelText("Name");
    for (const text of ["P", "Ph", "Phase 2"]) fireEvent.change(name, { target: { value: text } });
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.blur(name);
    fireEvent.blur(name);
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenCalledWith("Phase 2");
  });

  it("applies on Enter and keeps the draft when the source echoes it back", () => {
    const onApply = vi.fn();
    const props = { onApply, onDelete: vi.fn(), onClose: vi.fn() };
    const { rerender } = render(<DividerInspector divider={document.dividers[0]!} {...props} />);
    const name = screen.getByLabelText("Name");
    fireEvent.change(name, { target: { value: "Phase 2" } });
    fireEvent.keyDown(name, { key: "Enter" });
    expect(onApply).toHaveBeenCalledTimes(1);
    rerender(<DividerInspector divider={{ ...document.dividers[0]!, label: "Phase 2" }} {...props} />);
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Phase 2");
    fireEvent.blur(screen.getByLabelText("Name"));
    expect(onApply).toHaveBeenCalledTimes(1);
  });

  it("holds back an empty name and says why", () => {
    const onApply = vi.fn();
    render(<DividerInspector divider={document.dividers[0]!} onApply={onApply} onDelete={vi.fn()} onClose={vi.fn()} />);
    const name = screen.getByLabelText("Name");
    fireEvent.change(name, { target: { value: "  " } });
    fireEvent.blur(name);
    expect(onApply).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe("Enter a divider name.");
  });
});

describe("VerticalSeparatorInspector", () => {
  const props = () => ({ onApply: vi.fn(), onDelete: vi.fn(), onClose: vi.fn() });

  it("applies choices at once and the offset when the field is left", () => {
    const handlers = props();
    render(
      <VerticalSeparatorInspector separator={document.verticalSeparators[0]!} tasks={document.tasks} {...handlers} />,
    );
    noButtons();
    fireEvent.change(screen.getByLabelText("Task boundary"), { target: { value: "start" } });
    expect(handlers.onApply).toHaveBeenCalledTimes(1);
    expect(handlers.onApply).toHaveBeenLastCalledWith(expect.objectContaining({ anchor: "start", offset: 0 }));
    const offset = screen.getByLabelText("Offset (days)");
    fireEvent.change(offset, { target: { value: "2" } });
    fireEvent.change(offset, { target: { value: "3" } });
    expect(handlers.onApply).toHaveBeenCalledTimes(1);
    fireEvent.blur(offset);
    expect(handlers.onApply).toHaveBeenCalledTimes(2);
    expect(handlers.onApply).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 3 }));
    fireEvent.change(screen.getByLabelText("Direction"), { target: { value: "before" } });
    expect(handlers.onApply).toHaveBeenCalledTimes(3);
  });

  it("does not apply an invalid offset and shows the reason", () => {
    const handlers = props();
    render(
      <VerticalSeparatorInspector separator={document.verticalSeparators[0]!} tasks={document.tasks} {...handlers} />,
    );
    const offset = screen.getByLabelText("Offset (days)");
    fireEvent.change(offset, { target: { value: "-2" } });
    fireEvent.blur(offset);
    expect(handlers.onApply).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toMatch(/whole number of days/);
  });
});

describe("LegendInspector", () => {
  it("applies a label when the field is left and stays open", () => {
    const onApply = vi.fn();
    const onClose = vi.fn();
    render(<LegendInspector entries={[{ color: "red", label: "red" }]} onApply={onApply} onClose={onClose} />);
    noButtons();
    const label = screen.getByLabelText("Legend label for red");
    fireEvent.change(label, { target: { value: "Risky" } });
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.blur(label);
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenCalledWith([{ color: "red", label: "Risky" }]);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("MilestoneInspector", () => {
  const milestone = document.tasks.find((task) => task.milestone)!;
  const handlers = () => ({ onApply: vi.fn(), onDelete: vi.fn(), onClose: vi.fn() });

  it("applies choices and dates at once and names when the field is left", () => {
    const h = handlers();
    render(<MilestoneInspector milestone={milestone} tasks={document.tasks} relativeAnchor="end" {...h} />);
    noButtons();
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-09-12" } });
    expect(h.onApply).toHaveBeenCalledTimes(1);
    expect(h.onApply.mock.calls[0]![0]).toMatchObject({ date: "2026-09-12" });
    expect(h.onApply.mock.calls[0]![1]).toMatchObject({ date: "2026-09-10" });
    const name = screen.getByLabelText("Name");
    for (const text of ["L", "Lau", "Go live"]) fireEvent.change(name, { target: { value: text } });
    expect(h.onApply).toHaveBeenCalledTimes(1);
    fireEvent.blur(name);
    expect(h.onApply).toHaveBeenCalledTimes(2);
    expect(h.onClose).not.toHaveBeenCalled();
  });

  it("holds back a milestone without a date and shows the reason", () => {
    const h = handlers();
    render(<MilestoneInspector milestone={milestone} tasks={document.tasks} relativeAnchor="end" {...h} />);
    fireEvent.change(screen.getByLabelText("Date type"), { target: { value: "relative" } });
    expect(h.onApply).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe("Choose a task or milestone.");
    fireEvent.change(screen.getByLabelText(/^Relative to/), { target: { value: "Build" } });
    expect(h.onApply).toHaveBeenCalledTimes(1);
  });
});

describe("editMilestoneSource", () => {
  const milestoneId = parseGantt(source).document.tasks.find((task) => task.milestone)!.id;
  const previous: MilestoneInspectorValue = {
    label: "Launch",
    mode: "fixed",
    date: "2026-09-10",
    referenceLabel: "",
    referenceAnchor: "end",
    color: "",
    note: "",
    notePosition: "bottom",
  };

  it("changes only the edited date: no color, note or other lines appear", () => {
    const edit = editMilestoneSource(source, milestoneId, { ...previous, date: "2026-09-12" }, previous);
    if ("problem" in edit) throw new Error(edit.problem);
    expect(edit.source).toBe(source.replace("happens 2026-09-10", "happens 2026-09-12"));
  });

  it("leaves a note and a colour it was not asked to touch alone", () => {
    const rich = source.replace(
      "[Launch] happens 2026-09-10",
      "[Launch] happens 2026-09-10\n[Launch] is colored in Orange\nnote top\nShip it\nend note",
    );
    const id = parseGantt(rich).document.tasks.find((task) => task.milestone)!.id;
    const before = { ...previous, color: "Orange", note: "Ship it" };
    const edit = editMilestoneSource(rich, id, { ...before, date: "2026-09-12" }, before);
    if ("problem" in edit) throw new Error(edit.problem);
    expect(edit.source).toBe(rich.replace("happens 2026-09-10", "happens 2026-09-12"));
  });

  it("renames the milestone and reports its new id", () => {
    const edit = editMilestoneSource(source, milestoneId, { ...previous, label: "Go live" }, previous);
    if ("problem" in edit) throw new Error(edit.problem);
    expect(edit.source).toContain("[Go live] happens 2026-09-10");
    expect(edit.taskId).toBe("go live");
  });

  it("refuses an edit with no date", () => {
    expect(editMilestoneSource(source, milestoneId, { ...previous, date: "" }, previous)).toEqual({
      problem: "Milestone date is required",
    });
  });
});
