import { InspectorPanel } from "../../InspectorPanel";
import { useEffect, useRef, useState } from "react";
import type { WbsDocument, WbsNode, WbsNodeInput, WbsRelationship } from "@plantuml-studio/diagram-wbs";
import { ColorField } from "../../ColorField";
import { IconField } from "../../IconField";
import { requestAiEditDialog } from "../ai-edits/ai-edit-bridge";
import { mergeChangedFields } from "../../inspector-sync";
import { useAutoApply } from "../../use-auto-apply";
import { wbsTitleOf } from "./wbs-settings";

export function WbsNodeInspector({
  node,
  onApply,
  onDelete,
  onAddChild,
  linkedTask,
  linkedTaskLabel,
  linkedTaskTargetKey,
  onOpenLinkedTask,
  ganttTargets = [],
  onLinkGanttTask,
  onClose,
}: {
  node: WbsNode;
  onApply(value: WbsNodeInput): void;
  onDelete(): void;
  onAddChild(): void;
  linkedTask?: { ganttAlias: string } | undefined;
  linkedTaskLabel?: string | undefined;
  linkedTaskTargetKey?: string | undefined;
  onOpenLinkedTask?(): void;
  ganttTargets?: Array<{ key: string; label: string }>;
  onLinkGanttTask?(key: string): void;
  onClose(): void;
}) {
  const [label, setLabel] = useState(node.label);
  const [color, setColor] = useState(node.color ?? "");
  const [textColor, setTextColor] = useState(node.textColor ?? "");
  // Not user-editable here (dropped from the inspector as unnecessary complexity) — carried
  // through unchanged so applying an unrelated field doesn't erase a stereotype set via source.
  const stereotype = node.stereotype ?? "";
  const [link, setLink] = useState(node.link ?? "");
  const [icon, setIcon] = useState(node.icon ?? "");
  const [side, setSide] = useState<"left" | "right">(node.side === "left" ? "left" : "right");
  // Only take fields the source changed, so committing one field does not wipe what was just typed
  // into the next one when the re-parsed node arrives.
  const sourceValues = {
    label: node.label,
    color: node.color ?? "",
    textColor: node.textColor ?? "",
    link: node.link ?? "",
    icon: node.icon ?? "",
    side: (node.side === "left" ? "left" : "right") as "left" | "right",
  };
  const previousSource = useRef(sourceValues);
  useEffect(() => {
    const previous = previousSource.current;
    previousSource.current = sourceValues;
    const local = { label, color, textColor, link, icon, side };
    const merged = mergeChangedFields(local, previous, sourceValues);
    if (merged === local) return;
    setLabel(merged.label);
    setColor(merged.color);
    setTextColor(merged.textColor);
    setLink(merged.link);
    setIcon(merged.icon);
    setSide(merged.side);
    // Runs only when the node's own values change; local edits are read, not tracked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node.label, node.color, node.textColor, node.link, node.icon, node.side]);
  const labelMissing = !label.trim();
  const iconTrimmed = icon.trim();
  const iconInvalid = iconTrimmed.length > 0 && !/^[$&][\w-]+$/.test(iconTrimmed);
  const commit = (override: Partial<WbsNodeInput> = {}) => {
    const next = { label, color, textColor, stereotype, link, icon, side, ...override };
    if (!next.label.trim() || (next.icon.trim() && !/^[$&][\w-]+$/.test(next.icon.trim()))) return;
    if (
      next.label === node.label &&
      next.color === (node.color ?? "") &&
      next.textColor === (node.textColor ?? "") &&
      next.link === (node.link ?? "") &&
      next.icon === (node.icon ?? "") &&
      next.side === (node.side === "left" ? "left" : "right")
    )
      return;
    onApply(next);
  };
  return (
    <InspectorPanel className="task-inspector wbs-node-inspector" aria-label="WBS node inspector">
      <header>
        <h2>WBS node</h2>
        <button onClick={onClose} aria-label="Close WBS node inspector">
          ×
        </button>
      </header>
      <label>
        Label
        <textarea
          required
          rows={label.includes("\n") ? Math.min(8, label.split("\n").length + 1) : 2}
          aria-invalid={labelMissing}
          aria-describedby={labelMissing ? "wbs-label-error" : undefined}
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          onBlur={() => commit()}
        />
        {labelMissing && (
          <span id="wbs-label-error" className="field-error" role="alert">
            Enter a node label.
          </span>
        )}
      </label>
      <label>
        Branch side
        <select
          value={side}
          disabled={node.depth === 1}
          onChange={(event) => {
            const next = event.target.value as "left" | "right";
            setSide(next);
            commit({ side: next });
          }}
        >
          <option value="right">Right</option>
          <option value="left">Left</option>
        </select>
      </label>
      <ColorField label="Background color" value={color} onChange={setColor} onBlur={() => commit()} />
      <ColorField label="Text color" value={textColor} onChange={setTextColor} onBlur={() => commit()} />
      <label>
        Link URL
        <input
          type="url"
          placeholder="https://example.com"
          value={link}
          onChange={(event) => setLink(event.target.value)}
          onBlur={() => commit()}
        />
      </label>
      <label>
        Icon
        <IconField
          value={icon}
          onChange={setIcon}
          onBlur={() => commit()}
          onPick={(next) => commit({ icon: next })}
          invalid={iconInvalid}
          {...(iconInvalid ? { describedBy: "wbs-icon-error" } : {})}
        />
      </label>
      {iconInvalid && (
        <span id="wbs-icon-error" className="field-error" role="alert">
          Start with <code>&amp;</code> for a built-in icon (e.g. <code>&amp;home</code>) or <code>$</code> for a custom
          sprite (e.g. <code>$my-sprite</code>).
        </span>
      )}
      <p className="calculated-hint">
        Changes are saved when you leave a field. Names and hierarchy sync with Gantt; dates and assignments stay in
        Gantt. Linked completion is shared from the Gantt task.
      </p>
      {(linkedTask || ganttTargets.length > 0) && (
        <section className="wbs-link-section" aria-label="Gantt link">
          <h3>Gantt link</h3>
          <p role="status" className="calculated-hint">
            {linkedTask
              ? linkedTaskLabel
                ? `Linked to ${linkedTaskLabel}`
                : `Missing Gantt task (${linkedTask.ganttAlias})`
              : "Unlinked"}
          </p>
          {linkedTaskLabel && (
            <button type="button" onClick={onOpenLinkedTask}>
              Open linked Gantt task
            </button>
          )}
          {ganttTargets.length > 0 && (
            <label>
              Linked Gantt task
              <select
                value={linkedTaskTargetKey ?? (linkedTask ? "missing" : "")}
                onChange={(event) => onLinkGanttTask?.(event.target.value)}
              >
                <option value="">Choose a task…</option>
                {linkedTask && !linkedTaskTargetKey && (
                  <option value="missing" disabled>
                    Missing task: {linkedTask.ganttAlias}
                  </option>
                )}
                {ganttTargets.map((target) => (
                  <option key={target.key} value={target.key}>
                    {target.label}
                  </option>
                ))}
              </select>
              <span className="calculated-hint">Choosing another task replaces this node’s current link.</span>
            </label>
          )}
        </section>
      )}
      <div className="inspector-actions wbs-node-actions">
        <button type="button" onClick={onAddChild}>
          Add child…
        </button>
        <button type="button" onClick={() => requestAiEditDialog(node.subtreeRange)}>
          Ask AI to change this…
        </button>
        <button type="button" className="danger" onClick={onDelete}>
          Delete subtree
        </button>
      </div>
    </InspectorPanel>
  );
}

export function WbsSettingsInspector({
  source,
  onApply,
  onClose,
}: {
  source: string;
  onApply(value: { title: string }): void;
  onClose(): void;
}) {
  const {
    value: title,
    edit,
    apply,
  } = useAutoApply(wbsTitleOf(source), {
    onApply: (next) => onApply({ title: next }),
    shape: (next) => next.trim(),
  });
  return (
    <InspectorPanel className="task-inspector" aria-label="WBS settings">
      <header>
        <h2>WBS settings</h2>
        <button onClick={onClose} aria-label="Close WBS settings">
          ×
        </button>
      </header>
      <label>
        Diagram title
        <input
          value={title}
          onChange={(event) => edit(event.target.value)}
          onBlur={() => apply()}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            apply();
          }}
        />
      </label>
      <p className="calculated-hint">Changes are saved when you leave the field.</p>
    </InspectorPanel>
  );
}

export function WbsRelationshipInspector({
  relationship,
  document,
  dependencyStatus,
  onApply,
  onDelete,
  onClose,
}: {
  relationship: WbsRelationship;
  document: WbsDocument;
  dependencyStatus?: string | undefined;
  onApply(color: string): void;
  onDelete(): void;
  onClose(): void;
}) {
  const {
    value: color,
    edit,
    apply,
  } = useAutoApply(relationship.color ?? "", {
    onApply: (next) => onApply(next),
    shape: (next) => next.trim(),
  });
  const from = document.nodes.find((node) => node.alias === relationship.from)?.label ?? relationship.from;
  const to = document.nodes.find((node) => node.alias === relationship.to)?.label ?? relationship.to;
  return (
    <InspectorPanel className="task-inspector" aria-label="WBS arrow inspector">
      <header>
        <h2>WBS arrow</h2>
        <button onClick={onClose} aria-label="Close WBS arrow inspector">
          ×
        </button>
      </header>
      <p className="inspector-summary">
        {from} → {to}
      </p>
      {dependencyStatus && (
        <p role="status" className="calculated-hint">
          {dependencyStatus}
        </p>
      )}
      <ColorField label="Arrow color" value={color} onChange={(next) => edit(next)} onBlur={() => apply()} />
      <div className="inspector-actions">
        <button className="danger" onClick={onDelete}>
          Delete arrow
        </button>
      </div>
    </InspectorPanel>
  );
}
