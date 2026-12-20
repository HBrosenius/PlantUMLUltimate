// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePwa } from "./pwa";

class FakeRegistration extends EventTarget {
  waiting: unknown = null;
  installing: (EventTarget & { state: string }) | null = null;
  update = vi.fn().mockResolvedValue(undefined);
}

class FakeServiceWorkerContainer extends EventTarget {
  controller: unknown = null;
  registration = new FakeRegistration();
  register = vi.fn(async () => this.registration);
}

let container: FakeServiceWorkerContainer;
let standalone = false;

function installServiceWorker(value: FakeServiceWorkerContainer | undefined) {
  if (value) Object.defineProperty(navigator, "serviceWorker", { configurable: true, value });
  else Reflect.deleteProperty(navigator, "serviceWorker");
}

beforeEach(() => {
  standalone = false;
  container = new FakeServiceWorkerContainer();
  installServiceWorker(container);
  window.matchMedia = vi.fn(() => ({ matches: standalone })) as unknown as typeof window.matchMedia;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  installServiceWorker(undefined);
});

const installEvent = () => {
  const event = new Event("beforeinstallprompt", { cancelable: true }) as Event & {
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: string }>;
  };
  event.prompt = vi.fn().mockResolvedValue(undefined);
  event.userChoice = Promise.resolve({ outcome: "accepted" });
  return event;
};

describe("usePwa online state and install prompt", () => {
  it("tracks online and offline events", () => {
    const { result } = renderHook(() => usePwa());
    expect(result.current.online).toBe(true);
    act(() => void window.dispatchEvent(new Event("offline")));
    expect(result.current.online).toBe(false);
    act(() => void window.dispatchEvent(new Event("online")));
    expect(result.current.online).toBe(true);
  });

  it("captures the install prompt, prevents the default banner and clears it after install()", async () => {
    const { result } = renderHook(() => usePwa());
    const event = installEvent();
    act(() => void window.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true);
    expect(result.current.canInstall).toBe(true);
    await act(() => result.current.install());
    expect(event.prompt).toHaveBeenCalled();
    expect(result.current.canInstall).toBe(false);
  });

  it("install() without a captured prompt does nothing", async () => {
    const { result } = renderHook(() => usePwa());
    await act(() => result.current.install());
    expect(result.current.canInstall).toBe(false);
  });

  it("ignores the prompt when already running as an installed app", () => {
    standalone = true;
    const { result } = renderHook(() => usePwa());
    act(() => void window.dispatchEvent(installEvent()));
    expect(result.current.canInstall).toBe(false);
  });

  it("drops the prompt when the app gets installed", () => {
    const { result } = renderHook(() => usePwa());
    act(() => void window.dispatchEvent(installEvent()));
    expect(result.current.canInstall).toBe(true);
    act(() => void window.dispatchEvent(new Event("appinstalled")));
    expect(result.current.canInstall).toBe(false);
  });
});

describe("usePwa service worker registration", () => {
  it("does not register outside production builds", async () => {
    vi.useFakeTimers();
    renderHook(() => usePwa());
    await vi.advanceTimersByTimeAsync(500);
    expect(container.register).not.toHaveBeenCalled();
  });

  it("waits for startupReady before registering", async () => {
    vi.stubEnv("PROD", true);
    vi.useFakeTimers();
    const { rerender } = renderHook(({ ready }) => usePwa(ready), { initialProps: { ready: false } });
    await vi.advanceTimersByTimeAsync(500);
    expect(container.register).not.toHaveBeenCalled();
    rerender({ ready: true });
    await vi.advanceTimersByTimeAsync(500);
    expect(container.register).toHaveBeenCalledWith("/service-worker.js", { updateViaCache: "none" });
  });

  it("flags an update when a worker is already waiting and posts SKIP_WAITING on update()", async () => {
    vi.stubEnv("PROD", true);
    vi.useFakeTimers();
    const waiting = { postMessage: vi.fn() };
    container.registration.waiting = waiting;
    const { result } = renderHook(() => usePwa());
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(result.current.updateAvailable).toBe(true);
    act(() => result.current.update());
    expect(waiting.postMessage).toHaveBeenCalledWith("SKIP_WAITING");
  });

  it("surfaces an installed worker found through updatefound only when a controller exists", async () => {
    vi.stubEnv("PROD", true);
    vi.useFakeTimers();
    container.controller = {};
    const { result } = renderHook(() => usePwa());
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(result.current.updateAvailable).toBe(false);
    const worker = Object.assign(new EventTarget(), { state: "installing" });
    container.registration.installing = worker;
    act(() => void container.registration.dispatchEvent(new Event("updatefound")));
    act(() => {
      worker.state = "installed";
      worker.dispatchEvent(new Event("statechange"));
    });
    expect(result.current.updateAvailable).toBe(true);
  });

  it("does not treat the very first install as an update", async () => {
    vi.stubEnv("PROD", true);
    vi.useFakeTimers();
    const { result } = renderHook(() => usePwa());
    await act(() => vi.advanceTimersByTimeAsync(500));
    const worker = Object.assign(new EventTarget(), { state: "installed" });
    container.registration.installing = worker;
    act(() => void container.registration.dispatchEvent(new Event("updatefound")));
    act(() => void worker.dispatchEvent(new Event("statechange")));
    expect(result.current.updateAvailable).toBe(false);
  });

  it("swallows a failed registration", async () => {
    vi.stubEnv("PROD", true);
    vi.useFakeTimers();
    container.register.mockRejectedValueOnce(new Error("blocked"));
    const { result } = renderHook(() => usePwa());
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(result.current.updateAvailable).toBe(false);
  });

  it("cancels a pending registration on unmount", async () => {
    vi.stubEnv("PROD", true);
    vi.useFakeTimers();
    const { unmount } = renderHook(() => usePwa());
    unmount();
    await vi.advanceTimersByTimeAsync(500);
    expect(container.register).not.toHaveBeenCalled();
  });

  it("works without service worker support", () => {
    installServiceWorker(undefined);
    const { result } = renderHook(() => usePwa());
    expect(result.current.updateAvailable).toBe(false);
    act(() => result.current.update());
  });
});

describe("usePwa controllerchange", () => {
  it("marks other tabs as having an update when a worker activates elsewhere, then reloads directly", () => {
    const reload = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({ reload } as unknown as Location);
    container.controller = {};
    const { result } = renderHook(() => usePwa());
    act(() => void container.dispatchEvent(new Event("controllerchange")));
    expect(result.current.updateAvailable).toBe(true);
    expect(reload).not.toHaveBeenCalled();
    act(() => result.current.update());
    expect(reload).toHaveBeenCalled();
  });

  it("does not flag an update on the first install", () => {
    const { result } = renderHook(() => usePwa());
    act(() => void container.dispatchEvent(new Event("controllerchange")));
    expect(result.current.updateAvailable).toBe(false);
  });
});
