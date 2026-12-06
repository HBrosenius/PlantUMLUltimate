import { InspectorPanel } from "./InspectorPanel";
import { requestAiEditDialog } from "./features/ai-edits/ai-edit-bridge";
import { useEffect, useState } from "react";
import type { UseCasePackage, UseCasePackageInput } from "@plantuml-studio/diagram-usecase";
import { ColorField } from "./ColorField";

const valueOf = (item: UseCasePackage): UseCasePackageInput => ({
  kind: item.kind,
  label: item.label,
  ...(item.alias ? { alias: item.alias } : {}),
  ...(item.color ? { color: item.color } : {}),
  ...(item.stereotype ? { stereotype: item.stereotype } : {}),
});
export function UseCasePackageInspector({
  item,
  onChange,
  onDelete,
  onClose,
}: {
  item: UseCasePackage;
  onChange(value: UseCasePackageInput): void;
  onDelete(): void;
  onClose(): void;
}) {
  const [value, setValue] = useState(() => valueOf(item));
  useEffect(() => setValue(valueOf(item)), [item]);
  const update = <K extends keyof UseCasePackageInput>(key: K, next: UseCasePackageInput[K]) =>
    setValue((current) => ({ ...current, [key]: next }));
  const save = () => {
    if (value.label.trim()) onChange(value);
  };
  return (
    <InspectorPanel className="task-inspector usecase-package-inspector" aria-label="Use Case container inspector">
      <header>
        <div>
          <strong>Container inspector</strong>
          <small>Edit the system boundary or package</small>
        </div>
        <button onClick={onClose} aria-label="Close container inspector">
          ×
        </button>
      </header>
      <form onSubmit={(event) => event.preventDefault()}>
        <fieldset>
          <legend>Identity</legend>
          <label>
            Type
            <select
              value={value.kind}
              onChange={(event) => {
                const kind = event.target.value as UseCasePackageInput["kind"];
                update("kind", kind);
                onChange({ ...value, kind });
              }}
            >
              <option value="rectangle">System boundary</option>
              <option value="package">Package</option>
            </select>
          </label>
          <label>
            Name
            <input value={value.label} onChange={(event) => update("label", event.target.value)} onBlur={save} />
          </label>
          <label>
            Alias
            <input value={value.alias ?? ""} onChange={(event) => update("alias", event.target.value)} onBlur={save} />
          </label>
        </fieldset>
        <fieldset>
          <legend>Appearance</legend>
          <ColorField
            value={value.color ?? ""}
            namePrefix="#"
            onChange={(color) => update("color", color)}
            onBlur={save}
          />
          <label>
            Stereotype
            <input
              value={value.stereotype ?? ""}
              onChange={(event) => update("stereotype", event.target.value)}
              onBlur={save}
            />
          </label>
        </fieldset>
        <p className="field-hint">Deleting a container keeps its contents and removes only the boundary.</p>
        <div className="inspector-actions">
          <button type="button" onClick={() => requestAiEditDialog(item.sourceRange)}>
            Ask AI to change this…
          </button>
          <button type="button" className="danger" onClick={onDelete}>
            Remove container
          </button>
        </div>
      </form>
    </InspectorPanel>
  );
}
