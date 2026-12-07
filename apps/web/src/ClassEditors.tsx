import { InspectorPanel } from "./InspectorPanel";
import { requestAiEditDialog } from "./features/ai-edits/ai-edit-bridge";
import { useEffect, useId, useRef, useState, type MouseEvent as ReactMouseEvent, type MutableRefObject } from "react";
import type {
  ClassDocument,
  ClassEntity,
  ClassEntityInput,
  ClassEntityKind,
  ClassMember,
  ClassMemberInput,
  ClassPackage,
  ClassPackageInput,
  ClassRelationship,
  ClassRelationshipInput,
  ClassRelationshipKind,
  ClassNote,
  ClassNoteInput,
} from "@plantuml-studio/diagram-class";
import { useDialogFocus } from "./use-dialog-focus";
import { ColorField } from "./ColorField";
import {
  parseStructuredClassParameters,
  serializeStructuredClassParameters,
  type StructuredClassParameter,
} from "./class-parameters";

const kinds: ClassEntityKind[] = [
  "class",
  "abstract",
  "interface",
  "enum",
  "annotation",
  "component",
  "database",
  "queue",
  "cloud",
  "node",
  "artifact",
  "file",
  "folder",
  "rectangle",
];
const componentKinds: ClassEntityKind[] = [
  "component",
  "interface",
  "database",
  "queue",
  "cloud",
  "node",
  "artifact",
  "file",
  "folder",
  "rectangle",
];
export function AddClassEntityDialog({
  componentMode = false,
  onAdd,
  onClose,
}: {
  componentMode?: boolean;
  onAdd(v: ClassEntityInput): void;
  onClose(): void;
}) {
  const availableKinds = componentMode ? componentKinds : kinds.slice(0, 5);
  const [kind, setKind] = useState<ClassEntityKind>(componentMode ? "component" : "class"),
    [label, setLabel] = useState(""),
    [alias, setAlias] = useState(""),
    [generic, setGeneric] = useState(""),
    [stereotype, setStereotype] = useState(""),
    [color, setColor] = useState(""),
    [members, setMembers] = useState("");
  const ref = useRef<HTMLFormElement>(null);
  useDialogFocus(ref, onClose);
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <form
        ref={ref}
        className="task-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={`Add ${componentMode ? "Component" : "Class"} object`}
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          onAdd({
            kind,
            label,
            ...(alias ? { alias } : {}),
            ...(generic ? { generic } : {}),
            ...(stereotype ? { stereotype } : {}),
            ...(color ? { color } : {}),
            members: members.split("\n").filter(Boolean),
          });
        }}
      >
        <h2>Add {componentMode ? "Component" : "Class"} object</h2>
        <label>
          Type
          <select
            aria-label={`${componentMode ? "Component" : "Class"} object type`}
            value={kind}
            onChange={(e) => setKind(e.target.value as ClassEntityKind)}
          >
            {availableKinds.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        </label>
        <label>
          Name
          <input autoFocus required value={label} onChange={(e) => setLabel(e.target.value)} />
        </label>
        <label>
          Alias
          <input value={alias} onChange={(e) => setAlias(e.target.value)} />
        </label>
        <label>
          Generic type
          <input value={generic} onChange={(e) => setGeneric(e.target.value)} />
        </label>
        <label>
          Stereotype
          <input value={stereotype} onChange={(e) => setStereotype(e.target.value)} />
        </label>
        <ColorField value={color} onChange={setColor} />
        <label>
          Members
          <textarea
            rows={7}
            value={members}
            onChange={(e) => setMembers(e.target.value)}
            placeholder={"-id: UUID\n+save(): void"}
          />
        </label>
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" type="submit">
            Add object
          </button>
        </div>
      </form>
    </div>
  );
}
const entityValue = (x: ClassEntity): ClassEntityInput => ({
  kind: x.kind,
  label: x.label,
  ...(x.alias ? { alias: x.alias } : {}),
  ...(x.generic ? { generic: x.generic } : {}),
  ...(x.stereotype ? { stereotype: x.stereotype } : {}),
  ...(x.color ? { color: x.color } : {}),
  members: x.members.map((m) => m.text),
});
export function ClassEntityInspector({
  componentMode = false,
  entity,
  entities,
  packages,
  onChange,
  onPackageChange,
  onDelete,
  onMemberAdd,
  onMemberChange,
  onMemberDelete,
  onMemberMove,
  onMemberReveal,
  onClose,
}: {
  componentMode?: boolean;
  entity: ClassEntity;
  entities: ClassEntity[];
  packages: ClassPackage[];
  onChange(v: ClassEntityInput): void;
  onPackageChange(id?: string): void;
  onDelete(): void;
  onMemberAdd(value: ClassMemberInput): void;
  onMemberChange(member: ClassMember, value: ClassMemberInput): void;
  onMemberDelete(member: ClassMember): void;
  onMemberMove(member: ClassMember, direction: -1 | 1): void;
  onMemberReveal(member: ClassMember): void;
  onClose(): void;
}) {
  const [v, setV] = useState(() => entityValue(entity));
  const [newMemberKind, setNewMemberKind] = useState<ClassMemberInput["kind"]>("field");
  const [newMemberName, setNewMemberName] = useState("");
  const [newMemberType, setNewMemberType] = useState("");
  const typeListId = useId();
  const parameterListId = useId();
  const pendingParameterFocus = useRef<PendingParameterFocus | undefined>(undefined);
  const labelMissing = !v.label.trim();
  useEffect(() => setV(entityValue(entity)), [entity]);
  const save = () => v.label.trim() && onChange(v);
  const availableKinds = componentMode ? componentKinds : kinds.slice(0, 5);
  const typeSuggestions = entities.map((item) => ({
    identity: item.alias ?? item.label,
    label: item.alias ? item.label : undefined,
    parameterName: item.label
      .replace(/[^A-Za-z0-9]+(.)/g, (_match, character: string) => character.toUpperCase())
      .replace(/^[A-Z]/, (character) => character.toLowerCase()),
  }));
  return (
    <InspectorPanel
      className="task-inspector usecase-element-inspector"
      aria-label={`${componentMode ? "Component" : "Class"} object inspector`}
    >
      <header>
        <div>
          <strong>{entity.kind.charAt(0).toUpperCase() + entity.kind.slice(1)} inspector</strong>
          <small>Edit identity, appearance, and placement{componentMode ? "" : ", including members"}</small>
        </div>
        <button onClick={onClose} aria-label={`Close ${componentMode ? "Component" : "Class"} object inspector`}>
          ×
        </button>
      </header>
      <form onSubmit={(e) => e.preventDefault()}>
        <fieldset>
          <legend>Identity</legend>
          <label>
            Type
            <select
              value={v.kind}
              onChange={(e) => {
                const n = { ...v, kind: e.target.value as ClassEntityKind };
                setV(n);
                onChange(n);
              }}
            >
              {availableKinds.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Name
            <input
              required
              aria-invalid={labelMissing}
              aria-describedby={labelMissing ? "class-name-error" : undefined}
              value={v.label}
              onChange={(e) => setV({ ...v, label: e.target.value })}
              onBlur={save}
            />
            {labelMissing && (
              <span id="class-name-error" className="field-error" role="alert">
                Enter an object name.
              </span>
            )}
          </label>
          <label>
            Alias
            <input value={v.alias ?? ""} onChange={(e) => setV({ ...v, alias: e.target.value })} onBlur={save} />
          </label>
          {!componentMode && (
            <label>
              Generic type
              <input
                list={typeListId}
                value={v.generic ?? ""}
                onChange={(e) => setV({ ...v, generic: e.target.value })}
                onBlur={save}
              />
            </label>
          )}
        </fieldset>
        {!componentMode && (
          <fieldset>
            <legend>Members</legend>
            <div className="class-member-list" role="list" aria-label="Class members">
              {entity.members.map((member, index) => (
                <ClassMemberRow
                  key={`${member.id}:${member.text}`}
                  member={member}
                  typeListId={typeListId}
                  parameterListId={parameterListId}
                  first={index === 0}
                  last={index === entity.members.length - 1}
                  onChange={(value) => onMemberChange(member, value)}
                  onDelete={() => onMemberDelete(member)}
                  onMove={(direction) => onMemberMove(member, direction)}
                  onReveal={() => onMemberReveal(member)}
                  pendingParameterFocus={pendingParameterFocus}
                />
              ))}
            </div>
            <div className="class-member-add" role="group" aria-label="Add class member">
              <select
                aria-label="New member kind"
                value={newMemberKind}
                onChange={(event) => setNewMemberKind(event.target.value as ClassMemberInput["kind"])}
              >
                <option value="field">Field</option>
                <option value="method">Method</option>
                <option value="raw">Raw declaration</option>
              </select>
              <input
                aria-label={newMemberKind === "raw" ? "New raw declaration" : "New member name"}
                value={newMemberName}
                onChange={(event) => setNewMemberName(event.target.value)}
                placeholder={newMemberKind === "raw" ? "{static} +value: Type" : "name"}
              />
              {newMemberKind !== "raw" && (
                <input
                  aria-label="New member type"
                  list={typeListId}
                  value={newMemberType}
                  onChange={(event) => setNewMemberType(event.target.value)}
                  placeholder="type"
                />
              )}
              <button
                type="button"
                disabled={!newMemberName.trim()}
                onClick={() => {
                  onMemberAdd(
                    newMemberKind === "raw"
                      ? { kind: "raw", text: newMemberName }
                      : { kind: newMemberKind, name: newMemberName, type: newMemberType },
                  );
                  setNewMemberName("");
                  setNewMemberType("");
                }}
              >
                Add member
              </button>
            </div>
            <datalist id={typeListId}>
              {typeSuggestions.map((item) => (
                <option key={item.identity} value={item.identity} label={item.label} />
              ))}
            </datalist>
            <datalist id={parameterListId}>
              {typeSuggestions.map((item) => (
                <option
                  key={item.identity}
                  value={`${item.parameterName || "value"}: ${item.identity}`}
                  label={item.label}
                />
              ))}
            </datalist>
          </fieldset>
        )}
        <fieldset>
          <legend>Appearance</legend>
          <label>
            Stereotype
            <input
              value={v.stereotype ?? ""}
              onChange={(e) => setV({ ...v, stereotype: e.target.value })}
              onBlur={save}
            />
          </label>
          <ColorField value={v.color ?? ""} onChange={(color) => setV({ ...v, color })} onBlur={save} />
        </fieldset>
        <fieldset>
          <legend>Placement</legend>
          <label>
            Package
            <select value={entity.packageId ?? ""} onChange={(e) => onPackageChange(e.target.value || undefined)}>
              <option value="">Outside {componentMode ? "containers" : "packages"}</option>
              {packages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
        </fieldset>
        <div className="inspector-actions">
          {!componentMode && (
            <button type="button" onClick={() => requestAiEditDialog(entity.sourceRange)}>
              Ask AI to change this…
            </button>
          )}
          <button type="button" className="danger" onClick={onDelete}>
            Delete object
          </button>
        </div>
      </form>
    </InspectorPanel>
  );
}

function memberValue(member: ClassMember): ClassMemberInput {
  return member.kind === "raw"
    ? { kind: "raw", text: member.text }
    : {
        kind: member.kind,
        name: member.name ?? "",
        type: member.type ?? "",
        ...(member.kind === "method" ? { parameters: member.parameters ?? "" } : {}),
        ...(member.visibility ? { visibility: member.visibility } : {}),
        isStatic: member.isStatic,
        isAbstract: member.isAbstract,
      };
}

type PendingParameterFocus = { memberId: string; index: number; direction: -1 | 1; at: number };

function ClassMemberRow({
  member,
  typeListId,
  parameterListId,
  first,
  last,
  onChange,
  onDelete,
  onMove,
  onReveal,
  pendingParameterFocus,
}: {
  member: ClassMember;
  typeListId: string;
  parameterListId: string;
  first: boolean;
  last: boolean;
  onChange(value: ClassMemberInput): void;
  onDelete(): void;
  onMove(direction: -1 | 1): void;
  onReveal(): void;
  pendingParameterFocus: MutableRefObject<PendingParameterFocus | undefined>;
}) {
  const [value, setValue] = useState(() => memberValue(member));
  const [rawParameterMode, setRawParameterMode] = useState(
    () => member.kind === "method" && parseStructuredClassParameters(member.parameters ?? "") === undefined,
  );
  const [parameters, setParameters] = useState<StructuredClassParameter[]>(
    () => parseStructuredClassParameters(member.parameters ?? "") ?? [],
  );
  // UI-only stable row identities (parallel to `parameters`), never serialized into PlantUML.
  const parameterKeyCounter = useRef(0);
  const newParameterKey = () => `parameter-${parameterKeyCounter.current++}`;
  const [parameterKeys, setParameterKeys] = useState<string[]>(() => parameters.map(() => newParameterKey()));
  const rowRef = useRef<HTMLDivElement>(null);
  const firstFocusCheck = useRef(true);
  // Committing a move rewrites the member text, which remounts this row (its key includes the text), so the
  // pending focus target lives in a ref owned by the inspector and is re-applied after mount as well.
  useEffect(() => {
    const isMount = firstFocusCheck.current;
    firstFocusCheck.current = false;
    const pending = pendingParameterFocus.current;
    if (!pending || pending.memberId !== member.id || Date.now() - pending.at > 1000) return;
    if (isMount) pendingParameterFocus.current = undefined;
    const row = rowRef.current?.querySelectorAll(".class-parameter-row")[pending.index];
    const preferred = row?.querySelector<HTMLButtonElement>(`[data-parameter-move="${pending.direction}"]`);
    const fallback = row?.querySelector<HTMLButtonElement>(`[data-parameter-move="${-pending.direction}"]`);
    (preferred && !preferred.disabled ? preferred : fallback)?.focus();
  }, [member.id, parameterKeys, pendingParameterFocus]);
  const replaceParameters = (next: StructuredClassParameter[]) => {
    setParameters(next);
    setParameterKeys(next.map(() => newParameterKey()));
  };
  const moveParameter = (index: number, direction: -1 | 1, button: HTMLButtonElement) => {
    const target = index + direction;
    const key = parameterKeys[index];
    if (key === undefined || target < 0 || target >= parameters.length) return;
    const next = [...parameters];
    [next[index], next[target]] = [next[target]!, next[index]!];
    const nextKeys = [...parameterKeys];
    [nextKeys[index], nextKeys[target]] = [nextKeys[target]!, nextKeys[index]!];
    setParameterKeys(nextKeys);
    updateParameters(next, true);
    if (button.ownerDocument.activeElement === button)
      pendingParameterFocus.current = { memberId: member.id, index: target, direction, at: Date.now() };
  };
  const apply = (next: ClassMemberInput) => {
    setValue(next);
    onChange(next);
  };
  const updateParameters = (next: StructuredClassParameter[], commit = false) => {
    const nextValue = { ...value, parameters: serializeStructuredClassParameters(next) };
    setParameters(next);
    setValue(nextValue);
    if (commit) onChange(nextValue);
  };
  const commitParametersOnExit = (event: React.FocusEvent<HTMLInputElement>) => {
    const editor = event.currentTarget.closest(".class-parameter-editor");
    if (event.relatedTarget instanceof Node && editor?.contains(event.relatedTarget)) return;
    onChange({ ...value, parameters: serializeStructuredClassParameters(parameters) });
  };
  return (
    <div className="class-member-row" role="listitem" ref={rowRef}>
      <div className="class-member-heading">
        <strong>{member.kind === "raw" ? "Raw member" : member.kind}</strong>
        <button type="button" onClick={onReveal}>
          Reveal
        </button>
        <button type="button" aria-label={`Move ${member.text} up`} disabled={first} onClick={() => onMove(-1)}>
          ↑
        </button>
        <button type="button" aria-label={`Move ${member.text} down`} disabled={last} onClick={() => onMove(1)}>
          ↓
        </button>
        <button type="button" className="danger" aria-label={`Delete ${member.text}`} onClick={onDelete}>
          ×
        </button>
      </div>
      {value.kind === "raw" ? (
        <input
          aria-label="Raw member declaration"
          value={value.text ?? ""}
          onChange={(event) => setValue({ kind: "raw", text: event.target.value })}
          onBlur={() => onChange(value)}
        />
      ) : (
        <div className="class-member-fields">
          <select
            aria-label="Visibility"
            value={value.visibility ?? ""}
            onChange={(event) => {
              const { visibility: _visibility, ...rest } = value;
              apply(
                event.target.value
                  ? { ...rest, visibility: event.target.value as Exclude<ClassMemberInput["visibility"], undefined> }
                  : rest,
              );
            }}
          >
            <option value="">Default</option>
            <option value="+">Public</option>
            <option value="-">Private</option>
            <option value="#">Protected</option>
            <option value="~">Package</option>
          </select>
          <input
            aria-label="Member name"
            value={value.name ?? ""}
            onChange={(event) => setValue({ ...value, name: event.target.value })}
            onBlur={() => onChange(value)}
          />
          {value.kind === "method" && (
            <div className="class-parameter-editor" aria-label="Method parameters">
              {rawParameterMode ? (
                <>
                  <input
                    aria-label="Raw parameters"
                    list={parameterListId}
                    value={value.parameters ?? ""}
                    onChange={(event) => setValue({ ...value, parameters: event.target.value })}
                    onBlur={() => onChange(value)}
                  />
                  <button
                    type="button"
                    disabled={parseStructuredClassParameters(value.parameters ?? "") === undefined}
                    onClick={() => {
                      const parsed = parseStructuredClassParameters(value.parameters ?? "");
                      if (parsed) {
                        replaceParameters(parsed);
                        setRawParameterMode(false);
                      }
                    }}
                  >
                    Use structured fields
                  </button>
                </>
              ) : (
                <>
                  {parameters.map((parameter, index) => (
                    <div className="class-parameter-row" key={parameterKeys[index] ?? `fallback-${index}`}>
                      <input
                        aria-label={`Parameter ${index + 1} name`}
                        value={parameter.name}
                        onChange={(event) =>
                          updateParameters(
                            parameters.map((item, itemIndex) =>
                              itemIndex === index ? { ...item, name: event.target.value } : item,
                            ),
                          )
                        }
                        onBlur={commitParametersOnExit}
                      />
                      <input
                        aria-label={`Parameter ${index + 1} type`}
                        list={typeListId}
                        value={parameter.type}
                        onChange={(event) =>
                          updateParameters(
                            parameters.map((item, itemIndex) =>
                              itemIndex === index ? { ...item, type: event.target.value } : item,
                            ),
                          )
                        }
                        onBlur={commitParametersOnExit}
                      />
                      <button
                        type="button"
                        aria-label={`Move parameter ${index + 1} up`}
                        disabled={index === 0}
                        data-parameter-move="-1"
                        onPointerDown={(event) => event.preventDefault()}
                        onClick={(event) => moveParameter(index, -1, event.currentTarget)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        aria-label={`Move parameter ${index + 1} down`}
                        disabled={index === parameters.length - 1}
                        data-parameter-move="1"
                        onPointerDown={(event) => event.preventDefault()}
                        onClick={(event) => moveParameter(index, 1, event.currentTarget)}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove parameter ${index + 1}`}
                        onPointerDown={(event) => event.preventDefault()}
                        onClick={() => {
                          setParameterKeys((keys) => keys.filter((_, itemIndex) => itemIndex !== index));
                          updateParameters(
                            parameters.filter((_, itemIndex) => itemIndex !== index),
                            true,
                          );
                        }}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  <div className="class-parameter-actions">
                    <button
                      type="button"
                      onPointerDown={(event) => event.preventDefault()}
                      onClick={() => {
                        setParameterKeys((keys) => [...keys, newParameterKey()]);
                        updateParameters([...parameters, { name: "parameter", type: "" }]);
                      }}
                    >
                      + Add parameter
                    </button>
                    <button type="button" onClick={() => setRawParameterMode(true)}>
                      Edit as raw text
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
          <input
            aria-label="Member type"
            list={typeListId}
            value={value.type ?? ""}
            onChange={(event) => setValue({ ...value, type: event.target.value })}
            onBlur={() => onChange(value)}
          />
          <label>
            <input
              type="checkbox"
              checked={value.isStatic ?? false}
              onChange={(event) => apply({ ...value, isStatic: event.target.checked })}
            />
            Static
          </label>
          <label>
            <input
              type="checkbox"
              checked={value.isAbstract ?? false}
              onChange={(event) => apply({ ...value, isAbstract: event.target.checked })}
            />
            Abstract
          </label>
        </div>
      )}
    </div>
  );
}
type ComponentConnectionType = "directed" | "dependency" | "bidirectional" | "plain";
const componentConnectionOptions: Array<{ value: ComponentConnectionType; label: string }> = [
  { value: "directed", label: "Directed connection" },
  { value: "dependency", label: "Dependency" },
  { value: "bidirectional", label: "Bidirectional connection" },
  { value: "plain", label: "Undirected connection" },
];
const componentConnectionType = (relationship: Pick<ClassRelationship, "arrow" | "kind">): ComponentConnectionType =>
  relationship.arrow.includes("<") && relationship.arrow.includes(">")
    ? "bidirectional"
    : relationship.kind === "dependency"
      ? "dependency"
      : relationship.arrow.includes(">")
        ? "directed"
        : "plain";
const componentConnectionArrow = (
  type: ComponentConnectionType,
  lineStyle: ClassRelationshipInput["lineStyle"],
  color?: string,
) => {
  const style = [
    color?.trim() ? (color.startsWith("#") ? color : `#${color}`) : undefined,
    lineStyle && lineStyle !== "solid" ? lineStyle : undefined,
  ].filter(Boolean);
  const modifier = style.length ? `[${style.join(",")}]` : "";
  if (type === "dependency") return `.${modifier}.>`;
  if (type === "bidirectional") return `<-${modifier}->`;
  if (type === "plain") return `-${modifier}-`;
  return `-${modifier}->`;
};
const componentRelationshipValue = (
  value: ClassRelationshipInput,
  type: ComponentConnectionType,
): ClassRelationshipInput => ({
  ...value,
  kind: type === "dependency" ? "dependency" : "association",
  arrow: componentConnectionArrow(type, value.lineStyle, value.color),
});

export function AddClassRelationshipDialog({
  componentMode = false,
  document,
  onAdd,
  onClose,
}: {
  componentMode?: boolean;
  document: ClassDocument;
  onAdd(v: ClassRelationshipInput): void;
  onClose(): void;
}) {
  const [from, setFrom] = useState(document.entities[0]?.id ?? ""),
    [to, setTo] = useState(document.entities[1]?.id ?? ""),
    [kind, setKind] = useState<ClassRelationshipKind>("association"),
    [label, setLabel] = useState(""),
    [fromMultiplicity, setFromMultiplicity] = useState(""),
    [toMultiplicity, setToMultiplicity] = useState(""),
    [color, setColor] = useState(""),
    [lineStyle, setLineStyle] = useState<ClassRelationshipInput["lineStyle"]>("solid"),
    [componentType, setComponentType] = useState<ComponentConnectionType>("directed");
  const ref = useRef<HTMLFormElement>(null);
  useDialogFocus(ref, onClose);
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <form
        ref={ref}
        className="task-dialog"
        role="dialog"
        aria-label={`Add ${componentMode ? "Component connection" : "Class relationship"}`}
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          const value: ClassRelationshipInput = {
            from,
            to,
            kind,
            ...(label ? { label } : {}),
            ...(fromMultiplicity ? { fromMultiplicity } : {}),
            ...(toMultiplicity ? { toMultiplicity } : {}),
            ...(color ? { color } : {}),
            ...(lineStyle ? { lineStyle } : {}),
          };
          onAdd(componentMode ? componentRelationshipValue(value, componentType) : value);
        }}
      >
        <h2>Add relationship</h2>
        <label>
          From
          <select aria-label="From" value={from} onChange={(e) => setFrom(e.target.value)}>
            {document.entities.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          To
          <select aria-label="To" value={to} onChange={(e) => setTo(e.target.value)}>
            {document.entities.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          {componentMode ? "Connection type" : "Relationship"}
          <select
            aria-label={componentMode ? "Connection type" : "Relationship"}
            value={componentMode ? componentType : kind}
            onChange={(e) =>
              componentMode
                ? setComponentType(e.target.value as ComponentConnectionType)
                : setKind(e.target.value as ClassRelationshipKind)
            }
          >
            {componentMode
              ? componentConnectionOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))
              : ["association", "inheritance", "implementation", "composition", "aggregation", "dependency"].map(
                  (value) => <option key={value}>{value}</option>,
                )}
          </select>
        </label>
        <label>
          Label
          <input value={label} onChange={(e) => setLabel(e.target.value)} />
        </label>
        {!componentMode && (
          <div className="usecase-endpoint-grid">
            <label>
              From multiplicity
              <input value={fromMultiplicity} onChange={(e) => setFromMultiplicity(e.target.value)} />
            </label>
            <label>
              To multiplicity
              <input value={toMultiplicity} onChange={(e) => setToMultiplicity(e.target.value)} />
            </label>
          </div>
        )}
        <label>
          Line style
          <select
            value={lineStyle}
            onChange={(e) => setLineStyle(e.target.value as ClassRelationshipInput["lineStyle"])}
          >
            {["solid", "dashed", "dotted", "bold"].map((style) => (
              <option key={style}>{style}</option>
            ))}
          </select>
        </label>
        <ColorField value={color} onChange={setColor} />
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary">Add relationship</button>
        </div>
      </form>
    </div>
  );
}
const relationValue = (x: ClassRelationship): ClassRelationshipInput => ({
  from: x.from,
  to: x.to,
  kind: x.kind,
  ...(x.label ? { label: x.label } : {}),
  ...(x.fromMultiplicity ? { fromMultiplicity: x.fromMultiplicity } : {}),
  ...(x.toMultiplicity ? { toMultiplicity: x.toMultiplicity } : {}),
  ...(x.color ? { color: x.color } : {}),
  ...(x.lineStyle ? { lineStyle: x.lineStyle } : {}),
  arrow: x.arrow,
});
export function ClassRelationshipInspector({
  componentMode = false,
  item,
  document,
  onChange,
  onDelete,
  onClose,
}: {
  componentMode?: boolean;
  item: ClassRelationship;
  document: ClassDocument;
  onChange(v: ClassRelationshipInput): void;
  onDelete(): void;
  onClose(): void;
}) {
  const [v, setV] = useState(() => relationValue(item));
  const componentTypeRef = useRef(componentConnectionType(item));
  const change = (n: ClassRelationshipInput) => {
    const next = componentMode ? componentRelationshipValue(n, componentTypeRef.current) : n;
    setV(next);
    onChange(next);
  };
  const reverseComponentConnection = (event: ReactMouseEvent<HTMLButtonElement>) => {
    const form = event.currentTarget.form;
    const value = (name: string) =>
      (form?.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null)?.value;
    const type = (value("component-connection-type") ?? "directed") as ComponentConnectionType;
    componentTypeRef.current = type;
    const { label: _label, lineStyle: _lineStyle, ...base } = v;
    const label = value("connection-label");
    const lineStyle = value("connection-style") as ClassRelationshipInput["lineStyle"];
    const current: ClassRelationshipInput = {
      ...base,
      from: value("connection-from") ?? v.from,
      to: value("connection-to") ?? v.to,
      ...(label ? { label } : {}),
      ...(lineStyle ? { lineStyle } : {}),
    };
    const next = componentRelationshipValue({ ...current, from: current.to, to: current.from }, type);
    setV(next);
    onChange(next);
  };
  return (
    <InspectorPanel
      className="task-inspector usecase-relationship-inspector"
      aria-label={`${componentMode ? "Component connection" : "Class relationship"} inspector`}
    >
      <header>
        <div>
          <strong>{componentMode ? "Connection" : "Relationship"} inspector</strong>
          <small>Endpoints, {componentMode ? "direction" : "relationship type and multiplicity"}, and appearance</small>
        </div>
        <button
          onClick={onClose}
          aria-label={`Close ${componentMode ? "Component connection" : "Class relationship"} inspector`}
        >
          ×
        </button>
      </header>
      <form onSubmit={(e) => e.preventDefault()}>
        <fieldset>
          <legend>Connection</legend>
          {(["from", "to"] as const).map((k) => (
            <label key={k}>
              {k}
              <select name={`connection-${k}`} value={v[k]} onChange={(e) => change({ ...v, [k]: e.target.value })}>
                {document.entities.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <label>
            {componentMode ? "Connection type" : "Relationship"}
            <select
              name="component-connection-type"
              value={componentMode ? componentConnectionType({ arrow: v.arrow ?? "-->", kind: v.kind }) : v.kind}
              onChange={(e) => {
                if (componentMode) {
                  const type = e.target.value as ComponentConnectionType;
                  componentTypeRef.current = type;
                  const next = componentRelationshipValue(v, type);
                  setV(next);
                  onChange(next);
                } else change({ ...v, kind: e.target.value as ClassRelationshipKind, arrow: undefined });
              }}
            >
              {componentMode
                ? componentConnectionOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))
                : ["association", "inheritance", "implementation", "composition", "aggregation", "dependency"].map(
                    (value) => <option key={value}>{value}</option>,
                  )}
            </select>
          </label>
          {componentMode && (
            <button type="button" onClick={reverseComponentConnection}>
              Reverse direction
            </button>
          )}
          <label>
            Label
            <input
              name="connection-label"
              value={v.label ?? ""}
              onChange={(e) => setV({ ...v, label: e.target.value })}
              onBlur={() => onChange(v)}
            />
          </label>
        </fieldset>
        {!componentMode && (
          <fieldset>
            <legend>Multiplicity</legend>
            <div className="usecase-endpoint-grid">
              <label>
                From
                <input
                  value={v.fromMultiplicity ?? ""}
                  onChange={(e) => setV({ ...v, fromMultiplicity: e.target.value })}
                  onBlur={() => onChange(v)}
                />
              </label>
              <label>
                To
                <input
                  value={v.toMultiplicity ?? ""}
                  onChange={(e) => setV({ ...v, toMultiplicity: e.target.value })}
                  onBlur={() => onChange(v)}
                />
              </label>
            </div>
          </fieldset>
        )}
        <fieldset>
          <legend>Appearance</legend>
          <label>
            Line style
            <select
              name="connection-style"
              value={v.lineStyle ?? "solid"}
              onChange={(e) =>
                change({
                  ...v,
                  lineStyle: e.target.value as NonNullable<ClassRelationshipInput["lineStyle"]>,
                  arrow: componentMode ? v.arrow : undefined,
                })
              }
            >
              {["solid", "dashed", "dotted", "bold"].map((style) => (
                <option key={style}>{style}</option>
              ))}
            </select>
          </label>
          <ColorField
            value={v.color ?? ""}
            onChange={(color) => setV({ ...v, color, arrow: undefined })}
            onBlur={() => onChange(componentMode ? componentRelationshipValue(v, componentTypeRef.current) : v)}
          />
        </fieldset>
        <div className="inspector-actions">
          {!componentMode && (
            <button type="button" onClick={() => requestAiEditDialog(item.sourceRange)}>
              Ask AI to change this…
            </button>
          )}
          <button type="button" className="danger" onClick={onDelete}>
            Delete relationship
          </button>
        </div>
      </form>
    </InspectorPanel>
  );
}

export function AddClassPackageDialog({
  componentMode = false,
  document,
  onAdd,
  onClose,
}: {
  componentMode?: boolean;
  document: ClassDocument;
  onAdd(v: ClassPackageInput): void;
  onClose(): void;
}) {
  const [kind, setKind] = useState<ClassPackage["kind"]>("package"),
    [label, setLabel] = useState(""),
    [alias, setAlias] = useState(""),
    [color, setColor] = useState(""),
    [parentId, setParentId] = useState("");
  const dialogRef = useRef<HTMLFormElement>(null);
  useDialogFocus(dialogRef, onClose);
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <form
        ref={dialogRef}
        aria-modal="true"
        className="task-dialog"
        role="dialog"
        aria-label={`Add ${componentMode ? "Component container" : "Class package"}`}
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          onAdd({
            kind,
            label,
            ...(alias ? { alias } : {}),
            ...(color ? { color } : {}),
            ...(parentId ? { parentId } : {}),
          });
        }}
      >
        <h2>Add {componentMode ? "container" : "package"}</h2>
        <label>
          Type
          <select
            aria-label="Container type"
            value={kind}
            onChange={(e) => setKind(e.target.value as ClassPackage["kind"])}
          >
            {["package", "namespace", "folder", "frame", "node"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          Name
          <input
            aria-label="Package name"
            autoFocus
            required
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
        </label>
        <label>
          Alias
          <input aria-label="Package alias" value={alias} onChange={(e) => setAlias(e.target.value)} />
        </label>
        <ColorField value={color} onChange={setColor} />
        <label>
          Parent container
          <select value={parentId} onChange={(event) => setParentId(event.target.value)}>
            <option value="">Top level</option>
            {document.packages.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary">Add package</button>
        </div>
      </form>
    </div>
  );
}
export function ClassPackageInspector({
  componentMode = false,
  item,
  packages,
  onChange,
  onParentChange,
  onDelete,
  onClose,
}: {
  componentMode?: boolean;
  item: ClassPackage;
  packages: ClassPackage[];
  onChange(v: ClassPackageInput): void;
  onParentChange(parentId?: string): void;
  onDelete(): void;
  onClose(): void;
}) {
  const [v, setV] = useState<ClassPackageInput>({
    kind: item.kind,
    label: item.label,
    ...(item.alias ? { alias: item.alias } : {}),
    ...(item.color ? { color: item.color } : {}),
  });
  useEffect(
    () =>
      setV({
        kind: item.kind,
        label: item.label,
        ...(item.alias ? { alias: item.alias } : {}),
        ...(item.color ? { color: item.color } : {}),
      }),
    [item],
  );
  const save = () => onChange(v);
  return (
    <InspectorPanel
      className="task-inspector usecase-package-inspector"
      aria-label={`${componentMode ? "Component container" : "Class package"} inspector`}
    >
      <header>
        <div>
          <strong>{componentMode ? "Container" : "Package"} inspector</strong>
          <small>Container identity and appearance</small>
        </div>
        <button
          onClick={onClose}
          aria-label={`Close ${componentMode ? "Component container" : "Class package"} inspector`}
        >
          ×
        </button>
      </header>
      <form onSubmit={(e) => e.preventDefault()}>
        <fieldset>
          <legend>Identity</legend>
          <label>
            Type
            <select
              value={v.kind}
              onChange={(e) => {
                const n = { ...v, kind: e.target.value as ClassPackage["kind"] };
                setV(n);
                onChange(n);
              }}
            >
              {["package", "namespace", "folder", "frame", "node"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Name
            <input
              aria-label="Package name"
              value={v.label}
              onChange={(e) => setV({ ...v, label: e.target.value })}
              onBlur={save}
            />
          </label>
          <label>
            Alias
            <input value={v.alias ?? ""} onChange={(e) => setV({ ...v, alias: e.target.value })} onBlur={save} />
          </label>
        </fieldset>
        <fieldset>
          <legend>Appearance</legend>
          <ColorField value={v.color ?? ""} onChange={(color) => setV({ ...v, color })} onBlur={save} />
        </fieldset>
        <fieldset>
          <legend>Placement</legend>
          <label>
            Parent container
            <select value={item.parentId ?? ""} onChange={(event) => onParentChange(event.target.value || undefined)}>
              <option value="">Top level</option>
              {packages
                .filter((candidate) => candidate.id !== item.id && !isPackageDescendant(packages, candidate, item.id))
                .map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.label}
                  </option>
                ))}
            </select>
          </label>
        </fieldset>
        <div className="inspector-actions">
          {!componentMode && (
            <button type="button" onClick={() => requestAiEditDialog(item.sourceRange)}>
              Ask AI to change this…
            </button>
          )}
          <button type="button" className="danger" onClick={onDelete}>
            Remove {componentMode ? "container" : "package"}
          </button>
        </div>
      </form>
    </InspectorPanel>
  );
}
const isPackageDescendant = (packages: ClassPackage[], candidate: ClassPackage, ancestorId: string) => {
  let current: ClassPackage | undefined = candidate;
  while (current?.parentId) {
    if (current.parentId === ancestorId) return true;
    current = packages.find((item) => item.id === current!.parentId);
  }
  return false;
};
export function AddClassNoteDialog({
  componentMode = false,
  document,
  onAdd,
  onClose,
}: {
  componentMode?: boolean;
  document: ClassDocument;
  onAdd(v: ClassNoteInput): void;
  onClose(): void;
}) {
  const [targetId, setTarget] = useState(document.entities[0]?.id ?? ""),
    [placement, setPlacement] = useState<ClassNoteInput["placement"]>("right"),
    [text, setText] = useState(""),
    [color, setColor] = useState("");
  const dialogRef = useRef<HTMLFormElement>(null);
  useDialogFocus(dialogRef, onClose);
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <form
        ref={dialogRef}
        aria-modal="true"
        className="task-dialog"
        role="dialog"
        aria-label={`Add ${componentMode ? "Component" : "Class"} note`}
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          onAdd({ targetId, placement, text, ...(color ? { color } : {}) });
        }}
      >
        <h2>Add note</h2>
        <label>
          Attached to
          <select value={targetId} onChange={(e) => setTarget(e.target.value)}>
            {document.entities.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
            {document.relationships.map((relationship) => (
              <option key={relationship.id} value={relationship.id}>
                Relationship: {entityLabel(document, relationship.from)} → {entityLabel(document, relationship.to)}
              </option>
            ))}
          </select>
        </label>
        {!document.relationships.some((relationship) => relationship.id === targetId) && (
          <label>
            Position
            <select value={placement} onChange={(e) => setPlacement(e.target.value as ClassNoteInput["placement"])}>
              {["left", "right", "top", "bottom"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
        )}
        <label>
          Text
          <textarea required rows={6} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <ColorField value={color} onChange={setColor} />
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary">Add note</button>
        </div>
      </form>
    </div>
  );
}
export function ClassNoteInspector({
  componentMode = false,
  item,
  document,
  onChange,
  onDelete,
  onClose,
}: {
  componentMode?: boolean;
  item: ClassNote;
  document: ClassDocument;
  onChange(v: ClassNoteInput): void;
  onDelete(): void;
  onClose(): void;
}) {
  const [v, setV] = useState<ClassNoteInput>({
    text: item.text,
    placement: item.placement ?? "right",
    targetId: item.targetId ?? document.entities[0]?.id ?? "",
    ...(item.color ? { color: item.color } : {}),
  });
  useEffect(
    () =>
      setV({
        text: item.text,
        placement: item.placement ?? "right",
        targetId: item.targetId ?? document.entities[0]?.id ?? "",
        ...(item.color ? { color: item.color } : {}),
      }),
    [item, document.entities, document.relationships],
  );
  const change = (n: ClassNoteInput) => {
    setV(n);
    onChange(n);
  };
  return (
    <InspectorPanel
      className="task-inspector usecase-note-inspector"
      aria-label={`${componentMode ? "Component" : "Class"} note inspector`}
    >
      <header>
        <div>
          <strong>Note inspector</strong>
          <small>Attachment, content, and appearance</small>
        </div>
        <button onClick={onClose} aria-label={`Close ${componentMode ? "Component" : "Class"} note inspector`}>
          ×
        </button>
      </header>
      <form onSubmit={(e) => e.preventDefault()}>
        <fieldset>
          <legend>Attachment</legend>
          <label>
            Attached to
            <select value={v.targetId} onChange={(e) => change({ ...v, targetId: e.target.value })}>
              {document.entities.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label}
                </option>
              ))}
              {document.relationships.map((relationship) => (
                <option key={relationship.id} value={relationship.id}>
                  Relationship: {entityLabel(document, relationship.from)} → {entityLabel(document, relationship.to)}
                </option>
              ))}
            </select>
          </label>
          {!document.relationships.some((relationship) => relationship.id === v.targetId) && (
            <label>
              Position
              <select
                value={v.placement}
                onChange={(e) => change({ ...v, placement: e.target.value as ClassNoteInput["placement"] })}
              >
                {["left", "right", "top", "bottom"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
          )}
        </fieldset>
        <fieldset>
          <legend>Content</legend>
          <label>
            Text
            <textarea
              rows={7}
              value={v.text}
              onChange={(e) => setV({ ...v, text: e.target.value })}
              onBlur={() => onChange(v)}
            />
          </label>
        </fieldset>
        <fieldset>
          <legend>Appearance</legend>
          <ColorField value={v.color ?? ""} onChange={(color) => setV({ ...v, color })} onBlur={() => onChange(v)} />
        </fieldset>
        <div className="inspector-actions">
          {!componentMode && (
            <button type="button" onClick={() => requestAiEditDialog(item.sourceRange)}>
              Ask AI to change this…
            </button>
          )}
          <button type="button" className="danger" onClick={onDelete}>
            Delete note
          </button>
        </div>
      </form>
    </InspectorPanel>
  );
}
const entityLabel = (document: ClassDocument, id: string) =>
  document.entities.find((item) => item.id === id)?.label ?? id;
