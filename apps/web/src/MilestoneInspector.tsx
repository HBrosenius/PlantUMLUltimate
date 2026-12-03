import { InspectorPanel } from "./InspectorPanel";
import { useId } from "react";
import { useAutoApply } from "./use-auto-apply";
import type { GanttTask } from "@plantuml-studio/diagram-gantt";

export interface MilestoneInspectorValue {
  label: string;
  mode: "fixed" | "relative";
  date: string;
  referenceLabel: string;
  referenceAnchor: "start" | "end";
  color: string;
  note: string;
  notePosition: "bottom" | "top" | "left" | "right";
}

export function MilestoneInspector({
  milestone,
  tasks,
  relativeAnchor,
  onApply,
  onDelete,
  onClose,
  linkedWbsLabel,
  wbsLinkStatus,
  linkedWbsAlias,
  wbsTargets = [],
  onLinkWbsNode,
  onOpenLinkedWbs,
}: {
  milestone: GanttTask;
  tasks: readonly GanttTask[];
  relativeAnchor: "start" | "end";
  /** `previous` is what the source held before this edit, so a writer can change only what differs. */
  onApply(value: MilestoneInspectorValue, previous: MilestoneInspectorValue): void;
  onDelete(): void;
  onClose(): void;
  linkedWbsLabel?: string | undefined;
  wbsLinkStatus?: string | undefined;
  linkedWbsAlias?: string | undefined;
  wbsTargets?: Array<{ key: string; label: string }>;
  onLinkWbsNode?(key: string): void;
  onOpenLinkedWbs?: (() => void) | undefined;
}) {
  const fixed = Boolean(milestone.milestone && "resolved" in milestone.milestone);
  const parsed: MilestoneInspectorValue = {
    label: milestone.label,
    mode: fixed ? "fixed" : "relative",
    date: fixed ? (milestone.milestone?.value ?? "") : "",
    referenceLabel: fixed ? "" : (milestone.milestone?.value ?? ""),
    referenceAnchor: relativeAnchor,
    color: milestone.color?.value ?? "",
    note: milestone.notes?.[0]?.text ?? "",
    notePosition: "bottom",
  };
  const noteId = useId();
  const { value, edit, apply, form } = useAutoApply(parsed, {
    valid: (next) =>
      Boolean(next.label.trim()) && (next.mode === "fixed" ? Boolean(next.date) : Boolean(next.referenceLabel)),
    onApply,
  });
  const labelMissing = !value.label.trim();
  const scheduleMissing = value.mode === "fixed" ? !value.date : !value.referenceLabel;
  const update = <K extends keyof MilestoneInspectorValue>(
    key: K,
    next: MilestoneInspectorValue[K],
    applyNow = false,
  ) => edit({ ...value, [key]: next }, applyNow);

  return (
    <InspectorPanel
      className="task-inspector"
      aria-label="Milestone inspector"
      invalidDraft={labelMissing || scheduleMissing}
    >
      <header>
        <strong>Milestone inspector</strong>
        <button onClick={onClose} aria-label="Close milestone inspector">
          ×
        </button>
      </header>
      <form {...form}>
        <label>
          Name
          <input
            required
            aria-invalid={labelMissing}
            aria-describedby={labelMissing ? "milestone-name-error" : undefined}
            value={value.label}
            onChange={(event) => update("label", event.target.value)}
            onBlur={() => apply()}
          />
          {labelMissing && (
            <span id="milestone-name-error" className="field-error" role="alert">
              Enter a milestone name.
            </span>
          )}
        </label>
        <label>
          Date type
          <select
            value={value.mode}
            onChange={(event) => update("mode", event.target.value as "fixed" | "relative", true)}
          >
            <option value="fixed">Set date</option>
            <option value="relative">Relative to task</option>
          </select>
        </label>
        {value.mode === "fixed" ? (
          <label>
            Date
            <input
              required
              type="date"
              aria-invalid={!value.date}
              aria-describedby={!value.date ? "milestone-date-error" : undefined}
              value={value.date}
              onChange={(event) => update("date", event.target.value, true)}
            />
            {!value.date && (
              <span id="milestone-date-error" className="field-error" role="alert">
                Choose a milestone date.
              </span>
            )}
          </label>
        ) : (
          <>
            <label>
              Relative to
              <select
                required
                aria-invalid={!value.referenceLabel}
                aria-describedby={!value.referenceLabel ? "milestone-reference-error" : undefined}
                value={value.referenceLabel}
                onChange={(event) => update("referenceLabel", event.target.value, true)}
              >
                <option value="" disabled>
                  Select a task or milestone
                </option>
                {tasks
                  .filter((task) => task.id !== milestone.id)
                  .map((task) => (
                    <option key={task.id} value={task.label}>
                      {task.label}
                    </option>
                  ))}
              </select>
              {!value.referenceLabel && (
                <span id="milestone-reference-error" className="field-error" role="alert">
                  Choose a task or milestone.
                </span>
              )}
            </label>
            <label>
              At its
              <select
                value={value.referenceAnchor}
                onChange={(event) => update("referenceAnchor", event.target.value as "start" | "end", true)}
              >
                <option value="end">End</option>
                <option value="start">Start</option>
              </select>
            </label>
          </>
        )}
        <p className="calculated-hint">Relative milestones follow their anchor and can only be reordered vertically.</p>
        <label>
          Color
          <input
            placeholder="Orange or #f97316"
            value={value.color}
            onChange={(event) => update("color", event.target.value)}
            onBlur={() => apply()}
          />
        </label>
        <label className="inspector-note-field" htmlFor={noteId}>
          <span className="inspector-field-heading">
            <span id={`${noteId}-label`}>Note</span>
            <button type="button" disabled={!value.note} onClick={() => update("note", "", true)}>
              Remove note
            </button>
          </span>
          <textarea
            id={noteId}
            aria-labelledby={`${noteId}-label`}
            rows={4}
            placeholder="Add context for this milestone"
            value={value.note}
            onChange={(event) => update("note", event.target.value)}
            onBlur={() => apply()}
          />
        </label>
        {(wbsLinkStatus || wbsTargets.length > 0) && (
          <section className="wbs-inspector-link-section" aria-label="WBS connection">
            {linkedWbsLabel && (
              <div className="wbs-inspector-link-row">
                <span className="wbs-inspector-link-name" title={linkedWbsLabel}>
                  ↗ {linkedWbsLabel}
                </span>
                <button type="button" onClick={onOpenLinkedWbs} aria-label={`Open linked WBS node: ${linkedWbsLabel}`}>
                  Open WBS <span aria-hidden="true">↗</span>
                </button>
              </div>
            )}
            {wbsTargets.length > 0 && (
              <label>
                Linked WBS node
                <select value={linkedWbsAlias ?? ""} onChange={(event) => onLinkWbsNode?.(event.target.value)}>
                  <option value="">Choose a node…</option>
                  {linkedWbsAlias && !wbsTargets.some((target) => target.key === linkedWbsAlias) && (
                    <option value={linkedWbsAlias} disabled>
                      Missing node: {linkedWbsAlias}
                    </option>
                  )}
                  {wbsTargets.map((target) => (
                    <option key={target.key} value={target.key}>
                      {target.label}
                    </option>
                  ))}
                </select>
                <span className="calculated-hint">Choosing another node replaces this task’s current link.</span>
              </label>
            )}
            {wbsLinkStatus && (
              <p role="status" className="calculated-hint">
                {wbsLinkStatus} Names sync with WBS; dates stay in Gantt.
              </p>
            )}
          </section>
        )}
        <div className="inspector-actions">
          <button type="button" className="danger" onClick={onDelete}>
            Delete
          </button>
        </div>
      </form>
    </InspectorPanel>
  );
}
