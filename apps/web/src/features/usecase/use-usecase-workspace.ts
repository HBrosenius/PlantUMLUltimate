import { useCallback } from "react";
import type { UseCaseDocument } from "@plantuml-studio/diagram-usecase";
import type { UseCaseController } from "./use-usecase-controller";
import { useUseCaseActions } from "./use-usecase-actions";

type UseCaseDialogKind = "element" | "relationship" | "package" | "note";

export interface UseCaseWorkspaceInputs {
  source: string;
  document: UseCaseDocument;
  /** The one controller instance `App` already created; the selection state must not be duplicated. */
  controller: UseCaseController;
  commitSource(source: string, description: string): boolean;
  closeDialog(id: `add-usecase-${UseCaseDialogKind}`): void;
  reportMessage(message: string): void;
}

const confirmDelete = (message: string) => window.confirm(message);

/**
 * The use case workspace as one grouped value: the parsed document, the selection controller and the edit actions
 * wired to that selection. The preview, inspectors and dialogs take this single object instead of ~40 loose props.
 */
export function useUseCaseWorkspace({
  source,
  document,
  controller,
  commitSource,
  closeDialog,
  reportMessage,
}: UseCaseWorkspaceInputs) {
  const closeUseCaseDialog = useCallback(
    (kind: UseCaseDialogKind) => closeDialog(`add-usecase-${kind}`),
    [closeDialog],
  );
  const actions = useUseCaseActions({
    source,
    document,
    selectedElement: controller.selectedElement,
    selectedRelationship: controller.selectedRelationship,
    selectedPackage: controller.selectedPackage,
    selectedNote: controller.selectedNote,
    commitSource,
    confirmDelete,
    closeDialog: closeUseCaseDialog,
    selectObject: controller.selectObject,
    reportMessage,
  });
  return { document, controller, actions };
}

export type UseCaseWorkspace = ReturnType<typeof useUseCaseWorkspace>;
