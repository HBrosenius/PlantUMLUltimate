import { useEffect, useId, useState } from "react";

/** Inspector building blocks shared by the diagram kinds that edit through forms (C4, State). */

/** A text field that writes its value to the source when it loses focus, and shows why a write was refused. */
export function CommitField({
  label,
  value,
  required = false,
  disabled = false,
  placeholder,
  onCommit,
}: {
  label: string;
  value: string;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  /** Returns why the value can't be written, or nothing when it was. */
  onCommit(value: string): string | undefined;
}) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string>();
  const errorId = useId();
  useEffect(() => {
    setDraft(value);
    setError(undefined);
  }, [value]);
  const missing = required && !draft.trim();
  const commit = () => {
    if (disabled || draft === value) return;
    if (missing) {
      setError("This field is required.");
      return;
    }
    setError(onCommit(draft.trim()));
  };
  return (
    <label>
      {label}
      <input
        value={draft}
        disabled={disabled}
        required={required}
        placeholder={placeholder}
        aria-invalid={Boolean(error) || missing}
        aria-describedby={error ? errorId : undefined}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          }
        }}
      />
      {error && (
        <span id={errorId} className="field-error" role="alert">
          {error}
        </span>
      )}
    </label>
  );
}

/** A select that writes its value to the source as soon as it changes, and shows why a write was refused. */
export function CommitSelect({
  label,
  value,
  disabled = false,
  options,
  onCommit,
}: {
  label: string;
  value: string;
  disabled?: boolean;
  options: ReadonlyArray<{ value: string; label: string }>;
  onCommit(value: string): string | undefined;
}) {
  const [error, setError] = useState<string>();
  const errorId = useId();
  useEffect(() => setError(undefined), [value]);
  return (
    <label>
      {label}
      <select
        aria-label={label}
        value={value}
        disabled={disabled}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : undefined}
        onChange={(event) => setError(onCommit(event.target.value))}
      >
        {options.map((item) => (
          <option key={item.value} value={item.value}>
            {item.label}
          </option>
        ))}
      </select>
      {error && (
        <span id={errorId} className="field-error" role="alert">
          {error}
        </span>
      )}
    </label>
  );
}

export function InspectorHeader({
  title,
  subtitle,
  closeLabel,
  onClose,
}: {
  title: string;
  subtitle: string;
  closeLabel: string;
  onClose(): void;
}) {
  return (
    <header>
      <div>
        <strong>{title}</strong>
        <small>{subtitle}</small>
      </div>
      <button type="button" onClick={onClose} aria-label={closeLabel}>
        ×
      </button>
    </header>
  );
}

/** Like `CommitField`, for text of several lines: Enter adds a line, and the value is written on blur. */
export function CommitArea({
  label,
  value,
  required = false,
  disabled = false,
  placeholder,
  onCommit,
}: {
  label: string;
  value: string;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  /** Returns why the value can't be written, or nothing when it was. */
  onCommit(value: string): string | undefined;
}) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string>();
  const errorId = useId();
  useEffect(() => {
    setDraft(value);
    setError(undefined);
  }, [value]);
  const missing = required && !draft.trim();
  const commit = () => {
    if (disabled || draft === value) return;
    if (missing) {
      setError("This field is required.");
      return;
    }
    setError(onCommit(draft.trim()));
  };
  return (
    <label>
      {label}
      <textarea
        aria-label={label}
        value={draft}
        rows={3}
        disabled={disabled}
        required={required}
        placeholder={placeholder}
        aria-invalid={Boolean(error) || missing}
        aria-describedby={error ? errorId : undefined}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
      />
      {error && (
        <span id={errorId} className="field-error" role="alert">
          {error}
        </span>
      )}
    </label>
  );
}
