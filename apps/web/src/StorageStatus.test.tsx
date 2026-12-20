// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StorageStatus } from "./StorageStatus";
import {
  reportRecoveryRead,
  reportStorageWrite,
  reportWorkspaceBackend,
  resetStorageHealth,
} from "./storage-health";

type Storage = { estimate?: () => Promise<StorageEstimate>; persisted?: () => Promise<boolean>; persist?: () => Promise<boolean> };

function stubStorage(storage: Storage | undefined) {
  Object.defineProperty(navigator, "storage", { value: storage, configurable: true });
}

beforeEach(() => {
  stubStorage({
    estimate: async () => ({ usage: 1_000_000, quota: 100_000_000 }),
    persisted: async () => false,
    persist: async () => true,
  });
});
afterEach(() => {
  cleanup();
  resetStorageHealth();
  vi.useRealTimers();
  stubStorage(undefined);
});

const trigger = () => screen.getByRole("button", { name: /Browser storage:/ });

describe("StorageStatus", () => {
  it("shows a calm autosave label and describes usage once the estimate arrives", async () => {
    render(<StorageStatus onExplain={vi.fn()} />);
    expect(trigger().textContent).toBe("Autosaved in this browser");
    await waitFor(() => expect(trigger().getAttribute("aria-label")).toContain("1.0 MB of 100.0 MB used"));
    expect(trigger().className).not.toContain("is-warning");
  });

  it("reflects the recovery status of the project", () => {
    const { rerender } = render(<StorageStatus onExplain={vi.fn()} recoveryStatus="saving" />);
    expect(trigger().textContent).toBe("Autosaving…");
    rerender(<StorageStatus onExplain={vi.fn()} recoveryStatus="error" />);
    expect(trigger().textContent).toBe("⚠ Autosave failed");
    expect(trigger().className).toContain("is-warning");
    rerender(<StorageStatus onExplain={vi.fn()} recoveryStatus="disabled" />);
    expect(trigger().textContent).toBe("Not autosaved");
    rerender(<StorageStatus onExplain={vi.fn()} encrypted />);
    expect(trigger().textContent).toBe("Not autosaved");
  });

  it("warns when a write fails and recovers when it succeeds again", async () => {
    render(<StorageStatus onExplain={vi.fn()} />);
    act(() => reportStorageWrite("workspace", false));
    expect(trigger().textContent).toBe("⚠ Autosave failed");
    act(() => reportStorageWrite("workspace", true));
    await waitFor(() => expect(trigger().textContent).toBe("Autosaved in this browser"));
  });

  it("distinguishes a restored backup from unreadable recovery data", () => {
    render(<StorageStatus onExplain={vi.fn()} />);
    act(() => reportRecoveryRead("fallback"));
    expect(trigger().textContent).toBe("⚠ Restored a backup copy");
    act(() => reportRecoveryRead("unavailable"));
    expect(trigger().textContent).toBe("⚠ Autosave unavailable");
  });

  it("names the storage engine in the details and warns for memory-only storage", () => {
    render(<StorageStatus onExplain={vi.fn()} />);
    act(() => reportWorkspaceBackend("memory"));
    expect(trigger().textContent).toBe("⚠ Autosave unavailable");
    fireEvent.click(trigger());
    expect(screen.getByRole("region", { name: "Browser autosave details" })).toBeTruthy();
    expect(screen.getByText(/Storage engine: Memory only/)).toBeTruthy();
    expect(screen.getByText("Save a file copy before closing this tab.")).toBeTruthy();
    act(() => reportWorkspaceBackend("localstorage"));
    expect(screen.getByText(/Storage engine: Local recovery/)).toBeTruthy();
    act(() => reportWorkspaceBackend("indexeddb"));
    expect(screen.getByText(/Storage engine: IndexedDB/)).toBeTruthy();
  });

  it("says storage is nearly full", async () => {
    stubStorage({ estimate: async () => ({ usage: 95, quota: 100 }), persisted: async () => true });
    render(<StorageStatus onExplain={vi.fn()} />);
    await waitFor(() => expect(trigger().textContent).toBe("⚠ Browser storage nearly full"));
  });

  it("explains that encrypted documents are not recovered", () => {
    render(<StorageStatus onExplain={vi.fn()} encrypted />);
    fireEvent.click(trigger());
    expect(screen.getByText(/Encrypted document recovery is disabled/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Protect browser autosave" })).toBeNull();
  });

  it("closes the details on Escape and returns focus to the indicator", () => {
    render(<StorageStatus onExplain={vi.fn()} />);
    fireEvent.click(trigger());
    expect(trigger().getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(screen.getByRole("region", { name: "Browser autosave details" }), { key: "Escape" });
    expect(screen.queryByRole("region", { name: "Browser autosave details" })).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it("closes the details from the Close details button and on an outside pointer press", () => {
    render(<StorageStatus onExplain={vi.fn()} />);
    fireEvent.click(trigger());
    fireEvent.click(screen.getByRole("button", { name: "Close details" }));
    expect(screen.queryByRole("region", { name: "Browser autosave details" })).toBeNull();
    fireEvent.click(trigger());
    fireEvent.pointerDown(screen.getByRole("region", { name: "Browser autosave details" }));
    expect(screen.getByRole("region", { name: "Browser autosave details" })).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("region", { name: "Browser autosave details" })).toBeNull();
  });

  it("reports whether persistent storage was granted", async () => {
    const onExplain = vi.fn();
    render(<StorageStatus onExplain={onExplain} />);
    fireEvent.click(trigger());
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Protect browser autosave" })));
    await waitFor(() =>
      expect(onExplain).toHaveBeenCalledWith("Autosave in this browser is now protected from automatic eviction."),
    );
  });

  it("says so when persistent storage is not granted", async () => {
    stubStorage({ persisted: async () => false, persist: async () => false });
    const onExplain = vi.fn();
    render(<StorageStatus onExplain={onExplain} />);
    fireEvent.click(trigger());
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Protect browser autosave" })));
    await waitFor(() =>
      expect(onExplain).toHaveBeenCalledWith("Persistent storage was not granted. Keep a saved file copy."),
    );
  });

  it("re-estimates usage on an interval", async () => {
    vi.useFakeTimers();
    const estimate = vi.fn(async () => ({ usage: 1, quota: 100 }));
    stubStorage({ estimate });
    render(<StorageStatus onExplain={vi.fn()} />);
    const initial = estimate.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(estimate.mock.calls.length).toBeGreaterThan(initial);
  });
});
