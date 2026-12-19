import { useInsertionEffect, useRef } from "react";

type Fn = (...args: unknown[]) => unknown;

/** What one stabilised object remembers between renders. */
interface Stabiliser<T> {
  latest: T;
  wrappers: Map<string, Fn>;
  previous: T | undefined;
}

const newStabiliser = <T>(latest: T): Stabiliser<T> => ({ latest, wrappers: new Map(), previous: undefined });

/** The stable view of `latest`: the previous object while only functions were recreated, otherwise a new one. */
function stabilise<T extends object>(state: Stabiliser<T>, latest: T): T {
  const source = latest as Record<string, unknown>;
  const before = state.previous as Record<string, unknown> | undefined;
  const keys = Object.keys(source);
  const same =
    before !== undefined &&
    keys.length === Object.keys(before).length &&
    keys.every((key) =>
      typeof source[key] === "function"
        ? typeof before[key] === "function"
        : key in before && Object.is(before[key], source[key]),
    );
  if (same) return state.previous as T;
  const next: Record<string, unknown> = {};
  for (const key of keys) {
    const value = source[key];
    if (typeof value !== "function") {
      next[key] = value;
      continue;
    }
    let wrapper = state.wrappers.get(key);
    if (!wrapper) {
      wrapper = (...args) => (state.latest as Record<string, Fn | undefined>)[key]?.(...args);
      state.wrappers.set(key, wrapper);
    }
    next[key] = wrapper;
  }
  state.previous = next as T;
  return state.previous;
}

/**
 * Gives an object of actions and data a stable shape. Each function member keeps one identity for the life of the
 * component and always calls the latest version of that function; every other member is passed through as is. The
 * returned object keeps its identity until a non-function member changes, so a memoised component that receives it
 * re-renders for new data but not because an action was recreated. The edit actions close over the source and the
 * parsed document, which change on every keystroke, so they would otherwise defeat `memo` on each render.
 *
 * The latest functions are set while rendering, so a child that calls one during its own render sees the current
 * closure, and again in an insertion effect, which runs before any layout effect or event handler of the commit, so
 * a stable wrapper never calls a stale closure from an event handler.
 */
export function useStableActions<T extends object>(latest: T): T {
  const state = useRef<Stabiliser<T>>(undefined as unknown as Stabiliser<T>);
  state.current ??= newStabiliser(latest);
  const current = state.current;
  // A memoised child that re-renders calls these functions while rendering, before any effect of this commit has
  // run, so the latest version is also set here. If React drops this render (Suspense, a deferred value), the
  // wrappers call the dropped render's functions until the next commit, whose insertion effect sets them again.
  current.latest = latest;
  useInsertionEffect(() => {
    current.latest = latest;
  });
  return stabilise(current, latest);
}

/** `useStableActions` for each object of a list (such as menu items), matched by position. */
export function useStableList<T extends object>(items: T[]): T[] {
  const states = useRef<Stabiliser<T>[]>([]);
  const previous = useRef<T[] | undefined>(undefined);
  const stable = items.map((item, index) => {
    const state = (states.current[index] ??= newStabiliser(item));
    state.latest = item;
    return stabilise(state, item);
  });
  useInsertionEffect(() => {
    items.forEach((item, index) => {
      states.current[index]!.latest = item;
    });
  });
  const before = previous.current;
  if (before && before.length === stable.length && stable.every((item, index) => item === before[index])) return before;
  previous.current = stable;
  return stable;
}

/**
 * Returns the previous object while every member is still `Object.is`-equal, so a controller that a hook rebuilds on
 * each render keeps one identity until a member really changes.
 */
export function useShallowStable<T extends object>(value: T): T {
  const previous = useRef(value);
  const before = previous.current as Record<string, unknown>;
  const next = value as Record<string, unknown>;
  const keys = Object.keys(next);
  const same = keys.length === Object.keys(before).length && keys.every((key) => Object.is(before[key], next[key]));
  if (!same) previous.current = value;
  return previous.current;
}

/** Returns the previous map while the new one has the same keys and identical values. */
export function useStableMap<T>(value: ReadonlyMap<string, T>): ReadonlyMap<string, T> {
  const previous = useRef(value);
  if (
    previous.current.size !== value.size ||
    [...value].some(([key, item]) => !previous.current.has(key) || previous.current.get(key) !== item)
  )
    previous.current = value;
  return previous.current;
}

/** Returns the previous set while the new one has the same members. */
export function useStableSet(value: ReadonlySet<string>): ReadonlySet<string> {
  const previous = useRef(value);
  if (previous.current.size !== value.size || [...value].some((item) => !previous.current.has(item)))
    previous.current = value;
  return previous.current;
}
