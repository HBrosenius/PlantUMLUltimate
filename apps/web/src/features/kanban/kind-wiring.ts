import { parseKanban } from "@plantuml-studio/diagram-kanban";
import type { DiagramOutlineEntry } from "../../diagram-outline";
import { COMMON_MULTI_SELECT, kindWiring } from "../../kind-wiring-types";
import { wbsWiring } from "../wbs/kind-wiring";

/**
 * A board uses the WBS selection (a board is a WBS), with the parsed tree this slot gives. Its outline lists columns
 * and cards. It has no multi-select or bulk operations (plan, step 2).
 */
export const kanbanWiring = kindWiring({
  tree: (source) => parseKanban(source).tree,
  outline: {
    extras: ({ source, entry }) => {
      const board = parseKanban(source);
      const item = (id: string, type: string, name: string, range: { from: number; to: number }): DiagramOutlineEntry =>
        entry(`kanban:${id}`, "wbs-node", type, name, range, {
          type: "semantic",
          occurrence: { kind: "wbs-node", key: id, value: name, role: "declaration", range },
        });
      return board.columns.flatMap((column) => [
        item(column.id, "Column", column.name, column.sourceRange),
        ...column.cards.map((card) => item(card.id, "Card", card.text || (card.label ?? ""), card.sourceRange)),
      ]);
    },
    hierarchy: ({ source }) => parseKanban(source).tree.nodes.map((node) => [node.id, node] as const),
  },
  editor: wbsWiring.editor,
  selection: {
    // Not a "wbs-node" to the Stage dock: its delete would take a column and its cards without asking.
    describe: ({ items, selectionRange }) => {
      const item = items?.["wbs-node"];
      return item?.id
        ? {
            kind: "other",
            id: item.id,
            label: item.label ?? "Card",
            range: selectionRange,
            anchor: `[data-wbs-node-id="${item.id}"]`,
          }
        : undefined;
    },
    restore: wbsWiring.selection.restore!,
  },
  multiSelect: COMMON_MULTI_SELECT,
});
