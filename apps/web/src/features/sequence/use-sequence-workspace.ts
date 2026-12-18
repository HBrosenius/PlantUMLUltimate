import { useCallback } from "react";
import type { SequenceDocument, SequenceStructure } from "@plantuml-studio/diagram-sequence";
import type { SequenceController } from "./use-sequence-controller";
import { useSequenceActions } from "./use-sequence-actions";

type SequenceDialogKind = "participant" | "message" | "structure";

export interface SequenceWorkspaceInputs {
  source: string;
  document: SequenceDocument;
  structures: SequenceStructure[];
  /** The one controller instance `App` already created; the selection state must not be duplicated. */
  controller: SequenceController;
  commitSource(source: string, description: string): boolean;
  mapProjectRename(
    kind: "sequence-participant",
    from: number,
    declaration: { symbolKey: string; from: number; to: number },
    source: string,
  ): Promise<void>;
  closeDialog(id: `add-sequence-${SequenceDialogKind}`): void;
  reportMessage(message: string): void;
}

const confirmDelete = (message: string) => window.confirm(message);

/**
 * The sequence workspace as one grouped value: the parsed document and its structures, the selection controller and
 * the edit actions wired to that selection, plus the two derived lists only the sequence dialogs and inspectors read.
 */
export function useSequenceWorkspace({
  source,
  document,
  structures,
  controller,
  commitSource,
  mapProjectRename,
  closeDialog,
  reportMessage,
}: SequenceWorkspaceInputs) {
  const closeSequenceDialog = useCallback(
    (kind: SequenceDialogKind) => closeDialog(`add-sequence-${kind}`),
    [closeDialog],
  );
  const actions = useSequenceActions({
    source,
    document,
    structures,
    selectedParticipant: controller.selectedParticipant,
    selectedMessage: controller.selectedMessage,
    selectedStructure: controller.selectedStructure,
    commitSource,
    mapProjectRename,
    confirmDelete,
    closeDialog: closeSequenceDialog,
    selectParticipant: controller.setSelectedParticipantId,
    selectMessage: controller.setSelectedMessageId,
    selectStructure: controller.setSelectedStructureId,
    reportMessage,
  });
  const participantNames = [
    ...new Set([
      ...document.participants.map((participant) => participant.alias ?? participant.label),
      ...document.creations.map((creation) => creation.participant),
    ]),
  ];
  const messageAnchors = document.messages.flatMap((message) => (message.anchor ? [message.anchor] : []));
  return { document, structures, controller, actions, participantNames, messageAnchors };
}

export type SequenceWorkspace = ReturnType<typeof useSequenceWorkspace>;
