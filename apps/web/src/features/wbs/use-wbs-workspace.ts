import type { WbsDocument } from "@plantuml-studio/diagram-wbs";
import type { WbsController } from "./use-wbs-controller";
import { useWbsActions } from "./use-wbs-actions";

export interface WbsWorkspaceInputs {
  source: string;
  document: WbsDocument;
  /** The one controller instance `App` already created; the selection state must not be duplicated. */
  controller: WbsController;
  commitSource(source: string, description: string): boolean;
  closeDialog(id: "add-wbs-node"): void;
  reportMessage(message: string): void;
}

const confirmDelete = (message: string) => window.confirm(message);

/**
 * The WBS workspace as one grouped value: the parsed document, the selection controller and the edit actions wired
 * to that selection. The WBS-Gantt link model and sync stay in `App` because they read the Gantt kind as well.
 */
export function useWbsWorkspace({
  source,
  document,
  controller,
  commitSource,
  closeDialog,
  reportMessage,
}: WbsWorkspaceInputs) {
  const actions = useWbsActions({
    source,
    document,
    selectedNode: controller.selectedNode,
    selectedRelationship: controller.selectedRelationship,
    commitSource,
    confirmDelete,
    closeAddNode: () => closeDialog("add-wbs-node"),
    clearSelectedNode: controller.clearSelectedNode,
    clearSelectedRelationship: controller.clearSelectedRelationship,
    reportMessage,
  });
  return { document, controller, actions };
}

export type WbsWorkspace = ReturnType<typeof useWbsWorkspace>;
