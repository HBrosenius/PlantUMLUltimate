// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import type { GanttDependency, GanttTask } from "@plantuml-studio/diagram-gantt";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DependencyInspector } from "./DependencyInspector";

afterEach(cleanup);

const range = { from: 0, to: 1 };
const dependency = (overrides: Record<string, unknown> = {}): GanttDependency =>
  ({
    predecessorTaskId: "a",
    successorTaskId: "b",
    predecessor: { text: "A", taskId: "a", range },
    successor: { text: "B", taskId: "b", range },
    relation: "start-after-end",
    sourceRange: range,
    ...overrides,
  }) as unknown as GanttDependency;
const tasks = [
  { id: "a", label: "Design" },
  { id: "b", label: "Build" },
] as unknown as GanttTask[];

const setup = (dep = dependency()) => {
  const onApply = vi.fn();
  const onDelete = vi.fn();
  const onClose = vi.fn();
  render(
    <DependencyInspector dependency={dep} tasks={tasks} onApply={onApply} onDelete={onDelete} onClose={onClose} />,
  );
  return { onApply, onDelete, onClose };
};

describe("DependencyInspector", () => {
  it("shows the dependency's current values", () => {
    setup(
      dependency({
        relation: "end-after-end",
        offset: { value: 3 } as GanttDependency["offset"],
        direction: "before",
        lineStyle: { value: "dashed" } as GanttDependency["lineStyle"],
        notes: [{ text: "why" }] as GanttDependency["notes"],
      }),
    );
    expect(screen.getByRole("complementary", { name: "Dependency inspector" })).toBeInTheDocument();
    expect(screen.getByLabelText("Predecessor")).toHaveValue("a");
    expect(screen.getByLabelText("Successor")).toHaveValue("b");
    expect(screen.getByLabelText("Relationship")).toHaveValue("end-after-end");
    expect(screen.getByLabelText("Direction")).toHaveValue("before");
    expect(screen.getByLabelText("Offset (days)")).toHaveValue(3);
    expect(screen.getByLabelText("Line style")).toHaveValue("dashed");
    expect(screen.getByLabelText("Note")).toHaveValue("why");
  });

  it("applies select changes immediately with the whole value", () => {
    const { onApply } = setup();
    fireEvent.change(screen.getByLabelText("Predecessor"), { target: { value: "b" } });
    expect(onApply).toHaveBeenLastCalledWith(expect.objectContaining({ predecessorId: "b", successorId: "b" }));
    fireEvent.change(screen.getByLabelText("Relationship"), { target: { value: "start-after-start" } });
    expect(onApply).toHaveBeenLastCalledWith(expect.objectContaining({ relation: "start-after-start" }));
    fireEvent.change(screen.getByLabelText("Direction"), { target: { value: "before" } });
    expect(onApply).toHaveBeenLastCalledWith(expect.objectContaining({ direction: "before" }));
    fireEvent.change(screen.getByLabelText("Line style"), { target: { value: "bold" } });
    expect(onApply).toHaveBeenLastCalledWith(expect.objectContaining({ lineStyle: "bold" }));
    fireEvent.change(screen.getByLabelText("Successor"), { target: { value: "a" } });
    expect(onApply).toHaveBeenLastCalledWith(expect.objectContaining({ successorId: "a" }));
    expect(onApply).toHaveBeenCalledTimes(5);
  });

  it("applies text and number edits only when the field loses focus, and only if changed", () => {
    const { onApply } = setup();
    const offset = screen.getByLabelText("Offset (days)");
    fireEvent.blur(offset);
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.change(offset, { target: { value: "4" } });
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.blur(offset);
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ offset: 4 }));
    fireEvent.blur(offset);
    expect(onApply).toHaveBeenCalledTimes(1);

    const note = screen.getByLabelText("Note");
    fireEvent.change(note, { target: { value: "hello" } });
    fireEvent.blur(note);
    expect(onApply).toHaveBeenLastCalledWith(expect.objectContaining({ note: "hello" }));
  });

  it("applies a typed line colour on blur", () => {
    const { onApply } = setup();
    const color = screen.getByPlaceholderText("Blue or #2563eb");
    fireEvent.change(color, { target: { value: "Red" } });
    fireEvent.blur(color);
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ color: "Red" }));
  });

  it("removes the note immediately, and disables Remove when there is none", () => {
    const { onApply } = setup(dependency({ notes: [{ text: "why" }] as GanttDependency["notes"] }));
    fireEvent.click(screen.getByRole("button", { name: "Remove note" }));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ note: "" }));
    expect(screen.getByRole("button", { name: "Remove note" })).toBeDisabled();
  });

  it("deletes and closes via its buttons and swallows form submission", () => {
    const { onDelete, onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Delete link" }));
    expect(onDelete).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Close dependency inspector" }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(fireEvent.submit(document.querySelector("form")!)).toBe(false);
  });
});
