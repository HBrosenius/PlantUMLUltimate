import { useEffect, useRef } from "react";
import type {
  SequenceMessage,
  SequenceParticipant,
  SequenceStructure,
  SequenceStructureInput,
} from "@plantuml-studio/diagram-sequence";
import type { SequenceSettings } from "../../sequence-settings";
import { SequenceSettingsInspector } from "../../SequenceSettingsInspector";
import {
  SequenceParticipantInspector,
  type SequenceParticipantInspectorValue,
} from "../../SequenceParticipantInspector";
import { SequenceMessageInspector, type SequenceMessageInspectorValue } from "../../SequenceMessageInspector";
import { SequenceStructureInspector } from "../../SequenceStructureInspector";

interface SequenceInspectorsProps {
  settingsOpen: boolean;
  settings: SequenceSettings;
  selectedParticipant: SequenceParticipant | undefined;
  selectedMessage: SequenceMessage | undefined;
  selectedStructure: SequenceStructure | undefined;
  participants: string[];
  /** Participants in source order, for the inspector's move controls. */
  participantOrder: readonly SequenceParticipant[];
  anchors: string[];
  onSettingsApply(value: SequenceSettings): void;
  onParticipantApply(value: SequenceParticipantInspectorValue, previous: SequenceParticipantInspectorValue): void;
  onParticipantDelete(): void;
  onParticipantReorder(id: string, targetId: string, placement: "before" | "after"): void;
  onMessageApply(value: SequenceMessageInspectorValue, previous: SequenceMessageInspectorValue): void;
  onMessageDelete(): void;
  onStructureApply(value: SequenceStructureInput): void;
  onStructureDelete(): void;
  onCloseSettings(): void;
  onCloseParticipant(): void;
  onCloseMessage(): void;
  onCloseStructure(): void;
}

export function SequenceInspectors({
  settingsOpen,
  settings,
  selectedParticipant,
  selectedMessage,
  selectedStructure,
  participants,
  participantOrder,
  anchors,
  onSettingsApply,
  onParticipantApply,
  onParticipantDelete,
  onParticipantReorder,
  onMessageApply,
  onMessageDelete,
  onStructureApply,
  onStructureDelete,
  onCloseSettings,
  onCloseParticipant,
  onCloseMessage,
  onCloseStructure,
}: SequenceInspectorsProps) {
  const moveFocus = useRef<"left" | "right" | undefined>(undefined);
  const index = selectedParticipant ? participantOrder.findIndex((item) => item.id === selectedParticipant.id) : -1;
  const sourceFrom = selectedParticipant?.sourceRange.from;
  // A move rewrites the source, which remounts the inspector (it is keyed by source position): put focus back on the
  // button that was used so a keyboard user can press it again.
  useEffect(() => {
    const side = moveFocus.current;
    moveFocus.current = undefined;
    if (!side) return;
    const other = side === "left" ? "right" : "left";
    (
      document.querySelector<HTMLElement>(`[data-participant-move="${side}"]:not(:disabled)`) ??
      document.querySelector<HTMLElement>(`[data-participant-move="${other}"]:not(:disabled)`)
    )?.focus();
  }, [sourceFrom, participantOrder]);
  return (
    <>
      {settingsOpen && (
        <SequenceSettingsInspector settings={settings} onApply={onSettingsApply} onClose={onCloseSettings} />
      )}
      {selectedParticipant && (
        <SequenceParticipantInspector
          key={selectedParticipant.sourceRange.from}
          participant={selectedParticipant}
          onApply={onParticipantApply}
          onDelete={onParticipantDelete}
          onClose={onCloseParticipant}
          canMove={{ left: index > 0, right: index >= 0 && index < participantOrder.length - 1 }}
          onMove={(direction) => {
            const target = participantOrder[index + direction];
            if (!selectedParticipant || !target) return;
            moveFocus.current = direction < 0 ? "left" : "right";
            onParticipantReorder(selectedParticipant.id, target.id, direction < 0 ? "before" : "after");
          }}
        />
      )}
      {selectedMessage && (
        <SequenceMessageInspector
          key={selectedMessage.id}
          message={selectedMessage}
          participants={participants}
          onApply={onMessageApply}
          onDelete={onMessageDelete}
          onClose={onCloseMessage}
        />
      )}
      {selectedStructure && (
        <SequenceStructureInspector
          key={selectedStructure.id}
          structure={selectedStructure}
          participants={participants}
          anchors={anchors}
          onApply={onStructureApply}
          onDelete={onStructureDelete}
          onClose={onCloseStructure}
        />
      )}
    </>
  );
}
