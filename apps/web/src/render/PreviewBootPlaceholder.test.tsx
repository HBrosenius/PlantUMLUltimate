// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PreviewBootPlaceholder } from "./PreviewBootPlaceholder";
import { shouldShowPreviewBootPlaceholder } from "./preview-boot-state";

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

const base = { svg: undefined, status: "rendering" as const, error: undefined, source: "@startuml\n@enduml" };

describe("shouldShowPreviewBootPlaceholder", () => {
  it("shows while no SVG exists yet, whether rendering or not yet started", () => {
    expect(shouldShowPreviewBootPlaceholder(base)).toBe(true);
    expect(shouldShowPreviewBootPlaceholder({ ...base, status: "idle" })).toBe(true);
  });
  it("hides once an SVG exists, including a stale one that is still dimmed", () => {
    expect(shouldShowPreviewBootPlaceholder({ ...base, svg: "<svg/>" })).toBe(false);
  });
  it("leaves failures to the existing error notice", () => {
    expect(shouldShowPreviewBootPlaceholder({ ...base, status: "error" })).toBe(false);
    expect(shouldShowPreviewBootPlaceholder({ ...base, error: "boom" })).toBe(false);
  });
  it("stays out of the way of an empty source", () => {
    expect(shouldShowPreviewBootPlaceholder({ ...base, source: "  \n" })).toBe(false);
  });
});

describe("PreviewBootPlaceholder", () => {
  function mountWorkspace(withPreview: boolean) {
    const workspace = document.createElement("main");
    workspace.className = "workspace";
    document.body.append(workspace);
    const addPreview = () => {
      const preview = document.createElement("section");
      preview.className = "preview";
      workspace.append(preview);
      return preview;
    };
    return { workspace, preview: withPreview ? addPreview() : undefined, addPreview };
  }

  it("draws a hidden-from-assistive-tech outline inside the preview and removes it when inactive", () => {
    const { preview } = mountWorkspace(true);
    const { rerender } = render(<PreviewBootPlaceholder active kind="gantt" />);
    const outline = screen.getByTestId("preview-boot-placeholder");
    expect(preview!.contains(outline)).toBe(true);
    expect(outline.getAttribute("aria-hidden")).toBe("true");
    expect(outline.querySelector("[role]")).toBeNull();
    rerender(<PreviewBootPlaceholder active={false} kind="gantt" />);
    expect(screen.queryByTestId("preview-boot-placeholder")).toBeNull();
  });

  it("waits for a lazily mounted preview", async () => {
    const { addPreview } = mountWorkspace(false);
    render(<PreviewBootPlaceholder active kind="sequence" />);
    expect(screen.queryByTestId("preview-boot-placeholder")).toBeNull();
    const preview = addPreview();
    expect(await screen.findByTestId("preview-boot-placeholder")).toBeTruthy();
    expect(preview.querySelector(".preview-boot-placeholder")).not.toBeNull();
  });
});
