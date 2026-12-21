import { deleteStateItems } from "../../diagram-bulk-operations";
import { COMMON_MULTI_SELECT, kindWiring, type KindMultiSelect } from "../../kind-wiring-types";
import { stateOutlineEntries } from "../../state-outline";
import { stateSelectionAtPosition } from "./state-forms";

const MULTI_SELECT: KindMultiSelect = {
  ...COMMON_MULTI_SELECT,
  remove: {
    run: deleteStateItems,
    confirm: (applied, removed) => {
      const extra = removed - applied;
      return `Delete ${applied} selected ${applied === 1 ? "item" : "items"}${
        extra > 0 ? ` and ${extra} connected or contained ${extra === 1 ? "item" : "items"}` : ""
      }?`;
    },
    describe: (applied) => `Delete ${applied} state ${applied === 1 ? "item" : "items"}`,
    report: (removed) => `Deleted ${removed} state ${removed === 1 ? "item" : "items"}`,
  },
};

export const stateWiring = kindWiring({
  outline: { extras: ({ source }) => stateOutlineEntries(source) },
  editor: {
    onCursor: (c) => {
      // The shape under the cursor is highlighted on the canvas; a source edit reports its cursor before the new
      // source is parsed, so the position is only looked up in the document it belongs to.
      const occurrence = c.sourceChanged ? undefined : c.symbolAt(c.position);
      c.trackSymbol(occurrence);
      c.state.selectFromSource(c.sourceChanged ? undefined : c.position);
    },
  },
  selection: {
    restore: (c, position) => {
      const restored = stateSelectionAtPosition(c.stateSelection.document, position);
      if (restored) c.stateSelection.select(restored);
    },
  },
  multiSelect: MULTI_SELECT,
});
