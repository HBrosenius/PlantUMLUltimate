import { PHONE_QUERY } from "./breakpoints";
/** Phone widths show the inspector as a bottom sheet (see styles/24-phone-inspector-sheet.css). */
export const PHONE_SHEET_QUERY = PHONE_QUERY;

export const phoneSheetActive = () =>
  typeof window.matchMedia === "function" && window.matchMedia(PHONE_SHEET_QUERY).matches;

const scrollParent = (start: Element) => {
  for (let node = start.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === "auto" || overflowY === "scroll") && node.scrollHeight > node.clientHeight) return node;
  }
  return undefined;
};

/**
 * Scrolls the selected diagram element into the part of the preview the sheet leaves free, so the shape being edited
 * stays visible. Does nothing when the element is already in that part or the preview cannot scroll that far.
 */
export function revealAboveSheet(target: Element | null, sheet: HTMLElement) {
  if (!phoneSheetActive() || !target || !target.closest(".diagram") || sheet.contains(target)) return;
  const parent = scrollParent(target);
  if (!parent) return;
  const free = parent.getBoundingClientRect();
  const top = free.top + 8;
  const bottom = Math.min(free.bottom, sheet.getBoundingClientRect().top) - 8;
  const box = target.getBoundingClientRect();
  if (box.top >= top && box.bottom <= bottom) return;
  // Centre the shape in the free band, or pin its top to the band when it is taller than the band.
  const wanted = box.height >= bottom - top ? top : top + (bottom - top - box.height) / 2;
  parent.scrollTop += box.top - wanted;
}

let lastPress: { target: Element; at: number } | undefined;
if (typeof document !== "undefined")
  document.addEventListener(
    "pointerdown",
    (event) => {
      if (event.target instanceof Element && event.target.closest(".diagram"))
        lastPress = { target: event.target, at: event.timeStamp };
    },
    true,
  );

/** The diagram element pressed just before an inspector opened for it, if any (selection is not always focus). */
export function recentlyPressedDiagramElement(now: number) {
  return lastPress && lastPress.target.isConnected && now - lastPress.at < 2000 ? lastPress.target : null;
}
