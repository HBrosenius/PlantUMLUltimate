// @vitest-environment jsdom
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { useLayoutEffect, useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useDiagramNavigation, type InitialDiagramFit } from "./useDiagramNavigation";

function Canvas({ initialFit }: { initialFit?: InitialDiagramFit } = {}) {
  const [zoom, setZoom] = useState(1);
  const navigation = useDiagramNavigation(zoom, setZoom, { svg: "<svg />", initialFit });
  return (
    <div ref={navigation.viewportRef} data-testid="viewport">
      <output>{zoom}</output>
      <div className="diagram">
        <svg />
      </div>
    </div>
  );
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) =>
    window.setTimeout(() => callback(performance.now()), 16),
  );
  vi.stubGlobal("cancelAnimationFrame", (id: number) => window.clearTimeout(id));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
function wheel(viewport: HTMLElement, init: WheelEventInit) {
  const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, clientX: 50, clientY: 50, ...init });
  act(() => {
    viewport.dispatchEvent(event);
  });
  expect(event.defaultPrevented).toBe(true);
}

it("pans horizontally and vertically with fine touchpad deltas and keeps momentum in pan mode", () => {
  const viewport = render(<Canvas />).getByTestId("viewport");
  wheel(viewport, { deltaX: 12, deltaY: 24 });
  expect(viewport.scrollLeft).toBe(12);
  expect(viewport.scrollTop).toBe(24);
  wheel(viewport, { deltaY: 140 });
  expect(viewport.scrollTop).toBe(164);
  expect(viewport.querySelector("output")?.textContent).toBe("1");
  expect(viewport.classList.contains("diagram-wheel-zooming")).toBe(false);
});

it("handles purely horizontal gestures and Shift scrolling without zooming", () => {
  const viewport = render(<Canvas />).getByTestId("viewport");
  wheel(viewport, { deltaX: 30 });
  wheel(viewport, { deltaY: 120, shiftKey: true });
  expect(viewport.scrollLeft).toBe(150);
  expect(viewport.scrollTop).toBe(0);
  expect(viewport.querySelector("output")?.textContent).toBe("1");
});

it("pinches to zoom even after panning and keeps mouse-wheel zoom available", async () => {
  const viewport = render(<Canvas />).getByTestId("viewport");
  wheel(viewport, { deltaX: 10, deltaY: 10 });
  wheel(viewport, { deltaY: -20, ctrlKey: true });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
  const pinched = Number(viewport.querySelector("output")?.textContent);
  expect(pinched).toBeCloseTo(Math.exp(0.16));
  wheel(viewport, { deltaY: -120, deltaMode: 1 });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
  expect(Number(viewport.querySelector("output")?.textContent)).toBeGreaterThan(pinched);
});

it.each([1, 40, 79, 2.5, 100])("zooms with a vertical mouse-wheel delta of %s pixels", async (deltaY) => {
  const viewport = render(<Canvas />).getByTestId("viewport");
  wheel(viewport, { deltaY });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
  expect(Number(viewport.querySelector("output")?.textContent)).toBeCloseTo(Math.exp(-deltaY * 0.0008));
});

it("keeps compact diagram origins stable throughout repeated wheel zoom and commit", async () => {
  const observers: Array<() => void> = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        observers.push(callback);
      }
      observe() {}
      disconnect() {}
    },
  );
  const viewport = render(<Canvas />).getByTestId("viewport");
  const diagram = viewport.querySelector<HTMLElement>(".diagram")!;
  Object.defineProperties(viewport, {
    clientWidth: { value: 900 },
    clientHeight: { value: 700 },
  });
  Object.defineProperties(diagram, {
    offsetWidth: { value: 200 },
    offsetHeight: { value: 100 },
  });
  act(() => observers.forEach((callback) => callback()));
  const expectStableOrigin = () => {
    expect(parseFloat(diagram.style.marginLeft) || 0).toBe(0);
    expect(parseFloat(diagram.style.marginTop) || 0).toBe(0);
  };
  expectStableOrigin();
  for (const deltaY of [-120, -120, 120]) {
    wheel(viewport, { deltaY });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(64);
    });
    expectStableOrigin();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expectStableOrigin();
    const zoom = Number(viewport.querySelector("output")?.textContent);
    expect(viewport.scrollLeft).toBeCloseTo(50 * (zoom - 1));
    expect(viewport.scrollTop).toBeCloseTo(50 * (zoom - 1));
  }
});

it("stops a zoom animation when a horizontal touchpad pan starts", async () => {
  const viewport = render(<Canvas />).getByTestId("viewport");
  wheel(viewport, { deltaY: -120 });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(32);
  });
  wheel(viewport, { deltaX: 15, deltaY: 10 });
  const left = viewport.scrollLeft;
  const top = viewport.scrollTop;
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
  expect(viewport.scrollLeft).toBe(left);
  expect(viewport.scrollTop).toBe(top);
  expect(viewport.classList.contains("diagram-wheel-zooming")).toBe(false);
});

it("pans horizontal line and page gestures instead of discarding them", () => {
  const viewport = render(<Canvas />).getByTestId("viewport");
  Object.defineProperty(viewport, "clientHeight", { value: 200 });
  Object.defineProperty(viewport, "clientWidth", { value: 300 });
  wheel(viewport, { deltaX: 3, deltaMode: 1 });
  expect(viewport.scrollLeft).toBe(48);
  wheel(viewport, { deltaX: 1, deltaMode: 2 });
  expect(viewport.scrollLeft).toBe(348);
  expect(viewport.querySelector("output")?.textContent).toBe("1");
});

it("restores scroll per document and flushes pending scrolling to its original owner", async () => {
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(200);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);
  const saveA = vi.fn();
  const saveB = vi.fn();
  const view = render(
    <Canvas initialFit={{ documentId: "a", fit: false, scroll: { left: 50, top: 80 }, onScrollChange: saveA }} />,
  );
  const viewport = view.getByTestId("viewport");
  await act(async () => {
    await vi.advanceTimersByTimeAsync(64);
  });
  expect(viewport.scrollLeft).toBe(50);
  expect(viewport.scrollTop).toBe(80);
  act(() => {
    viewport.scrollLeft = 90;
    viewport.scrollTop = 120;
    viewport.dispatchEvent(new Event("scroll"));
  });
  view.rerender(
    <Canvas initialFit={{ documentId: "b", fit: false, scroll: { left: 20, top: 30 }, onScrollChange: saveB }} />,
  );
  expect(saveA).toHaveBeenLastCalledWith({ left: 90, top: 120 });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(64);
  });
  expect(viewport.scrollLeft).toBe(20);
  expect(viewport.scrollTop).toBe(30);
  act(() => viewport.dispatchEvent(new Event("scroll")));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(150);
  });
  expect(saveB).toHaveBeenLastCalledWith({ left: 20, top: 30 });
  view.rerender(
    <Canvas initialFit={{ documentId: "a", fit: false, scroll: { left: 90, top: 120 }, onScrollChange: saveA }} />,
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(64);
  });
  expect(viewport.scrollLeft).toBe(90);
  expect(viewport.scrollTop).toBe(120);
  act(() => {
    viewport.scrollLeft = 140;
    viewport.dispatchEvent(new Event("scroll"));
    window.dispatchEvent(new Event("pagehide"));
  });
  expect(saveA).toHaveBeenLastCalledWith({ left: 140, top: 120 }, true);
  vi.restoreAllMocks();
});

it("does not save a tab-switch clamp before passive scroll listeners are removed", async () => {
  const save = vi.fn();
  const initialFit = { documentId: "previous", fit: false, scroll: { left: 80, top: 180 }, onScrollChange: save };
  const { result, rerender } = renderHook(
    ({ ready }) => {
      const navigation = useDiagramNavigation(1, vi.fn(), {
        svg: "<svg />",
        initialFit: ready ? initialFit : undefined,
      });
      useLayoutEffect(() => {
        if (ready || !navigation.viewportRef.current) return;
        const viewport = navigation.viewportRef.current;
        viewport.scrollLeft = 0;
        viewport.scrollTop = 0;
        viewport.dispatchEvent(new Event("scroll"));
      }, [ready, navigation.viewportRef]);
      return navigation;
    },
    { initialProps: { ready: false } },
  );
  const viewport = document.createElement("div");
  viewport.innerHTML = '<div class="diagram"><svg /></div>';
  Object.defineProperties(viewport, {
    clientWidth: { value: 200 },
    clientHeight: { value: 200 },
    scrollWidth: { value: 1000 },
    scrollHeight: { value: 1000 },
  });
  document.body.append(viewport);
  result.current.viewportRef.current = viewport;
  rerender({ ready: true });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(64);
  });
  expect(viewport.scrollLeft).toBe(80);
  act(() => viewport.dispatchEvent(new Event("scroll")));
  rerender({ ready: false });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(200);
  });
  expect(save).toHaveBeenLastCalledWith({ left: 80, top: 180 });
  rerender({ ready: true });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(64);
  });
  expect(viewport.scrollLeft).toBe(80);
  expect(viewport.scrollTop).toBe(180);
  viewport.remove();
});

it("waits for delayed SVG overflow and preserves scroll through later SVG replacements", async () => {
  const frames = new Map<number, FrameRequestCallback>();
  let frameId = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.set(++frameId, callback);
    return frameId;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  const tick = () =>
    act(() => {
      const pending = [...frames.values()];
      frames.clear();
      pending.forEach((callback) => callback(0));
    });
  const save = vi.fn();
  const initialFit = { documentId: "large-diagram", fit: false, scroll: { left: 80, top: 180 }, onScrollChange: save };
  const { result, rerender } = renderHook(
    ({ svg }: { svg?: string }) => useDiagramNavigation(1, vi.fn(), { svg, initialFit }),
    { initialProps: {} },
  );
  const viewport = document.createElement("div");
  viewport.innerHTML = '<div class="diagram"></div>';
  document.body.append(viewport);
  let width = 100;
  let height = 100;
  let clientSize = 0;
  let left = 0;
  let top = 0;
  Object.defineProperties(viewport, {
    clientWidth: { get: () => clientSize },
    clientHeight: { get: () => clientSize },
    scrollWidth: { get: () => width },
    scrollHeight: { get: () => height },
    scrollLeft: {
      get: () => left,
      set: (value: number) => {
        left = Math.min(value, width - 100);
      },
    },
    scrollTop: {
      get: () => top,
      set: (value: number) => {
        top = Math.min(value, height - 100);
      },
    },
  });
  result.current.viewportRef.current = viewport;
  rerender({ svg: "<svg></svg>" });
  // WBS inserts its SVG in its own layout effect, after the navigation hook runs.
  await act(async () => {
    viewport.querySelector(".diagram")!.innerHTML = "<svg></svg>";
    await Promise.resolve();
  });
  tick();
  tick();
  expect({ left, top }).toEqual({ left: 0, top: 0 });
  // A collapsed border-box can still report its padding as client dimensions.
  viewport.style.padding = "25px";
  clientSize = 50;
  tick();
  tick();
  expect({ left, top }).toEqual({ left: 0, top: 0 });
  clientSize = 100;
  const svg = viewport.querySelector("svg")!;
  vi.spyOn(svg, "getBoundingClientRect").mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 500,
    bottom: 800,
    width: 500,
    height: 800,
    toJSON: () => ({}),
  });
  // Overflow can remain unchanged for multiple frames even after SVG layout is ready.
  tick();
  tick();
  tick();
  tick();
  act(() => {
    viewport.dispatchEvent(new Event("scroll"));
    window.dispatchEvent(new Event("pagehide"));
  });
  expect(save).not.toHaveBeenCalled();
  // The SVG's overflow appears after the first frame, as observed on WebKit.
  width = 500;
  height = 800;
  tick();
  tick();
  tick();
  expect({ left, top }).toEqual({ left: 80, top: 180 });
  act(() => {
    viewport.dispatchEvent(new Event("scroll"));
    window.dispatchEvent(new Event("pagehide"));
  });
  expect(save).toHaveBeenLastCalledWith({ left: 80, top: 180 }, true);
  // A recovery metadata render must leave replacement detection active.
  initialFit.scroll = { left: 80, top: 180 };
  rerender({ svg: "<svg></svg>" });
  act(() => {
    left = 95;
    top = 210;
    viewport.dispatchEvent(new Event("scroll"));
  });
  // Sequence annotation replaces the SVG without changing its source or final overflow.
  // WebKit can clamp the position even though the final bounds are unchanged.
  await act(async () => {
    viewport.querySelector(".diagram")!.innerHTML = "<svg></svg>";
    left = 0;
    top = 0;
    await Promise.resolve();
  });
  act(() => viewport.dispatchEvent(new Event("scroll")));
  tick();
  tick();
  // WebKit may clamp after assignment without changing the final overflow bounds.
  left = 0;
  top = 0;
  tick();
  act(() => {
    viewport.dispatchEvent(new Event("scroll"));
    window.dispatchEvent(new Event("pagehide"));
  });
  expect(save).toHaveBeenLastCalledWith({ left: 95, top: 210 }, true);
  tick();
  tick();
  tick();
  expect({ left, top }).toEqual({ left: 95, top: 210 });
  act(() => window.dispatchEvent(new Event("pagehide")));
  expect(save).toHaveBeenLastCalledWith({ left: 95, top: 210 }, true);
});

// An untouched diagram fits the pane once the pane has a stable size, refits when the pane changes, and reports
// those fits as "auto" so they are not persisted as the user's zoom.
function fitHarness() {
  const pane = { width: 0, height: 0 };
  const calls: Array<{ zoom: number; source: "auto" | undefined }> = [];
  const observers: Array<() => void> = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        observers.push(callback);
      }
      observe() {}
      disconnect() {}
    },
  );
  const initialFit = { documentId: "starter", fit: true, scroll: undefined, onScrollChange: vi.fn() };
  function Fitted() {
    const [zoom, setZoom] = useState(1);
    const navigation = useDiagramNavigation(
      zoom,
      (next, source) => {
        calls.push({ zoom: next, source });
        setZoom(next);
      },
      { svg: "<svg />", initialFit },
    );
    return (
      <div ref={navigation.viewportRef} data-testid="viewport">
        <output>{zoom}</output>
        <div className="diagram">
          <svg />
        </div>
      </div>
    );
  }
  const view = render(<Fitted />);
  const viewport = view.getByTestId("viewport");
  const svg = viewport.querySelector("svg")!;
  Object.defineProperties(viewport, {
    clientWidth: { get: () => pane.width },
    clientHeight: { get: () => pane.height },
  });
  viewport.getBoundingClientRect = () => ({ width: pane.width, height: pane.height }) as DOMRect;
  Object.defineProperty(svg, "viewBox", { value: { baseVal: { width: 200 } } });
  // A 200x100 diagram, scaled by the current zoom like the real CSS transform.
  svg.getBoundingClientRect = () => {
    const zoom = Number(viewport.querySelector("output")?.textContent);
    return { width: 200 * zoom, height: 100 * zoom } as DOMRect;
  };
  const resize = async (width: number, height: number) => {
    pane.width = width;
    pane.height = height;
    await act(async () => {
      observers.forEach((callback) => callback());
      await vi.advanceTimersByTimeAsync(100);
    });
  };
  return { viewport, calls, resize };
}

it("waits for a hidden pane to open, then fits it like Fit and reports the fit as automatic", async () => {
  const { viewport, calls, resize } = fitHarness();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(200);
  });
  expect(calls).toEqual([]);
  // Still collapsing: too small to fit against.
  await resize(375, 40);
  expect(calls).toEqual([]);
  await resize(375, 482);
  expect(calls).toEqual([{ zoom: (375 - 32) / 200, source: "auto" }]);
  expect(viewport.querySelector("output")?.textContent).toBe(String((375 - 32) / 200));
});

it("refits an untouched diagram when the pane is resized, and stops once the user zooms", async () => {
  const { viewport, calls, resize } = fitHarness();
  // Wide pane: Fit would give 484 %, the opening stops at the 200 % cap.
  await resize(1000, 700);
  expect(calls.at(-1)).toEqual({ zoom: 2, source: "auto" });
  await resize(300, 700);
  expect(calls.at(-1)).toEqual({ zoom: 268 / 200, source: "auto" });
  expect(calls.every((call) => call.source === "auto")).toBe(true);
  wheel(viewport, { deltaY: -120, ctrlKey: true });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
  const touched = calls.at(-1)!;
  expect(touched.source).toBeUndefined();
  const count = calls.length;
  await resize(1000, 700);
  expect(calls).toHaveLength(count);
});

function NavCanvas({ initialFit }: { initialFit?: InitialDiagramFit } = {}) {
  const [zoom, setZoom] = useState(1);
  const navigation = useDiagramNavigation(zoom, setZoom, { svg: "<svg />", initialFit });
  return (
    <div className="workspace">
      <div
        ref={navigation.viewportRef}
        data-testid="viewport"
        onPointerDown={navigation.onPointerDown}
        onAuxClick={navigation.onAuxClick}
      >
        <output>{zoom}</output>
        <div className="diagram">
          <svg data-testid="svg" />
        </div>
      </div>
      <button onClick={navigation.fit}>Fit</button>
    </div>
  );
}

function sizeViewport(viewport: HTMLElement, width: number, height: number, svgWidth: number, svgHeight: number) {
  Object.defineProperty(viewport, "clientWidth", { configurable: true, value: width });
  Object.defineProperty(viewport, "clientHeight", { configurable: true, value: height });
  const svg = viewport.querySelector("svg")!;
  svg.getBoundingClientRect = () => ({ width: svgWidth, height: svgHeight, left: 0, top: 0 }) as DOMRect;
}

const zoomOf = (viewport: HTMLElement) => Number(viewport.querySelector("output")?.textContent);

it("pans with the middle mouse button and stops when the pointer is released", () => {
  const viewport = render(<NavCanvas />).getByTestId("viewport");
  viewport.scrollLeft = 100;
  viewport.scrollTop = 50;
  const down = new MouseEvent("pointerdown", {
    bubbles: true,
    cancelable: true,
    button: 1,
    clientX: 200,
    clientY: 200,
  });
  Object.defineProperty(down, "pointerId", { value: 7 });
  act(() => void viewport.dispatchEvent(down));
  expect(down.defaultPrevented).toBe(true);
  expect(viewport.classList.contains("diagram-pan-active")).toBe(true);
  const move = (x: number, y: number, pointerId: number) => {
    const event = new MouseEvent("pointermove", { bubbles: true, cancelable: true, clientX: x, clientY: y });
    Object.defineProperty(event, "pointerId", { value: pointerId });
    act(() => void window.dispatchEvent(event));
    return event;
  };
  move(150, 170, 7);
  expect(viewport.scrollLeft).toBe(150);
  expect(viewport.scrollTop).toBe(80);
  move(0, 0, 8);
  expect(viewport.scrollLeft).toBe(150);
  const up = new MouseEvent("pointerup");
  Object.defineProperty(up, "pointerId", { value: 8 });
  act(() => void window.dispatchEvent(up));
  expect(viewport.classList.contains("diagram-pan-active")).toBe(true);
  const release = new MouseEvent("pointerup");
  Object.defineProperty(release, "pointerId", { value: 7 });
  act(() => void window.dispatchEvent(release));
  expect(viewport.classList.contains("diagram-pan-active")).toBe(false);
  move(0, 0, 7);
  expect(viewport.scrollLeft).toBe(150);
});

it("leaves other mouse buttons alone and blocks the middle-click auxiliary action", () => {
  const viewport = render(<NavCanvas />).getByTestId("viewport");
  const left = new MouseEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 });
  act(() => void viewport.dispatchEvent(left));
  expect(left.defaultPrevented).toBe(false);
  expect(viewport.classList.contains("diagram-pan-active")).toBe(false);
  const middle = new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 });
  act(() => void viewport.dispatchEvent(middle));
  expect(middle.defaultPrevented).toBe(true);
  const right = new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 2 });
  act(() => void viewport.dispatchEvent(right));
  expect(right.defaultPrevented).toBe(false);
});

it("fits the diagram to the pane from the Fit action and scrolls back to the origin", async () => {
  const view = render(<NavCanvas />);
  const viewport = view.getByTestId("viewport");
  sizeViewport(viewport, 800, 600, 2000, 1000);
  viewport.scrollLeft = 40;
  viewport.scrollTop = 40;
  act(() => view.getByRole("button", { name: "Fit" }).click());
  expect(zoomOf(viewport)).toBeLessThan(1);
  expect(zoomOf(viewport)).toBeGreaterThan(0);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(50);
  });
  expect(viewport.scrollLeft).toBe(0);
  expect(viewport.scrollTop).toBe(0);
});

it("does nothing when the diagram has no measurable size", () => {
  const view = render(<NavCanvas />);
  const viewport = view.getByTestId("viewport");
  sizeViewport(viewport, 800, 600, 0, 0);
  act(() => view.getByRole("button", { name: "Fit" }).click());
  expect(zoomOf(viewport)).toBe(1);
});

it("fits when the fit-active-diagram event arrives inside the workspace, but not inside a dialog", () => {
  const view = render(<NavCanvas />);
  const viewport = view.getByTestId("viewport");
  sizeViewport(viewport, 800, 600, 2000, 1000);
  const dialog = document.createElement("div");
  dialog.setAttribute("role", "dialog");
  dialog.append(viewport);
  view.container.querySelector(".workspace")!.append(dialog);
  act(() => void window.dispatchEvent(new CustomEvent("fit-active-diagram")));
  expect(zoomOf(viewport)).toBe(1);
  view.container.querySelector(".workspace")!.append(viewport);
  act(() => void window.dispatchEvent(new CustomEvent("fit-active-diagram")));
  expect(zoomOf(viewport)).toBeLessThan(1);
});

it("fits to the stage on a follow request, capping how far a compact diagram is enlarged", () => {
  const view = render(<NavCanvas initialFit={{ documentId: "doc" }} />);
  const viewport = view.getByTestId("viewport");
  sizeViewport(viewport, 1600, 1200, 100, 100);
  act(() => void window.dispatchEvent(new CustomEvent("fit-active-diagram", { detail: { follow: true } })));
  expect(zoomOf(viewport)).toBe(3);
});

it("fits a large diagram to the stage within the margin", () => {
  const view = render(<NavCanvas initialFit={{ documentId: "doc" }} />);
  const viewport = view.getByTestId("viewport");
  sizeViewport(viewport, 832, 632, 1600, 1200);
  act(() => void window.dispatchEvent(new CustomEvent("fit-active-diagram", { detail: { follow: true } })));
  expect(zoomOf(viewport)).toBeCloseTo(0.5);
});
