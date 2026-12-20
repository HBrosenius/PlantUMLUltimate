// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DocumentSettingsDialog, type DocumentFormatSettings } from "./DocumentSettingsDialog";

vi.mock("./ThemeGallery", () => ({
  ThemeGallery: ({ value, onChange, label }: { value: string; onChange(value: string): void; label: string }) => (
    <button type="button" aria-label={label} data-value={value} onClick={() => onChange("cyborg")}>
      theme gallery
    </button>
  ),
}));

afterEach(cleanup);

const base = { compression: "gzip" as const, encrypted: false, maxVersions: 50, maxLogicalMiB: 8 };

function open(current: Partial<Parameters<typeof DocumentSettingsDialog>[0]["current"]> = {}) {
  const onApply = vi.fn(async (_settings: DocumentFormatSettings) => undefined);
  const onClose = vi.fn();
  render(<DocumentSettingsDialog current={{ ...base, ...current }} onApply={onApply} onClose={onClose} />);
  return { onApply, onClose };
}
const apply = () => screen.getByRole("button", { name: /Apply|Applying/ }) as HTMLButtonElement;
const submit = () => fireEvent.submit(apply().closest("form")!);

describe("DocumentSettingsDialog", () => {
  it("is a named modal dialog and cancels through Cancel", () => {
    const { onClose } = open();
    expect(screen.getByRole("dialog", { name: "Document settings" }).getAttribute("aria-modal")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("applies the changed format settings and closes", async () => {
    const { onApply, onClose } = open();
    fireEvent.change(screen.getByLabelText("Compression"), { target: { value: "none" } });
    fireEvent.change(screen.getByLabelText("Maximum versions"), { target: { value: "120" } });
    fireEvent.change(screen.getByLabelText("History budget (MiB)"), { target: { value: "16" } });
    submit();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onApply).toHaveBeenCalledWith({
      compression: "none",
      encrypted: false,
      maxVersions: 120,
      maxLogicalMiB: 16,
    });
  });

  it("requires a matching password of at least 12 characters before enabling encryption", async () => {
    const { onApply, onClose } = open();
    fireEvent.click(screen.getByLabelText(/Password protection/));
    expect(screen.getByText(/no password recovery/)).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toMatch(/at least 12 characters/);
    expect(apply().disabled).toBe(true);
    submit();
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "short" } });
    expect(screen.getByLabelText("Confirm password")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "a-long-password-1" } });
    expect(apply().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "a-long-password-2" } });
    expect(apply().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "a-long-password-1" } });
    expect(screen.queryByRole("alert")).toBeNull();
    submit();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ encrypted: true, password: "a-long-password-1" }));
  });

  it("keeps the current password when an encrypted document leaves the field blank", async () => {
    const { onApply } = open({ encrypted: true });
    expect(screen.getByLabelText("New password (leave blank to keep current)")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    submit();
    await waitFor(() => expect(onApply).toHaveBeenCalled());
    expect(onApply.mock.calls[0]![0]).not.toHaveProperty("password");
  });

  it("stays open and re-enables Apply when applying fails", async () => {
    const onApply = vi.fn(async () => {
      throw new Error("nope");
    });
    const onClose = vi.fn();
    render(<DocumentSettingsDialog current={base} onApply={onApply} onClose={onClose} />);
    submit();
    expect(apply().textContent).toBe("Applying…");
    await waitFor(() => expect(apply().textContent).toBe("Apply"));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("offers the diagram theme only for diagram documents and applies the chosen one", async () => {
    const { onApply } = open({ diagramTheme: "" });
    expect(screen.getByRole("heading", { name: "Diagram appearance" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "PlantUML theme" }));
    submit();
    await waitFor(() => expect(onApply).toHaveBeenCalled());
    expect(onApply.mock.calls[0]![0]).toHaveProperty("diagramTheme", "cyborg");
  });

  it("omits theme and forecast sections for other documents", () => {
    open();
    expect(screen.queryByRole("heading", { name: "Diagram appearance" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Progress forecast" })).toBeNull();
  });

  it("validates the forecast time zone and offers shortcuts", async () => {
    const { onApply } = open({ forecastTimeZone: "Europe/Stockholm" });
    const field = screen.getByLabelText("Forecast time zone") as HTMLInputElement;
    expect(field.getAttribute("aria-invalid")).toBe("false");
    fireEvent.change(field, { target: { value: "Mars/Olympus" } });
    expect(screen.getByRole("alert").textContent).toMatch(/valid time zone/);
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(apply().disabled).toBe(true);
    submit();
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Use UTC" }));
    expect(field.value).toBe("UTC");
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Use this device/ }));
    expect(field.value).not.toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Use UTC" }));
    submit();
    await waitFor(() => expect(onApply).toHaveBeenCalled());
    expect(onApply.mock.calls[0]![0]).toHaveProperty("forecastTimeZone", "UTC");
  });
});
