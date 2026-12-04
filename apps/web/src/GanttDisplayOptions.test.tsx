// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GanttDisplayOptions, GanttSettingsLinks } from "./GanttDisplayOptions";
import { parseProjectSettings } from "./project-settings";

afterEach(cleanup);

const source = "@startgantt\nProject starts 2026-09-01\n[Build] lasts 2 days\n@endgantt";

describe("GanttDisplayOptions", () => {
  it("shows the display options and diagram text with meaningful headings", () => {
    render(<GanttDisplayOptions settings={parseProjectSettings(source)} onApply={vi.fn()} />);
    expect(screen.getByText("Advanced display options").tagName).toBe("SUMMARY");
    expect(screen.getByText("Diagram text").tagName).toBe("SUMMARY");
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

describe("GanttDisplayOptions focus requests", () => {
  const settings = parseProjectSettings(source);

  it("opens Advanced display options and focuses Show color legend", async () => {
    const { rerender } = render(<GanttDisplayOptions settings={settings} onApply={vi.fn()} />);
    const legend = screen.getByRole("checkbox", { name: "Show color legend" });
    expect(legend.closest("details")?.open).toBe(false);
    rerender(<GanttDisplayOptions settings={settings} onApply={vi.fn()} focusRequest={{ id: 1, target: "legend" }} />);
    await vi.waitFor(() => expect(document.activeElement).toBe(legend));
    expect(legend.closest("details")?.open).toBe(true);
  });

  it("opens the first section and focuses its summary for the options target", async () => {
    const { rerender } = render(<GanttDisplayOptions settings={settings} onApply={vi.fn()} />);
    rerender(<GanttDisplayOptions settings={settings} onApply={vi.fn()} focusRequest={{ id: 1, target: "options" }} />);
    const summary = screen.getByText("Advanced display options");
    await vi.waitFor(() => expect(document.activeElement).toBe(summary));
    expect(summary.closest("details")?.open).toBe(true);
  });

  it("opens Diagram text and focuses the title for the text target", async () => {
    const { rerender } = render(<GanttDisplayOptions settings={settings} onApply={vi.fn()} />);
    const title = screen.getByLabelText("Diagram title");
    expect(title.closest("details")?.open).toBe(false);
    rerender(<GanttDisplayOptions settings={settings} onApply={vi.fn()} focusRequest={{ id: 1, target: "text" }} />);
    await vi.waitFor(() => expect(document.activeElement).toBe(title));
    expect(title.closest("details")?.open).toBe(true);
  });

  it("repeats for a second request after the user moved focus away", async () => {
    const { rerender } = render(
      <GanttDisplayOptions settings={settings} onApply={vi.fn()} focusRequest={{ id: 1, target: "legend" }} />,
    );
    const legend = screen.getByRole("checkbox", { name: "Show color legend" });
    await vi.waitFor(() => expect(document.activeElement).toBe(legend));
    screen.getByLabelText("Diagram title").focus();
    rerender(<GanttDisplayOptions settings={settings} onApply={vi.fn()} focusRequest={{ id: 2, target: "legend" }} />);
    await vi.waitFor(() => expect(document.activeElement).toBe(legend));
  });
});

describe("GanttSettingsLinks", () => {
  it("opens each target from a button with a descriptive name", () => {
    const preferences = vi.fn();
    const document = vi.fn();
    render(<GanttSettingsLinks onOpenGanttPreferences={preferences} onOpenDocumentSettings={document} />);
    fireEvent.click(screen.getByRole("button", { name: /^Gantt preferences: defaults for this browser/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Document settings: .* this document/ }));
    expect(preferences).toHaveBeenCalledTimes(1);
    expect(document).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/saved in this diagram/)).toBeTruthy();
  });

  it("shows only the links that apply and nothing when none do", () => {
    const { container, rerender } = render(<GanttSettingsLinks onOpenDocumentSettings={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /Gantt preferences/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Document settings/ })).toBeTruthy();
    rerender(<GanttSettingsLinks />);
    expect(container.textContent).toBe("");
  });
});
