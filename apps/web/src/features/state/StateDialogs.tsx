import { useRef, useState } from "react";
import type { StateDocument } from "@plantuml-studio/diagram-state";
import { useDialogFocus } from "../../use-dialog-focus";
import {
  STATE_DIRECTION_LABELS,
  STATE_FORM_KINDS,
  STATE_FORM_KIND_LABELS,
  STATE_LINE_STYLE_LABELS,
  STATE_PLACEMENT_LABELS,
  STATE_START_END,
  stateContainers,
  stateDisplayName,
  stateTargets,
  statePlaceFromKey,
  statePlaceOptions,
  statesInScope,
  suggestStateName,
  type StateDirectionChoice,
  type StateFormKind,
  type StateLineStyleChoice,
  type StatePlacement,
} from "./state-forms";
import type {
  StateActionResult,
  StateAddInput,
  StateHistoryAddInput,
  StateNoteAddInput,
  StateTransitionAddInput,
} from "./use-state-actions";

interface DialogProps {
  document: StateDocument;
  onClose(): void;
}

/** The composites a state can be placed in, as a select; the empty value is the top level. */
function Placement({
  document,
  value,
  top = true,
  onChange,
}: {
  document: StateDocument;
  value: string;
  /** Offer the top level; entry and exit points need a composite. */
  top?: boolean;
  onChange(value: string): void;
}) {
  return (
    <label>
      Place in
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {statePlaceOptions(document, stateContainers(document), top).map((item) => (
          <option key={item.value} value={item.value}>
            {item.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * The scope a transition or note is about: automatic (every state is offered, and the line goes in the deepest
 * scope that holds both ends), the top level, or the direct children of one composite.
 */
function ScopeSelect({
  document,
  value,
  onChange,
}: {
  document: StateDocument;
  value: string;
  onChange(value: string): void;
}) {
  return (
    <label>
      Place in
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Automatic</option>
        <option value="top">Top level</option>
        {stateContainers(document).map((item) => (
          <option key={item.id} value={item.id}>
            {stateDisplayName(item)}
          </option>
        ))}
      </select>
    </label>
  );
}

function ErrorLine({ error }: { error: string | undefined }) {
  if (!error) return null;
  return (
    <p className="field-error" role="alert">
      {error}
    </p>
  );
}

export function AddStateNodeDialog({
  initialKind,
  document,
  onAdd,
  onClose,
}: DialogProps & { initialKind: StateFormKind; onAdd(value: StateAddInput): StateActionResult }) {
  const [kind, setKind] = useState(initialKind);
  const [name, setName] = useState("");
  const [nameEdited, setNameEdited] = useState(false);
  const [label, setLabel] = useState("");
  const [description, setDescription] = useState("");
  const isPort = (value: StateFormKind) => value === "entryPoint" || value === "exitPoint";
  const firstPlace = () => statePlaceOptions(document, stateContainers(document), false)[0]?.value ?? "";
  const [parent, setParent] = useState(() => (isPort(initialKind) ? firstPlace() : ""));
  const [error, setError] = useState<string>();
  const dialog = useRef<HTMLFormElement>(null);
  useDialogFocus(dialog, onClose);
  const taken = document.states.map((item) => item.id);
  const holdsText = kind === "state" || kind === "composite";
  const title = `Add ${STATE_FORM_KIND_LABELS[kind].toLowerCase()}`;
  const place = statePlaceFromKey(parent);
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <form
        ref={dialog}
        className="task-dialog state-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Add state"
        onMouseDown={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          setError(
            onAdd({
              name: name.trim(),
              kind,
              ...(holdsText && label.trim() ? { label } : {}),
              ...(holdsText && description.trim() ? { description } : {}),
              ...(place.parentId ? { parentId: place.parentId } : {}),
              ...(place.regionIndex !== undefined ? { regionIndex: place.regionIndex } : {}),
            }),
          );
        }}
      >
        <h2>{title}</h2>
        <label>
          Type
          <select
            value={kind}
            onChange={(event) => {
              const next = event.target.value as StateFormKind;
              setKind(next);
              if (isPort(next) && !parent) setParent(firstPlace());
            }}
          >
            {STATE_FORM_KINDS.map((item) => (
              <option key={item} value={item}>
                {STATE_FORM_KIND_LABELS[item]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Name
          <input
            autoFocus
            required
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setNameEdited(true);
            }}
            placeholder="Source identifier"
          />
        </label>
        {holdsText && (
          <label>
            Label
            <input
              value={label}
              onChange={(event) => {
                setLabel(event.target.value);
                if (!nameEdited) setName(suggestStateName(event.target.value, taken));
              }}
              placeholder="Optional, shown instead of the name"
            />
          </label>
        )}
        {holdsText && (
          <label>
            Description
            <textarea
              aria-label="Description"
              rows={2}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Optional, one line per row"
            />
          </label>
        )}
        <Placement document={document} value={parent} top={!isPort(kind)} onChange={setParent} />
        <ErrorLine error={error} />
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" type="submit" disabled={isPort(kind) && !parent}>
            {title}
          </button>
        </div>
      </form>
    </div>
  );
}

export function AddStateTransitionDialog({
  initialFrom,
  initialTo,
  document,
  onAdd,
  onClose,
}: DialogProps & {
  initialFrom?: string | undefined;
  initialTo?: string | undefined;
  onAdd(value: StateTransitionAddInput): StateActionResult;
}) {
  const all = statesInScope(document, "");
  const [scope, setScope] = useState("");
  const [from, setFrom] = useState(initialFrom ?? all[0]?.id ?? "");
  const [to, setTo] = useState(initialTo ?? (all[1] ?? all[0])?.id ?? "");
  const [label, setLabel] = useState("");
  const [direction, setDirection] = useState<StateDirectionChoice>("");
  const [lineStyle, setLineStyle] = useState<StateLineStyleChoice>("");
  const [error, setError] = useState<string>();
  const dialog = useRef<HTMLFormElement>(null);
  useDialogFocus(dialog, onClose);
  const choices = statesInScope(document, scope);
  const changeScope = (next: string) => {
    setScope(next);
    const ids = new Set([STATE_START_END, ...statesInScope(document, next).map((item) => item.id)]);
    const first = statesInScope(document, next)[0]?.id ?? "";
    if (!ids.has(from)) setFrom(first);
    if (!ids.has(to)) setTo(first);
  };
  const both = from === STATE_START_END && to === STATE_START_END;
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <form
        ref={dialog}
        className="task-dialog state-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Add state transition"
        onMouseDown={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          setError(
            onAdd({
              from,
              to,
              ...(label.trim() ? { label } : {}),
              ...(direction ? { direction } : {}),
              ...(lineStyle ? { lineStyle } : {}),
            }),
          );
        }}
      >
        <h2>Add transition</h2>
        <label>
          From
          <select aria-label="From" autoFocus required value={from} onChange={(event) => setFrom(event.target.value)}>
            <option value={STATE_START_END}>[*] Initial state</option>
            {choices.map((item) => (
              <option key={item.id} value={item.id}>
                {stateDisplayName(item)}
              </option>
            ))}
          </select>
        </label>
        <label>
          To
          <select aria-label="To" required value={to} onChange={(event) => setTo(event.target.value)}>
            <option value={STATE_START_END}>[*] Final state</option>
            {choices.map((item) => (
              <option key={item.id} value={item.id}>
                {stateDisplayName(item)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Label
          <input
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder="Event [guard] / action"
          />
        </label>
        <div className="state-dialog-row">
          <label>
            Direction
            <select value={direction} onChange={(event) => setDirection(event.target.value as StateDirectionChoice)}>
              {(Object.keys(STATE_DIRECTION_LABELS) as StateDirectionChoice[]).map((item) => (
                <option key={item} value={item}>
                  {STATE_DIRECTION_LABELS[item]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Line style
            <select value={lineStyle} onChange={(event) => setLineStyle(event.target.value as StateLineStyleChoice)}>
              {(Object.keys(STATE_LINE_STYLE_LABELS) as StateLineStyleChoice[]).map((item) => (
                <option key={item} value={item}>
                  {STATE_LINE_STYLE_LABELS[item]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <ScopeSelect document={document} value={scope} onChange={changeScope} />
        {both && (
          <p className="field-error" role="alert">
            [*] can&apos;t be on both sides of a transition.
          </p>
        )}
        <ErrorLine error={error} />
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" type="submit" disabled={!from || !to || both}>
            Add transition
          </button>
        </div>
      </form>
    </div>
  );
}

/** A transition into the history `[H]` or deep history `[H*]` of a composite state. */
export function AddStateHistoryDialog({
  initialDeep,
  document,
  onAdd,
  onClose,
}: DialogProps & { initialDeep: boolean; onAdd(value: StateHistoryAddInput): StateActionResult }) {
  const composites = stateContainers(document);
  const sources = stateTargets(document);
  const [from, setFrom] = useState(sources.find((item) => !item.composite)?.id ?? sources[0]?.id ?? "");
  const [compositeId, setCompositeId] = useState(composites[0]?.id ?? "");
  const [deep, setDeep] = useState(initialDeep);
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string>();
  const dialog = useRef<HTMLFormElement>(null);
  useDialogFocus(dialog, onClose);
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <form
        ref={dialog}
        className="task-dialog state-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Add state history"
        onMouseDown={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          setError(onAdd({ from, compositeId, deep, ...(label.trim() ? { label } : {}) }));
        }}
      >
        <h2>{deep ? "Add deep history" : "Add history"}</h2>
        <label>
          History
          <select value={deep ? "deep" : "shallow"} onChange={(event) => setDeep(event.target.value === "deep")}>
            <option value="shallow">History [H]</option>
            <option value="deep">Deep history [H*]</option>
          </select>
        </label>
        <label>
          From
          <select aria-label="From" autoFocus required value={from} onChange={(event) => setFrom(event.target.value)}>
            {sources.map((item) => (
              <option key={item.id} value={item.id}>
                {stateDisplayName(item)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Resume into
          <select
            aria-label="Resume into"
            required
            value={compositeId}
            onChange={(event) => setCompositeId(event.target.value)}
          >
            {composites.map((item) => (
              <option key={item.id} value={item.id}>
                {stateDisplayName(item)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Label
          <input
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder="Event [guard] / action"
          />
        </label>
        <ErrorLine error={error} />
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" type="submit" disabled={!from || !compositeId}>
            {deep ? "Add deep history" : "Add history"}
          </button>
        </div>
      </form>
    </div>
  );
}

export function AddStateNoteDialog({
  document,
  onAdd,
  onClose,
}: DialogProps & { onAdd(value: StateNoteAddInput): StateActionResult }) {
  const all = statesInScope(document, "");
  const [scope, setScope] = useState("");
  const [targetId, setTargetId] = useState(all[0]?.id ?? "");
  const [placement, setPlacement] = useState<StatePlacement>("right");
  const [text, setText] = useState("");
  const [error, setError] = useState<string>();
  const dialog = useRef<HTMLFormElement>(null);
  useDialogFocus(dialog, onClose);
  const choices = statesInScope(document, scope);
  const changeScope = (next: string) => {
    setScope(next);
    const first = statesInScope(document, next)[0]?.id ?? "";
    if (!statesInScope(document, next).some((item) => item.id === targetId)) setTargetId(first);
  };
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <form
        ref={dialog}
        className="task-dialog state-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Add state note"
        onMouseDown={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          setError(onAdd({ targetId, placement, text }));
        }}
      >
        <h2>Add note</h2>
        <label>
          Attach to
          <select
            aria-label="Attach to"
            autoFocus
            required
            value={targetId}
            onChange={(event) => setTargetId(event.target.value)}
          >
            {choices.map((item) => (
              <option key={item.id} value={item.id}>
                {stateDisplayName(item)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Placement
          <select value={placement} onChange={(event) => setPlacement(event.target.value as StatePlacement)}>
            {(Object.keys(STATE_PLACEMENT_LABELS) as StatePlacement[]).map((item) => (
              <option key={item} value={item}>
                {STATE_PLACEMENT_LABELS[item]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Text
          <textarea
            aria-label="Text"
            required
            rows={3}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </label>
        <ScopeSelect document={document} value={scope} onChange={changeScope} />
        <ErrorLine error={error} />
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" type="submit" disabled={!targetId || !text.trim()}>
            Add note
          </button>
        </div>
      </form>
    </div>
  );
}
