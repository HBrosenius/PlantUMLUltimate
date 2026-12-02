import { InspectorPanel } from "./InspectorPanel";
import type { GanttDivider } from "@plantuml-studio/diagram-gantt";
import { useAutoApply } from "./use-auto-apply";

export function DividerInspector({
  divider,
  onApply,
  onDelete,
  onClose,
}: {
  divider: GanttDivider;
  onApply(label: string): void;
  onDelete(): void;
  onClose(): void;
}) {
  const {
    value: label,
    edit,
    apply,
    form,
  } = useAutoApply(divider.label, {
    valid: (next) => Boolean(next.trim()),
    onApply: (next) => onApply(next),
    shape: (next) => next,
  });
  const labelMissing = !label.trim();
  return (
    <InspectorPanel
      className="task-inspector divider-inspector"
      aria-label="Divider inspector"
      invalidDraft={labelMissing}
    >
      <header>
        <strong>Divider inspector</strong>
        <button onClick={onClose} aria-label="Close divider inspector">
          ×
        </button>
      </header>
      <form {...form}>
        <label>
          Name
          <input
            required
            autoFocus
            aria-invalid={labelMissing}
            aria-describedby={labelMissing ? "divider-name-error" : undefined}
            value={label}
            onChange={(event) => edit(event.target.value)}
            onBlur={() => apply()}
          />
          {labelMissing && (
            <span id="divider-name-error" className="field-error" role="alert">
              Enter a divider name.
            </span>
          )}
        </label>
        <div className="inspector-actions">
          <button type="button" className="danger" onClick={onDelete}>
            Delete divider
          </button>
        </div>
      </form>
    </InspectorPanel>
  );
}
