// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GanttDisplayOptions } from "./GanttDisplayOptions";
import { parseProjectSettings } from "./project-settings";

afterEach(cleanup);

const source = "@startgantt\nProject starts 2026-09-01\n[Build] lasts 2 days\n@endgantt";

describe("GanttDisplayOptions", () => {
  it("shows the display options and diagram text with meaningful headings", () => {
    render(<GanttDisplayOptions settings={parseProjectSettings(source)} onApply={vi.fn()} />);
    expect(screen.getByRole("group", { name: "Advanced display options" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Diagram text" })).toBeTruthy();
    for (const label of ["Diagram title", "Header", "Footer", "Caption"])
      expect(screen.getByLabelText(label)).toBeTruthy();
    expect(screen.queryByLabelText("Time-axis spacing")).toBeNull();
  });

  it("applies free text once, when the field is left", () => {
    const onApply = vi.fn();
    render(<GanttDisplayOptions settings={parseProjectSettings(source)} onApply={onApply} />);
    const title = screen.getByLabelText("Diagram title");
    for (const text of ["R", "Re", "Rel"]) fireEvent.change(title, { target: { value: text } });
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.blur(title);
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ title: "Rel" }));
    fireEvent.blur(title);
    expect(onApply).toHaveBeenCalledTimes(1);
  });

  it("applies choices at once and reveals the today color", () => {
    const onApply = vi.fn();
    render(<GanttDisplayOptions settings={parseProjectSettings(source)} onApply={onApply} />);
    expect(screen.queryByLabelText("Today color")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Hide resource names" }));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply.mock.calls[0]![0].hideResourceNames).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "Show color legend" }));
    expect(onApply.mock.calls[1]![0].showLegend).toBe(true);
  });

  it("keeps the draft when unchanged source is reparsed and follows real source changes", () => {
    const onApply = vi.fn();
    const { rerender } = render(<GanttDisplayOptions settings={parseProjectSettings(source)} onApply={onApply} />);
    fireEvent.change(screen.getByLabelText("Diagram title"), { target: { value: "Draft title" } });
    rerender(<GanttDisplayOptions settings={parseProjectSettings(source)} onApply={onApply} />);
    expect((screen.getByLabelText("Diagram title") as HTMLInputElement).value).toBe("Draft title");
    rerender(
      <GanttDisplayOptions
        settings={parseProjectSettings(source.replace("@startgantt", "@startgantt\ntitle Updated source title"))}
        onApply={onApply}
      />,
    );
    expect((screen.getByLabelText("Diagram title") as HTMLInputElement).value).toBe("Updated source title");
  });

  it("holds back an invalid today color and says why", () => {
    const onApply = vi.fn();
    render(<GanttDisplayOptions settings={parseProjectSettings(source)} onApply={onApply} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Highlight today" }));
    expect(onApply).toHaveBeenCalledTimes(1);
    const color = screen.getByLabelText("Today color");
    fireEvent.change(color, { target: { value: "" } });
    fireEvent.blur(color);
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Today color must be/)).toBeTruthy();
  });
});
