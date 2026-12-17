export type FrameCoalescer<A extends unknown[]> = {
  /** Remember the latest arguments and run once on the next animation frame. */
  schedule: (...args: A) => void;
  /** Run the pending call now, if any, so the latest position is never lost. */
  flush: () => void;
  /** Drop the pending call without running it. */
  cancel: () => void;
};

/** Runs `run` at most once per animation frame, with the arguments of the latest `schedule` call. */
export function createFrameCoalescer<A extends unknown[]>(run: (...args: A) => void): FrameCoalescer<A> {
  let frame: number | undefined;
  let pending: A | undefined;
  const flush = () => {
    if (frame !== undefined) window.cancelAnimationFrame(frame);
    frame = undefined;
    const args = pending;
    pending = undefined;
    if (args) run(...args);
  };
  const cancel = () => {
    if (frame !== undefined) window.cancelAnimationFrame(frame);
    frame = undefined;
    pending = undefined;
  };
  const schedule = (...args: A) => {
    pending = args;
    frame ??= window.requestAnimationFrame(() => {
      frame = undefined;
      flush();
    });
  };
  return { schedule, flush, cancel };
}

/**
 * Caches one layout measurement for the length of a drag. It re-measures lazily after the pane scrolls,
 * wheel-zooms or resizes (also once a frame later, when a wheel zoom has applied), never per pointer move.
 */
export function createLayoutSnapshot<T>(measure: () => T): { get: () => T; dispose: () => void } {
  let value: T | undefined;
  let measured = false;
  let frame: number | undefined;
  const dirty = () => {
    measured = false;
    if (frame === undefined)
      frame = window.requestAnimationFrame(() => {
        frame = undefined;
        measured = false;
      });
  };
  const options = { capture: true, passive: true };
  const events = ["scroll", "wheel", "resize"] as const;
  for (const name of events) window.addEventListener(name, dirty, options);
  return {
    get: () => {
      if (!measured) {
        value = measure();
        measured = true;
      }
      return value as T;
    },
    dispose: () => {
      for (const name of events) window.removeEventListener(name, dirty, options);
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      frame = undefined;
    },
  };
}

export type MeasuredHit<E extends Element = Element> = { element: E; box: DOMRect };

/** The viewport rectangle of each element, read together so a drag can reuse them. */
export function measureHits<E extends Element>(elements: Iterable<E>): MeasuredHit<E>[] {
  return [...elements].map((element) => ({ element, box: element.getBoundingClientRect() }));
}

/** The smallest measured element that contains the point, or undefined. */
export function smallestHitAt<E extends Element>(hits: MeasuredHit<E>[], x: number, y: number): E | undefined {
  return hits
    .filter(({ box }) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom)
    .sort((a, b) => a.box.width * a.box.height - b.box.width * b.box.height)[0]?.element;
}

export type WindowPointerDragHandlers = {
  move: (event: PointerEvent) => void;
  /** Called once on pointerup; the gesture should be applied. */
  end: (event: PointerEvent) => void;
  /** Called once on pointercancel or when disposed early; the gesture must be aborted without applying. */
  cancel: () => void;
  /** Register the pointerup/pointercancel listeners in the capture phase. */
  capture?: boolean;
};

/**
 * Tracks a pointer drag through window listeners. Returns a dispose function that
 * removes the listeners and aborts (calls `cancel`) if the drag has not finished yet.
 */
export function trackWindowPointerDrag(
  { move, end, cancel, capture = false }: WindowPointerDragHandlers,
  target: Window = window,
): () => void {
  let finished = false;
  // Pointer moves are applied once per animation frame with the latest event; pointerup flushes the last one.
  const moves = createFrameCoalescer(move);
  const detach = () => {
    target.removeEventListener("pointermove", moves.schedule);
    target.removeEventListener("pointerup", onUp, capture);
    target.removeEventListener("pointercancel", onCancel, capture);
  };
  const onUp = (event: PointerEvent) => {
    if (finished) return;
    finished = true;
    detach();
    moves.flush();
    end(event);
  };
  const onCancel = () => {
    if (finished) return;
    finished = true;
    detach();
    moves.cancel();
    cancel();
  };
  target.addEventListener("pointermove", moves.schedule);
  target.addEventListener("pointerup", onUp, capture);
  target.addEventListener("pointercancel", onCancel, capture);
  return onCancel;
}
