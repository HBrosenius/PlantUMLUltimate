import { COMMON_MULTI_SELECT, kindWiring } from "../../kind-wiring-types";
import { wbsWiring } from "../wbs/kind-wiring";

/**
 * The generic kind has no outline entries, no Stage selection to restore and the common multi-select rules. Its
 * editor cursor handler is the WBS one on purpose: before the registry the cursor `if` chain ended in an `else`
 * that WBS shared with this kind, and the handler is a no-op against an empty WBS document, so behaviour is kept.
 */
export const plantumlWiring = kindWiring({
  outline: {},
  editor: wbsWiring.editor,
  selection: {},
  multiSelect: COMMON_MULTI_SELECT,
});
