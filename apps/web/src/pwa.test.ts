// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { isInstalledDisplayMode, serviceWorkerUpdateController, watchForServiceWorkerUpdates } from "./pwa";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("isInstalledDisplayMode", () => {
  it("recognizes a standalone desktop PWA window", () => {
    expect(isInstalledDisplayMode(true, false)).toBe(true);
  });

  it("recognizes the iOS standalone navigator flag", () => {
    expect(isInstalledDisplayMode(false, true)).toBe(true);
  });

  it("does not treat a regular browser tab as installed display mode", () => {
    expect(isInstalledDisplayMode(false, false)).toBe(false);
  });
});

describe("watchForServiceWorkerUpdates", () => {
  it("checks immediately, on focus and reconnect, and at the requested interval", async () => {
    vi.useFakeTimers();
    const update = vi.fn().mockResolvedValue(undefined);
    const stop = watchForServiceWorkerUpdates({ update }, 1_000);

    await Promise.resolve();
    await Promise.resolve();
    expect(update).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new Event("focus"));
    await Promise.resolve();
    await Promise.resolve();
    window.dispatchEvent(new Event("online"));
    await Promise.resolve();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(update).toHaveBeenCalledTimes(4);

    stop();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(update).toHaveBeenCalledTimes(4);
  });

  it("waits until a hidden page becomes visible", async () => {
    vi.useFakeTimers();
    let visibilityState: DocumentVisibilityState = "hidden";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibilityState);
    const update = vi.fn().mockResolvedValue(undefined);
    const stop = watchForServiceWorkerUpdates({ update }, 1_000);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(update).not.toHaveBeenCalled();
    visibilityState = "visible";
    document.dispatchEvent(new Event("visibilitychange"));
    await Promise.resolve();
    expect(update).toHaveBeenCalledOnce();
    stop();
  });
});

describe("serviceWorkerUpdateController", () => {
  it("reloads only the tab that accepted the update", () => {
    const reload = vi.fn();
    const waiting = { postMessage: vi.fn() };
    const controller = serviceWorkerUpdateController(reload);
    controller.request(waiting);
    expect(waiting.postMessage).toHaveBeenCalledWith("SKIP_WAITING");
    expect(reload).not.toHaveBeenCalled();
    expect(controller.controllerChanged(true)).toBe("reloaded");
    expect(reload).toHaveBeenCalledOnce();
  });

  it("keeps a tab that did not ask for the update where it is, and lets it reload later", () => {
    const reload = vi.fn();
    const controller = serviceWorkerUpdateController(reload);
    expect(controller.controllerChanged(true)).toBe("deferred");
    expect(reload).not.toHaveBeenCalled();
    expect(controller.activatedElsewhere).toBe(true);
    // Nothing is waiting any more, so accepting the update now means reloading onto the active worker.
    controller.request(undefined);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("does not reload on the first install, when no worker controlled the page before", () => {
    const reload = vi.fn();
    const controller = serviceWorkerUpdateController(reload);
    expect(controller.controllerChanged(false)).toBe("first-install");
    expect(reload).not.toHaveBeenCalled();
    expect(controller.activatedElsewhere).toBe(false);
  });

  it("ignores a request when nothing is waiting and no update was activated elsewhere", () => {
    const reload = vi.fn();
    serviceWorkerUpdateController(reload).request(undefined);
    expect(reload).not.toHaveBeenCalled();
  });
});
