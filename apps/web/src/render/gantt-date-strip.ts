/**
 * The Gantt date strips (the day numbers above and below the chart) are one tab stop each. Inside a strip the arrow
 * keys, Home and End move between days and the tab stop follows the focus (a roving tabindex), so a plan of any length
 * costs a keyboard user at most two Tab presses before the first task bar.
 */
const STRIPS = ["top", "bottom"] as const;

const cellsOf = (root: ParentNode, header: string) => [
  ...root.querySelectorAll<SVGElement>(`[data-timeline-header="${header}"][data-timeline-date]`),
];

/** Makes the first day of each strip the strip's only tab stop. Safe to call again after cells are added. */
export function rovingDateStrip(root: ParentNode) {
  for (const header of STRIPS) {
    const cells = cellsOf(root, header);
    const current = cells.find((cell) => cell.getAttribute("tabindex") === "0") ?? cells[0];
    for (const cell of cells) cell.setAttribute("tabindex", cell === current ? "0" : "-1");
  }
}

/** Moves focus along a date strip for Left, Right, Home and End. Returns whether the key was handled. */
export function moveDateStripFocus(event: { key: string; target: EventTarget | null; preventDefault(): void }) {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return false;
  const cell = (event.target as Element | null)?.closest?.<SVGElement>("[data-timeline-header][data-timeline-date]");
  const root = cell?.closest("svg");
  const header = cell?.getAttribute("data-timeline-header");
  if (!cell || !root || !header) return false;
  const cells = cellsOf(root, header);
  const index = cells.indexOf(cell);
  const next =
    event.key === "Home"
      ? 0
      : event.key === "End"
        ? cells.length - 1
        : Math.min(cells.length - 1, Math.max(0, index + (event.key === "ArrowRight" ? 1 : -1)));
  event.preventDefault();
  for (const item of cells) item.setAttribute("tabindex", item === cells[next] ? "0" : "-1");
  cells[next]?.focus();
  return true;
}

/**
 * Toggles the selection markers on the live preview elements. Forecast marks carry their own data-selected state from
 * the overlay and are deliberately left alone. Task bars are toggle buttons, so they also expose aria-pressed.
 */
export function markGanttSelection(
  root: ParentNode,
  selectedTaskIds: Iterable<string>,
  selectedDependencyIndex: number | undefined,
) {
  root
    .querySelectorAll("[data-task-id][data-selected], [data-dependency-index][data-selected]")
    .forEach((element) => element.removeAttribute("data-selected"));
  root.querySelectorAll(".interaction-task[role='button']").forEach((bar) => bar.setAttribute("aria-pressed", "false"));
  for (const taskId of selectedTaskIds) {
    const task = root.querySelector(`[data-task-id="${CSS.escape(taskId)}"]`);
    task?.setAttribute("data-selected", "true");
    root
      .querySelector(`.interaction-task[data-task-id="${CSS.escape(taskId)}"][role='button']`)
      ?.setAttribute("aria-pressed", "true");
  }
  if (selectedDependencyIndex !== undefined)
    root
      .querySelector(`[data-dependency-index="${CSS.escape(String(selectedDependencyIndex))}"]`)
      ?.setAttribute("data-selected", "true");
}
