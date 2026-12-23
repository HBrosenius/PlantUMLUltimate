import { COMMON_MULTI_SELECT, kindWiring } from "../../kind-wiring-types";
import { wbsWiring } from "../wbs/kind-wiring";

/**
 * A board has no outline entries or visual selection yet (plan, step 2). Its cursor handler is the WBS one, a no-op
 * against the empty WBS document the app holds for a board, as for the generic kind.
 */
export const kanbanWiring = kindWiring({
  outline: {},
  editor: wbsWiring.editor,
  selection: {},
  multiSelect: COMMON_MULTI_SELECT,
});
