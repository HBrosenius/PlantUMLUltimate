import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useStableActions } from "./use-stable-value";
import { parseWbs } from "@plantuml-studio/diagram-wbs";
import { parseMindmap } from "@plantuml-studio/diagram-mindmap";
import {
  changeDiagramItems,
  copyDiagramItems,
  deleteC4Items,
  deleteMindmapItems,
  deleteStateItems,
  setMindmapItemsBoxless,
  setMindmapItemsSide,
  diagramBulkItems,
  pasteDiagramItems,
  type BulkDiagramKind,
  type DiagramClipboard,
  type DiagramBulkItem,
} from "./diagram-bulk-operations";
import { sidePanelOverlayOpen } from "./side-panel-events";
import type { DiagramKind } from "./model";

export function useDiagramMultiSelection({
  kind,
  source,
  documentId,
  root,
  commit,
  report,
  readOnly,
  onSelect,
}: {
  kind: DiagramKind;
  source: string;
  documentId: string;
  root: React.RefObject<HTMLElement | null>;
  commit(source: string, description: string): boolean;
  report(message: string): void;
  readOnly: boolean;
  onSelect?(item: DiagramBulkItem): void;
}) {
  const [selection, setSelection] = useState<{
    documentId: string;
    kind: DiagramKind;
    source: string;
    keys: string[];
    reveal: boolean;
  }>({
    documentId,
    kind,
    source,
    keys: [],
    reveal: true,
  });
  const clipboard = useRef<DiagramClipboard | undefined>(undefined);
  const plainSelection = useRef<{ documentId: string; kind: DiagramKind; source: string; key: string } | undefined>(
    undefined,
  );
  const pressedItem = useRef<{ key: string; source: string; x: number; y: number; toggled: boolean } | undefined>(
    undefined,
  );
  const items = useMemo(() => (kind === "gantt" ? [] : diagramBulkItems(kind, source)), [kind, source]);
  const pendingPlainKey =
    plainSelection.current?.documentId === documentId &&
    plainSelection.current.kind === kind &&
    plainSelection.current.source === source
      ? plainSelection.current.key
      : undefined;
  const selected = useMemo(
    () =>
      pendingPlainKey
        ? items.filter((item) => item.key === pendingPlainKey)
        : selection.documentId === documentId && selection.kind === kind && selection.source === source
          ? items.filter((item) => selection.keys.includes(item.key))
          : [],
    [selection, documentId, kind, source, items, pendingPlainKey],
  );
  const selectItem = useRef(onSelect);
  selectItem.current = onSelect;
  useLayoutEffect(() => {
    if (!pendingPlainKey && selection.reveal && selected.length === 1) selectItem.current?.(selected[0]!);
  }, [selected, selection.reveal, pendingPlainKey]);
  const keys = selected.map((item) => item.key);
  const selectionKeys = () => {
    const plain = plainSelection.current;
    return plain?.documentId === documentId &&
      plain.kind === kind &&
      plain.source === source &&
      items.some((item) => item.key === plain.key)
      ? [plain.key]
      : keys;
  };
  const clear = () => {
    plainSelection.current = undefined;
    setSelection({ documentId, kind, source, keys: [], reveal: true });
  };
  const choose = (next: string[], nextSource = source, reveal = true) => {
    plainSelection.current = undefined;
    setSelection({ documentId, kind, source: nextSource, keys: next, reveal });
  };
  // A click on a mindmap node's box misses its label, so the nearest label within reach stands for it.
  const mindmapLabelAt = (point: { clientX: number; clientY: number } | undefined) => {
    let closest: string | undefined;
    let closestDistance = 48;
    for (const text of root.current?.querySelectorAll<SVGTextElement>(".diagram text[data-mindmap-node-id]") ?? []) {
      const bounds = text.getBoundingClientRect();
      const distance = Math.hypot(
        (point?.clientX ?? 0) - (bounds.left + bounds.width / 2),
        (point?.clientY ?? 0) - (bounds.top + bounds.height / 2),
      );
      if (point && distance <= closestDistance) {
        closest = text.getAttribute("data-mindmap-node-id") ?? undefined;
        closestDistance = distance;
      }
    }
    return closest;
  };
  const targetItem = (target: EventTarget | null, point?: { clientX: number; clientY: number }) => {
    if (!(target instanceof Element) || !target.closest(".diagram")) return undefined;
    if (kind === "mindmap" && !target.closest("[data-mindmap-node-id]")) {
      const id = target.closest("svg") ? mindmapLabelAt(point) : undefined;
      return id ? items.find((item) => item.id === id) : undefined;
    }
    return items.find((item) => {
      const attributes =
        item.attribute === "data-class-object-id" ? [item.attribute, "data-class-hit-id"] : [item.attribute];
      return attributes.some((attribute) => target.closest(`[${attribute}]`)?.getAttribute(attribute) === item.id);
    });
  };
  const modifier = (event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) =>
    event.shiftKey || event.ctrlKey || event.metaKey;
  const toggle = (itemKey: string) => {
    const currentKeys = selectionKeys();
    choose(currentKeys.includes(itemKey) ? currentKeys.filter((key) => key !== itemKey) : [...currentKeys, itemKey]);
  };
  const onPointerDownCapture = (event: React.PointerEvent) => {
    pressedItem.current = undefined;
    if (kind === "gantt" || event.button !== 0) return;
    const item = targetItem(event.target, event);
    if (!item) return;
    pressedItem.current = { key: item.key, source, x: event.clientX, y: event.clientY, toggled: modifier(event) };
    if (!modifier(event)) {
      // Retain the semantic anchor without rerendering or changing drag coordinates.
      plainSelection.current = { documentId, kind, source, key: item.key };
      return;
    }
    if ((kind === "wbs" || kind === "mindmap") && event.shiftKey && !event.ctrlKey && !event.metaKey) {
      // WBS and mindmap Shift-drag places a branch before its target. Toggle only on a click.
      pressedItem.current.toggled = false;
      return;
    }
    toggle(item.key);
    // Modifier selection must never start a reorder or connection gesture.
    event.stopPropagation();
  };
  const onClickCapture = (event: React.MouseEvent) => {
    if (kind === "gantt") return;
    // Preview selection can recreate SVG hit targets between pointerdown and click.
    const pressed = pressedItem.current;
    pressedItem.current = undefined;
    if (pressed && (pressed.source !== source || Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > 5))
      return;
    const direct = targetItem(event.target, event);
    const item = direct ?? items.find((item) => item.key === pressed?.key);
    if (item) {
      if (modifier(event)) {
        event.preventDefault();
        event.stopPropagation();
        if (!pressed?.toggled) toggle(item.key);
      } else if (!direct && pressed) {
        // A preview can replace the SVG target on pointer-up. Keep its subsequent click semantic.
        event.preventDefault();
        event.stopPropagation();
        choose([item.key]);
      } else plainSelection.current = { documentId, kind, source, key: item.key };
    } else if (event.target instanceof Element && event.target.closest(".diagram svg")) clear();
  };
  const onPointerUp = (event: PointerEvent) => {
    const pressed = pressedItem.current;
    if (
      (kind !== "wbs" && kind !== "mindmap") ||
      !pressed ||
      pressed.toggled ||
      !modifier(event) ||
      pressed.source !== source ||
      Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > 5
    )
      return;
    // WBS prevents the native click after pointer-down; resolve a stationary Shift gesture here.
    toggle(pressed.key);
    pressed.toggled = true;
  };
  const pointerUp = useRef(onPointerUp);
  pointerUp.current = onPointerUp;
  useEffect(() => {
    // WBS selects on window capture and may replace the hit target before React receives pointer-up.
    const handle = (event: PointerEvent) => pointerUp.current(event);
    window.addEventListener("pointerup", handle, true);
    return () => window.removeEventListener("pointerup", handle, true);
  }, []);
  const onKeyDownCapture = (event: React.KeyboardEvent) => {
    if (kind === "gantt" || !["Enter", " "].includes(event.key)) return;
    const item = targetItem(event.target);
    if (!item) return;
    // In a mindmap Shift+Enter adds a sibling, so Enter toggles only with Ctrl or Cmd.
    if (kind === "mindmap" && event.key === "Enter" ? event.ctrlKey || event.metaKey : modifier(event)) {
      event.preventDefault();
      event.stopPropagation();
      toggle(item.key);
    } else plainSelection.current = { documentId, kind, source, key: item.key };
  };
  const attempt = (action: () => void) => {
    try {
      action();
    } catch (error) {
      report(error instanceof Error ? error.message : "Could not apply selection change.");
    }
  };
  const copy = () => {
    if (kind === "gantt") return;
    const currentKeys = selectionKeys();
    let copied: ReturnType<typeof copyDiagramItems>;
    try {
      copied = copyDiagramItems(kind, source, currentKeys);
    } catch (error) {
      report(error instanceof Error ? error.message : "Could not copy the selection.");
      return;
    }
    if (!copied) return;
    clipboard.current = copied;
    void navigator.clipboard?.writeText(copied.text).catch(() => undefined);
    report(`Copied ${currentKeys.length} elements · paste with Ctrl/⌘+V in a ${kind} diagram`);
  };
  const paste = (duplicate = false, duplicateKeys = selectionKeys()) =>
    attempt(() => {
      if (readOnly || kind === "gantt") return;
      const copied = duplicate ? copyDiagramItems(kind, source, duplicateKeys) : clipboard.current;
      if (!copied) return;
      const selectedNode = (duplicate ? items.filter((item) => duplicateKeys.includes(item.key)) : selected).find(
        (item) => item.attribute === "data-wbs-node-id" || item.attribute === "data-mindmap-node-id",
      );
      // A duplicate goes next to the original, under its parent; a paste goes under the selected node.
      const parent =
        kind === "wbs" || kind === "mindmap"
          ? duplicate
            ? (kind === "wbs" ? parseWbs(source) : parseMindmap(source)).nodes.find(
                (node) => node.id === selectedNode?.id,
              )?.parentId
            : selectedNode?.id
          : undefined;
      const result = pasteDiagramItems(kind, source, copied, parent);
      if (!result.keys.length || !commit(result.source, `${duplicate ? "Duplicate" : "Paste"} diagram elements`))
        return;
      choose(result.keys, result.source);
      report(`${duplicate ? "Duplicated" : "Pasted"} ${result.keys.length} elements`);
    });
  const itemAt = (range: { from: number; to: number }) =>
    items
      .filter((item) => item.range.from <= range.from && item.range.to >= range.to)
      .sort((a, b) => a.range.to - a.range.from - (b.range.to - b.range.from))[0];
  const change = (mode: "color" | "stereotype" | "tags", value: string) =>
    attempt(() => {
      if (readOnly || kind === "gantt") return;
      const result = changeDiagramItems(kind as BulkDiagramKind, source, keys, mode, value);
      if (!result.applied || !commit(result.source, `Set ${mode} on ${result.applied} elements`)) return;
      // Resolve positional IDs after style edits from the unchanged semantic ordering.
      const indexes = selected.map((item) => items.indexOf(item));
      const nextItems = diagramBulkItems(kind, result.source);
      choose(
        indexes.flatMap((index) => (nextItems[index] ? [nextItems[index]!.key] : [])),
        result.source,
      );
      report(
        `Updated ${result.applied} elements${result.skipped ? ` · ${result.skipped} do not support ${mode}` : ""}`,
      );
    });
  const setBoxless = (boxless: boolean) =>
    attempt(() => {
      if (readOnly || kind !== "mindmap") return;
      const result = setMindmapItemsBoxless(source, keys, boxless);
      if (!result.applied || result.source === source) {
        report(`Nothing to change: the selected nodes already ${boxless ? "have no box" : "have a box"}`);
        return;
      }
      if (!commit(result.source, `${boxless ? "Remove the box from" : "Box"} ${result.applied} mindmap nodes`)) return;
      // Boxless edits rewrite only markers, so every id and key stays valid.
      choose(keys, result.source);
      report(`Updated ${result.applied} nodes${result.skipped ? ` · ${result.skipped} cannot change their box` : ""}`);
    });
  const setSide = (side: "left" | "right") =>
    attempt(() => {
      if (readOnly || kind !== "mindmap") return;
      const result = setMindmapItemsSide(source, keys, side);
      if (!result.applied || result.source === source) {
        report(`Nothing to change: the selected branches are already on the ${side}`);
        return;
      }
      if (!commit(result.source, `Move ${result.applied} mindmap branches to the ${side}`)) return;
      // A branch with a multi-line label moves in the source, so keep the selection by label, not by id.
      const nextItems = diagramBulkItems(kind, result.source);
      const occurrence = (list: readonly DiagramBulkItem[], item: DiagramBulkItem) =>
        list.filter((other) => other.label === item.label).indexOf(item);
      choose(
        selected.flatMap((item) => {
          const next = nextItems.filter((other) => other.label === item.label)[occurrence(items, item)];
          return next ? [next.key] : [];
        }),
        result.source,
      );
      report(
        `Moved ${result.applied} ${result.applied === 1 ? "branch" : "branches"} to the ${side}${
          result.skipped ? ` · ${result.skipped} have no side of their own` : ""
        }`,
      );
    });
  const remove = () =>
    attempt(() => {
      if (readOnly) return;
      if (kind === "c4") {
        const result = deleteC4Items(source, keys);
        if (!result.applied) return;
        const extra = result.removed - result.applied;
        if (
          !window.confirm(
            `Delete ${result.applied} selected ${result.applied === 1 ? "item" : "items"}${
              extra > 0 ? ` and ${extra} connected ${extra === 1 ? "relationship" : "relationships"}` : ""
            }?`,
          )
        )
          return;
        if (!commit(result.source, `Delete ${result.applied} C4 ${result.applied === 1 ? "item" : "items"}`)) return;
        clear();
        report(`Deleted ${result.removed} C4 ${result.removed === 1 ? "item" : "items"}`);
        return;
      }
      if (kind === "state") {
        const result = deleteStateItems(source, keys);
        if (!result.applied) return;
        const extra = result.removed - result.applied;
        if (
          !window.confirm(
            `Delete ${result.applied} selected ${result.applied === 1 ? "item" : "items"}${
              extra > 0 ? ` and ${extra} connected or contained ${extra === 1 ? "item" : "items"}` : ""
            }?`,
          )
        )
          return;
        if (!commit(result.source, `Delete ${result.applied} state ${result.applied === 1 ? "item" : "items"}`)) return;
        clear();
        report(`Deleted ${result.removed} state ${result.removed === 1 ? "item" : "items"}`);
        return;
      }
      if (kind !== "mindmap") return;
      const result = deleteMindmapItems(source, keys);
      if (!result.applied) return;
      const extra = result.removed - result.applied;
      const noun = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
      if (
        !window.confirm(
          `Delete ${noun(result.applied, "selected node")}${extra > 0 ? ` and ${noun(extra, "descendant")}` : ""}?`,
        )
      )
        return;
      if (!commit(result.source, `Delete ${noun(result.applied, "mindmap node")}`)) return;
      clear();
      report(`Deleted ${noun(result.removed, "mindmap node")}`);
    });
  const current = useRef({ kind, selectionKeys, items, readOnly, copy, paste, clear, choose });
  current.current = { kind, selectionKeys, items, readOnly, copy, paste, clear, choose };
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const state = current.current;
      if (state.kind === "gantt") return;
      const target = event.target;
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"], .cm-editor'))
        return;
      if (window.document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (event.key === "Escape") {
        if (event.defaultPrevented || sidePanelOverlayOpen()) return;
        state.clear();
        return;
      }
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
      const activeKeys = state.selectionKeys();
      const diagramFocus = target instanceof Element && !!target.closest(".diagram");
      if (key === "a" && diagramFocus) {
        event.preventDefault();
        event.stopPropagation();
        state.choose(state.items.map((item) => item.key));
      } else if (key === "c" && activeKeys.length) {
        event.preventDefault();
        event.stopPropagation();
        state.copy();
      } else if (key === "v" && clipboard.current && !state.readOnly && (diagramFocus || activeKeys.length)) {
        event.preventDefault();
        event.stopPropagation();
        state.paste();
      } else if (key === "d" && activeKeys.length && !state.readOnly) {
        event.preventDefault();
        event.stopPropagation();
        state.paste(true);
      }
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, []);
  useLayoutEffect(() => {
    const workspace = root.current;
    if (!workspace || kind === "gantt") return;
    const highlight = () => {
      workspace.querySelectorAll(".diagram-bulk-selected").forEach((element) => {
        element.classList.remove("diagram-bulk-selected");
        element.removeAttribute("aria-pressed");
      });
      for (const item of selected) {
        workspace.querySelectorAll(`[${item.attribute}="${CSS.escape(item.id)}"]`).forEach((element) => {
          element.classList.add("diagram-bulk-selected");
          if (element.getAttribute("role") === "button") element.setAttribute("aria-pressed", "true");
        });
      }
    };
    highlight();
    const observer = new MutationObserver(highlight);
    observer.observe(workspace, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [root, kind, source, selection, selected]);
  return useStableActions({
    selected,
    multiple: selected.length > 1,
    clear,
    copy,
    paste: () => paste(),
    duplicate: () => paste(true),
    canDuplicateAt: (range: { from: number; to: number }) => !!itemAt(range),
    duplicateAt: (range: { from: number; to: number }) => {
      const item = itemAt(range);
      if (!item) return;
      const activeKeys = selectionKeys();
      paste(true, activeKeys.includes(item.key) ? activeKeys : [item.key]);
    },
    change,
    setBoxless,
    setSide,
    remove,
    onPointerDownCapture,
    onClickCapture,
    onKeyDownCapture,
    readOnly,
  });
}
