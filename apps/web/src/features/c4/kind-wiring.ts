import { c4OutlineEntries } from "../../c4-outline";
import { deleteC4Items } from "../../diagram-bulk-operations";
import { COMMON_MULTI_SELECT, kindWiring, type KindMultiSelect } from "../../kind-wiring-types";
import { c4SelectionAtPosition } from "./c4-forms";

const MULTI_SELECT: KindMultiSelect = {
  ...COMMON_MULTI_SELECT,
  remove: {
    run: deleteC4Items,
    confirm: (applied, removed) => {
      const extra = removed - applied;
      return `Delete ${applied} selected ${applied === 1 ? "item" : "items"}${
        extra > 0 ? ` and ${extra} connected ${extra === 1 ? "relationship" : "relationships"}` : ""
      }?`;
    },
    describe: (applied) => `Delete ${applied} C4 ${applied === 1 ? "item" : "items"}`,
    report: (removed) => `Deleted ${removed} C4 ${removed === 1 ? "item" : "items"}`,
  },
};

export const c4Wiring = kindWiring({
  outline: { extras: ({ source }) => c4OutlineEntries(source) },
  editor: {
    onCursor: (c) => {
      // The shape under the cursor is highlighted on the canvas. A source edit reports its cursor before the new
      // source is parsed, so the position is only looked up in the document it belongs to.
      const occurrence = c.sourceChanged ? undefined : c.symbolAt(c.position);
      c.trackSymbol(occurrence);
      c.c4.selectFromSource(c.sourceChanged ? undefined : c.position);
    },
  },
  selection: {
    restore: (c, position) => {
      const restored = c4SelectionAtPosition(c.c4Selection.document, position);
      if (restored) c.c4Selection.select(restored);
    },
  },
  multiSelect: MULTI_SELECT,
});
