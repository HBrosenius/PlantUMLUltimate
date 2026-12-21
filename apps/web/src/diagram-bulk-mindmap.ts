import {
  deleteMindmapNode,
  isMirroredDirection,
  mindmapEditBlocker,
  mindmapSideBlocker,
  parseMindmap,
  setMindmapNodeBoxless,
  setMindmapNodeSide,
  updateMindmapNode,
  type MindmapNode,
} from "@plantuml-studio/diagram-mindmap";
import { bulkCollector, type DiagramBulkItem } from "./diagram-bulk-shared";
import type { BulkChange } from "./kind-analysis-types";

/** The hit targets of a mindmap: every node, with the flags the box, side and delete commands read. */
export function mindmapBulkItems(source: string): DiagramBulkItem[] {
  const { items, add } = bulkCollector();
  const doc = parseMindmap(source);
  const sidesApply = !isMirroredDirection(doc);
  for (const node of doc.nodes) {
    // A node written in Markdown form can only be edited as text.
    const editable = !mindmapEditBlocker(doc, node);
    add("data-mindmap-node-id", node, !node.markdown, !node.markdown, node.subtreeRange);
    const item = items[items.length - 1]!;
    item.boxless = !node.markdown;
    item.deletable = editable;
    item.side = sidesApply && !mindmapSideBlocker(source, doc, node);
  }
  return items;
}

/** A colour or stereotype change on the selected nodes, through the node edit so Markdown-free nodes stay intact. */
export function restyleMindmapNodes(
  source: string,
  selected: readonly DiagramBulkItem[],
  requested: number,
  mode: "color" | "stereotype",
  value: string,
  color: string,
): BulkChange {
  return changeMindmapNodes(
    source,
    selected.map((item) => item.id),
    requested,
    (node, current) =>
      updateMindmapNode(current, node, {
        label: node.label,
        ...(node.textColor ? { textColor: node.textColor } : {}),
        ...(node.link ? { link: node.link } : {}),
        ...(node.icon ? { icon: node.icon } : {}),
        ...(mode === "color"
          ? { ...(color ? { color } : {}), ...(node.stereotype ? { stereotype: node.stereotype } : {}) }
          : { ...(node.color ? { color: node.color } : {}), ...(value ? { stereotype: value } : {}) }),
      }),
  );
}

// Style edits keep every node on its own line, so the ids stay valid while the nodes are edited in turn.
export function changeMindmapNodes(
  source: string,
  ids: readonly string[],
  requested: number,
  edit: (node: MindmapNode, current: string) => string,
): { source: string; applied: number; skipped: number } {
  let current = source;
  let applied = 0;
  for (const id of ids) {
    const node = parseMindmap(current).nodes.find((item) => item.id === id);
    if (!node) continue;
    current = edit(node, current);
    applied++;
  }
  return { source: current, applied, skipped: requested - applied };
}

/** Draws every selected mindmap node without a box, or with one again. Markdown-form nodes are skipped. */
export function setMindmapItemsBoxless(
  source: string,
  keys: readonly string[],
  boxless: boolean,
): { source: string; applied: number; skipped: number } {
  const ids = mindmapBulkItems(source)
    .filter((item) => keys.includes(item.key) && item.boxless)
    .map((item) => item.id);
  return changeMindmapNodes(source, ids, keys.length, (node, current) => setMindmapNodeBoxless(current, node, boxless));
}

/**
 * Moves every selected mindmap branch to `side` in one edit. Only the direct children of a root own a
 * side, exactly as in the single-node inspector, so deeper nodes are skipped rather than moving their
 * ancestor; a branch selected together with such a descendant moves once, with its whole subtree.
 * Nodes that cannot change side (Markdown form, right-to-left documents) are skipped too.
 */
export function setMindmapItemsSide(
  source: string,
  keys: readonly string[],
  side: "left" | "right",
): { source: string; applied: number; skipped: number } {
  const document = parseMindmap(source);
  const eligible = new Set(
    mindmapBulkItems(source)
      .filter((item) => keys.includes(item.key) && item.side)
      .map((item) => item.id),
  );
  // A branch is told apart from its siblings by its root, label and place among equal labels, because
  // moving a multi-line branch to a `left side` / `right side` line changes the order of the nodes.
  const identify = (doc: ReturnType<typeof parseMindmap>, node: MindmapNode) => {
    const siblings = doc.nodes.filter((item) => item.parentId === node.parentId && item.label === node.label);
    const roots = doc.nodes.filter((item) => item.depth === 1);
    return {
      root: roots.findIndex((item) => item.id === node.parentId),
      label: node.label,
      index: siblings.indexOf(node),
    };
  };
  const targets = document.nodes.filter((node) => eligible.has(node.id)).map((node) => identify(document, node));
  let current = source;
  let applied = 0;
  for (const target of targets) {
    const doc = parseMindmap(current);
    const root = doc.nodes.filter((item) => item.depth === 1)[target.root];
    const node = doc.nodes.filter((item) => item.parentId === root?.id && item.label === target.label)[target.index];
    if (!node || mindmapSideBlocker(current, doc, node)) continue;
    const next = setMindmapNodeSide(current, doc, node, side);
    if (next !== current) applied++;
    current = next;
  }
  return { source: current, applied, skipped: keys.length - eligible.size };
}

/**
 * Deletes the selected mindmap nodes with their subtrees in one edit. A node whose ancestor is also
 * selected goes with that ancestor. At least one root has to stay, and Markdown-form nodes are blocked.
 */
export function deleteMindmapItems(
  source: string,
  keys: readonly string[],
): { source: string; applied: number; removed: number } {
  const document = parseMindmap(source);
  const chosen = mindmapBulkItems(source).filter((item) => keys.includes(item.key));
  if (chosen.some((item) => !item.deletable)) throw new Error("Convert to * markers to edit visually");
  const selected = new Set(chosen.map((item) => item.id));
  const ancestorSelected = (node: MindmapNode): boolean => {
    const parent = document.nodes.find((item) => item.id === node.parentId);
    return !!parent && (selected.has(parent.id) || ancestorSelected(parent));
  };
  const top = document.nodes.filter((node) => selected.has(node.id) && !ancestorSelected(node));
  if (top.filter((node) => node.depth === 1).length >= document.roots.length)
    throw new Error("A mindmap needs at least one root. Keep a root, or delete the diagram instead.");
  let result = source;
  // Later nodes first, so the earlier nodes keep their ids and ranges.
  for (const node of [...top].sort((a, b) => b.sourceRange.from - a.sourceRange.from))
    result = deleteMindmapNode(result, parseMindmap(result).nodes.find((item) => item.id === node.id) ?? node);
  const removed = document.nodes.length - parseMindmap(result).nodes.length;
  return { source: result, applied: top.length, removed };
}
