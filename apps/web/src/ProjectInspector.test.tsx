// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProjectInspector } from "./ProjectInspector";
import { parseProjectSettings } from "./project-settings";

afterEach(cleanup);

const source = "@startgantt\nProject starts 2026-09-01\n[Build] lasts 2 days\n@endgantt";

describe("ProjectInspector drafts", () => {
  it("keeps only calendar and schedule settings", () => {
    render(<ProjectInspector settings={parseProjectSettings(source)} onApply={vi.fn()} onClose={vi.fn()} />);
    expect(screen.queryByLabelText("Diagram title")).toBeNull();
    expect(screen.queryByText("Advanced display options")).toBeNull();
    expect(screen.queryByText("Diagram text")).toBeNull();
    expect(screen.getByText("Working days")).toBeTruthy();
  });

  it("preserves edits when the parent reparses unchanged source", () => {
    const onApply = vi.fn();
    const onClose = vi.fn();
    const { rerender } = render(
      <ProjectInspector settings={parseProjectSettings(source)} onApply={onApply} onClose={onClose} />,
    );
    fireEvent.change(screen.getByLabelText("Time-axis spacing"), { target: { value: "3" } });
    rerender(<ProjectInspector settings={parseProjectSettings(source)} onApply={onApply} onClose={onClose} />);
    fireEvent.blur(screen.getByLabelText("Time-axis spacing"));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ scaleZoom: "3" }));
  });

  it("refreshes the draft when source settings change", () => {
    const onApply = vi.fn();
    const onClose = vi.fn();
    const { rerender } = render(
      <ProjectInspector settings={parseProjectSettings(source)} onApply={onApply} onClose={onClose} />,
    );
    fireEvent.change(screen.getByLabelText("Time-axis spacing"), { target: { value: "3" } });
    rerender(
      <ProjectInspector
        settings={parseProjectSettings(source.replace("@startgantt", "@startgantt\nprintscale weekly zoom 4"))}
        onApply={onApply}
        onClose={onClose}
      />,
    );
    expect((screen.getByLabelText("Time-axis spacing") as HTMLInputElement).value).toBe("4");
  });

  it("applies each edit once, without Apply or Cancel buttons", () => {
    const onApply = vi.fn();
    const onClose = vi.fn();
    render(<ProjectInspector settings={parseProjectSettings(source)} onApply={onApply} onClose={onClose} />);
    expect(screen.queryByRole("button", { name: /apply/i })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    const spacing = screen.getByLabelText("Time-axis spacing");
    for (const text of ["2", "20", "200"]) fireEvent.change(spacing, { target: { value: text } });
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.blur(spacing);
    expect(onApply).toHaveBeenCalledTimes(1);
    fireEvent.blur(spacing);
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
