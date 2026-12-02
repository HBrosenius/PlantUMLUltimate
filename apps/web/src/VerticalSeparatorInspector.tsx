import { InspectorPanel } from "./InspectorPanel";
import { useAutoApply } from "./use-auto-apply";
import type { GanttTask, GanttVerticalSeparator } from "@plantuml-studio/diagram-gantt";

export interface VerticalSeparatorValue {
  taskLabel: string;
  anchor: "start" | "end";
  offset: number;
  direction: "after" | "before";
}

export function VerticalSeparatorInspector({
  separator,
  tasks,
  onApply,
  onDelete,
  onClose,
}: {
  separator: GanttVerticalSeparator;
  tasks: readonly GanttTask[];
  onApply(value: VerticalSeparatorValue): void;
  onDelete(): void;
  onClose(): void;
}) {
  const { value, edit, apply, form } = useAutoApply<VerticalSeparatorDraft>(
    {
      taskLabel: separator.taskLabel,
      anchor: separator.anchor,
      offset: String(separator.offset),
      direction: separator.direction,
    },
    {
      valid: (draft) => offsetProblem(draft.offset) === undefined,
      onApply: (draft) => onApply({ ...draft, offset: Number(draft.offset) }),
    },
  );
  const problem = offsetProblem(value.offset);
  const offset = Number(value.offset);
  return (
    <InspectorPanel
      className="task-inspector vertical-separator-inspector"
      aria-label="Vertical separator inspector"
      invalidDraft={Boolean(problem)}
    >
      <header>
        <strong>Vertical separator</strong>
        <button onClick={onClose} aria-label="Close vertical separator inspector">
          ×
        </button>
      </header>
      <form {...form}>
        <label>
          Relative to task
          <select value={value.taskLabel} onChange={(event) => edit({ ...value, taskLabel: event.target.value }, true)}>
            {tasks.map((task) => (
              <option key={task.id} value={task.alias?.value ?? task.label}>
                {task.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Task boundary
          <select
            value={value.anchor}
            onChange={(event) => edit({ ...value, anchor: event.target.value as "start" | "end" }, true)}
          >
            <option value="start">Start</option>
            <option value="end">End</option>
          </select>
        </label>
        <label>
          Offset (days)
          <input
            type="number"
            min="0"
            step="1"
            aria-invalid={Boolean(problem)}
            aria-describedby={problem ? "separator-offset-error" : undefined}
            value={value.offset}
            onChange={(event) => edit({ ...value, offset: event.target.value })}
            onBlur={() => apply()}
          />
          {problem && (
            <span id="separator-offset-error" className="field-error" role="alert">
              {problem}
            </span>
          )}
        </label>
        {offset > 0 && (
          <label>
            Direction
            <select
              value={value.direction}
              onChange={(event) => edit({ ...value, direction: event.target.value as "after" | "before" }, true)}
            >
              <option value="after">After</option>
              <option value="before">Before</option>
            </select>
          </label>
        )}
        <div className="inspector-actions">
          <button type="button" className="danger" onClick={onDelete}>
            Delete separator
          </button>
        </div>
      </form>
    </InspectorPanel>
  );
}

type VerticalSeparatorDraft = Omit<VerticalSeparatorValue, "offset"> & { offset: string };

function offsetProblem(offset: string): string | undefined {
  return /^\d{1,6}$/.test(offset) ? undefined : "Enter the offset as a whole number of days, zero or more.";
}
