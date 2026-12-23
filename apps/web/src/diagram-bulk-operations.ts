import { deleteC4Items } from "./diagram-bulk-c4";
import { deleteMindmapItems, setMindmapItemsBoxless, setMindmapItemsSide } from "./diagram-bulk-mindmap";
import {
  endLine,
  mergeRanges,
  replaceRanges,
  type BulkDiagramKind,
  type DiagramBulkItem,
  type DiagramClipboard,
  type Range,
} from "./diagram-bulk-shared";
import { deleteStateItems } from "./diagram-bulk-state";
import { diagramTagSuffix } from "./diagram-tags";
import { kindUi } from "./diagram-kinds";
import type { KindBulk } from "./kind-analysis-types";

export type { BulkDiagramKind, DiagramBulkItem, DiagramClipboard } from "./diagram-bulk-shared";
export { deleteC4Items, deleteMindmapItems, deleteStateItems, setMindmapItemsBoxless, setMindmapItemsSide };

/** The kind's bulk slot, or undefined for the kinds without bulk operations (Gantt and the generic kind). */
const bulkOf = (kind: BulkDiagramKind): KindBulk | undefined => {
  const slot = kindUi(kind).analysis.bulk;
  return slot === "none" ? undefined : slot;
};

/** Catalog of semantic hit targets; ranges come from the same parsers as the editors (the kind's `bulk.items`). */
export function diagramBulkItems(kind: BulkDiagramKind, source: string): DiagramBulkItem[] {
  return bulkOf(kind)?.items(source) ?? [];
}

function styleLine(text: string, value: string, mode: "color" | "stereotype") {
  const lineEnd = text.indexOf("\n");
  const first = lineEnd < 0 ? text : text.slice(0, lineEnd);
  const suffix = lineEnd < 0 ? "" : text.slice(lineEnd);
  const masked = first.replace(/"(?:[^"\\]|\\.)*"/g, (token) => " ".repeat(token.length));
  const boundary = /\s*\{|\s+order\s+-?\d+|\s+:\s|\s+'/.exec(masked);
  const at = boundary?.index ?? first.length;
  const tokens = /"(?:[^"\\]|\\.)*"|<<[^>]*>>|#[\w;:.-]+/g;
  const before = first
    .slice(0, at)
    .replace(tokens, (token) => {
      if (token.startsWith('"')) return token;
      if (mode === "stereotype" && token.startsWith("<<")) return "";
      if (mode === "color" && token.startsWith("#")) return "";
      return token;
    })
    .trimEnd();
  const after = first.slice(at);
  const token = value ? (mode === "color" ? value : `<<${value}>>`) : "";
  return `${before}${token ? ` ${token}` : ""}${after}${suffix}`;
}
export function changeDiagramItems(
  kind: BulkDiagramKind,
  source: string,
  keys: readonly string[],
  mode: "color" | "stereotype" | "tags",
  raw: string,
): { source: string; applied: number; skipped: number } {
  const value = raw.trim();
  const bulk = bulkOf(kind);
  if (mode === "tags") {
    if (!bulk?.changeTags) return { source, applied: 0, skipped: keys.length };
    if (/["\r\n]/.test(value)) throw new Error("Enter tags without quotes or line breaks.");
    return bulk.changeTags(source, keys, value);
  }
  if (mode === "color" && value && !/^#?[a-zA-Z0-9_]+(?:[;-][a-zA-Z0-9_]+)*$/.test(value))
    throw new Error("Enter a color name or hex color.");
  if (mode === "stereotype" && /[<>\r\n]/.test(value))
    throw new Error("Enter a stereotype without brackets or line breaks.");
  const color = value && !value.startsWith("#") ? `#${value}` : value;
  const selected = diagramBulkItems(kind, source).filter((item) => keys.includes(item.key) && item[mode]);
  if (bulk?.restyle) return bulk.restyle(source, selected, keys.length, mode, value, color);
  if (bulk?.materialize) {
    const materialized = bulk.materialize(source, selected, mode, value, color);
    if (materialized !== source) return changeDiagramItems(kind, materialized, keys, mode, raw);
  }
  const edits = selected.map((item) => {
    if (mode === "stereotype" && bulk?.stereotype) {
      const next = bulk.stereotype(source, item, value);
      return { ...item.range, text: next.slice(item.range.from, next.length - (source.length - item.range.to)) };
    }
    if (mode === "color" && item.changeColor) {
      const next = item.changeColor(color);
      // Operations used here only change this item's own statement.
      return { ...item.range, text: next.slice(item.range.from, next.length - (source.length - item.range.to)) };
    }
    return {
      ...item.range,
      text: styleLine(source.slice(item.range.from, item.range.to), mode === "color" ? color : value, mode),
    };
  });
  return { source: replaceRanges(source, edits), applied: selected.length, skipped: keys.length - selected.length };
}

export function copyDiagramItems(
  kind: BulkDiagramKind,
  source: string,
  keys: readonly string[],
): DiagramClipboard | undefined {
  const bulk = bulkOf(kind);
  const items = diagramBulkItems(kind, source);
  const selected = items.filter((item) => keys.includes(item.key));
  if (!selected.length) return undefined;
  bulk?.copyGuard?.(selected);
  if (bulk?.copyWhole) return bulk.copyWhole(source, selected);
  const plan = bulk?.copyPlan?.(source, selected);
  const implicit = plan?.implicit ?? [];
  let ranges = mergeRanges(
    selected
      .filter((item) => !implicit.some((element) => element.id === item.id))
      .map((item) => endLine(source, item.copyRange)),
  );
  const includes = (range: Range) => ranges.some((part) => range.from >= part.from && range.to <= part.to);
  if (plan) ranges = plan.related(ranges, includes);
  return {
    kind,
    text: [...implicit.map((item) => item.text), ...ranges.map((range) => source.slice(range.from, range.to).trimEnd())]
      .join("\n")
      .replace(/\r\n/g, "\n"),
  };
}

export function pasteDiagramItems(
  kind: BulkDiagramKind,
  source: string,
  clipboard: DiagramClipboard,
  parentId?: string,
) {
  if (kind !== clipboard.kind) throw new Error("Paste into a diagram of the same type.");
  const bulk = bulkOf(kind);
  bulk?.pasteGuard?.(source);
  const suffix = diagramTagSuffix(kind);
  const envelope = (text: string) => `@start${suffix}\n${text}\n@end${suffix}`;
  let fragment = envelope(clipboard.text);
  const occurrences = (text: string) => bulk?.occurrences(text) ?? [];
  const existing = occurrences(source);
  const copied = occurrences(fragment);
  const taken = new Set([...existing, ...copied].map((item) => item.value.toLowerCase()));
  const edits: Array<Range & { text: string }> = [];
  const declarations = copied.filter((item) => item.role === "declaration");
  const renames = new Map<string, string>();
  for (const item of declarations) {
    // Aliased display names are allowed to repeat; identity aliases must be unique.
    const alias = "declaration" in item && item.declaration === "alias";
    const hasAlias = declarations.some(
      (other) => other.key === item.key && "declaration" in other && other.declaration === "alias",
    );
    if (!alias && hasAlias) continue;
    if (!existing.some((other) => other.value.toLowerCase() === item.value.toLowerCase())) continue;
    const separator = alias || !item.value.includes(" ") ? "_" : " ";
    let next = `${item.value}${separator}copy`;
    for (let n = 2; taken.has(next.toLowerCase()); n++) next = `${item.value}${separator}copy${separator}${n}`;
    taken.add(next.toLowerCase());
    renames.set(`${item.kind}:${item.key}`, next);
  }
  for (const item of copied) {
    const next = renames.get(`${item.kind}:${item.key}`);
    if (
      !next ||
      (item.role === "declaration" &&
        "declaration" in item &&
        item.declaration === "label" &&
        declarations.some((other) => other.key === item.key && "declaration" in other && other.declaration === "alias"))
    )
      continue;
    edits.push({ ...item.range, text: next });
  }
  fragment = replaceRanges(fragment, edits);
  let block = fragment.slice(fragment.indexOf("\n") + 1, fragment.lastIndexOf("\n"));
  let at = /^\s*@end(?:uml|wbs|kanban|mindmap)\b/im.exec(source)?.index ?? source.length;
  if (bulk?.pasteTree) {
    const { parse, rootsAllowed } = bulk.pasteTree;
    const doc = parse(source);
    const pasted = parse(envelope(block));
    const minimum = Math.min(...pasted.nodes.map((item) => item.depth));
    // Copied mindmap roots pasted with no node to go under become new roots at the end; anything
    // else goes under the given node, or under the first root.
    const asRoots = rootsAllowed && !parentId && minimum === 1;
    const parent = asRoots ? undefined : (doc.nodes.find((item) => item.id === parentId) ?? doc.roots[0]);
    const delta = parent ? parent.depth + 1 - minimum : 1 - minimum;
    block = block.replace(
      /^(\s*)(\*+|[+-]+)(?=\s|\[|\(|:|_)/gm,
      (_, indent: string, marker: string) => `${indent}${marker[0]!.repeat(Math.max(1, marker.length + delta))}`,
    );
    if (parent) at = endLine(source, parent.subtreeRange).to;
  }
  // Pasted lines follow the document's own line endings, so a CRLF file stays CRLF.
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  if (at > 0 && source[at - 1] === "\r" && source[at] === "\n") at++;
  block = block.replace(/\r?\n/g, newline);
  const prefix = at > 0 && source[at - 1] !== "\n" ? newline : "";
  const nextSource = source.slice(0, at) + prefix + block + newline + source.slice(at);
  const start = at + prefix.length;
  const keys = diagramBulkItems(kind, nextSource)
    .filter((item) => item.range.from >= start && item.range.from < start + block.length)
    .map((item) => item.key);
  return { source: nextSource, keys };
}
