// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import type { UseCaseRelationship } from "@plantuml-studio/diagram-usecase";
import { afterEach, describe, expect, it, vi } from "vitest";

const requestAiEditDialog = vi.hoisted(() => vi.fn());
vi.mock("./features/ai-edits/ai-edit-bridge", () => ({ requestAiEditDialog }));

import { UseCaseRelationshipInspector } from "./UseCaseRelationshipInspector";

afterEach(() => {
  cleanup();
  requestAiEditDialog.mockClear();
});

const relationship = (overrides: Partial<UseCaseRelationship> = {}): UseCaseRelationship => ({
  id: "r1",
  from: "user",
  to: "login",
  arrow: "-->",
  kind: "association",
  sourceRange: { from: 5, to: 20 },
  ...overrides,
});
const elements = [
  { id: "user", label: "User" },
  { id: "login", label: "Login" },
];

const setup = (item = relationship()) => {
  const onChange = vi.fn();
  const onDelete = vi.fn();
  const onClose = vi.fn();
  const view = render(
    <UseCaseRelationshipInspector
      relationship={item}
      elements={elements}
      onChange={onChange}
      onDelete={onDelete}
      onClose={onClose}
    />,
  );
  return { onChange, onDelete, onClose, view };
};

describe("UseCaseRelationshipInspector", () => {
  it("shows the relationship and its endpoints", () => {
    setup(relationship({ label: "uses", direction: "left", lineStyle: "dashed", color: "Red" }));
    expect(screen.getByRole("complementary", { name: "Use Case relationship inspector" })).toBeInTheDocument();
    expect(screen.getByLabelText("From")).toHaveValue("user");
    expect(screen.getByLabelText("To")).toHaveValue("login");
    expect(screen.getByLabelText("Relationship")).toHaveValue("association");
    expect(screen.getByLabelText("Label")).toHaveValue("uses");
    expect(screen.getByLabelText("Direction")).toHaveValue("left");
    expect(screen.getByLabelText("Line style")).toHaveValue("dashed");
  });

  it("reports endpoint and kind changes with the full value", () => {
    const { onChange } = setup();
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "login" } });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ from: "login", to: "login" }));
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "user" } });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ from: "login", to: "user" }));
    fireEvent.change(screen.getByLabelText("Relationship"), { target: { value: "include" } });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "include" }));
    expect(screen.queryByLabelText("Label")).not.toBeInTheDocument();
  });

  it("commits the label on blur and only for associations", () => {
    const { onChange } = setup();
    const label = screen.getByLabelText("Label");
    fireEvent.change(label, { target: { value: "opens" } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.blur(label);
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ label: "opens" }));
  });

  it("drops the explicit arrow when presentation changes so it is regenerated", () => {
    const { onChange } = setup();
    fireEvent.change(screen.getByLabelText("Direction"), { target: { value: "up" } });
    const first = onChange.mock.calls[0]![0];
    expect(first).toMatchObject({ direction: "up" });
    expect(first).not.toHaveProperty("arrow");
    fireEvent.change(screen.getByLabelText("Direction"), { target: { value: "" } });
    expect(onChange.mock.calls[1]![0].direction).toBeUndefined();
    fireEvent.change(screen.getByLabelText("Line style"), { target: { value: "bold" } });
    expect(onChange.mock.calls[2]![0]).toMatchObject({ lineStyle: "bold" });
    expect(onChange.mock.calls[2]![0]).not.toHaveProperty("arrow");
  });

  it("commits a colour on blur without the arrow", () => {
    const { onChange } = setup();
    const color = screen.getByPlaceholderText("#Blue");
    fireEvent.change(color, { target: { value: "#Green" } });
    fireEvent.blur(color);
    const value = onChange.mock.calls.at(-1)![0];
    expect(value).toMatchObject({ color: "#Green" });
    expect(value).not.toHaveProperty("arrow");
  });

  it("edits the raw arrow syntax in the advanced section", () => {
    const { onChange } = setup();
    const arrow = screen.getByLabelText("Arrow syntax");
    expect(arrow).toHaveValue("-->");
    fireEvent.change(arrow, { target: { value: "-right->" } });
    fireEvent.blur(arrow);
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ arrow: "-right->" }));
  });

  it("resets the form when a different relationship is selected", () => {
    const { view, onChange, onDelete, onClose } = setup();
    view.rerender(
      <UseCaseRelationshipInspector
        relationship={relationship({ id: "r2", from: "login", to: "user", kind: "extend" })}
        elements={elements}
        onChange={onChange}
        onDelete={onDelete}
        onClose={onClose}
      />,
    );
    expect(screen.getByLabelText("From")).toHaveValue("login");
    expect(screen.getByLabelText("Relationship")).toHaveValue("extend");
  });

  it("asks AI, deletes and closes", () => {
    const { onDelete, onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Ask AI to change this…" }));
    expect(requestAiEditDialog).toHaveBeenCalledWith({ from: 5, to: 20 });
    fireEvent.click(screen.getByRole("button", { name: "Delete relationship" }));
    expect(onDelete).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Close relationship inspector" }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(fireEvent.submit(document.querySelector("form")!)).toBe(false);
  });
});
