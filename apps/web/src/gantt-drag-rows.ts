// Task row bands a Gantt drag measures once at drag start (see createLayoutSnapshot in pointer-drag.ts).

export type TaskRow = { id: string; top: number; bottom: number };

/** The viewport band of every task bar, in document order, measured in one pass. */
export function measureTaskRows(svg: SVGSVGElement | null): TaskRow[] {
  return [...(svg?.querySelectorAll<SVGGElement>("[data-task-id]") ?? [])].flatMap((group) => {
    const rect = group.querySelector<SVGGraphicsElement>(".bar")?.getBoundingClientRect();
    const id = group.getAttribute("data-task-id");
    return rect && id ? [{ id, top: rect.top, bottom: rect.bottom }] : [];
  });
}

export function taskIdAtY(rows: TaskRow[], clientY: number, excludeId: string): string | undefined {
  let nearest: { id: string; distance: number } | undefined;
  for (const row of rows) {
    if (row.id === excludeId) continue;
    const distance = Math.abs(clientY - (row.top + row.bottom) / 2);
    if (!nearest || distance < nearest.distance) nearest = { id: row.id, distance };
  }
  return nearest?.id;
}

export function dividerDropAtY(
  rowBands: TaskRow[],
  clientY: number,
): { beforeTaskId?: string; afterTaskId?: string; screenY: number } | undefined {
  const seen = new Set<string>();
  const rows = rowBands.filter((row) => !seen.has(row.id) && seen.add(row.id)).sort((a, b) => a.top - b.top);
  if (!rows.length) return undefined;
  const slots: Array<{ beforeTaskId?: string; afterTaskId?: string; screenY: number }> = rows.map((row, index) => ({
    beforeTaskId: row.id,
    ...(index ? { afterTaskId: rows[index - 1]!.id } : {}),
    screenY: index ? (rows[index - 1]!.bottom + row.top) / 2 : row.top - 10,
  }));
  slots.push({ afterTaskId: rows.at(-1)!.id, screenY: rows.at(-1)!.bottom + 10 });
  return slots.sort((a, b) => Math.abs(clientY - a.screenY) - Math.abs(clientY - b.screenY))[0];
}

/** Scroll behaviour that respects prefers-reduced-motion. */
export const motionSafeBehavior = (): ScrollBehavior =>
  typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ? "auto"
    : "smooth";
