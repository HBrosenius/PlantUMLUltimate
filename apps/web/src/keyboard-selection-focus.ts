import { diagramFocusSelector } from "./app/diagram-focus";

/**
 * Pressing Enter or Space on a diagram element selects it. Selection reveals the element's source in the code editor,
 * which used to take focus, so a keyboard user landed in the source instead of in the inspector that just opened.
 * Pointer selection keeps that behaviour (the editor jump is deliberate there); a keyboard selection sends focus to the
 * inspector heading, and Escape from the inspector returns it to the element.
 */
const WINDOW_MS = 1500;

let lastKey: { target: Element; selector: string | undefined } | undefined;
// When the latest key press was Enter or Space on a diagram element; any other key or a pointer press ends it.
let armedAt: number | undefined;
if (typeof document !== "undefined") {
  document.addEventListener(
    "keydown",
    (event) => {
      armedAt = undefined;
      if ((event.key !== "Enter" && event.key !== " ") || !(event.target instanceof Element)) return;
      if (!event.target.closest(".diagram") || event.target.closest("[data-timeline-date]")) return;
      lastKey = { target: event.target, selector: diagramFocusSelector(event.target) };
      armedAt = event.timeStamp;
    },
    true,
  );
  document.addEventListener("pointerdown", () => (armedAt = undefined), true);
}

/** True while an inspector that has just opened or updated is the result of Enter or Space on a diagram element. */
export const keyboardSelectionRecent = () => armedAt !== undefined && performance.now() - armedAt < WINDOW_MS;

// Set while focus sits in an inspector that a keyboard selection opened; any pointer press ends it.
let returnPending = false;
if (typeof document !== "undefined") document.addEventListener("pointerdown", () => (returnPending = false), true);

/**
 * The diagram element to give focus back to when the inspector a keyboard selection opened closes (Escape or Close),
 * if it is still (or again) on the page. Asking consumes it.
 */
export function takeInspectorReturnTarget(): HTMLElement | SVGElement | undefined {
  const pending = returnPending;
  returnPending = false;
  if (!pending || !lastKey) return undefined;
  const found = lastKey.target.isConnected
    ? lastKey.target
    : lastKey.selector
      ? document.querySelector(lastKey.selector)
      : undefined;
  return (found ?? undefined) as HTMLElement | SVGElement | undefined;
}

const visible = (element: HTMLElement) => !element.hidden && element.getClientRects().length > 0;

/** Focuses the open inspector's heading (or its close button), waiting a few frames for it to appear. */
export function focusInspectorHeading(frames = 12) {
  requestAnimationFrame(() => {
    const inspector = [...document.querySelectorAll<HTMLElement>("aside.task-inspector")].filter(visible).at(-1);
    if (!inspector) {
      if (frames > 0) focusInspectorHeading(frames - 1);
      return;
    }
    if (inspector.contains(document.activeElement)) return;
    const heading = inspector.querySelector<HTMLElement>("header strong, header h2, header h3");
    const target = heading ?? inspector.querySelector<HTMLElement>("header button");
    if (heading) heading.tabIndex = -1;
    target?.focus({ preventScroll: true });
    returnPending = true;
  });
}

/** Reveal-in-source focus: the editor, except after a keyboard selection on the diagram, which goes to the inspector. */
export function focusEditorOrInspector(editor: { focus(): void }) {
  if (keyboardSelectionRecent()) focusInspectorHeading();
  else editor.focus();
}
