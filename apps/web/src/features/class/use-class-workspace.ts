import { useCallback, useMemo } from "react";
import type { ClassDocument } from "@plantuml-studio/diagram-class";
import type { DiagramKind } from "../../model";
import type { ClassDialogKind } from "./ClassDialogs";
import type { ClassController } from "./use-class-controller";
import { useClassActions } from "./use-class-actions";
import { useStableActions, useShallowStable } from "../../use-stable-value";

export interface ClassWorkspaceInputs {
  diagramKind: DiagramKind;
  source: string;
  document: ClassDocument;
  /** The one controller instance `App` already created; the selection state must not be duplicated. */
  controller: ClassController;
  commitSource(source: string, description: string): boolean;
  mapProjectRename(
    kind: "class-entity",
    from: number,
    declaration: { symbolKey: string; from: number; to: number },
    source: string,
  ): Promise<void>;
  closeDialog(id: `add-class-${ClassDialogKind}`): void;
  reportMessage(message: string): void;
}

/**
 * The class (and component) workspace as one grouped value: the parsed document, the selection controller and the
 * edit actions wired to that selection, plus the add dialog closer. The preview, inspectors and dialogs take this single object instead of
 * ~50 loose props.
 */
export function useClassWorkspace({
  diagramKind,
  source,
  document,
  controller: liveController,
  commitSource,
  mapProjectRename,
  closeDialog,
  reportMessage,
}: ClassWorkspaceInputs) {
  const controller = useShallowStable(liveController);
  const closeClassDialog = useCallback((kind: ClassDialogKind) => closeDialog(`add-class-${kind}`), [closeDialog]);
  const actions = useStableActions(
    useClassActions({
      componentMode: diagramKind === "component",
      source,
      document,
      selectedEntity: controller.selectedEntity,
      selectedRelationship: controller.selectedRelationship,
      selectedPackage: controller.selectedPackage,
      selectedNote: controller.selectedNote,
      commitSource,
      mapProjectRename,
      closeDialog: closeClassDialog,
      selectObject: controller.setSelectedObjectId,
      reportMessage,
    }),
  );
  return useMemo(
    () => ({ document, controller, actions, closeDialog: closeClassDialog }),
    [document, controller, actions, closeClassDialog],
  );
}

export type ClassWorkspace = ReturnType<typeof useClassWorkspace>;
