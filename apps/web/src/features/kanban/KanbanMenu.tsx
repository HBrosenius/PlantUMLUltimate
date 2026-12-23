/** The context menu of a board. It is rendered into `.app`, out of the zoomed and scrolled preview. */
import { useEffect, useRef } from "react";
import { useMenuInViewport } from "../../use-menu-in-viewport";
import type { PreviewMenuItem } from "../../PreviewToolbar";

export interface BoardMenuState {
  id: string | undefined;
  x: number;
  y: number;
  /** Takes focus back when the menu is left without choosing. */
  opener: SVGElement | undefined;
}

export function BoardMenu({
  state,
  items,
  onClose,
}: {
  state: BoardMenuState;
  items: readonly PreviewMenuItem[];
  onClose(): void;
}) {
  const { ref: menu, style } = useMenuInViewport<HTMLDivElement>(state.x, state.y);
  const close = useRef(onClose);
  close.current = onClose;
  const enabled = () => [...(menu.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
  useEffect(() => {
    enabled()[0]?.focus({ preventScroll: true });
    // Only when the menu opens, or moves to another item.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node)) close.current();
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [menu]);
  return (
    <div
      ref={menu}
      style={style}
      className="tab-menu kanban-menu"
      role="menu"
      aria-label="Board actions"
      data-inspector-trigger
      onKeyDown={(event) => {
        if (event.key === "Escape" || event.key === "Tab") {
          event.preventDefault();
          event.stopPropagation();
          state.opener?.focus();
          onClose();
          return;
        }
        const buttons = enabled();
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next = {
          ArrowDown: (at + 1) % buttons.length,
          ArrowUp: (at - 1 + buttons.length) % buttons.length,
          Home: 0,
          End: buttons.length - 1,
        }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        buttons[next]?.focus();
      }}
    >
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          disabled={item.disabled}
          onClick={() => {
            // Focus goes back first, so that what the item opens can return it there.
            state.opener?.focus();
            onClose();
            item.run();
          }}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
