// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FeatureErrorBoundary } from "./FeatureErrorBoundary";

function Boom({ fail }: { fail: { current: boolean } }) {
  if (fail.current) throw new Error("bad svg");
  return <p>Recovered content</p>;
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("FeatureErrorBoundary", () => {
  it("shows an inline alert with the name and message and leaves siblings alone", () => {
    render(
      <div>
        <p>Editor</p>
        <FeatureErrorBoundary name="Diagram preview">
          <Boom fail={{ current: true }} />
        </FeatureErrorBoundary>
      </div>,
    );
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Diagram preview stopped because of an unexpected error");
    expect(alert.textContent).toContain("kept in browser recovery");
    expect(alert.textContent).toContain("bad svg");
    expect(screen.getByText("Editor")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
    expect(console.error).toHaveBeenCalled();
  });

  it("Try again re-renders the children", () => {
    const fail = { current: true };
    render(
      <FeatureErrorBoundary name="Inspector">
        <Boom fail={fail} />
      </FeatureErrorBoundary>,
    );
    fail.current = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByText("Recovered content")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("clears the error when resetKey changes", () => {
    const fail = { current: true };
    const { rerender } = render(
      <FeatureErrorBoundary name="Diagram preview" resetKey="a">
        <Boom fail={fail} />
      </FeatureErrorBoundary>,
    );
    expect(screen.getByRole("alert")).toBeTruthy();
    fail.current = false;
    rerender(
      <FeatureErrorBoundary name="Diagram preview" resetKey="b">
        <Boom fail={fail} />
      </FeatureErrorBoundary>,
    );
    expect(screen.getByText("Recovered content")).toBeTruthy();
  });

  it("calls onClose from the Close button", () => {
    const onClose = vi.fn();
    render(
      <FeatureErrorBoundary name="Jira" onClose={onClose}>
        <Boom fail={{ current: true }} />
      </FeatureErrorBoundary>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
