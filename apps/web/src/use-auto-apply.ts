import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";

/**
 * Draft state for an inspector that applies edits as they are made, like the Task inspector: choices, checkboxes and
 * dates apply at once, free text when the field is left (or Enter is pressed in a single-line field). Each apply is one
 * Undo step, a draft that is not valid is held back, and the source round-trip of our own edit never resets the draft
 * (and so never moves focus or the caret).
 */
export function useAutoApply<T>(
  external: T,
  options: {
    valid?: (value: T) => boolean;
    /** Writes the edit; `previous` is the last value that was applied (or read from the source). */
    onApply: (next: T, previous: T) => void;
    /** Stable text for a value, so a draft and the re-parsed source compare equal. */
    shape?: (value: T) => string;
  },
) {
  const shape = options.shape ?? ((value: T) => JSON.stringify(value));
  const [value, setValue] = useState(external);
  const externalKey = shape(external);
  const applied = useRef({ value: external, key: externalKey });
  const seen = useRef(externalKey);
  const latest = useRef(external);
  latest.current = external;

  const apply = (next: T = value) => {
    const key = shape(next);
    if (key === applied.current.key || (options.valid && !options.valid(next))) return;
    const previous = applied.current.value;
    applied.current = { value: next, key };
    options.onApply(next, previous);
  };
  useEffect(() => {
    if (externalKey === seen.current) return;
    seen.current = externalKey;
    // Our own applied edit coming back from the source keeps the draft (and its focus).
    if (externalKey === applied.current.key) return;
    applied.current = { value: latest.current, key: externalKey };
    setValue(latest.current);
  }, [externalKey]);

  /** Updates the draft; `applyNow` is for choices, checkboxes and dates. */
  const edit = (next: T, applyNow = false) => {
    setValue(next);
    if (applyNow) apply(next);
  };
  const form = {
    onSubmit: (event: FormEvent) => {
      event.preventDefault();
      apply();
    },
    onKeyDown: (event: KeyboardEvent) => {
      const target = event.target;
      if (event.key !== "Enter" || !(target instanceof HTMLInputElement)) return;
      if (!["text", "number", "date", "search"].includes(target.type)) return;
      event.preventDefault();
      apply();
    },
  };
  return { value, edit, apply, form };
}
