/**
 * The ids of the diagram kinds, in display order. This is the one bare list: the portable file format, workspace
 * backups, shortcuts, personal starters and the review-core registry all derive from it. A plain array and a
 * function, not a module-level Set or Map, so lazily loaded modules stay tree-shakeable (6 December learning).
 */
export const DIAGRAM_KIND_ORDER = [
  "sequence",
  "gantt",
  "c4",
  "state",
  "mindmap",
  "wbs",
  "kanban",
  "class",
  "usecase",
  "activity",
  "component",
  "plantuml",
] as const;

export type DiagramKind = (typeof DIAGRAM_KIND_ORDER)[number];

/** A work breakdown: WBS, or a Kanban board, whose lines are those of a WBS. Only these can be linked to a Gantt. */
export const isBreakdownKind = (kind: unknown): boolean => kind === "wbs" || kind === "kanban";

/** True for one of the kind ids. Inherited names such as `constructor` are not kinds. */
export function isDiagramKind(value: unknown): value is DiagramKind {
  return typeof value === "string" && (DIAGRAM_KIND_ORDER as readonly string[]).includes(value);
}
