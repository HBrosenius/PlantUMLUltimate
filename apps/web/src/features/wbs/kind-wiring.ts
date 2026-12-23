import type { DiagramOutlineEntry } from "../../diagram-outline";
import { findWbsNodeAt, parseWbs } from "@plantuml-studio/diagram-wbs";
import { COMMON_MULTI_SELECT, kindWiring, type KindMultiSelect } from "../../kind-wiring-types";

const MULTI_SELECT: KindMultiSelect = {
  ...COMMON_MULTI_SELECT,
  shiftDragReorders: true,
  pasteNode: {
    attribute: "data-wbs-node-id",
    parentOf: (source, id) => parseWbs(source).nodes.find((node) => node.id === id)?.parentId,
  },
};

export const wbsWiring = kindWiring({
  tree: (source) => parseWbs(source),
  outline: {
    extras: ({ wbsDocument, entry, named }) => {
      const extras: DiagramOutlineEntry[] = [];
      wbsDocument.relationships.forEach((item) =>
        extras.push(
          entry(
            `wbs:${item.id}`,
            "wbs-relationship",
            "Relationship",
            `${named(item.from)} → ${named(item.to)}`,
            item.sourceRange,
            { type: "wbs-relationship", id: item.id },
          ),
        ),
      );
      return extras;
    },
    hierarchy: ({ wbsDocument }) => wbsDocument.nodes.map((node) => [node.id, node] as const),
  },
  editor: {
    onCursor: (c) => {
      const occurrence = c.symbolAt(c.position);
      c.trackSymbol(occurrence);
      c.selectWbsFromSource(occurrence?.key, findWbsNodeAt(c.wbsDocument, c.position)?.id);
    },
  },
  selection: {
    restore: (c, position) => {
      c.selectWbsFromSource(c.symbolAt(position)?.key, findWbsNodeAt(c.wbsDocument, position)?.id);
    },
  },
  multiSelect: MULTI_SELECT,
});
