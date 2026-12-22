import { useDeferredValue, useId, useMemo, useRef, useState } from "react";
import { loadMaterialFile } from "./material-file";
import { findMaterialSecrets, secretWarning } from "./material-secrets";
import { materialSizeProblem } from "./prompt";

/**
 * Pasted or loaded material for a new draft. The text lives only in the dialog's state: it is not stored or
 * logged, and it is gone when the dialog closes.
 */
export function MaterialField({ value, onChange }: { value: string; onChange(value: string): void }) {
  const id = useId();
  const file = useRef<HTMLInputElement>(null);
  const latest = useRef(value);
  latest.current = value;
  const [loadError, setLoadError] = useState("");
  const sizeProblem = useMemo(() => materialSizeProblem(value), [value]);
  // Scanning can wait for a pause in typing; over the limit nothing leaves, so there is nothing to scan.
  const settled = useDeferredValue(sizeProblem ? "" : value);
  const warning = useMemo(() => secretWarning(findMaterialSecrets(settled)), [settled]);

  const load = async (picked: File) => {
    setLoadError("");
    const result = await loadMaterialFile(picked, () => latest.current);
    if (result.ok) onChange(result.material);
    else setLoadError(result.message);
  };

  return (
    <div className="ai-material">
      <label htmlFor={id}>Material (optional)</label>
      <p id={`${id}-help`}>
        Paste code, an OpenAPI description or SQL, or load a text file, up to 100 KB. It is sent or copied with your
        request, and is not saved.
      </p>
      <textarea
        id={id}
        value={value}
        rows={6}
        spellCheck={false}
        autoComplete="off"
        aria-describedby={`${id}-help ${id}-error ${id}-warning`}
        aria-invalid={Boolean(sizeProblem)}
        onChange={(event) => {
          setLoadError("");
          onChange(event.target.value);
        }}
      />
      <button type="button" aria-describedby={`${id}-error`} onClick={() => file.current?.click()}>
        Load from file…
      </button>
      <input
        ref={file}
        type="file"
        hidden
        aria-label="Material file"
        onChange={(event) => {
          const picked = event.target.files?.[0];
          // Cleared so that choosing the same file again is a change.
          event.target.value = "";
          if (picked) void load(picked);
        }}
      />
      <div id={`${id}-error`} role="alert">
        {sizeProblem && <p>{sizeProblem}</p>}
        {loadError && <p>{loadError}</p>}
      </div>
      <div id={`${id}-warning`} role="status">
        {warning && <p>{warning}</p>}
      </div>
    </div>
  );
}
