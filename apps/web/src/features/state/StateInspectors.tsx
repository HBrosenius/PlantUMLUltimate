import { useState } from "react";
import type {
  StateDocument,
  StateNode,
  StateNote,
  StateSettingsInput,
  StateTransition,
} from "@plantuml-studio/diagram-state";
import { CommitArea, CommitField, CommitSelect, InspectorHeader } from "../../InspectorFields";
import { InspectorPanel } from "../../InspectorPanel";
import { requestAiEditDialog } from "../ai-edits/ai-edit-bridge";
import {
  stateAiEditRange,
  stateKey,
  stateNoteKey,
  stateTransitionKey,
  STATE_DIRECTION_LABELS,
  STATE_LINE_STYLE_LABELS,
  STATE_PLACEMENT_LABELS,
  STATE_PLAIN_KIND_LABELS,
  STATE_START_END,
  stateContainers,
  stateDisplayName,
  stateEditBlocker,
  stateKindOf,
  stateNoteBlocker,
  stateCurrentPlaceKey,
  stateNoun,
  statePlaceFromKey,
  statePlaceOptions,
  stateRegionCount,
  stateTargets,
  stateTransitionBlocker,
  stateWithin,
  type StateDirectionChoice,
  type StateLineStyleChoice,
  type StatePlacement,
  type StatePlainKind,
  type StateSelection,
} from "./state-forms";
import type { StateActionResult } from "./use-state-actions";

const capitalise = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/** Concurrent regions of a composite: add one (with the separator it is written with) or remove one. */
function RegionControls({
  state,
  document,
  disabled,
  onAdd,
  onRemove,
}: {
  state: StateNode;
  document: StateDocument;
  disabled: boolean;
  onAdd(separator: "--" | "||"): StateActionResult;
  onRemove(index: number, merge: boolean): StateActionResult;
}) {
  const [separator, setSeparator] = useState<"--" | "||">("--");
  const [removing, setRemoving] = useState(0);
  const [merge, setMerge] = useState(false);
  const [error, setError] = useState<string>();
  const count = stateRegionCount(document, state.id);
  const writable = Boolean(state.openRange && state.closeRange);
  const index = Math.min(removing, count - 1);
  return (
    <fieldset>
      <legend>Regions</legend>
      <small className="state-hint">
        {count === 1 ? "One region (no concurrent regions)." : `${count} concurrent regions.`}
      </small>
      <div className="state-dialog-row">
        <label>
          Separator
          <select
            aria-label="Region separator"
            value={separator}
            disabled={disabled || !writable}
            onChange={(event) => setSeparator(event.target.value as "--" | "||")}
          >
            <option value="--">-- (horizontal)</option>
            <option value="||">|| (vertical)</option>
          </select>
        </label>
        <button
          type="button"
          disabled={disabled || !writable}
          onClick={() => setError(onAdd(separator))}
          title="Append a separator line, which starts a new region at the end"
        >
          Add region
        </button>
      </div>
      {count > 1 && (
        <>
          <div className="state-dialog-row">
            <label>
              Region
              <select
                aria-label="Region to remove"
                value={index}
                disabled={disabled}
                onChange={(event) => setRemoving(Number(event.target.value))}
              >
                {Array.from({ length: count }, (_, item) => (
                  <option key={item} value={item}>
                    Region {item + 1}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" disabled={disabled} onClick={() => setError(onRemove(index, merge))}>
              Remove region
            </button>
          </div>
          <label className="state-check">
            <input type="checkbox" checked={merge} disabled={disabled} onChange={(e) => setMerge(e.target.checked)} />
            Merge its contents into the neighbouring region
          </label>
        </>
      )}
      {error && (
        <span className="field-error" role="alert">
          {error}
        </span>
      )}
    </fieldset>
  );
}

export function StateNodeInspector({
  state,
  document,
  onRename,
  onLabel,
  onKind,
  onDescription,
  onMove,
  onMakeComposite,
  onAddRegion,
  onRemoveRegion,
  onDelete,
  onClose,
}: {
  state: StateNode;
  document: StateDocument;
  onRename(name: string): StateActionResult;
  onLabel(label: string): StateActionResult;
  onKind(kind: StatePlainKind): StateActionResult;
  onDescription(text: string): StateActionResult;
  onMove(parent: string | undefined, regionIndex?: number): StateActionResult;
  onMakeComposite(): StateActionResult;
  onAddRegion(separator: "--" | "||"): StateActionResult;
  onRemoveRegion(index: number, merge: boolean): StateActionResult;
  onDelete(): void;
  onClose(): void;
}) {
  const [error, setError] = useState<string>();
  const blocker = stateEditBlocker(document, state);
  const noun = stateNoun(state);
  const plain = stateKindOf(state);
  const own = stateWithin(document, state.id);
  const containers = stateContainers(document).filter((item) => !own.has(item.id));
  const kindOptions = (Object.keys(STATE_PLAIN_KIND_LABELS) as StatePlainKind[]).map((value) => ({
    value,
    label: STATE_PLAIN_KIND_LABELS[value],
  }));
  return (
    <InspectorPanel className="task-inspector state-inspector" aria-label="State inspector">
      <InspectorHeader
        title={`${capitalise(noun)} inspector`}
        subtitle={state.synthetic ? "Selected on the diagram" : `Edit ${state.id} without typing the source`}
        closeLabel="Close state inspector"
        onClose={onClose}
      />
      <form onSubmit={(event) => event.preventDefault()}>
        {blocker && (
          <p className="state-readonly-note" role="note">
            {blocker}
          </p>
        )}
        {!state.synthetic && (
          <>
            <fieldset>
              <legend>Identity</legend>
              <CommitField label="Name" required value={state.id} disabled={Boolean(blocker)} onCommit={onRename} />
              <CommitField
                label="Label"
                value={state.label ?? ""}
                disabled={Boolean(blocker)}
                placeholder="Shown instead of the name"
                onCommit={onLabel}
              />
              <CommitSelect
                label="Kind"
                value={plain ?? "state"}
                disabled={Boolean(blocker) || state.composite || !plain}
                options={kindOptions}
                onCommit={(value) => onKind(value as StatePlainKind)}
              />
              <CommitArea
                label="Description"
                value={state.descriptions.map((item) => item.text).join("\n")}
                disabled={Boolean(blocker) || state.kind !== "state"}
                placeholder="One line per row"
                onCommit={onDescription}
              />
              {state.descriptions.length > 1 && (
                <small className="state-hint">
                  The description lines are edited as one field; saving writes them together at the first one.
                </small>
              )}
            </fieldset>
            <fieldset>
              <legend>Placement</legend>
              <CommitSelect
                label="Placed in"
                value={stateCurrentPlaceKey(document, state)}
                disabled={Boolean(blocker)}
                options={statePlaceOptions(document, containers)}
                onCommit={(value) => {
                  const place = statePlaceFromKey(value);
                  return onMove(place.parentId, place.regionIndex);
                }}
              />
              {!state.composite && state.kind === "state" && (
                <div>
                  <button
                    type="button"
                    disabled={Boolean(blocker)}
                    title="Write this state with braces, so other states can be placed in it"
                    onClick={() => setError(onMakeComposite())}
                  >
                    Make composite
                  </button>
                  {error && (
                    <span className="field-error" role="alert">
                      {error}
                    </span>
                  )}
                </div>
              )}
            </fieldset>
            {state.composite && (
              <RegionControls
                state={state}
                document={document}
                disabled={Boolean(blocker)}
                onAdd={onAddRegion}
                onRemove={onRemoveRegion}
              />
            )}
            <div className="inspector-actions">
              <button type="button" onClick={() => requestAiEditDialog(stateAiEditRange(document, stateKey(state.id)))}>
                Ask AI to change this…
              </button>
              <button type="button" className="danger" disabled={Boolean(blocker)} onClick={onDelete}>
                Delete {state.composite ? "composite state" : "state"}
              </button>
            </div>
          </>
        )}
      </form>
    </InspectorPanel>
  );
}

export function StateTransitionInspector({
  transition,
  document,
  onUpdate,
  onReverse,
  onDelete,
  onClose,
}: {
  transition: StateTransition;
  document: StateDocument;
  onUpdate(input: {
    from?: string;
    to?: string;
    label?: string | null;
    direction?: StateDirectionChoice;
    lineStyle?: StateLineStyleChoice;
  }): StateActionResult;
  onReverse(): StateActionResult;
  onDelete(): void;
  onClose(): void;
}) {
  const [error, setError] = useState<string>();
  const blocker = stateTransitionBlocker(document, transition);
  const byId = new Map(document.states.map((item) => [item.id, item]));
  const endpoint = (id: string) => {
    const node = byId.get(id);
    return node?.synthetic && (node.kind === "initial" || node.kind === "final") ? STATE_START_END : id;
  };
  const options = (current: string, marker: string) => {
    const list = [
      { value: STATE_START_END, label: marker },
      ...stateTargets(document).map((item) => ({ value: item.id, label: stateDisplayName(item) })),
    ];
    return list.some((item) => item.value === current)
      ? list
      : [{ value: current, label: stateDisplayName(byId.get(current), current) }, ...list];
  };
  const from = endpoint(transition.from);
  const to = endpoint(transition.to);
  return (
    <InspectorPanel className="task-inspector state-inspector" aria-label="State transition inspector">
      <InspectorHeader
        title="Transition inspector"
        subtitle={`${stateDisplayName(byId.get(transition.from), transition.from)} to ${stateDisplayName(byId.get(transition.to), transition.to)}`}
        closeLabel="Close state transition inspector"
        onClose={onClose}
      />
      <form onSubmit={(event) => event.preventDefault()}>
        {blocker && (
          <p className="state-readonly-note" role="note">
            {blocker}
          </p>
        )}
        <fieldset>
          <legend>Ends</legend>
          <CommitSelect
            label="From"
            value={from}
            disabled={Boolean(blocker)}
            options={options(from, "[*] Initial state")}
            onCommit={(value) => onUpdate({ from: value })}
          />
          <CommitSelect
            label="To"
            value={to}
            disabled={Boolean(blocker)}
            options={options(to, "[*] Final state")}
            onCommit={(value) => onUpdate({ to: value })}
          />
          <button type="button" disabled={Boolean(blocker)} onClick={() => setError(onReverse())}>
            Reverse
          </button>
          {error && (
            <span className="field-error" role="alert">
              {error}
            </span>
          )}
        </fieldset>
        <fieldset>
          <legend>Appearance</legend>
          <CommitField
            label="Label"
            value={transition.label ?? ""}
            disabled={Boolean(blocker)}
            placeholder="Event [guard] / action"
            onCommit={(value) => onUpdate({ label: value ? value : null })}
          />
          <CommitSelect
            label="Direction"
            value={transition.direction ?? ""}
            disabled={Boolean(blocker)}
            options={(Object.keys(STATE_DIRECTION_LABELS) as StateDirectionChoice[]).map((value) => ({
              value,
              label: STATE_DIRECTION_LABELS[value],
            }))}
            onCommit={(value) => onUpdate({ direction: value as StateDirectionChoice })}
          />
          <CommitSelect
            label="Line style"
            value={transition.lineStyle ?? ""}
            disabled={Boolean(blocker)}
            options={(Object.keys(STATE_LINE_STYLE_LABELS) as StateLineStyleChoice[]).map((value) => ({
              value,
              label: STATE_LINE_STYLE_LABELS[value],
            }))}
            onCommit={(value) => onUpdate({ lineStyle: value as StateLineStyleChoice })}
          />
        </fieldset>
        <div className="inspector-actions">
          <button
            type="button"
            onClick={() => requestAiEditDialog(stateAiEditRange(document, stateTransitionKey(transition.id)))}
          >
            Ask AI to change this…
          </button>
          <button type="button" className="danger" disabled={Boolean(blocker)} onClick={onDelete}>
            Delete transition
          </button>
        </div>
      </form>
    </InspectorPanel>
  );
}

export function StateNoteInspector({
  note,
  document,
  onUpdate,
  onDelete,
  onClose,
}: {
  note: StateNote;
  document: StateDocument;
  onUpdate(input: { text?: string; placement?: StatePlacement; targetId?: string }): StateActionResult;
  onDelete(): void;
  onClose(): void;
}) {
  const blocker = stateNoteBlocker(document, note);
  const target = document.states.find((item) => item.id === note.targetId);
  return (
    <InspectorPanel className="task-inspector state-inspector" aria-label="State note inspector">
      <InspectorHeader
        title="Note inspector"
        subtitle={`Attached to ${stateDisplayName(target, note.targetId)}`}
        closeLabel="Close state note inspector"
        onClose={onClose}
      />
      <form onSubmit={(event) => event.preventDefault()}>
        {blocker && (
          <p className="state-readonly-note" role="note">
            {blocker}
          </p>
        )}
        <fieldset>
          <legend>Note</legend>
          <CommitArea
            label="Text"
            required
            value={note.text}
            disabled={Boolean(blocker)}
            onCommit={(value) => onUpdate({ text: value })}
          />
          <CommitSelect
            label="Placement"
            value={note.placement}
            disabled={Boolean(blocker)}
            options={(Object.keys(STATE_PLACEMENT_LABELS) as StatePlacement[]).map((value) => ({
              value,
              label: STATE_PLACEMENT_LABELS[value],
            }))}
            onCommit={(value) => onUpdate({ placement: value as StatePlacement })}
          />
          <CommitSelect
            label="Attached to"
            value={note.targetId}
            disabled={Boolean(blocker)}
            options={stateTargets(document).map((item) => ({ value: item.id, label: stateDisplayName(item) }))}
            onCommit={(value) => onUpdate({ targetId: value })}
          />
        </fieldset>
        <div className="inspector-actions">
          <button type="button" onClick={() => requestAiEditDialog(stateAiEditRange(document, stateNoteKey(note.id)))}>
            Ask AI to change this…
          </button>
          <button type="button" className="danger" disabled={Boolean(blocker)} onClick={onDelete}>
            Delete note
          </button>
        </div>
      </form>
    </InspectorPanel>
  );
}

/** A shape that the source does not declare in plain text, or that the picture can't point back to: shown only. */
export function StateUnmanagedInspector({
  item,
  onClose,
}: {
  item: Extract<StateSelection, { kind: "unmanaged" }>;
  onClose(): void;
}) {
  return (
    <InspectorPanel className="task-inspector state-inspector" aria-label="State shape inspector">
      <InspectorHeader
        title={capitalise(item.label)}
        subtitle="Selected on the diagram"
        closeLabel="Close state shape inspector"
        onClose={onClose}
      />
      <form onSubmit={(event) => event.preventDefault()}>
        <p className="state-readonly-note" role="note">
          {item.reason}
        </p>
      </form>
    </InspectorPanel>
  );
}

export function StateSettingsInspector({
  document,
  onApply,
  onClose,
}: {
  document: StateDocument;
  onApply(value: StateSettingsInput): StateActionResult;
  onClose(): void;
}) {
  const { settings } = document;
  return (
    <InspectorPanel className="task-inspector state-inspector" aria-label="State diagram settings">
      <InspectorHeader
        title="Diagram settings"
        subtitle="Direction, empty descriptions and title"
        closeLabel="Close state diagram settings"
        onClose={onClose}
      />
      <form onSubmit={(event) => event.preventDefault()}>
        <fieldset>
          <legend>Layout</legend>
          <CommitSelect
            label="Direction"
            value={settings.direction ?? ""}
            options={[
              { value: "", label: "Default" },
              { value: "top-to-bottom", label: "Top to bottom" },
              { value: "left-to-right", label: "Left to right" },
            ]}
            onCommit={(value) => onApply({ direction: (value || null) as "left-to-right" | "top-to-bottom" | null })}
          />
          <CommitSelect
            label="Empty descriptions"
            value={settings.hideEmptyDescription ? "hide" : "show"}
            options={[
              { value: "show", label: "Show" },
              { value: "hide", label: "Hide (hide empty description)" },
            ]}
            onCommit={(value) => onApply({ hideEmptyDescription: value === "hide" })}
          />
        </fieldset>
        <fieldset>
          <legend>Title</legend>
          <CommitField
            label="Title"
            value={settings.title ?? ""}
            placeholder="Shown above the diagram"
            onCommit={(value) => onApply({ title: value ? value : null })}
          />
        </fieldset>
      </form>
    </InspectorPanel>
  );
}
