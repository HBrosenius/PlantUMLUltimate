// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { pendingMermaidReports, withMermaidImport } from "./mermaid-events";
import { MermaidImportHost } from "./MermaidImportHost";

// As offline before the chunks are cached, or after a release renamed them.
vi.mock("./MermaidImportPanel", () => {
  throw new Error("Failed to fetch dynamically imported module");
});
vi.mock("./mermaid-import", () => {
  throw new Error("Failed to fetch dynamically imported module");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("tells the user when a dropped file cannot be converted because the converter does not load", async () => {
  const alert = vi.spyOn(window, "alert").mockImplementation(() => undefined);
  const onOpen = vi.fn(async () => true);
  render(<MermaidImportHost onOpen={onOpen} closeNewDocumentDialog={vi.fn()} />);
  expect(fireEvent.drop(document.body, { dataTransfer: { files: [new File(["x"], "talk.mmd")] } })).toBe(false);
  await vi.waitFor(() =>
    expect(alert).toHaveBeenCalledWith(expect.stringContaining("Could not load Mermaid conversion")),
  );
  expect(onOpen).not.toHaveBeenCalled();
  expect(screen.queryByRole("status")).toBeNull();
});

it("tells the user the same for a launched file", async () => {
  const alert = vi.spyOn(window, "alert").mockImplementation(() => undefined);
  const use = vi.fn();
  await withMermaidImport(use);
  expect(alert).toHaveBeenCalledWith(expect.stringContaining("Could not load Mermaid conversion"));
  expect(use).not.toHaveBeenCalled();
});

it("says so in place of the panel when the panel itself does not load", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  pendingMermaidReports.push({ failure: "talk.mmd: refused" });
  render(<MermaidImportHost onOpen={vi.fn()} closeNewDocumentDialog={vi.fn()} />);
  expect((await screen.findByRole("alert", {}, { timeout: 3000 })).textContent).toContain("Mermaid import");
});
