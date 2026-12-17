import type { KeyboardEvent, PointerEvent } from "react";

const SPLIT_MIN = 20;
const SPLIT_MAX = 80;
const SPLIT_STEP = 5;

export function SplitDivider({
  label,
  percent,
  onChange,
  onPointerDown,
}: {
  label: string;
  /** Share of the width given to the first pane, 20 to 80. */
  percent: number;
  onChange: (next: number) => void;
  onPointerDown: (event: PointerEvent<HTMLDivElement>) => void;
}) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const next =
      event.key === "Home"
        ? SPLIT_MIN
        : event.key === "End"
          ? SPLIT_MAX
          : Math.max(SPLIT_MIN, Math.min(SPLIT_MAX, percent + (event.key === "ArrowLeft" ? -SPLIT_STEP : SPLIT_STEP)));
    if (next !== percent) onChange(next);
  };
  return (
    <div
      className="divider"
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      tabIndex={0}
      aria-valuenow={Math.round(percent)}
      aria-valuemin={SPLIT_MIN}
      aria-valuemax={SPLIT_MAX}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
    />
  );
}
