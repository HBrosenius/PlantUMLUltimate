/** The board: the engine's picture, with cards and columns that can be selected, renamed and moved. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  deleteCard,
  deleteColumn,
  editCard,
  moveCard,
  moveColumn,
  parseKanban,
  renameColumn,
  setBoardTitle,
  visualColumns,
  type KanbanBoard,
  type KanbanEdit,
} from "@plantuml-studio/diagram-kanban";
import type { RenderStatus } from "../../model";
import { InlineLabelEditor } from "../../InlineLabelEditor";
import { setBoardTitlesOnly, useBoardTitlesOnly } from "../../render/board-detail";
import { PreviewToolbar, type PreviewMenuItem } from "../../PreviewToolbar";
import { requestAiEditDialog } from "../ai-edits/ai-edit-bridge";
import { previewInteractionGuard } from "../../preview-interaction-guard";
import { PreviewRenderNotice } from "../../render/PreviewRenderNotice";
import { useDiagramSvgName } from "../../render/diagram-svg-name";
import { useDiagramNavigation, type InitialDiagramFit } from "../../useDiagramNavigation";
import { bindBoard, boardAreas, boardItem, ID, itemElement, PART } from "./board-targets";
import { planCardDrop, planColumnDrop, type CardDrop, type ColumnDrop, type Marker } from "./board-drop";
import { BoardMenu, type BoardMenuState } from "./KanbanMenu";
import { requestKanban } from "./kanban-bridge";
import { cardTitle, columnTitle, confirmDeleteColumn, count, describePosition, findCard } from "./kanban-text";
import "./kanban.css";

interface Props {
  source: string;
  /** The source the picture was drawn from; items are found in the picture with it. */
  renderedSource: string | undefined;
  svg: string | undefined;
  readOnly: boolean;
  selectedId: string | undefined;
  initialFit?: InitialDiagramFit | undefined;
  zoom: number;
  renderStatus: RenderStatus;
  renderError: string | undefined;
  onRenderRetry(): void;
  onZoomChange(zoom: number, source?: "auto"): void;
  /** A person picked an item: also show it in the source. */
  onSelect(id: string | undefined): void;
  /** The same item after an edit gave it another id. */
  onReselect(id: string | undefined): void;
  commit(source: string, description: string): boolean;
  report(message: string): void;
}

interface Drag {
  id: string;
  kind: "card" | "column";
  pointerId: number;
  x: number;
  y: number;
  active: boolean;
  drop?: CardDrop | ColumnDrop | undefined;
}

interface Ghost {
  label: string;
  x: number;
  y: number;
  marker: Marker | undefined;
}

/** How long a finger rests on a card before it can be dragged; a quicker swipe scrolls the board. */
const HOLD_MS = 350;
const EDGE = 40;
/** A second press this soon and this close (mouse, finger) is a double-click on the first press's item. */
const DOUBLE_MS = 500;
const DOUBLE_SLOP = { mouse: 8, touch: 24 };

type Direction = "left" | "right" | "up" | "down";

/** The direction of Alt with an arrow key, the move shortcut. */
function moveDirection(event: KeyboardEvent | React.KeyboardEvent): Direction | undefined {
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return undefined;
  return /^Arrow(Up|Down|Left|Right)$/.exec(event.key)?.[1]?.toLowerCase() as Direction | undefined;
}

/**
 * Calls `run` if the press that just ended at this place is followed by another one. The first press opens the side
 * panel, which moves the picture, so the second one is caught wherever it lands and nothing under it gets it.
 * Returns how to stop waiting.
 */
function onSecondPress(first: React.MouseEvent, slop: number, run: () => void): () => void {
  const { clientX: x, clientY: y } = first;
  let second: number | undefined;
  // The wait is counted from when the first press's result is on screen: a slow computer can take longer than the
  // whole wait to draw the selection. The times are those of the presses themselves, not of a timer, which could run
  // out before a press that was made in time is handled.
  let shown = first.timeStamp;
  let frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(() => (shown = performance.now()));
  });
  const near = (event: PointerEvent) => Math.hypot(event.clientX - x, event.clientY - y) <= slop;
  const swallow = (event: Event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const stop = () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("pointerdown", down, true);
    window.removeEventListener("pointermove", move, true);
    window.removeEventListener("pointerup", up, true);
    window.removeEventListener("pointercancel", stop, true);
  };
  const down = (event: PointerEvent) => {
    const late = event.timeStamp - shown > DOUBLE_MS;
    if (late || event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey || !near(event)) return stop();
    second = event.pointerId;
    swallow(event);
  };
  const move = (event: PointerEvent) => {
    if (event.pointerId === second && !near(event)) stop();
  };
  const up = (event: PointerEvent) => {
    if (event.pointerId !== second) return;
    stop();
    // The click that follows this release belongs to the double-click too.
    window.addEventListener("click", swallow, { capture: true, once: true });
    window.setTimeout(() => window.removeEventListener("click", swallow, true));
    run();
  };
  window.addEventListener("pointerdown", down, true);
  window.addEventListener("pointermove", move, true);
  window.addEventListener("pointerup", up, true);
  window.addEventListener("pointercancel", stop, true);
  return stop;
}

const boardOf = (source: string): KanbanBoard | undefined => {
  try {
    return parseKanban(source);
  } catch {
    return undefined;
  }
};

export function KanbanDiagramPreview({
  source,
  renderedSource,
  svg,
  readOnly,
  selectedId,
  initialFit,
  zoom,
  renderStatus,
  renderError,
  onRenderRetry,
  onZoomChange,
  onSelect,
  onReselect,
  commit,
  report,
}: Props) {
  const titlesOnly = useBoardTitlesOnly();
  const board = useMemo(() => boardOf(source), [source]);
  const drawn = useMemo(() => boardOf(renderedSource ?? source), [renderedSource, source]);
  const editing = !readOnly && renderedSource === source;
  const navigation = useDiagramNavigation(zoom, onZoomChange, { svg, initialFit });
  const section = useRef<HTMLElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const cardCount = board?.columns.reduce((total, column) => total + column.cards.length, 0) ?? 0;
  useDiagramSvgName(root, `Kanban board, ${count(board?.columns.length ?? 0, "column")}, ${count(cardCount, "card")}`);
  const [announcement, setAnnouncement] = useState("");
  const [ghost, setGhost] = useState<Ghost>();
  const [menu, setMenu] = useState<BoardMenuState>();
  const [rename, setRename] = useState<{ id: string; source: string; left: number; bottom: number }>();
  const drag = useRef<Drag | undefined>(undefined);
  const endDrag = useRef<() => void>(() => {});
  const suppressClick = useRef(false);
  // The item to focus once the picture of this source is shown.
  const focusNext = useRef<{ id: string; source: string } | undefined>(undefined);
  const focused = useRef<string | undefined>(undefined);
  const stopSecondPress = useRef<() => void>(() => {});
  const pressedWith = useRef("mouse");
  const selected = drawn ? boardItem(drawn, selectedId)?.id : undefined;

  const bound = useRef<{ svg: string; source: string } | undefined>(undefined);
  useLayoutEffect(() => {
    const host = root.current;
    if (!host || !svg || !drawn) return;
    const active = document.activeElement;
    if (active && host.contains(active)) focused.current = active.getAttribute(ID) ?? undefined;
    if (bound.current?.svg !== svg) host.innerHTML = svg;
    bound.current = { svg, source: renderedSource ?? source };
    bindBoard(host, drawn);
  }, [svg, drawn, renderedSource, source]);

  useLayoutEffect(() => {
    const host = root.current;
    if (!host) return;
    // While an old picture is shown, its highlight stays on the item that is moving: the new ids don't fit it.
    if (renderedSource === source)
      host.querySelectorAll(".kanban-hit").forEach((hit) => {
        hit.classList.toggle("kanban-selected", hit.getAttribute(ID) === selected);
      });
    const next = focusNext.current;
    const wanted = next && next.source === renderedSource ? next.id : next ? undefined : focused.current;
    if (!wanted) return;
    const element = itemElement(host, wanted);
    if (!element) return;
    // Only move focus that is ours to move: it was lost with the old picture, or it is still in the board.
    if (next || document.activeElement === document.body) element.focus({ preventScroll: false });
    focusNext.current = undefined;
    focused.current = undefined;
  }, [svg, drawn, selected, renderedSource, source]);

  /** Writes an edit, keeps the selection on the same item and says what happened. */
  const apply = useCallback(
    (edit: KanbanEdit, description: string, follow = false) => {
      if (edit.error) {
        report(edit.error);
        setAnnouncement(edit.error);
        return false;
      }
      if (edit.source === source) return false;
      if (!commit(edit.source, description)) return false;
      if (selectedId) onReselect(edit.ids?.get(selectedId));
      if (follow && edit.id) {
        focusNext.current = { id: edit.id, source: edit.source };
        setAnnouncement(describePosition(parseKanban(edit.source), edit.id));
      } else setAnnouncement(description);
      return true;
    },
    [commit, onReselect, report, selectedId, source],
  );

  const dropCard = useCallback(
    (id: string, columnId: string, index: number) => apply(moveCard(source, id, columnId, index), "Move card", true),
    [apply, source],
  );
  const dropColumn = useCallback(
    (id: string, index: number) => apply(moveColumn(source, id, index), "Move column", true),
    [apply, source],
  );

  /** One step with the keyboard or the menu. */
  const step = useCallback(
    (id: string, direction: Direction) => {
      // The edit needs only the source, so it also works while the picture is still being redrawn.
      if (!board || readOnly) return;
      const columns = visualColumns(board);
      const sideways = direction === "left" || direction === "right";
      const by = direction === "left" || direction === "up" ? -1 : 1;
      const card = findCard(board, id);
      if (card) {
        if (!sideways) {
          const index = card.index + by;
          if (index < 0 || index >= card.column.cards.length)
            return setAnnouncement(by < 0 ? "Already first in the column" : "Already last in the column");
          return void dropCard(id, card.column.id, index);
        }
        const column = columns[columns.findIndex((item) => item.id === card.column.id) + by];
        if (!column) return setAnnouncement(by < 0 ? "Already in the first column" : "Already in the last column");
        return void dropCard(id, column.id, Math.min(card.index, column.cards.length));
      }
      const at = columns.findIndex((item) => item.id === id);
      if (at < 0 || !sideways) return;
      if (at + by < 0 || at + by >= columns.length)
        return setAnnouncement(by < 0 ? "Already the first column" : "Already the last column");
      dropColumn(id, at + by);
    },
    [board, dropCard, dropColumn, readOnly],
  );

  const remove = useCallback(
    (id: string) => {
      if (!board || !editing) return;
      const card = findCard(board, id);
      if (card) {
        apply(deleteCard(source, id), `Delete card ${cardTitle(card.card)}`);
        return;
      }
      const column = board.columns.find((item) => item.id === id);
      if (column && confirmDeleteColumn(column))
        apply(deleteColumn(source, id), `Delete column ${columnTitle(column)}`);
    },
    [apply, board, editing, source],
  );

  /** Renames in place; a card of several lines is edited in the side panel. */
  const startRename = useCallback(
    (id: string, anchor: Element) => {
      if (!board || !editing) return;
      const card = findCard(board, id);
      if (card?.card.text.includes("\n")) {
        onSelect(id);
        requestKanban("edit-text", id);
        setAnnouncement("Edit a card of several lines in the side panel");
        return;
      }
      const box = anchor.getBoundingClientRect();
      setRename({ id, source, left: box.left, bottom: box.bottom });
    },
    [board, editing, onSelect, source],
  );
  const renameValue = (id: string) =>
    findCard(board!, id)?.card.text ?? board!.columns.find((column) => column.id === id)?.name ?? board!.title;
  const renamed = (id: string, value: string): KanbanEdit =>
    findCard(board!, id)
      ? editCard(source, id, { text: value })
      : board!.columns.some((column) => column.id === id)
        ? renameColumn(source, id, value)
        : setBoardTitle(source, value);

  const menuItems = useCallback(
    (id: string | undefined): PreviewMenuItem[] => {
      if (!board) return [];
      const card = id ? findCard(board, id) : undefined;
      const column = card?.column ?? board.columns.find((item) => item.id === id);
      const anchor = () => (id && root.current ? itemElement(root.current, id) : null) ?? root.current!;
      const items: PreviewMenuItem[] = [];
      const add = (label: string, run: () => void, needsEditing = true) =>
        items.push({ label, run, disabled: needsEditing && !editing });
      if (card && id) {
        add("Edit text", () => startRename(id, anchor()));
        add("Move up", () => step(id, "up"));
        add("Move down", () => step(id, "down"));
        add("Move to the column on the left", () => step(id, "left"));
        add("Move to the column on the right", () => step(id, "right"));
      } else if (column && id) {
        add("Rename column", () => startRename(id, anchor()));
        add("Move column left", () => step(id, "left"));
        add("Move column right", () => step(id, "right"));
      }
      if (column) add("Add card to this column…", () => requestKanban("add-card", column.id));
      else if (board.columns.length) add("Add card…", () => requestKanban("add-card"));
      add("Add column…", () => requestKanban("add-column"));
      const item = board.tree.nodes.find((node) => node.id === id);
      if ((card || column) && item) add("Ask AI to change this…", () => requestAiEditDialog(item.subtreeRange));
      else add("Ask AI to change the board…", () => requestAiEditDialog({ from: 0, to: source.length }));
      add("Copy with board look", () => requestKanban("copy"), false);
      if (card && id) add("Delete card", () => remove(id));
      else if (column && id) add("Delete column", () => remove(id));
      return items;
    },
    [board, editing, remove, source, startRename, step],
  );

  // What the listeners on the window call: they outlive the render that added them.
  const latest = useRef({ source, renderedSource, step, startRename });
  latest.current = { source, renderedSource, step, startRename };

  // Alt+arrows pressed again while the last move is still being drawn: the next step is from where the item now is.
  // The picture on screen (and maybe the focus) is out of date then, so this comes before the handlers of the board.
  useEffect(() => {
    const again = (event: KeyboardEvent) => {
      const next = focusNext.current;
      const now = latest.current;
      const direction = moveDirection(event);
      if (!direction || !next || next.source !== now.source || now.renderedSource === now.source) return;
      const target = event.target as Node;
      if (target !== document.body && !root.current?.contains(target)) return;
      event.preventDefault();
      event.stopPropagation();
      now.step(next.id, direction);
    };
    window.addEventListener("keydown", again, true);
    return () => window.removeEventListener("keydown", again, true);
  }, []);

  useEffect(
    () => () => {
      endDrag.current();
      stopSecondPress.current();
    },
    [],
  );
  // A source that changed under a drag (another person, undo) ends it: the boxes are no longer those.
  useEffect(() => {
    endDrag.current();
    setRename(undefined);
    setMenu(undefined);
    // A move that another change has overtaken is no longer to be followed.
    if (focusNext.current && focusNext.current.source !== source) focusNext.current = undefined;
  }, [source]);

  // Holding a finger still has to stop the page from scrolling before the drag starts to move.
  useEffect(() => {
    const element = section.current;
    if (!element) return;
    const hold = (event: TouchEvent) => {
      if (drag.current?.active && event.cancelable) event.preventDefault();
    };
    element.addEventListener("touchmove", hold, { passive: false });
    return () => element.removeEventListener("touchmove", hold);
  }, []);

  const startDrag = (event: React.PointerEvent, id: string, kind: "card" | "column") => {
    endDrag.current();
    const current: Drag = { id, kind, pointerId: event.pointerId, x: event.clientX, y: event.clientY, active: false };
    drag.current = current;
    const touch = event.pointerType === "touch";
    const label = () => {
      const card = findCard(board!, id);
      return card ? cardTitle(card.card) : columnTitle(board!.columns.find((column) => column.id === id)!);
    };
    let pointer = { x: event.clientX, y: event.clientY };
    let frame = 0;
    let moved = false;
    const update = () => {
      const host = root.current;
      const view = navigation.viewportRef.current;
      if (!host || !view || !board) return;
      const bounds = view.getBoundingClientRect();
      const inside =
        pointer.x >= bounds.left && pointer.x <= bounds.right && pointer.y >= bounds.top && pointer.y <= bounds.bottom;
      const areas = boardAreas(host, board);
      current.drop = !inside
        ? undefined
        : kind === "card"
          ? planCardDrop(areas.columns, id, pointer.x, pointer.y)
          : areas.complete
            ? planColumnDrop(areas.columns, id, pointer.x)
            : undefined;
      setGhost({ label: label(), ...pointer, marker: current.drop?.marker });
    };
    // Near an edge of the preview the board scrolls, so a card can reach a column that is out of sight.
    const scroll = () => {
      const view = navigation.viewportRef.current;
      if (!view) return;
      const bounds = view.getBoundingClientRect();
      const toward = (value: number, low: number, high: number) =>
        value < low || value > high ? 0 : value < low + EDGE ? -10 : value > high - EDGE ? 10 : 0;
      const left = view.scrollLeft;
      const top = view.scrollTop;
      view.scrollLeft += toward(pointer.x, bounds.left, bounds.right);
      view.scrollTop += toward(pointer.y, bounds.top, bounds.bottom);
      if (moved && (view.scrollLeft !== left || view.scrollTop !== top)) update();
      frame = requestAnimationFrame(scroll);
    };
    const activate = () => {
      current.active = true;
      root.current?.classList.add("kanban-dragging");
      // The dragged item is dimmed where it is; a column with its cards.
      const column = board?.columns.find((item) => item.id === id);
      for (const part of [id, ...(column?.cards.map((card) => card.id) ?? [])])
        root.current?.querySelectorAll(`[${PART}="${part}"]`).forEach((item) => item.classList.add("kanban-dragged"));
      update();
      frame = requestAnimationFrame(scroll);
    };
    const timer = touch ? window.setTimeout(activate, HOLD_MS) : 0;
    const stop = () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", stop, true);
      window.removeEventListener("keydown", escape, true);
      root.current?.classList.remove("kanban-dragging");
      root.current?.querySelectorAll(".kanban-dragged").forEach((item) => item.classList.remove("kanban-dragged"));
      drag.current = undefined;
      endDrag.current = () => {};
      setGhost(undefined);
    };
    const move = (next: PointerEvent) => {
      if (next.pointerId !== current.pointerId) return;
      pointer = { x: next.clientX, y: next.clientY };
      const distance = Math.hypot(pointer.x - current.x, pointer.y - current.y);
      if (!current.active) {
        if (touch) {
          if (distance > 8) stop();
          return;
        }
        if (distance < 5) return;
        moved = true;
        activate();
        return;
      }
      if (distance >= 5) moved = true;
      update();
    };
    const up = (next: PointerEvent) => {
      if (next.pointerId !== current.pointerId) return;
      const { active, drop } = current;
      stop();
      if (!active) return;
      suppressClick.current = true;
      // A finger that rested and lifted without moving has picked the item.
      if (!moved) return onSelect(id);
      if (!drop) return setAnnouncement("Move cancelled");
      if ("columnId" in drop) dropCard(id, drop.columnId, drop.index);
      else dropColumn(id, drop.index);
    };
    const escape = (next: KeyboardEvent) => {
      if (next.key !== "Escape" || !current.active) return;
      next.preventDefault();
      next.stopImmediatePropagation();
      suppressClick.current = true;
      stop();
      setAnnouncement("Move cancelled");
    };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", stop, true);
    window.addEventListener("keydown", escape, true);
    endDrag.current = stop;
  };

  const itemAt = (target: EventTarget) => {
    const element = (target as Element).closest(`[${ID}]`);
    const id = element?.getAttribute(ID) ?? undefined;
    return id && board ? { element: element!, id, kind: boardItem(board, id)?.kind } : undefined;
  };

  const app = section.current?.closest<HTMLElement>(".app");
  return (
    <section
      ref={section}
      id="diagram"
      className="preview kanban-preview"
      aria-label="Kanban diagram preview"
      data-render-status={renderStatus}
    >
      <PreviewToolbar
        zoom={zoom}
        onZoomChange={onZoomChange}
        onFit={navigation.fit}
        askAi
        hint="Drag to move · Alt+arrows move · F2 renames"
        items={[
          { label: "Add column…", run: () => requestKanban("add-column"), disabled: readOnly },
          { label: "Add card…", run: () => requestKanban("add-card"), disabled: readOnly || !board?.columns.length },
          { label: "Copy with board look", run: () => requestKanban("copy") },
          {
            label: "Show card titles only",
            run: () => setBoardTitlesOnly(!titlesOnly),
            checked: titlesOnly,
            title:
              "Draw each card as its first line, its label and a mark when there is more. Turn off to show everything",
          },
        ]}
      />
      <div
        className={`preview-viewport${renderStatus !== "idle" && svg ? " stale-preview" : ""}`}
        ref={navigation.viewportRef}
        onPointerDown={navigation.onPointerDown}
        onAuxClick={navigation.onAuxClick}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          // A finger that is holding a card drags it.
          if (drag.current) return;
          const item = itemAt(event.target);
          const box = item?.element.getBoundingClientRect();
          const byKeyboard = !event.clientX && !event.clientY;
          setMenu({
            id: item?.id,
            x: byKeyboard ? (box?.left ?? 0) : event.clientX,
            y: byKeyboard ? (box?.bottom ?? 0) : event.clientY,
            opener: item?.element as SVGElement | undefined,
          });
        }}
      >
        {!svg && !renderError && (
          <div className="render-placeholder">
            {renderStatus === "rendering" ? "Rendering board…" : "Enter Kanban source to render a board."}
          </div>
        )}
        {svg && (
          <div
            {...previewInteractionGuard(editing || readOnly)}
            ref={root}
            className="diagram kanban-diagram"
            style={{ transform: `scale(${zoom})`, transformOrigin: "top left" }}
            onClick={(event) => {
              if (suppressClick.current) {
                suppressClick.current = false;
                return;
              }
              if ((event.target as Element).closest("a")) return;
              const id = itemAt(event.target)?.id;
              onSelect(id);
              // A click made with a key has no place for a second press to follow.
              if (!id || !editing || !event.detail || event.shiftKey || event.ctrlKey || event.metaKey) return;
              const slop = pressedWith.current === "touch" ? DOUBLE_SLOP.touch : DOUBLE_SLOP.mouse;
              stopSecondPress.current = onSecondPress(event, slop, () => {
                const element = root.current && itemElement(root.current, id);
                if (element) latest.current.startRename(id, element);
              });
            }}
            onPointerDown={(event) => {
              suppressClick.current = false;
              pressedWith.current = event.pointerType;
              if (event.button !== 0 || !editing || (event.target as Element).closest("a")) return;
              const item = itemAt(event.target);
              if (!item || item.kind === "title" || !item.kind) return;
              // A mouse drag would otherwise select the words.
              if (event.pointerType !== "touch") {
                event.preventDefault();
                if (root.current) itemElement(root.current, item.id)?.focus({ preventScroll: true });
              }
              startDrag(event, item.id, item.kind);
            }}
            onKeyDown={(event) => {
              const item = itemAt(event.target);
              if (!item) return;
              const handled = () => {
                event.preventDefault();
                event.stopPropagation();
              };
              const direction = moveDirection(event);
              if (direction) {
                handled();
                step(item.id, direction);
              } else if (event.key === "F2") {
                handled();
                startRename(item.id, item.element);
              } else if ((event.key === "Enter" && event.altKey) || event.key === "Insert") {
                handled();
                const column = findCard(board!, item.id)?.column.id ?? item.id;
                if (editing && item.kind !== "title") requestKanban("add-card", column);
              } else if (event.key === "Enter" || event.key === " ") {
                handled();
                // The first Enter selects; Enter on the selected item renames it.
                if (event.key === "Enter" && selected === item.id) startRename(item.id, item.element);
                else onSelect(item.id);
              } else if (event.key === "Delete" || event.key === "Backspace") {
                handled();
                remove(item.id);
              }
            }}
          />
        )}
      </div>
      <div className="visually-hidden" role="status" aria-label="Board changes">
        {announcement}
      </div>
      {app &&
        createPortal(
          <>
            {ghost?.marker && <div className="kanban-drop-marker" style={ghost.marker} />}
            {ghost && (
              <div className="kanban-drag-ghost" style={{ left: ghost.x, top: ghost.y }} aria-hidden="true">
                {ghost.label}
              </div>
            )}
            {menu && <BoardMenu state={menu} items={menuItems(menu.id)} onClose={() => setMenu(undefined)} />}
            {rename && board && (
              <InlineLabelEditor
                value={renameValue(rename.id)}
                anchor={rename}
                current={rename.source === source && editing}
                validate={(value) => renamed(rename.id, value).error}
                onApply={(value) => {
                  const edit = renamed(rename.id, value);
                  if (edit.source === source) return !edit.error;
                  return apply(edit, "Rename");
                }}
                onClose={() => {
                  setRename(undefined);
                  focused.current = rename.id;
                  if (root.current) itemElement(root.current, rename.id)?.focus({ preventScroll: true });
                }}
              />
            )}
          </>,
          app,
        )}
      <PreviewRenderNotice
        status={renderStatus}
        error={renderError}
        hasPreview={Boolean(svg)}
        onRetry={onRenderRetry}
      />
    </section>
  );
}
