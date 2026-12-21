import { memo, useEffect, useMemo, useRef, useState } from "react";
import { kindUi } from "./diagram-kinds";
import { runKindAction, type KindActionHandlers } from "./kind-ui-types";
import { diagramAcceptsIcons } from "./icon-picker";
import { optionShortcut } from "./platform-shortcuts";
import type { DiagramKind } from "./model";

function AddMenuView({
  diagramKind,
  disabled = false,
  inline = false,
  actions,
  stateHasComposite = false,
}: {
  diagramKind: DiagramKind;
  disabled?: boolean | undefined;
  inline?: boolean;
  /** Handlers for the items; pass a stable object (the items are data from the kind registry). */
  actions: KindActionHandlers;
  /** History and the border points belong to a composite, so they are offered only when the diagram has one. */
  stateHasComposite?: boolean;
}) {
  const items = useMemo(
    () => kindUi(diagramKind).menus.add({ kind: diagramKind, stateHasComposite }),
    [diagramKind, stateHasComposite],
  );
  // An item that opens a panel (the Gantt closed days) marks the menu so outside-click handling leaves the panel open.
  const opensInspector = items.some((item) => "action" in item && item.action === "closed-day");
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  const close = (restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) requestAnimationFrame(() => trigger.current?.focus());
  };
  const run = (action: () => void) => {
    if (!inline) trigger.current?.focus();
    close();
    action();
  };

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) close();
    };
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close(true);
      }
    };
    window.addEventListener("pointerdown", dismiss);
    window.addEventListener("keydown", keyboard);
    return () => {
      window.removeEventListener("pointerdown", dismiss);
      window.removeEventListener("keydown", keyboard);
    };
  }, [open]);

  const focusMenuItem = (direction: 1 | -1) => {
    const items = [...(root.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
    if (!items.length) return;
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(current + direction + items.length) % items.length]?.focus();
  };

  return (
    <div
      className={inline ? "ribbon-insert" : "application-menu"}
      ref={root}
      data-inspector-trigger={opensInspector || undefined}
    >
      {!inline && (
        <button
          ref={trigger}
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          disabled={disabled}
          title={disabled ? "Viewing only" : undefined}
          onClick={() => setOpen((value) => !value)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setOpen(true);
              requestAnimationFrame(() => root.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus());
            }
          }}
        >
          Add
        </button>
      )}
      {(inline || open) && (
        <div
          className={inline ? "ribbon-insert-actions" : "application-menu-panel"}
          role={inline ? "group" : "menu"}
          aria-label={inline ? "New diagram elements" : "Add"}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              focusMenuItem(event.key === "ArrowDown" ? 1 : -1);
            }
          }}
        >
          {items.length ? (
            items.map((item) => (
              <button
                key={item.id}
                aria-keyshortcuts={item.key ? `Alt+${item.key}` : undefined}
                role={inline ? undefined : "menuitem"}
                disabled={disabled}
                title={disabled ? "Viewing only" : undefined}
                onClick={() => run(() => runKindAction(item, actions))}
              >
                <span>{item.label}</span>
                {item.key && <kbd aria-hidden="true">{optionShortcut(item.key)}</kbd>}
              </button>
            ))
          ) : (
            <button role={inline ? undefined : "menuitem"} disabled title="Edit this diagram in the source">
              <span>No insert tools for this diagram</span>
            </button>
          )}
          {diagramAcceptsIcons(diagramKind) && (
            <button
              role={inline ? undefined : "menuitem"}
              disabled={disabled}
              title={disabled ? "Viewing only" : undefined}
              onClick={() => run(() => actions.openDialog({ kind: "insert-icon" }))}
            >
              <span>Icon…</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Skips re-rendering while its props are unchanged; callers pass stable handlers. */
export const AddMenu = memo(AddMenuView);
