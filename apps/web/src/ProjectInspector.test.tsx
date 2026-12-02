// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProjectInspector } from "./ProjectInspector";
import { parseProjectSettings } from "./project-settings";

afterEach(cleanup);

const source = "@startgantt\nProject starts 2026-09-01\n[Build] lasts 2 days\n@endgantt";

describe("ProjectInspector drafts", () => {
  it("preserves edits when the parent reparses unchanged source", () => {
    const onApply = vi.fn();
    const onClose = vi.fn();
    const { rerender } = render(
      <ProjectInspector settings={parseProjectSettings(source)} onApply={onApply} onClose={onClose} />,
    );
    fireEvent.change(screen.getByLabelText("Diagram title"), { target: { value: "Release roadmap — 2026" } });
    rerender(<ProjectInspector settings={parseProjectSettings(source)} onApply={onApply} onClose={onClose} />);
    fireEvent.blur(screen.getByLabelText("Diagram title"));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ title: "Release roadmap — 2026" }));
  });

  it("refreshes the draft when source settings change", () => {
    const onApply = vi.fn();
    const onClose = vi.fn();
    const { rerender } = render(
      <ProjectInspector settings={parseProjectSettings(source)} onApply={onApply} onClose={onClose} />,
    );
    fireEvent.change(screen.getByLabelText("Diagram title"), { target: { value: "Draft title" } });
    rerender(
      <ProjectInspector
        settings={parseProjectSettings(source.replace("@startgantt", "@startgantt\ntitle Updated source title"))}
        onApply={onApply}
        onClose={onClose}
      />,
    );
    expect((screen.getByLabelText("Diagram title") as HTMLInputElement).value).toBe("Updated source title");
  });

  it("applies each edit once, without Apply or Cancel buttons", () => {
    const onApply = vi.fn();
    const onClose = vi.fn();
    render(<ProjectInspector settings={parseProjectSettings(source)} onApply={onApply} onClose={onClose} />);
    expect(screen.queryByRole("button", { name: /apply/i })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    const title = screen.getByLabelText("Diagram title");
    for (const text of ["R", "Re", "Rel"]) fireEvent.change(title, { target: { value: text } });
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.blur(title);
    expect(onApply).toHaveBeenCalledTimes(1);
    fireEvent.blur(title);
    expect(onApply).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("checkbox", { name: "Saturday" }));
    expect(onApply).toHaveBeenCalledTimes(2);
    expect(onApply.mock.calls[1]![0].closedWeekdays).toContain(6);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("holds back an invalid draft and says why", () => {
    const onApply = vi.fn();
    render(<ProjectInspector settings={parseProjectSettings(source)} onApply={onApply} onClose={vi.fn()} />);
    const spacing = screen.getByLabelText("Time-axis spacing");
    fireEvent.change(spacing, { target: { value: "0" } });
    fireEvent.blur(spacing);
    expect(onApply).not.toHaveBeenCalled();
    expect(screen.getByText(/positive whole number/)).toBeTruthy();
  });
});
