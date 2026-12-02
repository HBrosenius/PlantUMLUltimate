import { InspectorPanel } from "./InspectorPanel";
import { useEffect, useId, useRef, useState } from "react";
import { ColorField, ColorSwatch, SharedColorDatalist } from "./ColorField";
import { useAutoApply } from "./use-auto-apply";
import type {
  SequenceActivation,
  SequenceFragment,
  SequenceNote,
  SequenceStructure,
  SequenceStructureInput,
  SequenceTimelineItem,
  SequenceReference,
  SequenceParticipantBox,
  SequenceAutonumber,
  SequenceCreation,
  SequenceParticipantKind,
  SequenceDuration,
} from "@plantuml-studio/diagram-sequence";

export function SequenceStructureInspector({
  structure,
  participants,
  anchors,
  onApply,
  onDelete,
  onClose,
}: {
  structure: SequenceStructure;
  participants: string[];
  anchors: string[];
  onApply(value: SequenceStructureInput): void;
  onDelete(): void;
  onClose(): void;
}) {
  const shared = { onApply, onDelete };
  return (
    <InspectorPanel className="task-inspector sequence-structure-inspector" aria-label="Sequence structure inspector">
      <header>
        <strong>Sequence structure inspector</strong>
        <button onClick={onClose} aria-label="Close Sequence structure inspector">
          ×
        </button>
      </header>
      {isFragment(structure) ? (
        <FragmentForm key={structure.id} structure={structure} {...shared} />
      ) : isActivation(structure) ? (
        <ActivationForm key={structure.id} structure={structure} participants={participants} {...shared} />
      ) : isNote(structure) ? (
        <NoteForm key={structure.id} structure={structure} participants={participants} {...shared} />
      ) : isReference(structure) ? (
        <ReferenceForm key={structure.id} structure={structure} participants={participants} {...shared} />
      ) : isBox(structure) ? (
        <BoxForm key={structure.id} structure={structure} participants={participants} {...shared} />
      ) : isAutonumber(structure) ? (
        <AutonumberForm key={structure.id} structure={structure} {...shared} />
      ) : isCreation(structure) ? (
        <CreationForm key={structure.id} structure={structure} {...shared} />
      ) : isDuration(structure) ? (
        <DurationForm key={structure.id} structure={structure} anchors={anchors} {...shared} />
      ) : (
        <TimelineForm key={structure.id} structure={structure} {...shared} />
      )}
    </InspectorPanel>
  );
}

interface FormProps<S> {
  structure: S;
  onApply(value: SequenceStructureInput): void;
  onDelete(): void;
}

/**
 * Every structure form keeps a plain draft of its fields. Choices apply at once, text when the field is left, and an
 * invalid draft is held back with its reason. `toInput` is also what two drafts are compared by, so the source echoing
 * an edit back never resets the form.
 */
function useStructureDraft<S, D>(
  structure: S,
  toDraft: (structure: S) => D,
  toInput: (draft: D, structure: S) => SequenceStructureInput,
  options: {
    problem?: (draft: D) => string | undefined;
    onApply(value: SequenceStructureInput): void;
    adopt?: (draft: D, external: D) => D;
  },
) {
  const { problem, onApply, adopt } = options;
  const auto = useAutoApply(toDraft(structure), {
    valid: (draft) => !problem?.(draft),
    onApply: (draft) => onApply(toInput(draft, structure)),
    shape: (draft) => JSON.stringify(toInput(draft, structure)),
    ...(adopt ? { adopt } : {}),
  });
  const set = (patch: Partial<D>, applyNow = false) => auto.edit({ ...auto.value, ...patch }, applyNow);
  return { draft: auto.value, set, apply: auto.apply, form: auto.form, problem: problem?.(auto.value) };
}

const Problem = ({ id, children }: { id: string; children: string | undefined }) =>
  children ? (
    <span id={id} className="field-error" role="alert">
      {children}
    </span>
  ) : null;

const PARTICIPANT_KINDS = ["participant", "actor", "boundary", "control", "entity", "database", "collections", "queue"];

function DurationForm({ structure, anchors, onApply, onDelete }: FormProps<SequenceDuration> & { anchors: string[] }) {
  const { draft, set, apply, form, problem } = useStructureDraft(
    structure,
    (item) => ({ fromAnchor: item.fromAnchor, toAnchor: item.toAnchor, arrow: item.arrow, label: item.label }),
    (item): SequenceStructureInput => ({ kind: "duration", ...item }),
    {
      onApply,
      problem: (item) =>
        !item.fromAnchor.trim() || !item.toAnchor.trim()
          ? "Enter a start and an end anchor."
          : !item.arrow.trim()
            ? "Enter an arrow."
            : undefined,
    },
  );
  return (
    <form {...form}>
      <label>
        Start anchor
        <input
          list="sequence-anchor-options"
          aria-invalid={!draft.fromAnchor.trim()}
          value={draft.fromAnchor}
          onChange={(event) => set({ fromAnchor: event.target.value })}
          onBlur={() => apply()}
        />
      </label>
      <label>
        End anchor
        <input
          list="sequence-anchor-options"
          aria-invalid={!draft.toAnchor.trim()}
          value={draft.toAnchor}
          onChange={(event) => set({ toAnchor: event.target.value })}
          onBlur={() => apply()}
        />
      </label>
      <datalist id="sequence-anchor-options">
        {anchors.map((anchor) => (
          <option key={anchor} value={anchor} />
        ))}
      </datalist>
      <label>
        Arrow
        <input
          aria-invalid={!draft.arrow.trim()}
          value={draft.arrow}
          onChange={(event) => set({ arrow: event.target.value })}
          onBlur={() => apply()}
        />
      </label>
      <label>
        Label
        <input value={draft.label} onChange={(event) => set({ label: event.target.value })} onBlur={() => apply()} />
      </label>
      <Problem id="structure-problem">{problem}</Problem>
      <Actions onDelete={onDelete} />
    </form>
  );
}

function CreationForm({ structure, onApply, onDelete }: FormProps<SequenceCreation>) {
  const { draft, set, apply, form, problem } = useStructureDraft(
    structure,
    (item) => ({ participantKind: item.participantKind, participant: item.participant }),
    (item): SequenceStructureInput => ({ kind: "create", ...item }),
    { onApply, problem: (item) => (item.participant.trim() ? undefined : "Enter a participant name.") },
  );
  return (
    <form {...form}>
      <label>
        Participant type
        <select
          value={draft.participantKind}
          onChange={(event) => set({ participantKind: event.target.value as SequenceParticipantKind }, true)}
        >
          {PARTICIPANT_KINDS.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </label>
      <label>
        Name
        <input
          aria-invalid={Boolean(problem)}
          value={draft.participant}
          onChange={(event) => set({ participant: event.target.value })}
          onBlur={() => apply()}
        />
        <Problem id="structure-problem">{problem}</Problem>
      </label>
      <Actions onDelete={onDelete} />
    </form>
  );
}

function ReferenceForm({
  structure,
  participants,
  onApply,
  onDelete,
}: FormProps<SequenceReference> & { participants: string[] }) {
  const { draft, set, apply, form } = useStructureDraft(
    structure,
    (item) => ({
      first: item.participants[0] ?? participants[0] ?? "",
      second: item.participants[1] ?? "",
      text: item.text,
      color: item.color ?? "",
    }),
    (item, current): SequenceStructureInput => ({
      kind: "reference",
      participants: [item.first, item.second].filter(Boolean),
      text: item.text,
      multiline: current.multiline || item.text.includes("\n"),
      ...(item.color.trim() ? { color: item.color } : {}),
    }),
    { onApply },
  );
  return (
    <form {...form}>
      <label>
        First participant
        <select value={draft.first} onChange={(event) => set({ first: event.target.value }, true)}>
          {participants.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </label>
      <label>
        Second participant
        <select value={draft.second} onChange={(event) => set({ second: event.target.value }, true)}>
          <option value="">None</option>
          {participants.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </label>
      <label>
        Text
        <textarea
          rows={4}
          value={draft.text}
          onChange={(event) => set({ text: event.target.value })}
          onBlur={() => apply()}
        />
      </label>
      <ColorField value={draft.color} onChange={(color) => set({ color })} onBlur={() => apply()} />
      <Actions onDelete={onDelete} />
    </form>
  );
}

function BoxForm({
  structure,
  participants,
  onApply,
  onDelete,
}: FormProps<SequenceParticipantBox> & { participants: string[] }) {
  const { draft, set, apply, form } = useStructureDraft(
    structure,
    (item) => ({ label: item.label, color: item.color ?? "", participants: item.participants }),
    (item): SequenceStructureInput => ({
      kind: "box",
      label: item.label,
      participants: item.participants,
      ...(item.color.trim() ? { color: item.color } : {}),
    }),
    { onApply },
  );
  return (
    <form {...form}>
      <label>
        Label
        <input value={draft.label} onChange={(event) => set({ label: event.target.value })} onBlur={() => apply()} />
      </label>
      <ColorField value={draft.color} onChange={(color) => set({ color })} onBlur={() => apply()} />
      <fieldset>
        <legend>Participants</legend>
        {participants.map((name) => (
          <label key={name} className="checkbox-row">
            <input
              type="checkbox"
              checked={draft.participants.includes(name)}
              onChange={() =>
                set(
                  {
                    participants: draft.participants.includes(name)
                      ? draft.participants.filter((item) => item !== name)
                      : [...draft.participants, name],
                  },
                  true,
                )
              }
            />
            {name}
          </label>
        ))}
      </fieldset>
      <Actions onDelete={onDelete} />
    </form>
  );
}

function AutonumberForm({ structure, onApply, onDelete }: FormProps<SequenceAutonumber>) {
  const { draft, set, apply, form } = useStructureDraft(
    structure,
    (item) => ({ command: item.command, value: item.value.replace(/^inc\s*/i, "") }),
    (item): SequenceStructureInput => ({
      kind: "autonumber",
      command: item.command,
      ...(item.value.trim() ? { value: item.value } : {}),
    }),
    { onApply },
  );
  return (
    <form {...form}>
      <label>
        Command
        <select
          value={draft.command}
          onChange={(event) => set({ command: event.target.value as typeof draft.command }, true)}
        >
          <option value="start">Start</option>
          <option value="stop">Stop</option>
          <option value="resume">Resume</option>
          <option value="increment">Increment</option>
        </select>
      </label>
      {draft.command !== "stop" && (
        <label>
          Parameters
          <input
            value={draft.value}
            onChange={(event) => set({ value: event.target.value })}
            onBlur={() => apply()}
            placeholder={draft.command === "start" ? '10 5 "000"' : draft.command === "increment" ? "A" : "Optional"}
          />
        </label>
      )}
      <Actions onDelete={onDelete} />
    </form>
  );
}

/** Edits apply as they are made, so the only action left is Delete. */
const Actions = ({ onDelete }: { onDelete(): void }) => (
  <div className="inspector-actions">
    <button type="button" className="danger" onClick={onDelete}>
      Delete
    </button>
  </div>
);

interface BranchDraft {
  /** UI-only identity so reordered rows keep their DOM (and focus); it is stripped before applying. */
  key: string;
  label: string;
  color?: string;
  originalIndex?: number;
}
let addedBranchCount = 0;

function FragmentForm({ structure, onApply, onDelete }: FormProps<SequenceFragment>) {
  const { draft, set, apply, form } = useStructureDraft(
    structure,
    (item) => ({
      kind: item.kind,
      label: item.label,
      secondaryLabel: item.secondaryLabel ?? "",
      headerColor: item.headerColor ?? "",
      backgroundColor: item.backgroundColor ?? "",
      branches: item.branches.map((branch, originalIndex): BranchDraft => ({
        ...branch,
        originalIndex,
        key: `branch-${originalIndex}`,
      })),
    }),
    (item): SequenceStructureInput => ({
      kind: "fragment",
      fragmentKind: item.kind,
      label: item.label,
      ...(item.secondaryLabel.trim() ? { secondaryLabel: item.secondaryLabel } : {}),
      ...(item.headerColor.trim() ? { headerColor: item.headerColor } : {}),
      ...(item.backgroundColor.trim() ? { backgroundColor: item.backgroundColor } : {}),
      ...(item.kind === "alt" || item.kind === "par"
        ? { branches: item.branches.map(({ key: _key, ...branch }) => branch) }
        : {}),
    }),
    {
      onApply,
      // After our own edit the source numbers its branches again; keep the rows (and their keys) and take the numbers.
      adopt: (current, external) =>
        current.branches.every((branch, index) => branch.originalIndex === external.branches[index]?.originalIndex)
          ? current
          : {
              ...current,
              branches: current.branches.map((branch, index) =>
                external.branches[index]?.originalIndex === undefined
                  ? branch
                  : { ...branch, originalIndex: external.branches[index]!.originalIndex! },
              ),
            },
    },
  );
  const { kind, branches } = draft;
  const moveButtons = useRef(new Map<string, HTMLButtonElement>());
  const [pendingFocus, setPendingFocus] = useState<{ key: string; direction: -1 | 1 }>();
  useEffect(() => {
    if (!pendingFocus) return;
    setPendingFocus(undefined);
    const preferred = moveButtons.current.get(`${pendingFocus.key}:${pendingFocus.direction}`);
    const fallback = moveButtons.current.get(`${pendingFocus.key}:${-pendingFocus.direction}`);
    (preferred && !preferred.disabled ? preferred : fallback)?.focus();
  }, [pendingFocus]);
  const setBranches = (next: BranchDraft[], applyNow = false) => set({ branches: next }, applyNow);
  const moveBranch = (index: number, direction: -1 | 1, button: HTMLButtonElement) => {
    const moved = branches[index];
    const target = index + direction;
    if (!moved || target < 0 || target >= branches.length) return;
    const next = [...branches];
    [next[index], next[target]] = [next[target]!, next[index]!];
    setBranches(next, true);
    if (button.ownerDocument.activeElement === button) setPendingFocus({ key: moved.key, direction });
  };
  const colorListId = useId();
  return (
    <form {...form}>
      <label>
        Fragment type
        <select value={kind} onChange={(event) => set({ kind: event.target.value as typeof kind }, true)}>
          {["alt", "opt", "loop", "par", "break", "critical", "group"].map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
      </label>
      <label>
        Label
        <input value={draft.label} onChange={(event) => set({ label: event.target.value })} onBlur={() => apply()} />
      </label>
      {kind === "group" && (
        <label>
          Secondary label
          <input
            value={draft.secondaryLabel}
            onChange={(event) => set({ secondaryLabel: event.target.value })}
            onBlur={() => apply()}
          />
        </label>
      )}
      <ColorField
        label="Header color"
        value={draft.headerColor}
        onChange={(headerColor) => set({ headerColor })}
        onBlur={() => apply()}
        placeholder="#Gold"
        datalistId={colorListId}
      />
      <ColorField
        label="Background color"
        value={draft.backgroundColor}
        onChange={(backgroundColor) => set({ backgroundColor })}
        onBlur={() => apply()}
        placeholder="#LightBlue"
        datalistId={colorListId}
      />
      <SharedColorDatalist id={colorListId} />
      {(kind === "alt" || kind === "par") && (
        <fieldset>
          <legend>Alternative branches</legend>
          {branches.map((branch, index) => (
            <div className="sequence-branch-row" key={branch.key}>
              <input
                aria-label={`Branch ${index + 2} label`}
                value={branch.label}
                onChange={(event) =>
                  setBranches(
                    branches.map((item, itemIndex) =>
                      itemIndex === index ? { ...item, label: event.target.value } : item,
                    ),
                  )
                }
                onBlur={() => apply()}
                placeholder="Label"
              />
              <span className="sequence-branch-color">
                <ColorSwatch value={branch.color ?? ""} />
                <input
                  aria-label={`Branch ${index + 2} color`}
                  list={colorListId}
                  value={branch.color ?? ""}
                  onChange={(event) =>
                    setBranches(
                      branches.map((item, itemIndex) =>
                        itemIndex === index
                          ? {
                              key: item.key,
                              label: item.label,
                              ...(item.originalIndex === undefined ? {} : { originalIndex: item.originalIndex }),
                              ...(event.target.value.trim() ? { color: event.target.value } : {}),
                            }
                          : item,
                      ),
                    )
                  }
                  onBlur={() => apply()}
                  placeholder="#Pink"
                />
              </span>
              <button
                type="button"
                aria-label={`Remove branch ${index + 2}`}
                onClick={() =>
                  setBranches(
                    branches.filter((_, itemIndex) => itemIndex !== index),
                    true,
                  )
                }
              >
                ×
              </button>
              <button
                type="button"
                aria-label={`Move branch ${index + 2} up`}
                disabled={index === 0}
                ref={(element) => {
                  if (element) moveButtons.current.set(`${branch.key}:-1`, element);
                  else moveButtons.current.delete(`${branch.key}:-1`);
                }}
                onClick={(event) => moveBranch(index, -1, event.currentTarget)}
              >
                ↑
              </button>
              <button
                type="button"
                aria-label={`Move branch ${index + 2} down`}
                disabled={index === branches.length - 1}
                ref={(element) => {
                  if (element) moveButtons.current.set(`${branch.key}:1`, element);
                  else moveButtons.current.delete(`${branch.key}:1`);
                }}
                onClick={(event) => moveBranch(index, 1, event.currentTarget)}
              >
                ↓
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              setBranches([...branches, { key: `added-${addedBranchCount++}`, label: "alternative" }], true)
            }
          >
            Add branch
          </button>
        </fieldset>
      )}
      <Actions onDelete={onDelete} />
    </form>
  );
}

function ActivationForm({
  structure,
  participants,
  onApply,
  onDelete,
}: FormProps<SequenceActivation> & { participants: string[] }) {
  const { draft, set, apply, form } = useStructureDraft(
    structure,
    (item) => ({ action: item.kind, participant: item.participant, color: item.color ?? "" }),
    (item): SequenceStructureInput => ({
      kind: "activation",
      action: item.action,
      participant: item.participant,
      ...(item.action === "activate" && item.color.trim() ? { color: item.color } : {}),
    }),
    { onApply },
  );
  return (
    <form {...form}>
      <label>
        Action
        <select
          value={draft.action}
          onChange={(event) => set({ action: event.target.value as typeof draft.action }, true)}
        >
          <option value="activate">Activate</option>
          <option value="deactivate">Deactivate</option>
          <option value="destroy">Destroy</option>
        </select>
      </label>
      <label>
        Participant
        <select value={draft.participant} onChange={(event) => set({ participant: event.target.value }, true)}>
          {participants.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </label>
      {draft.action === "activate" && (
        <ColorField value={draft.color} onChange={(color) => set({ color })} onBlur={() => apply()} />
      )}
      <Actions onDelete={onDelete} />
    </form>
  );
}

const placementHasParticipant = (placement: string) =>
  placement === "over" || placement === "left of" || placement === "right of";

function NoteForm({
  structure,
  participants,
  onApply,
  onDelete,
}: FormProps<SequenceNote> & { participants: string[] }) {
  const { draft, set, apply, form, problem } = useStructureDraft(
    structure,
    (item) => ({
      shape: item.shape,
      aligned: item.aligned,
      placement: item.placement,
      first: item.participants[0] ?? participants[0] ?? "",
      second: item.participants[1] ?? "",
      text: item.text,
      color: item.color ?? "",
    }),
    (item): SequenceStructureInput => ({
      kind: "note",
      shape: item.shape,
      aligned: item.aligned,
      placement: item.placement,
      participants: placementHasParticipant(item.placement)
        ? [item.first, ...(item.placement === "over" ? [item.second] : [])].filter(Boolean)
        : [],
      text: item.text,
      ...(item.color.trim() ? { color: item.color } : {}),
    }),
    {
      onApply,
      problem: (item) =>
        placementHasParticipant(item.placement) && !item.first
          ? "Choose the participant the note belongs to."
          : undefined,
    },
  );
  return (
    <form {...form}>
      <label>
        Shape
        <select
          value={draft.shape}
          onChange={(event) => set({ shape: event.target.value as typeof draft.shape }, true)}
        >
          <option value="note">Folded note</option>
          <option value="hnote">Hexagonal note</option>
          <option value="rnote">Rectangular note</option>
        </select>
      </label>
      <label className="checkbox-row">
        <input
          type="checkbox"
          checked={draft.aligned}
          onChange={(event) => set({ aligned: event.target.checked }, true)}
        />
        Align with previous note
      </label>
      <label>
        Placement
        <select
          value={draft.placement}
          onChange={(event) => set({ placement: event.target.value as typeof draft.placement }, true)}
        >
          {["left", "right", "over", "across", "left of", "right of"].map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
      </label>
      {placementHasParticipant(draft.placement) && (
        <label>
          Participant
          <select
            aria-invalid={Boolean(problem)}
            value={draft.first}
            onChange={(event) => set({ first: event.target.value }, true)}
          >
            {participants.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
          <Problem id="structure-problem">{problem}</Problem>
        </label>
      )}
      {draft.placement === "over" && (
        <label>
          Second participant
          <select value={draft.second} onChange={(event) => set({ second: event.target.value }, true)}>
            <option value="">None</option>
            {participants.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
      )}
      <label>
        Text
        <textarea
          rows={4}
          value={draft.text}
          onChange={(event) => set({ text: event.target.value })}
          onBlur={() => apply()}
        />
      </label>
      <ColorField value={draft.color} onChange={(color) => set({ color })} onBlur={() => apply()} />
      <Actions onDelete={onDelete} />
    </form>
  );
}

function TimelineForm({ structure, onApply, onDelete }: FormProps<SequenceTimelineItem>) {
  const space = structure.kind === "space";
  const { draft, set, apply, form, problem } = useStructureDraft(
    structure,
    (item) => ({ label: item.label }),
    (item, current): SequenceStructureInput =>
      current.kind === "space"
        ? { kind: "space", ...(Number(item.label) > 0 ? { pixels: Number(item.label) } : {}) }
        : { kind: current.kind, label: item.label },
    {
      onApply,
      problem: (item) =>
        space && item.label.trim() && !/^\d{1,5}$/.test(item.label.trim())
          ? "Enter a whole number of pixels."
          : undefined,
    },
  );
  return (
    <form {...form}>
      <label>
        {space ? "Pixels" : "Label"}
        <input
          type={space ? "number" : "text"}
          aria-invalid={Boolean(problem)}
          value={draft.label}
          onChange={(event) => set({ label: event.target.value })}
          onBlur={() => apply()}
        />
        <Problem id="structure-problem">{problem}</Problem>
      </label>
      <Actions onDelete={onDelete} />
    </form>
  );
}

function isFragment(value: SequenceStructure): value is SequenceFragment {
  return value.id.startsWith("fragment-");
}
function isActivation(value: SequenceStructure): value is SequenceActivation {
  return value.id.startsWith("activation-");
}
function isNote(value: SequenceStructure): value is SequenceNote {
  return value.id.startsWith("note-");
}
function isReference(value: SequenceStructure): value is SequenceReference {
  return value.id.startsWith("reference-");
}
function isBox(value: SequenceStructure): value is SequenceParticipantBox {
  return value.id.startsWith("box-");
}
function isAutonumber(value: SequenceStructure): value is SequenceAutonumber {
  return value.id.startsWith("autonumber-");
}
function isCreation(value: SequenceStructure): value is SequenceCreation {
  return value.id.startsWith("creation-");
}
function isDuration(value: SequenceStructure): value is SequenceDuration {
  return value.id.startsWith("duration-");
}
