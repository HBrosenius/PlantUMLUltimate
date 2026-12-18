import { memo, type ReactElement } from "react";
import { useStableActions } from "./use-stable-value";

/**
 * Memoises a component whose callers pass many callbacks that are recreated on every render. The wrapper gives each
 * function prop one identity (it always calls the latest function), so `memo` skips a render unless a non-function
 * prop really changed. The wrapper itself is cheap and renders with its caller.
 *
 * Only for components that call their function props from event handlers and effects, or whose output follows
 * the data props. A render prop (a function the component calls while rendering, whose result depends on values the
 * caller does not also pass as props) would be skipped when only its closure changed, so such a component must not
 * use this wrapper.
 */
export function memoStable<P extends object>(Inner: (props: P) => ReactElement | null) {
  const Memoised = memo(Inner);
  function MemoStable(props: P) {
    return <Memoised {...useStableActions(props)} />;
  }
  MemoStable.displayName = `memoStable(${Inner.name || "Component"})`;
  return MemoStable;
}
