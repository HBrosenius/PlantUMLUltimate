import { useCallback, useMemo } from "react";
import type { ActivityDocument } from "@plantuml-studio/diagram-activity";
import type { ActivityDialogKind } from "./ActivityDialogs";
import type { ActivityController } from "./use-activity-controller";
import { useActivityActions } from "./use-activity-actions";
import { useStableActions, useShallowStable } from "../../use-stable-value";

export interface ActivityWorkspaceInputs {
  source: string;
  document: ActivityDocument;
  /** The one controller instance `App` already created; the selection state must not be duplicated. */
  controller: ActivityController;
  commitSource(source: string, description: string): boolean;
  closeDialog(id: `add-activity-${ActivityDialogKind}`): void;
  reportMessage(message: string): void;
}

/**
 * The activity workspace as one grouped value: the parsed document, the selection controller and the edit actions
 * wired to that selection. The preview, inspectors and dialogs take this single object instead of ~50 loose props.
 */
export function useActivityWorkspace({
  source,
  document,
  controller: liveController,
  commitSource,
  closeDialog,
  reportMessage,
}: ActivityWorkspaceInputs) {
  const controller = useShallowStable(liveController);
  const closeActivityDialog = useCallback(
    (kind: ActivityDialogKind) => closeDialog(`add-activity-${kind}`),
    [closeDialog],
  );
  const actions = useStableActions(
    useActivityActions({
      source,
      document,
      selectedAction: controller.selectedAction,
      selectedTerminal: controller.selectedTerminal,
      selectedPartition: controller.selectedPartition,
      selectedNote: controller.selectedNote,
      selectedControl: controller.selectedControl,
      selectedArrow: controller.selectedArrow,
      commitSource,
      closeDialog: closeActivityDialog,
      clearSelection: controller.clearSelection,
      reportMessage,
    }),
  );
  return useMemo(() => ({ document, controller, actions }), [document, controller, actions]);
}

export type ActivityWorkspace = ReturnType<typeof useActivityWorkspace>;
