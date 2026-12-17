import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createFrameCoalescer,
  createLayoutSnapshot,
  measureHits,
  smallestHitAt,
  trackWindowPointerDrag,
} from "./pointer-drag";

/** A window stand-in with a manual animation-frame queue and real event dispatch for scroll/wheel/resize. */
function stubWindow() {
  const frames = new Map<number, () => void>();
  let next = 1;
  const events = new EventTarget();
  vi.stubGlobal("window", {
    requestAnimationFrame: (callback: () => void) => {
      frames.set(next, callback);
      return next++;
    },
    cancelAnimationFrame: (id: number) => frames.delete(id),
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
  });
  return {
    events,
    pending: () => frames.size,
    runFrame: () => {
      const queued = [...frames];
      frames.clear();
      for (const [, callback] of queued) callback();
    },
  };
}

describe("pointer-drag frame handling", () => {
  let env: ReturnType<typeof stubWindow>;
  beforeEach(() => {
    env = stubWindow();
  });
  afterEach(() => vi.unstubAllGlobals());

  describe("createFrameCoalescer", () => {
    it("runs once per frame with the latest arguments", () => {
      const run = vi.fn();
      const frames = createFrameCoalescer(run);
      frames.schedule(1);
      frames.schedule(2);
      frames.schedule(3);
      expect(run).not.toHaveBeenCalled();
      expect(env.pending()).toBe(1);
      env.runFrame();
      expect(run).toHaveBeenCalledTimes(1);
      expect(run).toHaveBeenCalledWith(3);
      frames.schedule(4);
      env.runFrame();
      expect(run).toHaveBeenLastCalledWith(4);
    });

    it("flush runs the pending call now and leaves nothing for the frame", () => {
      const run = vi.fn();
      const frames = createFrameCoalescer(run);
      frames.schedule("last");
      frames.flush();
      frames.flush();
      env.runFrame();
      expect(run).toHaveBeenCalledTimes(1);
      expect(run).toHaveBeenCalledWith("last");
      expect(env.pending()).toBe(0);
    });

    it("cancel drops the pending call", () => {
      const run = vi.fn();
      const frames = createFrameCoalescer(run);
      frames.schedule(1);
      frames.cancel();
      env.runFrame();
      frames.flush();
      expect(run).not.toHaveBeenCalled();
    });
  });

  describe("trackWindowPointerDrag", () => {
    const setup = () => {
      const target = new EventTarget();
      const handlers = { move: vi.fn(), end: vi.fn(), cancel: vi.fn() };
      const dispose = trackWindowPointerDrag(handlers, target as unknown as Window);
      return { target, handlers, dispose };
    };
    const moveEvent = (x: number) => Object.assign(new Event("pointermove"), { clientX: x });

    it("applies many moves as one call with the latest event", () => {
      const { target, handlers } = setup();
      const last = moveEvent(30);
      target.dispatchEvent(moveEvent(10));
      target.dispatchEvent(moveEvent(20));
      target.dispatchEvent(last);
      expect(handlers.move).not.toHaveBeenCalled();
      env.runFrame();
      expect(handlers.move).toHaveBeenCalledTimes(1);
      expect(handlers.move).toHaveBeenCalledWith(last);
    });

    it("flushes the last pending move before the drop", () => {
      const { target, handlers } = setup();
      const order: string[] = [];
      handlers.move.mockImplementation(() => order.push("move"));
      handlers.end.mockImplementation(() => order.push("end"));
      target.dispatchEvent(moveEvent(10));
      target.dispatchEvent(new Event("pointerup"));
      expect(order).toEqual(["move", "end"]);
      env.runFrame();
      expect(handlers.move).toHaveBeenCalledTimes(1);
    });

    it("drops the pending move on pointercancel and on dispose", () => {
      const first = setup();
      first.target.dispatchEvent(moveEvent(10));
      first.target.dispatchEvent(new Event("pointercancel"));
      const second = setup();
      second.target.dispatchEvent(moveEvent(10));
      second.dispose();
      env.runFrame();
      expect(first.handlers.move).not.toHaveBeenCalled();
      expect(second.handlers.move).not.toHaveBeenCalled();
      expect(first.handlers.cancel).toHaveBeenCalledTimes(1);
      expect(second.handlers.cancel).toHaveBeenCalledTimes(1);
    });
  });

  describe("createLayoutSnapshot", () => {
    it("measures once, then again after a scroll, wheel or resize", () => {
      const measure = vi.fn(() => ({}));
      const snapshot = createLayoutSnapshot(measure);
      const first = snapshot.get();
      expect(snapshot.get()).toBe(first);
      expect(measure).toHaveBeenCalledTimes(1);
      for (const name of ["scroll", "wheel", "resize"]) {
        const before = measure.mock.calls.length;
        env.events.dispatchEvent(new Event(name));
        snapshot.get();
        expect(measure.mock.calls.length).toBe(before + 1);
        env.runFrame();
      }
      snapshot.dispose();
    });

    it("measures again a frame after an event, once a wheel zoom has applied", () => {
      const measure = vi.fn(() => ({}));
      const snapshot = createLayoutSnapshot(measure);
      snapshot.get();
      env.events.dispatchEvent(new Event("wheel"));
      snapshot.get();
      expect(measure).toHaveBeenCalledTimes(2);
      env.runFrame();
      snapshot.get();
      expect(measure).toHaveBeenCalledTimes(3);
      snapshot.get();
      expect(measure).toHaveBeenCalledTimes(3);
      snapshot.dispose();
    });

    it("stops listening once disposed", () => {
      const measure = vi.fn(() => 1);
      const snapshot = createLayoutSnapshot(measure);
      snapshot.get();
      snapshot.dispose();
      env.events.dispatchEvent(new Event("scroll"));
      snapshot.get();
      expect(measure).toHaveBeenCalledTimes(1);
    });
  });
});

describe("hit measuring", () => {
  const box = (left: number, top: number, width: number, height: number) =>
    ({ left, top, right: left + width, bottom: top + height, width, height }) as DOMRect;
  const element = (name: string, rect: DOMRect) =>
    ({ name, getBoundingClientRect: () => rect }) as unknown as Element & { name: string };

  it("picks the smallest measured box that contains the point", () => {
    const outer = element("outer", box(0, 0, 100, 100));
    const inner = element("inner", box(10, 10, 20, 20));
    const far = element("far", box(200, 200, 5, 5));
    const hits = measureHits([outer, inner, far]);
    expect(smallestHitAt(hits, 15, 15)).toBe(inner);
    expect(smallestHitAt(hits, 80, 80)).toBe(outer);
    expect(smallestHitAt(hits, 150, 150)).toBeUndefined();
  });
});
