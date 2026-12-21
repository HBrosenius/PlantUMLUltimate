import { findMindmapNodeAt, parseMindmap } from "@plantuml-studio/diagram-mindmap";
import { COMMON_MULTI_SELECT, kindWiring, type KindMultiSelect } from "../../kind-wiring-types";
import { deleteMindmapItems } from "../../diagram-bulk-operations";

const noun = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

const MULTI_SELECT: KindMultiSelect = {
  ...COMMON_MULTI_SELECT,
  shiftDragReorders: true,
  enterNeedsCtrl: true,
  nearestLabelAttribute: "data-mindmap-node-id",
  branchStyle: true,
  pasteNode: {
    attribute: "data-mindmap-node-id",
    parentOf: (source, id) => parseMindmap(source).nodes.find((node) => node.id === id)?.parentId,
  },
  remove: {
    run: deleteMindmapItems,
    confirm: (applied, removed) => {
      const extra = removed - applied;
      return `Delete ${noun(applied, "selected node")}${extra > 0 ? ` and ${noun(extra, "descendant")}` : ""}?`;
    },
    describe: (applied) => `Delete ${noun(applied, "mindmap node")}`,
    report: (removed) => `Deleted ${noun(removed, "mindmap node")}`,
  },
};

export const mindmapWiring = kindWiring({
  outline: {
    hierarchy: ({ source }) => parseMindmap(source).nodes.map((node) => [node.id, node] as const),
  },
  editor: {
    onCursor: (c) => {
      const occurrence = c.symbolAt(c.position);
      c.trackSymbol(occurrence);
      // A source transaction reports its cursor before React has parsed the new source, so the
      // position would be looked up in the previous document. Leave the selection alone then.
      if (!c.sourceChanged) c.mindmap.selectFromSource(findMindmapNodeAt(c.mindmap.document, c.position)?.id);
    },
  },
  // Source-only for restoring: there is no visual selection to restore.
  selection: {},
  multiSelect: MULTI_SELECT,
});
