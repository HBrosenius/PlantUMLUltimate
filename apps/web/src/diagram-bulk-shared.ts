import type { DiagramKind } from "./model";

/** Gantt has its own task selection and no bulk operations here. */
export type BulkDiagramKind = Exclude<DiagramKind, "gantt">;
export type Range = { from: number; to: number };
export interface DiagramBulkItem {
  key: string;
  id: string;
  attribute: string;
  label: string;
  range: Range;
  copyRange: Range;
  color: boolean;
  stereotype: boolean;
  /** Mindmap nodes only: the node can be drawn without a box, and deleted with its subtree. */
  boxless?: boolean;
  deletable?: boolean;
  /** C4 only: the element, boundary or relationship has a `$tags` argument that can be edited. */
  tags?: boolean;
  /** Mindmap nodes only: a direct child of a root in a document where branches have a side. */
  side?: boolean;
  changeColor?: (color: string) => string;
}
export interface DiagramClipboard {
  kind: BulkDiagramKind;
  text: string;
}
export const key = (attribute: string, id: string) => `${attribute}:${id}`;
export const endLine = (source: string, range: Range): Range => ({
  ...range,
  to: range.to + (source[range.to] === "\n" ? 1 : 0),
});

export function replaceRanges(source: string, edits: Array<Range & { text: string }>): string {
  return [...new Map(edits.map((edit) => [`${edit.from}:${edit.to}`, edit])).values()]
    .sort((a, b) => b.from - a.from)
    .reduce((text, edit) => text.slice(0, edit.from) + edit.text + text.slice(edit.to), source);
}
export function mergeRanges(ranges: Range[]): Range[] {
  const merged: Range[] = [];
  for (const range of ranges.sort((a, b) => a.from - b.from || b.to - a.to)) {
    const last = merged.at(-1);
    if (last && range.from <= last.to) last.to = Math.max(last.to, range.to);
    else merged.push({ ...range });
  }
  return merged;
}

/** A symbol a paste may have to rename: the shared shape of the per-kind symbol occurrences. */
export interface BulkOccurrence {
  kind: string;
  key: string;
  value: string;
  role: string;
  range: Range;
  declaration?: string | undefined;
}

/** Collects the hit targets of one parse: `add` appends an item for a parsed object under the given attribute. */
export function bulkCollector() {
  const items: DiagramBulkItem[] = [];
  const add = (
    attribute: string,
    item: { id: string; sourceRange: Range; label?: string; text?: string },
    color = true,
    stereotype = false,
    copyRange = item.sourceRange,
    changeColor?: (color: string) => string,
    range = item.sourceRange,
  ) => {
    items.push({
      key: key(attribute, item.id),
      id: item.id,
      attribute,
      label: item.label ?? item.text ?? item.id,
      range,
      copyRange,
      color,
      stereotype,
      ...(changeColor ? { changeColor } : {}),
    });
  };
  return { items, add };
}
