import { InspectorPanel } from "./InspectorPanel";
import { useId } from "react";
import { useAutoApply } from "./use-auto-apply";
import type { SequenceParticipant, SequenceParticipantKind } from "@plantuml-studio/diagram-sequence";
import { ColorField, SharedColorDatalist } from "./ColorField";
import { SequenceParticipantKindSelect } from "./SequenceParticipantKindSelect";

export interface SequenceParticipantInspectorValue {
  kind: SequenceParticipantKind;
  label: string;
  alias: string;
  color: string;
  stereotype: string;
  spotCharacter: string;
  spotColor: string;
  order: number | undefined;
}

function participantValue(participant: SequenceParticipant): SequenceParticipantInspectorValue {
  return {
    kind: participant.kind,
    label: participant.label,
    alias: participant.alias ?? "",
    color: participant.color ?? "",
    stereotype: participant.stereotype ?? "",
    spotCharacter: participant.spotCharacter ?? "",
    spotColor: participant.spotColor ?? "",
    order: participant.order,
  };
}

export function SequenceParticipantInspector({
  participant,
  onApply,
  onDelete,
  onClose,
  canMove,
  onMove,
}: {
  participant: SequenceParticipant;
  /** Whether a participant sits to the left / right: the keyboard alternative to dragging the header (WCAG 2.5.7). */
  canMove?: { left: boolean; right: boolean };
  onMove?(direction: -1 | 1): void;
  onApply(value: SequenceParticipantInspectorValue, previous: SequenceParticipantInspectorValue): void;
  onDelete(): void;
  onClose(): void;
}) {
  const colorListId = useId();
  const { value, edit, apply, form } = useAutoApply(participantValue(participant), {
    valid: (next) => Boolean(next.label.trim()),
    onApply,
  });
  const update = <K extends keyof SequenceParticipantInspectorValue>(
    key: K,
    next: SequenceParticipantInspectorValue[K],
    applyNow = false,
  ) => edit({ ...value, [key]: next }, applyNow);
  const nameMissing = !value.label.trim();
  return (
    <InspectorPanel
      className="task-inspector sequence-participant-inspector"
      aria-label="Participant inspector"
      invalidDraft={nameMissing}
    >
      <header>
        <div>
          <strong>Participant inspector</strong>
          <small className="inspector-selection">{participant.label}</small>
        </div>
        <button onClick={onClose} aria-label="Close participant inspector">
          ×
        </button>
      </header>
      <form {...form}>
        <label>
          Shape
          <SequenceParticipantKindSelect value={value.kind} onChange={(kind) => update("kind", kind, true)} />
        </label>
        <label>
          Name
          <input
            required
            aria-invalid={nameMissing}
            aria-describedby={nameMissing ? "participant-name-error" : undefined}
            value={value.label}
            onChange={(event) => update("label", event.target.value)}
            onBlur={() => apply()}
          />
          {nameMissing && (
            <span id="participant-name-error" className="field-error" role="alert">
              Enter a participant name.
            </span>
          )}
        </label>
        <label>
          Alias
          <input value={value.alias} onChange={(event) => update("alias", event.target.value)} onBlur={() => apply()} />
        </label>
        <ColorField
          value={value.color}
          onChange={(color) => update("color", color)}
          onBlur={() => apply()}
          placeholder="#LightBlue or #f97316"
          namePrefix="#"
          datalistId={colorListId}
        />
        <label>
          Stereotype
          <input
            value={value.stereotype}
            onChange={(event) => update("stereotype", event.target.value)}
            onBlur={() => apply()}
            placeholder="Service"
          />
        </label>
        <label>
          Spot character
          <input
            maxLength={1}
            value={value.spotCharacter}
            onChange={(event) => update("spotCharacter", event.target.value)}
            onBlur={() => apply()}
            placeholder="C"
          />
        </label>
        <ColorField
          label="Spot color"
          value={value.spotColor}
          onChange={(color) => update("spotColor", color)}
          onBlur={() => apply()}
          placeholder="#LightBlue or #ADD1B2"
          namePrefix="#"
          datalistId={colorListId}
        />
        <SharedColorDatalist id={colorListId} namePrefix="#" />
        <label>
          Display order
          <input
            type="number"
            value={value.order ?? ""}
            onChange={(event) => update("order", event.target.value === "" ? undefined : Number(event.target.value))}
            onBlur={() => apply()}
          />
        </label>
        {onMove && canMove && (
          <div className="inspector-actions participant-move-actions" role="group" aria-label="Move participant">
            <button type="button" data-participant-move="left" disabled={!canMove.left} onClick={() => onMove(-1)}>
              Move left
            </button>
            <button type="button" data-participant-move="right" disabled={!canMove.right} onClick={() => onMove(1)}>
              Move right
            </button>
          </div>
        )}
        <div className="inspector-actions">
          <button type="button" className="danger" onClick={onDelete}>
            Delete participant
          </button>
        </div>
      </form>
    </InspectorPanel>
  );
}
