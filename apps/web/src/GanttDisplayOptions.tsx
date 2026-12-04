import { useEffect, useRef, useState } from "react";
import { ColorField } from "./ColorField";
import { projectSettingsProblem, type ProjectSettings } from "./project-settings";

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
}: {
  settings: ProjectSettings;
  onApply(value: ProjectSettings): void;
}) {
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
      <details className="gantt-display-section">
        <summary>Advanced display options</summary>
        <div className="gantt-display-fields">
          <label className="check">
            <input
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
      <details className="gantt-display-section">
        <summary>Diagram text</summary>
        <div className="gantt-display-fields">
          {TEXT_FIELDS.map(([key, label, placeholder]) => (
            <label key={key}>
              {label}
              <input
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
