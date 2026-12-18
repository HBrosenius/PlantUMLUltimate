import { useMemo, useState } from "react";
import type { WbsDocument } from "@plantuml-studio/diagram-wbs";
import type { WbsController } from "./use-wbs-controller";
import { useWbsActions } from "./use-wbs-actions";
import { useStableActions, useShallowStable } from "../../use-stable-value";

export interface WbsWorkspaceInputs {
  source: string;
  document: WbsDocument;
  /** The one controller instance `App` already created; the selection state must not be duplicated. */
  controller: WbsController;
  commitSource(source: string, description: string): boolean;
  closeDialog(id: "add-wbs-node"): void;
  reportMessage(message: string): void;
}

export interface PendingWbsRelink {
  nodeId: string;
  documentId: string;
  targetTaskId: string;
}

const confirmDelete = (message: string) => window.confirm(message);

/**
 * The WBS workspace as one grouped value: the parsed document, the selection controller and the edit actions wired
 * to that selection, plus the pending delete and relink confirmations. The WBS-Gantt link model, sync and actions stay
 * in `App` because they read the Gantt kind and the open tabs as well.
 */
export function useWbsWorkspace({
  source,
  document,
  controller: liveController,
  commitSource,
  closeDialog,
  reportMessage,
}: WbsWorkspaceInputs) {
  const controller = useShallowStable(liveController);
  const [pendingDeleteNodeId, setPendingDeleteNodeId] = useState<string>();
  const [pendingRelink, setPendingRelink] = useState<PendingWbsRelink>();
  const actions = useStableActions(
    useWbsActions({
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
    }),
  );
  const pending = useMemo(
    () => ({
      deleteNodeId: pendingDeleteNodeId,
      setDeleteNodeId: setPendingDeleteNodeId,
      relink: pendingRelink,
      setRelink: setPendingRelink,
    }),
    [pendingDeleteNodeId, pendingRelink],
  );
  return useMemo(() => ({ document, controller, actions, pending }), [document, controller, actions, pending]);
}

export type WbsWorkspace = ReturnType<typeof useWbsWorkspace>;
