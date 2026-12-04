import { useEffect, useRef, useState } from "react";
import { ColorField } from "./ColorField";
import { projectSettingsProblem, type ProjectSettings } from "./project-settings";

/** Window event the View tab sends to open Diagram options and focus one control (`detail.target`). */
export const OPEN_DIAGRAM_OPTION_EVENT = "gantt-open-diagram-option";

/** Where a View shortcut lands: the panel's first section, "Show color legend", or "Diagram title". */
export type DiagramOptionTarget = "options" | "legend" | "text";

export type DiagramOptionFocusRequest = { id: number; target: DiagramOptionTarget };

const NO_FOCUS_REQUEST: DiagramOptionFocusRequest = { id: 0, target: "options" };

/** Settings without row ids: applied drafts and re-parsed source differ only in generated ids. */
const shape = (value: ProjectSettings) =>
  JSON.stringify({
    ...value,
    dateRules: value.dateRules.map(({ from, to, state, color }) => [from, to, state, color]),
  });

const TEXT_FIELDS = [
  ["title", "Diagram title", "Optional project title"],
  ["header", "Header", "Optional page header"],
  ["footer", "Footer", "Optional page footer"],
  ["caption", "Caption", "Optional diagram caption"],
] as const;

/**
 * "How the diagram looks": display options and diagram text, shown in the Gantt Diagram options panel. Calendar &
 * schedule keeps "how the plan works". Edits apply as they are made (choices at once, free text when the field is
 * left) and `updateProjectSettings` writes only the lines that differ from the source. The two sections are
 * collapsed disclosures: the toolbar sits above the critical-path report, so an always-open block would cover it.
 */
export function GanttDisplayOptions({
  settings,
  onApply,
  focusRequest = NO_FOCUS_REQUEST,
}: {
  settings: ProjectSettings;
  onApply(value: ProjectSettings): void;
  /** A new `id` opens the section for `target` and focuses its control (View shortcuts into Diagram options). */
  focusRequest?: DiagramOptionFocusRequest;
}) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [textOpen, setTextOpen] = useState(false);
  const advancedSummary = useRef<HTMLElement>(null);
  const legendCheckbox = useRef<HTMLInputElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const [pendingTarget, setPendingTarget] = useState<DiagramOptionTarget | undefined>();
  useEffect(() => {
    if (!focusRequest.id) return;
    if (focusRequest.target === "text") setTextOpen(true);
    else setAdvancedOpen(true);
    setPendingTarget(focusRequest.target);
  }, [focusRequest]);
  // Runs after the commit that opened the disclosure, so the control is visible and can take focus.
  useEffect(() => {
    if (!pendingTarget) return;
    if (pendingTarget === "text" ? !textOpen : !advancedOpen) return;
    const control = { options: advancedSummary, legend: legendCheckbox, text: titleInput }[pendingTarget];
    control.current?.focus();
    setPendingTarget(undefined);
  }, [pendingTarget, advancedOpen, textOpen]);
  const [value, setValue] = useState(settings);
  const previousSettings = useRef(JSON.stringify(settings));
  const lastApplied = useRef(shape(settings));
  const problem = projectSettingsProblem(value);
  const apply = (next: ProjectSettings) => {
    const serialized = shape(next);
    if (serialized === lastApplied.current || projectSettingsProblem(next)) return;
    lastApplied.current = serialized;
    onApply(next);
  };
  useEffect(() => {
    const snapshot = JSON.stringify(settings);
    if (snapshot === previousSettings.current) return;
    previousSettings.current = snapshot;
    // Our own applied edit coming back from the source keeps the draft (and its focus).
    if (shape(settings) === lastApplied.current) return;
    lastApplied.current = shape(settings);
    setValue(settings);
  }, [settings]);
  const update = <K extends keyof ProjectSettings>(key: K, next: ProjectSettings[K], applyNow = false) => {
    const updated = { ...value, [key]: next };
    setValue(updated);
    if (applyNow) apply(updated);
  };
  const updateNow = <K extends keyof ProjectSettings>(key: K, next: ProjectSettings[K]) => update(key, next, true);
  const blurApply = () => apply(value);
  return (
    <div className="gantt-display-options" role="group" aria-label="Display and text options">
      {problem && (
        <p className="field-error" role="status">
          {problem}
        </p>
      )}
      <details
        className="gantt-display-section"
        open={advancedOpen}
        onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}
      >
        <summary ref={advancedSummary}>Advanced display options</summary>
        <div className="gantt-display-fields">
          <label className="check">
            <input
              ref={legendCheckbox}
              type="checkbox"
              checked={value.showLegend}
              onChange={(event) => updateNow("showLegend", event.target.checked)}
            />
            Show color legend
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={value.highlightToday}
              onChange={(event) => updateNow("highlightToday", event.target.checked)}
            />
            Highlight today
          </label>
          {value.highlightToday && (
            <ColorField
              label="Today color"
              className="today-color"
              placeholder="#AAF or LightBlue"
              value={value.todayColor}
              onChange={(color) => update("todayColor", color)}
              onBlur={blurApply}
            />
          )}
          <label className="check">
            <input
              type="checkbox"
              checked={value.hideFootbox}
              onChange={(event) => updateNow("hideFootbox", event.target.checked)}
            />
            Hide timeline footer (footbox)
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={value.hideResourceNames}
              onChange={(event) => updateNow("hideResourceNames", event.target.checked)}
            />
            Hide resource names
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={value.hideResourceFootbox}
              onChange={(event) => updateNow("hideResourceFootbox", event.target.checked)}
            />
            Hide resource footer (footbox)
          </label>
        </div>
      </details>
      <details
        className="gantt-display-section"
        open={textOpen}
        onToggle={(event) => setTextOpen(event.currentTarget.open)}
      >
        <summary>Diagram text</summary>
        <div className="gantt-display-fields">
          {TEXT_FIELDS.map(([key, label, placeholder]) => (
            <label key={key}>
              {label}
              <input
                ref={key === "title" ? titleInput : undefined}
                type="text"
                placeholder={placeholder}
                value={value[key]}
                onChange={(event) => update(key, event.target.value)}
                onBlur={blurApply}
              />
            </label>
          ))}
        </div>
      </details>
    </div>
  );
}

/**
 * Links from Diagram options to the two other places Gantt settings live, each shown only when it applies: Gantt
 * preferences (browser-wide defaults) and Document settings (theme, time zone and file format of this document).
 * The hint says why the options above differ from them: those are saved in this diagram.
 */
export function GanttSettingsLinks({
  onOpenGanttPreferences,
  onOpenDocumentSettings,
}: {
  onOpenGanttPreferences?: (() => void) | undefined;
  onOpenDocumentSettings?: (() => void) | undefined;
}) {
  if (!onOpenGanttPreferences && !onOpenDocumentSettings) return null;
  return (
    <div className="gantt-control-group gantt-settings-links" role="group" aria-label="Related settings">
      {onOpenGanttPreferences && (
        <button
          type="button"
          onClick={onOpenGanttPreferences}
          aria-label="Gantt preferences: defaults for this browser"
          title="Open Settings → Gantt preferences: move policy and warnings for every Gantt in this browser"
        >
          Gantt preferences…
        </button>
      )}
      {onOpenDocumentSettings && (
        <button
          type="button"
          onClick={onOpenDocumentSettings}
          aria-label="Document settings: theme, time zone and file format for this document"
          title="Open Document settings: theme, forecast time zone and file format saved with this document"
        >
          Document settings…
        </button>
      )}
      <span className="gantt-settings-links-hint">
        The options above are saved in this diagram. Browser-wide defaults are in Gantt preferences.
      </span>
    </div>
  );
}
