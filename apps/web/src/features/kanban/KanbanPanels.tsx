/** The board's side panel and add forms, mounted once for a board. It also answers the menus (`kanban-bridge`). */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  addCard,
  addColumn,
  deleteCard,
  deleteColumn,
  editCard,
  parseKanban,
  renameColumn,
  setBoardTitle,
  setColumnColor,
  setColumnLimit,
  type KanbanBoard,
  type KanbanCard,
  type KanbanColumn,
  type KanbanEdit,
} from "@plantuml-studio/diagram-kanban";
import { ColorField } from "../../ColorField";
import { copyText } from "../../diagram-export";
import { CommitArea, CommitField, CommitSelect, InspectorHeader } from "../../InspectorFields";
import { InspectorPanel } from "../../InspectorPanel";
import { withBoardLook } from "../../render/board-copy";
import type { AppDialog } from "../../use-app-dialog";
import { useDialogFocus } from "../../use-dialog-focus";
import { requestAiEditDialog } from "../ai-edits/ai-edit-bridge";
import { boardItem } from "./board-targets";
import { KANBAN_REQUEST, takeKanbanRequest, type KanbanRequest } from "./kanban-bridge";
import { cardTitle, columnTitle, confirmDeleteColumn, findCard } from "./kanban-text";
import "./kanban.css";

interface Props {
  source: string;
  selectedId: string | undefined;
  /** The board's own panel was asked for (the ribbon's settings button). */
  settingsOpen: boolean;
  readOnly: boolean;
  /** Several diagram elements are selected: the single-item panel stays closed. */
  multiple: boolean;
  dialog: AppDialog | undefined;
  closeDialog(kind: AppDialog["kind"]): void;
  onSelect(id: string | undefined): void;
  onCloseSettings(): void;
  commit(source: string, description: string): boolean;
  report(message: string): void;
}

const LABELS = ["blocked", "high", "done"];
const OWN = "own";
const LABEL_OPTIONS = [
  { value: "", label: "None" },
  ...LABELS.map((value) => ({ value, label: value })),
  { value: OWN, label: "Own…" },
];

const boardOf = (source: string): KanbanBoard | undefined => {
  try {
    return parseKanban(source);
  } catch {
    return undefined;
  }
};

/** A limit as typed: empty removes it. */
const limitOf = (value: string) =>
  value.trim() ? (/^\d+$/.test(value.trim()) ? Number(value) : Number.NaN) : undefined;

export function KanbanPanels(props: Props) {
  const { source, selectedId, settingsOpen, readOnly, multiple, dialog, closeDialog, onSelect, commit, report } = props;
  const board = useMemo(() => boardOf(source), [source]);
  const [requested, setRequested] = useState<KanbanRequest>();
  const forget = useCallback(() => setRequested(undefined), []);
  const item = board ? boardItem(board, selectedId) : undefined;
  const itemId = item?.id;

  const copy = useCallback(() => {
    copyText(withBoardLook(source)).then(
      () => report("Copied the board with its look. Other tools draw it as a tree"),
      (error: unknown) => report(error instanceof Error ? error.message : "Could not copy the board"),
    );
  }, [report, source]);

  useEffect(() => {
    const answer = () => {
      const request = takeKanbanRequest();
      if (!request) return;
      if (request.action === "copy") copy();
      else if (!readOnly) setRequested(request);
    };
    window.addEventListener(KANBAN_REQUEST, answer);
    // One made while this was loading.
    answer();
    return () => window.removeEventListener(KANBAN_REQUEST, answer);
  }, [copy, readOnly]);

  // Alt+N adds a card, as it adds the main element of the other kinds.
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.code !== "KeyN" || event.defaultPrevented) return;
      if (readOnly || document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      setRequested({ action: board?.columns.length ? "add-card" : "add-column" });
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [board, readOnly]);

  /** Writes an edit and keeps the selection on the same item. Returns why it was refused. */
  const apply = (edit: KanbanEdit, description: string, select?: string): string | undefined => {
    if (edit.error) return edit.error;
    if (edit.source === source || !commit(edit.source, description)) return undefined;
    const next = select ?? (selectedId ? edit.ids?.get(selectedId) : undefined);
    if (selectedId || select) onSelect(next);
    return undefined;
  };

  const addingColumn = requested?.action === "add-column" || dialog?.kind === "add-kanban-column";
  const addingCard = requested?.action === "add-card" || dialog?.kind === "add-kanban-card";
  const close = () => {
    setRequested(undefined);
    if (dialog?.kind === "add-kanban-column" || dialog?.kind === "add-kanban-card") closeDialog(dialog.kind);
  };
  if (!board) return null;

  const card = item?.kind === "card" ? findCard(board, itemId) : undefined;
  const column = item?.kind === "column" ? board.columns.find((entry) => entry.id === itemId) : undefined;
  const showBoard = settingsOpen || item?.kind === "title";
  const startColumn = requested?.id ?? card?.column.id ?? column?.id ?? board.columns[0]?.id;

  return (
    <>
      {addingColumn && (
        <AddColumnForm
          onClose={close}
          onAdd={(name, limit) => {
            const edit = addColumn(source, name, limit);
            const error = apply(edit, "Add column");
            if (!error) close();
            return error;
          }}
        />
      )}
      {addingCard && !addingColumn && (
        <AddCardForm
          columns={board.columns}
          initial={startColumn}
          onClose={close}
          onAdd={(columnId, value) => {
            const error = apply(addCard(source, columnId, value), "Add card");
            if (!error) close();
            return error;
          }}
        />
      )}
      {!multiple && !settingsOpen && card && (
        <CardPanel
          key={card.card.id}
          card={card.card}
          column={card.column}
          readOnly={readOnly}
          editText={requested?.action === "edit-text" && requested.id === card.card.id}
          onTextFocused={forget}
          onClose={() => onSelect(undefined)}
          onChange={(change) => apply(editCard(source, card.card.id, change), "Edit card")}
          onAdd={() => setRequested({ action: "add-card", id: card.column.id })}
          onAskAi={() => requestAiEditDialog(card.card.subtreeRange)}
          onDelete={() => apply(deleteCard(source, card.card.id), `Delete card ${cardTitle(card.card)}`)}
        />
      )}
      {!multiple && !settingsOpen && column && (
        <InspectorPanel key={column.id} className="task-inspector" aria-label="Column properties">
          <InspectorHeader
            title="Column"
            subtitle={columnTitle(column)}
            closeLabel="Close column properties"
            onClose={() => onSelect(undefined)}
          />
          <CommitField
            label="Column name"
            value={column.name}
            disabled={readOnly}
            onCommit={(name) => apply(renameColumn(source, column.id, name), "Rename column")}
          />
          <CommitField
            label="Card limit"
            value={column.limit === undefined ? "" : String(column.limit)}
            placeholder="No limit"
            disabled={readOnly}
            onCommit={(value) => apply(setColumnLimit(source, column.id, limitOf(value)), "Change card limit")}
          />
          <ColumnColor
            key={column.id}
            color={column.color ?? ""}
            readOnly={readOnly}
            onChange={(color) => apply(setColumnColor(source, column.id, color), "Change column colour")}
          />
          <div className="inspector-actions">
            <button
              type="button"
              disabled={readOnly}
              onClick={() => setRequested({ action: "add-card", id: column.id })}
            >
              Add card
            </button>
            <button type="button" disabled={readOnly} onClick={() => requestAiEditDialog(column.subtreeRange)}>
              Ask AI to change this…
            </button>
            <button
              type="button"
              className="danger"
              disabled={readOnly}
              onClick={() => {
                if (confirmDeleteColumn(column))
                  apply(deleteColumn(source, column.id), `Delete column ${columnTitle(column)}`);
              }}
            >
              Delete column
            </button>
          </div>
        </InspectorPanel>
      )}
      {!multiple && showBoard && (
        <InspectorPanel className="task-inspector" aria-label="Board properties">
          <InspectorHeader
            title="Board"
            subtitle="Title and columns"
            closeLabel="Close board properties"
            onClose={() => {
              props.onCloseSettings();
              onSelect(undefined);
            }}
          />
          <CommitField
            label="Board title"
            value={board.title}
            disabled={readOnly}
            onCommit={(title) => apply(setBoardTitle(source, title), "Change board title")}
          />
          <div className="inspector-actions">
            <button type="button" disabled={readOnly} onClick={() => setRequested({ action: "add-column" })}>
              Add column
            </button>
            <button type="button" onClick={copy}>
              Copy with board look
            </button>
            <button
              type="button"
              disabled={readOnly}
              onClick={() => requestAiEditDialog({ from: 0, to: source.length })}
            >
              Ask AI to change the board…
            </button>
          </div>
        </InspectorPanel>
      )}
    </>
  );
}

function ColumnColor({
  color: current,
  readOnly,
  onChange,
}: {
  color: string;
  readOnly: boolean;
  onChange(color: string): string | undefined;
}) {
  const [color, setColor] = useState(current);
  const [error, setError] = useState<string>();
  useEffect(() => setColor(current), [current]);
  return (
    <fieldset className="kanban-color" disabled={readOnly}>
      <ColorField
        label="Column colour"
        value={color}
        onChange={setColor}
        onBlur={() => setError(color !== current ? onChange(color) : undefined)}
      />
      {error && (
        <span className="field-error" role="alert">
          {error}
        </span>
      )}
    </fieldset>
  );
}

function CardPanel({
  card,
  column,
  readOnly,
  editText,
  onTextFocused,
  onClose,
  onChange,
  onAdd,
  onAskAi,
  onDelete,
}: {
  card: KanbanCard;
  column: KanbanColumn;
  readOnly: boolean;
  /** The text was asked for, as by a double-click on a card of several lines. */
  editText: boolean;
  onTextFocused(): void;
  onClose(): void;
  onChange(change: { text?: string; label?: string; color?: string }): string | undefined;
  onAdd(): void;
  onAskAi(): void;
  onDelete(): void;
}) {
  const label = card.label ?? "";
  const [own, setOwn] = useState(Boolean(label) && !LABELS.includes(label));
  const [color, setColor] = useState(card.color ?? "");
  const [colorError, setColorError] = useState<string>();
  useEffect(() => setColor(card.color ?? ""), [card.color]);
  const text = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!editText) return;
    // A frame later: the panel may first take focus itself as it opens.
    const frame = requestAnimationFrame(() => {
      text.current?.querySelector("textarea")?.focus();
      onTextFocused();
    });
    return () => cancelAnimationFrame(frame);
  }, [editText, onTextFocused]);
  return (
    <InspectorPanel className="task-inspector" aria-label="Card properties" invalidDraft={Boolean(colorError)}>
      <InspectorHeader
        title="Card"
        subtitle={`In ${columnTitle(column)}`}
        closeLabel="Close card properties"
        onClose={onClose}
      />
      <div ref={text} className="kanban-card-text">
        <CommitArea
          label="Card text"
          value={card.text}
          disabled={readOnly}
          onCommit={(value) => onChange({ text: value })}
        />
      </div>
      <CommitSelect
        label="Label"
        value={own ? OWN : label}
        disabled={readOnly}
        options={LABEL_OPTIONS}
        onCommit={(value) => {
          setOwn(value === OWN);
          return value === OWN ? undefined : onChange({ label: value });
        }}
      />
      {own && (
        <CommitField
          label="Own label"
          value={LABELS.includes(label) ? "" : label}
          disabled={readOnly}
          onCommit={(value) => onChange({ label: value })}
        />
      )}
      <fieldset className="kanban-color" disabled={readOnly}>
        <ColorField
          label="Colour"
          value={color}
          onChange={setColor}
          onBlur={() => {
            if (color !== (card.color ?? "")) setColorError(onChange({ color }));
            else setColorError(undefined);
          }}
        />
        {colorError && (
          <span className="field-error" role="alert">
            {colorError}
          </span>
        )}
      </fieldset>
      {card.subItems.length > 0 && (
        <section aria-label="Sub-items">
          <small>Sub-items are edited in the source. They move with the card.</small>
          <ul className="kanban-sub-items">
            {card.subItems.map((item, index) => (
              <li key={index} style={{ marginLeft: (item.level - 1) * 14 }}>
                {item.text}
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="inspector-actions">
        <button type="button" disabled={readOnly} onClick={onAdd}>
          Add card
        </button>
        <button type="button" disabled={readOnly} onClick={onAskAi}>
          Ask AI to change this…
        </button>
        <button type="button" className="danger" disabled={readOnly} onClick={onDelete}>
          Delete card
        </button>
      </div>
    </InspectorPanel>
  );
}

function AddColumnForm({
  onAdd,
  onClose,
}: {
  onAdd(name: string, limit?: number): string | undefined;
  onClose(): void;
}) {
  const dialog = useRef<HTMLFormElement>(null);
  useDialogFocus(dialog, onClose);
  const [name, setName] = useState("");
  const [limit, setLimit] = useState("");
  const [error, setError] = useState<string>();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(onAdd(name, limitOf(limit)));
  };
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <form
        ref={dialog}
        className="task-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Add column"
        onSubmit={submit}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <h2>Add column</h2>
        <label>
          Column name
          <input autoFocus required value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label>
          Card limit
          <input
            inputMode="numeric"
            pattern="\d*"
            placeholder="No limit"
            value={limit}
            onChange={(event) => setLimit(event.target.value)}
          />
        </label>
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit">Add column</button>
        </div>
      </form>
    </div>
  );
}

function AddCardForm({
  columns,
  initial,
  onAdd,
  onClose,
}: {
  columns: readonly KanbanColumn[];
  initial: string | undefined;
  onAdd(columnId: string, value: { text: string; label: string; color: string }): string | undefined;
  onClose(): void;
}) {
  const dialog = useRef<HTMLFormElement>(null);
  useDialogFocus(dialog, onClose);
  const [columnId, setColumnId] = useState(initial ?? "");
  const [text, setText] = useState("");
  const [label, setLabel] = useState("");
  const [own, setOwn] = useState("");
  const [color, setColor] = useState("");
  const [error, setError] = useState<string>();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(onAdd(columnId, { text, label: label === OWN ? own : label, color }));
  };
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <form
        ref={dialog}
        className="task-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Add card"
        onSubmit={submit}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <h2>Add card</h2>
        {!columns.length && <p>Add a column first.</p>}
        <label>
          Card text
          <textarea autoFocus required rows={3} value={text} onChange={(event) => setText(event.target.value)} />
        </label>
        <label>
          Column
          <select value={columnId} onChange={(event) => setColumnId(event.target.value)}>
            {columns.map((column) => (
              <option key={column.id} value={column.id}>
                {columnTitle(column)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Label
          <select value={label} onChange={(event) => setLabel(event.target.value)}>
            {LABEL_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        {label === OWN && (
          <label>
            Own label
            <input value={own} onChange={(event) => setOwn(event.target.value)} />
          </label>
        )}
        <ColorField label="Colour" value={color} onChange={setColor} />
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" disabled={!columns.length}>
            Add card
          </button>
        </div>
      </form>
    </div>
  );
}
