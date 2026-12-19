import { InspectorHistoryContext } from "./inspector-history";
import { sidePanelOverlayOpen } from "./side-panel-events";
import { Children, useContext, useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import { storageGet } from "./safe-storage";
import { phoneSheetActive, recentlyPressedDiagramElement, revealAboveSheet } from "./phone-inspector-sheet";
import { TABLET_QUERY } from "./breakpoints";
import { focusInspectorHeading, keyboardSelectionRecent, takeInspectorReturnTarget } from "./keyboard-selection-focus";

const WIDTH_KEY = "plantuml-ultimate.properties-width";
const clampWidth = (width: number) => Math.max(300, Math.min(600, Math.round(width)));
const draftFields = (panel: HTMLElement) =>
  panel.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
    panel.querySelector("form") ? "form input, form select, form textarea" : "input, select, textarea",
  );
const snapshot = (panel: HTMLElement) =>
  JSON.stringify(
    [...draftFields(panel)].map((field) => [field.type, field.value, "checked" in field ? field.checked : null]),
  );

/** Shared properties layout. Forms retain their own apply and validation handlers. */
export function InspectorPanel({
  children,
  invalidDraft = false,
  closeOnOutsideEscape = true,
  ...props
}: ComponentProps<"aside"> & { invalidDraft?: boolean; closeOnOutsideEscape?: boolean }) {
  const history = useContext(InspectorHistoryContext);
  const panel = useRef<HTMLElement>(null);
  const [commitState, setCommitState] = useState("Diagram updated");
  const [staged, setStaged] = useState(false);
  // The note only earns its space once something in this inspector session was edited.
  const [edited, setEdited] = useState(false);
  const refreshStatus = useRef<() => void>(() => {});
  const content = Children.toArray(children);
  useLayoutEffect(() => refreshStatus.current(), [invalidDraft]);
  const baseline = useRef("");
  const initialized = useRef(false);
  const touched = useRef(false);
  const invalidDraftRef = useRef(invalidDraft);
  invalidDraftRef.current = invalidDraft;
  const blockedPointer = useRef(false);
  const [width, setWidth] = useState(340);
  const dragStart = useRef<{ x: number; width: number } | undefined>(undefined);
  const setPanelWidth = (next: number, remember = false) => {
    const value = clampWidth(next);
    setWidth(value);
    panel.current?.closest<HTMLElement>(".app")?.style.setProperty("--properties-width", `${value}px`);
    if (remember) {
      try {
        localStorage.setItem(WIDTH_KEY, String(value));
      } catch {
        /* Resizing works without persistence. */
      }
    }
  };
  useLayoutEffect(() => {
    const element = panel.current;
    if (!element) return;
    const previousFocus = document.activeElement;
    const app = element.closest(".app");
    const focusFallback = app?.querySelector<HTMLElement>(".workspace");
    if (!initialized.current) {
      baseline.current = snapshot(element);
      initialized.current = true;
    }
    const stored = Number(storageGet(WIDTH_KEY));
    const initialWidth = Number.isFinite(stored) && stored >= 300 ? clampWidth(stored) : 340;
    setWidth(initialWidth);
    element.closest<HTMLElement>(".app")?.style.setProperty("--properties-width", `${initialWidth}px`);
    const isStaged = () =>
      Boolean(element.querySelector('form button[type="submit"]')) ||
      [...element.querySelectorAll("button")].some((button) => button.textContent?.trim() === "Apply");
    const isInvalid = () =>
      invalidDraftRef.current ||
      [...draftFields(element)].some((field) => !field.validity.valid || field.getAttribute("aria-invalid") === "true");
    const refresh = () => {
      setStaged(isStaged());
      setCommitState(
        isInvalid()
          ? "Invalid changes — correct the highlighted fields"
          : touched.current && baseline.current !== snapshot(element)
            ? "Unapplied changes"
            : "Diagram updated",
      );
    };
    refreshStatus.current = refresh;
    refresh();
    // This listener sits below React's root listener, so it sees an input or change first. A microtask would then run
    // between that and React's own handling of the event, and the status update it makes is flushed synchronously
    // there (it is made inside a discrete event). That render writes the controlled field's old value back over what
    // was just typed, and React then finds no change to report: the keystroke is lost. A task runs after React has
    // handled the event.
    const changed = (event: Event) =>
      window.setTimeout(() => {
        setEdited(true);
        const field = event.target;
        if (
          event.type === "change" &&
          !isStaged() &&
          !isInvalid() &&
          (field instanceof HTMLSelectElement || (field instanceof HTMLInputElement && field.type === "checkbox"))
        ) {
          baseline.current = snapshot(element);
          touched.current = false;
        }
        refresh();
      });
    const blurred = () => {
      const committedFields = snapshot(element);
      requestAnimationFrame(() => {
        if (!isStaged() && !isInvalid()) {
          baseline.current = committedFields;
          touched.current = baseline.current !== snapshot(element);
          if (touched.current) setEdited(true);
        }
        refresh();
      });
    };
    element.addEventListener("input", changed);
    element.addEventListener("change", changed);
    element.addEventListener("focusout", blurred);
    const needsReview = () => {
      if (!touched.current || baseline.current === snapshot(element)) return false;
      const staged =
        Boolean(element.querySelector('form button[type="submit"]')) ||
        [...element.querySelectorAll("button")].some((button) => button.textContent?.trim() === "Apply");
      const invalid = [...draftFields(element)].some(
        (field) => !field.validity.valid || field.getAttribute("aria-invalid") === "true",
      );
      return staged || invalid || invalidDraftRef.current;
    };
    const mayLeave = () => {
      if (!needsReview()) return true;
      if (!window.confirm("This panel has unapplied or invalid changes. Discard them and continue?")) return false;
      touched.current = false;
      return true;
    };
    const guard = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (event.type === "pointerdown") blockedPointer.current = false;
      if (event.type === "click" && blockedPointer.current) {
        blockedPointer.current = false;
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      // Browsing command categories does not leave or replace this inspector.
      if (target.closest(".ribbon-categories, .ribbon-collapse, .ribbon-group > summary")) return;
      const button = target.closest("button");
      const close =
        target.closest('header button[aria-label^="Close"]') ||
        (button?.closest(".inspector-actions") && /^(Close|Cancel)$/.test(button.textContent?.trim() ?? "")
          ? button
          : null);
      const leaving = !element.contains(target) || Boolean(close && element.contains(close));
      // Popovers/dialogs opened by a field remain usable; closing the properties panel is guarded separately.
      if (!leaving || target.closest(".modal-backdrop, .color-field-panel, .storage-details")) return;
      if (!mayLeave()) {
        if (event.type === "pointerdown") blockedPointer.current = true;
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (!closeOnOutsideEscape && !element.contains(event.target as Node)) return;
      // Modal dialogs, menus, and field popovers get first use of Escape.
      if (
        sidePanelOverlayOpen() ||
        document.querySelector(
          '.usecase-dragging-connection, .usecase-dragging-move, [data-keyboard-connecting="true"]',
        )
      )
        return;
      const close =
        element.querySelector<HTMLButtonElement>('header button[aria-label^="Close"]') ??
        [...element.querySelectorAll<HTMLButtonElement>(".inspector-actions button")].find(
          (button) => button.textContent?.trim() === "Close",
        );
      if (!close) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      close.click();
    };
    const unload = (event: BeforeUnloadEvent) => {
      if (needsReview()) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    const submitted = () =>
      requestAnimationFrame(() => {
        baseline.current = snapshot(element);
        touched.current = false;
        refresh();
      });
    const applied = (event: MouseEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest("button")?.textContent?.trim() === "Apply") submitted();
    };
    const guardShortcut = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        (sidePanelOverlayOpen() ||
          document.querySelector(
            '.usecase-dragging-connection, .usecase-dragging-move, [data-keyboard-connecting="true"]',
          ))
      )
        return;
      const target = event.target as Element | null;
      const outside = !element.contains(target);
      const closes =
        (event.key === "Escape" && outside) ||
        ((event.ctrlKey || event.metaKey) && ["w", "n", "o"].includes(event.key.toLowerCase()));
      const selects =
        outside &&
        target?.closest(".diagram") &&
        ["ArrowUp", "ArrowDown", "Enter", " ", "Delete", "Backspace"].includes(event.key);
      const textField = target?.closest("input, select, textarea, [contenteditable='true']");
      const historyChange =
        (!textField || outside) && (event.ctrlKey || event.metaKey) && ["z", "y"].includes(event.key.toLowerCase());
      if ((closes || selects || historyChange) && !mayLeave()) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    const guardPanelChange = (event: Event) => {
      if (!mayLeave()) event.preventDefault();
    };
    window.addEventListener("before-side-panel-change", guardPanelChange);
    window.addEventListener("keydown", guardShortcut, true);
    window.addEventListener("pointerdown", guard, true);
    window.addEventListener("click", guard, true);
    window.addEventListener("beforeunload", unload);
    // Handle before the source editor consumes Escape when selection leaves focus there.
    window.addEventListener("keydown", escape, true);
    element.addEventListener("submit", submitted);
    element.addEventListener("click", applied);
    if (typeof window.matchMedia === "function" && window.matchMedia(TABLET_QUERY).matches)
      element.querySelector<HTMLButtonElement>('header button[aria-label^="Close"]')?.focus();
    else if (keyboardSelectionRecent()) focusInspectorHeading();
    // On a phone the panel is a bottom sheet: keep the shape being edited in the part of the preview it leaves free.
    const revealed = (target: Element | null) => requestAnimationFrame(() => revealAboveSheet(target, element));
    const revealFocus = (event: FocusEvent) => {
      if (phoneSheetActive()) revealed(event.target as Element | null);
    };
    if (phoneSheetActive()) revealed(recentlyPressedDiagramElement(performance.now()) ?? previousFocus);
    document.addEventListener("focusin", revealFocus);
    return () => {
      document.removeEventListener("focusin", revealFocus);
      window.removeEventListener("before-side-panel-change", guardPanelChange);
      window.removeEventListener("keydown", guardShortcut, true);
      window.removeEventListener("pointerdown", guard, true);
      window.removeEventListener("click", guard, true);
      window.removeEventListener("beforeunload", unload);
      window.removeEventListener("keydown", escape, true);
      element.removeEventListener("input", changed);
      element.removeEventListener("change", changed);
      element.removeEventListener("focusout", blurred);
      refreshStatus.current = () => {};
      element.removeEventListener("submit", submitted);
      element.removeEventListener("click", applied);
      // Source updates and selection changes can replace a panel. Restore its
      // opener only after a real close, so Apply and panel transitions keep focus.
      queueMicrotask(() => {
        const replacement = [...document.querySelectorAll<HTMLElement>(".task-inspector")].some(
          (item) => !item.hidden && item.style.display !== "none",
        );
        if (!replacement && (element.contains(document.activeElement) || document.activeElement === document.body)) {
          const target =
            takeInspectorReturnTarget() ??
            (previousFocus instanceof HTMLElement && previousFocus.isConnected
              ? previousFocus.closest(".command-ribbon") && previousFocus.closest("[hidden]")
                ? (app?.querySelector<HTMLElement>('.ribbon-categories [aria-selected="true"]') ?? focusFallback)
                : previousFocus
              : focusFallback);
          // A compact group may have closed while its inspector was in use.
          const group = target?.closest<HTMLDetailsElement>("details.ribbon-group");
          if (group && !target?.closest("[hidden]")) group.open = true;
          target?.focus({ preventScroll: true });
        }
      });
    };
  }, [closeOnOutsideEscape]);
  return (
    <aside
      {...props}
      ref={panel}
      onInputCapture={() => {
        touched.current = true;
      }}
      onChangeCapture={() => {
        touched.current = true;
      }}
    >
      <div
        className="inspector-resize"
        role="separator"
        aria-label="Properties panel width"
        aria-orientation="vertical"
        aria-valuemin={300}
        aria-valuemax={600}
        aria-valuenow={width}
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            setPanelWidth(width + (event.key === "ArrowLeft" ? 16 : -16), true);
          }
        }}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          dragStart.current = { x: event.clientX, width };
        }}
        onPointerMove={(event) => {
          if (dragStart.current) setPanelWidth(dragStart.current.width + dragStart.current.x - event.clientX);
        }}
        onPointerUp={(event) => {
          if (dragStart.current) {
            setPanelWidth(dragStart.current.width + dragStart.current.x - event.clientX, true);
            dragStart.current = undefined;
          }
        }}
        onPointerCancel={() => {
          dragStart.current = undefined;
        }}
      />
      {content[0]}
      <p
        className={`inspector-commit-status${edited ? "" : " is-idle"}`}
        role="status"
        aria-label="Property commit status"
      >
        {edited ? (
          <>
            <strong>{commitState}</strong>
            {!staged && history && (
              <button
                type="button"
                disabled={!history.canUndo || commitState !== "Diagram updated"}
                title="Undo the last diagram change"
                onClick={() => history.undo()}
              >
                Undo last change
              </button>
            )}
            <span className="inspector-commit-hint">
              {staged
                ? "Apply commits changes to the diagram. Closing asks before discarding drafts."
                : commitState === "Diagram updated"
                  ? "Save writes the file."
                  : "Text applies when you leave the field."}
            </span>
          </>
        ) : (
          <span className="inspector-commit-hint">
            {staged ? "Apply changes together." : "Changes apply as you edit."}
          </span>
        )}
      </p>
      {content.slice(1)}
    </aside>
  );
}
