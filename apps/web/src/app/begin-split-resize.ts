import type { PointerEvent } from "react";

interface SplitResizeOptions {
  taskViewActive: boolean;
  setTaskTablePercent: (percent: number) => void;
  updateSplitPercent: (percent: number) => void;
}

/** Starts dragging the divider between the code pane and the diagram: tracks the pointer until it is released. */
export function beginSplitResize(event: PointerEvent<HTMLDivElement>, options: SplitResizeOptions) {
  const root = event.currentTarget.parentElement;
  if (!root) return;
  event.currentTarget.setPointerCapture(event.pointerId);
  const move = (moveEvent: globalThis.PointerEvent) => {
    const rect = root.getBoundingClientRect();
    const percent = Math.min(80, Math.max(20, ((moveEvent.clientX - rect.left) / rect.width) * 100));
    if (options.taskViewActive) options.setTaskTablePercent(percent);
    else options.updateSplitPercent(percent);
  };
  const end = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", end);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", end);
}
