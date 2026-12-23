import { useCallback, useReducer } from "react";
import type { SequenceStructureKind } from "./AddSequenceStructureDialog";
import type { UseCaseElementKind } from "@plantuml-studio/diagram-usecase";

export type AppDialog =
  | { kind: "command-palette" }
  | { kind: "diagram-outline" }
  | { kind: "new-document"; replaceActiveDocument: boolean }
  | { kind: "help" }
  | { kind: "insert-icon" }
  | { kind: "new-project" }
  | { kind: "wbs-gantt-project" }
  | { kind: "add-task" }
  | { kind: "add-dependency" }
  | { kind: "add-divider" }
  | { kind: "add-milestone" }
  | { kind: "delivery-scenario" }
  | { kind: "add-wbs-node" }
  | { kind: "add-kanban-column" }
  | { kind: "add-kanban-card" }
  | { kind: "add-mindmap-node"; position?: "child" | "sibling" }
  | { kind: "add-activity-action" }
  | { kind: "add-activity-partition" }
  | { kind: "add-activity-note" }
  | { kind: "add-activity-structure" }
  | { kind: "add-activity-terminal" }
  | { kind: "add-activity-arrow" }
  | { kind: "add-class-entity" }
  | { kind: "add-class-relationship" }
  | { kind: "add-class-package" }
  | { kind: "add-class-note" }
  | { kind: "add-usecase-element"; elementKind: UseCaseElementKind }
  | { kind: "add-usecase-relationship" }
  | { kind: "add-usecase-package" }
  | { kind: "add-usecase-note" }
  | { kind: "add-c4-element"; elementKind: "person" | "system" | "container" | "component" }
  | {
      kind: "add-c4-boundary";
      boundaryKind?: "System_Boundary" | "Container_Boundary" | "Enterprise_Boundary" | "Boundary" | "Deployment_Node";
    }
  | { kind: "add-c4-relationship" }
  | {
      kind: "add-state-node";
      nodeKind: "state" | "composite" | "choice" | "fork" | "join" | "entryPoint" | "exitPoint";
    }
  /** A transition into the history `[H]` (or, with `deep`, `[H*]`) of a composite. */
  | { kind: "add-state-history"; deep?: boolean }
  /** `from` and `to` preselect an end; `[*]` is the initial state going out, the final state coming in. */
  | { kind: "add-state-transition"; from?: string; to?: string }
  | { kind: "add-state-note" }
  | { kind: "add-sequence-participant" }
  | { kind: "add-sequence-message" }
  | { kind: "add-sequence-structure"; structureKind: SequenceStructureKind };

type AppDialogAction =
  | { type: "open"; dialog: AppDialog }
  | { type: "close"; kind?: AppDialog["kind"] }
  | { type: "toggle-command-palette" };

export function appDialogReducer(state: AppDialog | undefined, action: AppDialogAction): AppDialog | undefined {
  if (action.type === "open") return action.dialog;
  if (action.type === "toggle-command-palette")
    return state?.kind === "command-palette" ? undefined : { kind: "command-palette" };
  return !action.kind || state?.kind === action.kind ? undefined : state;
}

export function useAppDialog() {
  const [dialog, dispatch] = useReducer(appDialogReducer, undefined);
  const openDialog = useCallback((next: AppDialog) => dispatch({ type: "open", dialog: next }), []);
  const closeDialog = useCallback(
    (kind?: AppDialog["kind"]) => dispatch(kind ? { type: "close", kind } : { type: "close" }),
    [],
  );
  const toggleCommandPalette = useCallback(() => dispatch({ type: "toggle-command-palette" }), []);
  return { dialog, openDialog, closeDialog, toggleCommandPalette };
}
