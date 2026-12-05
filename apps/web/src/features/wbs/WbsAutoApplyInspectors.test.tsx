// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseWbs } from "@plantuml-studio/diagram-wbs";
import { onAiEditDialogRequest } from "../ai-edits/ai-edit-bridge";
import { WbsNodeInspector, WbsRelationshipInspector, WbsSettingsInspector } from "./WbsInspectors";

afterEach(cleanup);

describe("WbsSettingsInspector", () => {
  it("applies the title once when the field is left and has no Apply button", () => {
    const onApply = vi.fn();
    const onClose = vi.fn();
    render(<WbsSettingsInspector source={"@startwbs\n* Root\n@endwbs"} onApply={onApply} onClose={onClose} />);
    expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();
    const title = screen.getByLabelText("Diagram title");
    for (const text of ["R", "Ro", "Roadmap"]) fireEvent.change(title, { target: { value: text } });
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.blur(title);
    fireEvent.blur(title);
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenCalledWith({ title: "Roadmap" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("applies on Enter and ignores a title that is already in the source", () => {
    const onApply = vi.fn();
    render(
      <WbsSettingsInspector source={"@startwbs\ntitle Same\n* Root\n@endwbs"} onApply={onApply} onClose={vi.fn()} />,
    );
    const title = screen.getByLabelText("Diagram title");
    fireEvent.blur(title);
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.change(title, { target: { value: "Other" } });
    fireEvent.keyDown(title, { key: "Enter" });
    expect(onApply).toHaveBeenCalledWith({ title: "Other" });
  });
});

describe("WbsRelationshipInspector", () => {
  const document = parseWbs("@startwbs\n* Root\n** Plan\n*** Design\n**** A as a\n**** B as b\na -> b\n@endwbs");

  it("applies the arrow colour when the field is left, once, and has no Apply button", () => {
    const onApply = vi.fn();
    render(
      <WbsRelationshipInspector
        relationship={document.relationships[0]!}
        document={document}
        onApply={onApply}
        onDelete={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();
    const color = screen.getByLabelText("Arrow color", { selector: "input" });
    fireEvent.change(color, { target: { value: "Dark" } });
    fireEvent.change(color, { target: { value: "DarkGreen" } });
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.blur(color);
    fireEvent.blur(color);
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenCalledWith("DarkGreen");
  });
});

describe("WbsNodeInspector", () => {
  const document = parseWbs("@startwbs\n* Root\n** Plan\n*** Design\n** Build\n@endwbs");

  it("asks AI about the node with its whole subtree as the range", () => {
    const listener = vi.fn();
    const stop = onAiEditDialogRequest(listener);
    const plan = document.nodes[1]!;
    render(
      <WbsNodeInspector node={plan} onApply={vi.fn()} onDelete={vi.fn()} onAddChild={vi.fn()} onClose={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Ask AI to change this…" }));
    stop();
    expect(listener).toHaveBeenCalledWith(plan.subtreeRange);
    expect(plan.subtreeRange.to).toBe(document.nodes[2]!.sourceRange.to);
  });
});
