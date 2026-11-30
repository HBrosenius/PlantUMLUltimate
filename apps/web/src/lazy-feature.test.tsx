// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { lazyFeature, loadFeatureChunk } from "./lazy-feature";

afterEach(cleanup);

describe("lazyFeature", () => {
  it("retries a chunk that failed once and renders the feature", async () => {
    const load = vi
      .fn<() => Promise<{ default: () => ReactElement }>>()
      .mockRejectedValueOnce(new TypeError("Failed to fetch dynamically imported module"))
      .mockResolvedValueOnce({ default: () => <p>Settings loaded</p> });
    const module = await loadFeatureChunk(load, "Settings", 0);
    expect(load).toHaveBeenCalledTimes(2);
    const Feature = module.default;
    render(<Feature />);
    expect(screen.getByText("Settings loaded")).toBeTruthy();
  });

  it("replaces a chunk that keeps failing with an in-place notice and a reload instead of crashing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const load = vi.fn(() => Promise.reject(new TypeError("Failed to fetch dynamically imported module")));
    const Feature = lazyFeature(load, "Reports");
    render(<Feature />);
    expect(screen.getByRole("status").textContent).toContain("Loading Reports");
    const alert = await screen.findByRole("alert");
    expect(load).toHaveBeenCalledTimes(2);
    expect(alert.textContent).toContain("Reports could not be loaded");
    expect(alert.textContent).toContain("kept in browser recovery");
    expect(screen.getByRole("button", { name: "Reload editor" })).toBeTruthy();
  });

  it("explains an offline load failure differently", async () => {
    const { FeatureUnavailable } = await import("./lazy-feature");
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const reload = vi.fn();
    render(<FeatureUnavailable name="Help" reload={reload} />);
    expect(screen.getByRole("alert").textContent).toContain("browser is offline");
    fireEvent.click(screen.getByRole("button", { name: "Reload editor" }));
    expect(reload).toHaveBeenCalledOnce();
    online.mockRestore();
  });

  it("contains a loaded feature that throws on render instead of propagating", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const Feature = lazyFeature(
      () =>
        Promise.resolve({
          default: (): ReactElement => {
            throw new Error("odd payload");
          },
        }),
      "Jira",
    );
    render(
      <div>
        <p>Editor</p>
        <Feature />
      </div>,
    );
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Jira stopped because of an unexpected error");
    expect(alert.textContent).toContain("odd payload");
    expect(screen.getByText("Editor")).toBeTruthy();
  });
});
