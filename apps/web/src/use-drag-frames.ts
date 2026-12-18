import { useEffect, useMemo, useRef } from "react";
import { createFrameCoalescer, createLayoutSnapshot, type FrameCoalescer } from "./pointer-drag";

/**
 * A frame coalescer for React pointer handlers: `run` always sees the latest props and state, and a frame still
 * pending when the component unmounts is dropped.
 */
export function useFrameCoalescer<A extends unknown[]>(run: (...args: A) => void): FrameCoalescer<A> {
  const latest = useRef(run);
  latest.current = run;
  const coalescer = useMemo(() => createFrameCoalescer((...args: A) => latest.current(...args)), []);
  useEffect(() => coalescer.cancel, [coalescer]);
  return coalescer;
}

/**
 * One layout measurement per drag: `get` measures on first use (and again after a scroll, wheel zoom or resize),
 * `release` ends the drag's snapshot. It is also released on unmount.
 */
export function useDragLayoutSnapshot<T>(measure: () => T): { get: () => T; release: () => void } {
  const snapshot = useRef<ReturnType<typeof createLayoutSnapshot<T>> | undefined>(undefined);
  const latest = useRef(measure);
  latest.current = measure;
  const release = useMemo(
    () => () => {
      snapshot.current?.dispose();
      snapshot.current = undefined;
    },
    [],
  );
  const get = useMemo(() => () => (snapshot.current ??= createLayoutSnapshot(() => latest.current())).get(), []);
  useEffect(() => release, [release]);
  return { get, release };
}
