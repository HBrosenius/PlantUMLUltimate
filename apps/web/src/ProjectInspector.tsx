import { InspectorPanel } from "./InspectorPanel";
import { useEffect, useId, useRef, useState } from "react";
import { WEEKDAY_NAMES, projectSettingsProblem, type ProjectSettings } from "./project-settings";
import { ColorField, ColorSwatch } from "./ColorField";

/** Settings without row ids: applied drafts and re-parsed source differ only in generated ids. */
const shape = (value: ProjectSettings) =>
  JSON.stringify({
    ...value,
    dateRules: value.dateRules.map(({ from, to, state, color }) => [from, to, state, color]),
  });

export function ProjectInspector({
  settings,
  focusClosedDay = 0,
  onApply,
  onClose,
}: {
  settings: ProjectSettings;
  focusClosedDay?: number;
  onApply(value: ProjectSettings): void;
  onClose(): void;
}) {
  const [value, setValue] = useState(settings);
  const addExceptionRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!focusClosedDay) return;
    addExceptionRef.current?.focus();
    addExceptionRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [focusClosedDay]);
  const previousSettings = useRef(JSON.stringify(settings));
  const lastApplied = useRef(shape(settings));
  const problem = projectSettingsProblem(value);
  // Edits apply as they are made, like the Task inspector: choices and dates at once, free text when the field is
  // left, so each change is one Undo step rather than one per keystroke.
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
    // Our own applied edit coming back from the source keeps the draft (and its row identities and focus).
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
  const mondayFirstWeekdays = [1, 2, 3, 4, 5, 6, 0];
  const weekdayId = useId();
  return (
    <InspectorPanel
      closeOnOutsideEscape
      className="task-inspector project-inspector"
      aria-label="Project and calendar inspector"
      invalidDraft={Boolean(problem)}
    >
      <header>
        <strong>Calendar &amp; schedule</strong>
        <button onClick={onClose} aria-label="Close project inspector">
          ×
        </button>
      </header>
      {problem && (
        <p className="field-error" role="status">
          {problem}
        </p>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          apply(value);
        }}
      >
        <fieldset>
          <legend>Timeline</legend>
          <label>
            Project starts
            <input
              type="date"
              value={value.startDate}
              onChange={(event) => updateNow("startDate", event.target.value)}
            />
          </label>
          <label>
            Time axis
            <select
              value={value.scale}
              onChange={(event) => updateNow("scale", event.target.value as ProjectSettings["scale"])}
            >
              {["daily", "weekly", "monthly", "quarterly", "yearly"].map((scale) => (
                <option key={scale}>{scale}</option>
              ))}
            </select>
          </label>
          <label>
            Time-axis spacing
            <input
              type="number"
              min="1"
              step="1"
              placeholder="PlantUML default"
              value={value.scaleZoom}
              onChange={(event) => update("scaleZoom", event.target.value)}
              onBlur={blurApply}
            />
          </label>
          <p className="calculated-hint">
            Time axis changes the time axis in diagram source as you change it. Canvas zoom only changes the canvas
            view.
          </p>
        </fieldset>
        <fieldset>
          <legend>Working days</legend>
          <p>Checked days are closed for scheduling.</p>
          <div className="weekday-grid">
            {mondayFirstWeekdays.map((index) => {
              const day = WEEKDAY_NAMES[index]!;
              return (
                <label key={day} htmlFor={`${weekdayId}-${day}`}>
                  <input
                    id={`${weekdayId}-${day}`}
                    type="checkbox"
                    aria-label={day.slice(0, 1).toUpperCase() + day.slice(1)}
                    checked={value.closedWeekdays.includes(index)}
                    onChange={(event) =>
                      updateNow(
                        "closedWeekdays",
                        event.target.checked
                          ? [...value.closedWeekdays, index]
                          : value.closedWeekdays.filter((item) => item !== index),
                      )
                    }
                  />
                  {day.slice(0, 1).toUpperCase() + day.slice(1, 3)}
                </label>
              );
            })}
          </div>
        </fieldset>
        <fieldset>
          <legend>Date exceptions</legend>
          {value.dateRules
            .filter((rule) => rule.state !== "colored")
            .map((rule) => (
              <div className="date-rule" key={rule.id}>
                <input
                  aria-label="From date"
                  type="date"
                  value={rule.from}
                  onChange={(event) =>
                    updateNow(
                      "dateRules",
                      value.dateRules.map((item) =>
                        item.id === rule.id ? { ...item, from: event.target.value } : item,
                      ),
                    )
                  }
                />
                <input
                  aria-label="To date"
                  type="date"
                  value={rule.to}
                  onChange={(event) =>
                    updateNow(
                      "dateRules",
                      value.dateRules.map((item) => (item.id === rule.id ? { ...item, to: event.target.value } : item)),
                    )
                  }
                />
                <select
                  aria-label="Date state"
                  value={rule.state}
                  onChange={(event) =>
                    updateNow(
                      "dateRules",
                      value.dateRules.map((item) =>
                        item.id === rule.id ? { ...item, state: event.target.value as "closed" | "opened" } : item,
                      ),
                    )
                  }
                >
                  <option value="closed">closed</option>
                  <option value="opened">opened</option>
                </select>
                <button
                  type="button"
                  aria-label="Remove date rule"
                  onClick={() =>
                    updateNow(
                      "dateRules",
                      value.dateRules.filter((item) => item.id !== rule.id),
                    )
                  }
                >
                  ×
                </button>
              </div>
            ))}
          <button
            type="button"
            onClick={() =>
              // A new row stays a draft until its dates are edited.
              update("dateRules", [
                ...value.dateRules,
                { id: `rule-${Date.now()}`, from: value.startDate, to: value.startDate, state: "closed" },
              ])
            }
            ref={addExceptionRef}
          >
            + Add exception
          </button>
        </fieldset>
        <fieldset>
          <legend>Highlighted dates</legend>
          <p className="fieldset-help">Mark deadlines, releases, or other critical dates with a timeline color.</p>
          {value.dateRules
            .filter((rule) => rule.state === "colored")
            .map((rule) => (
              <div className="date-rule date-highlight-rule" key={rule.id}>
                <input
                  aria-label="Highlight date"
                  type="date"
                  value={rule.from}
                  onChange={(event) =>
                    updateNow(
                      "dateRules",
                      value.dateRules.map((item) =>
                        item.id === rule.id
                          ? { ...item, from: event.target.value, to: item.to || event.target.value }
                          : item,
                      ),
                    )
                  }
                />
                <input
                  aria-label="Highlight through date"
                  type="date"
                  title="Use the same date for a single highlighted day"
                  value={rule.to}
                  onChange={(event) =>
                    updateNow(
                      "dateRules",
                      value.dateRules.map((item) => (item.id === rule.id ? { ...item, to: event.target.value } : item)),
                    )
                  }
                />
                <span className="color-field-row">
                  <input
                    aria-label="Highlight color"
                    placeholder="#ef4444 or Salmon"
                    value={rule.color ?? ""}
                    onChange={(event) =>
                      update(
                        "dateRules",
                        value.dateRules.map((item) =>
                          item.id === rule.id ? { ...item, color: event.target.value } : item,
                        ),
                      )
                    }
                    onBlur={blurApply}
                  />
                  <ColorSwatch value={rule.color ?? ""} />
                </span>
                <button
                  type="button"
                  aria-label="Remove highlighted date"
                  onClick={() =>
                    updateNow(
                      "dateRules",
                      value.dateRules.filter((item) => item.id !== rule.id),
                    )
                  }
                >
                  ×
                </button>
              </div>
            ))}
          <button
            type="button"
            onClick={() =>
              update("dateRules", [
                ...value.dateRules,
                {
                  id: `highlight-${Date.now()}`,
                  from: value.startDate,
                  to: value.startDate,
                  state: "colored",
                  color: "#ef4444",
                },
              ])
            }
          >
            + Add highlighted date
          </button>
        </fieldset>
        <details className="inspector-section">
          <summary>Advanced display options</summary>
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
        </details>
        <p className="inspector-note">
          Time-axis spacing changes the saved timeline density; 2 doubles the spacing between time units.
        </p>
        <fieldset>
          <legend>Diagram text</legend>
          <label>
            Diagram title
            <input
              type="text"
              placeholder="Optional project title"
              value={value.title}
              onChange={(event) => update("title", event.target.value)}
              onBlur={blurApply}
            />
          </label>
          <label>
            Header
            <input
              type="text"
              placeholder="Optional page header"
              value={value.header}
              onChange={(event) => update("header", event.target.value)}
              onBlur={blurApply}
            />
          </label>
          <label>
            Footer
            <input
              type="text"
              placeholder="Optional page footer"
              value={value.footer}
              onChange={(event) => update("footer", event.target.value)}
              onBlur={blurApply}
            />
          </label>
          <label>
            Caption
            <input
              type="text"
              placeholder="Optional diagram caption"
              value={value.caption}
              onChange={(event) => update("caption", event.target.value)}
              onBlur={blurApply}
            />
          </label>
        </fieldset>
      </form>
    </InspectorPanel>
  );
}
