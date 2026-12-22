// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import userEvent from "@testing-library/user-event";
import type {
  ClassDocument,
  ClassEntity,
  ClassMember,
  ClassMemberInput,
  ClassNote,
  ClassPackage,
  ClassRelationship,
} from "@plantuml-studio/diagram-class";
import { CLASS_KINDS, parseClassDiagram } from "@plantuml-studio/diagram-class";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { onAiEditDialogRequest } from "./features/ai-edits/ai-edit-bridge";
import {
  AddClassEntityDialog,
  AddClassNoteDialog,
  AddClassPackageDialog,
  AddClassRelationshipDialog,
  ClassEntityInspector,
  ClassNoteInspector,
  ClassPackageInspector,
  ClassRelationshipInspector,
} from "./ClassEditors";

afterEach(cleanup);

const methodMember = (parameters: string): ClassMember => ({
  id: "User:member-0",
  text: `save(${parameters})`,
  kind: "method",
  name: "save",
  parameters,
  isStatic: false,
  isAbstract: false,
  sourceRange: { from: 0, to: 10 },
});

function Harness({ onMemberChange }: { onMemberChange(value: ClassMemberInput): void }) {
  const [parameters, setParameters] = useState("a: A, b: B, c: C");
  const entity: ClassEntity = {
    id: "User",
    kind: "class",
    label: "User",
    members: [methodMember(parameters)],
    sourceRange: { from: 0, to: 20 },
    openRange: { from: 0, to: 5 },
  };
  return (
    <ClassEntityInspector
      entity={entity}
      entities={[entity]}
      packages={[]}
      onChange={vi.fn()}
      onPackageChange={vi.fn()}
      onDelete={vi.fn()}
      onMemberAdd={vi.fn()}
      onMemberChange={(_member, value) => {
        onMemberChange(value);
        // Mimic the source round-trip: the member text changes, which remounts the member row.
        setParameters(value.parameters ?? "");
      }}
      onMemberDelete={vi.fn()}
      onMemberMove={vi.fn()}
      onMemberReveal={vi.fn()}
      onClose={vi.fn()}
    />
  );
}

const parameterNames = () =>
  [...document.querySelectorAll<HTMLInputElement>(".class-parameter-row input[aria-label$='name']")].map(
    (input) => input.value,
  );

describe("ClassMemberRow parameter reordering", () => {
  it("keeps focus on the moved parameter so repeated Enter keeps moving it", async () => {
    const user = userEvent.setup();
    const onMemberChange = vi.fn();
    render(<Harness onMemberChange={onMemberChange} />);
    screen.getByRole("button", { name: "Move parameter 3 up" }).focus();

    await user.keyboard("{Enter}");
    expect(parameterNames()).toEqual(["a", "c", "b"]);
    expect(onMemberChange).toHaveBeenLastCalledWith(expect.objectContaining({ parameters: "a: A, c: C, b: B" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Move parameter 2 up" }));

    await user.keyboard("{Enter}");
    expect(parameterNames()).toEqual(["c", "a", "b"]);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Move parameter 1 down" }));
  });
});

describe("ClassEntityInspector Ask AI", () => {
  const entity: ClassEntity = {
    id: "user",
    kind: "class",
    label: "User",
    members: [],
    sourceRange: { from: 11, to: 31 },
    openRange: { from: 11, to: 20 },
  };
  const renderInspector = (componentMode: boolean) =>
    render(
      <ClassEntityInspector
        componentMode={componentMode}
        entity={entity}
        entities={[entity]}
        packages={[]}
        onChange={vi.fn()}
        onPackageChange={vi.fn()}
        onDelete={vi.fn()}
        onMemberAdd={vi.fn()}
        onMemberChange={vi.fn()}
        onMemberDelete={vi.fn()}
        onMemberMove={vi.fn()}
        onMemberReveal={vi.fn()}
        onClose={vi.fn()}
      />,
    );

  it("asks AI about the class with its source range", async () => {
    const listener = vi.fn();
    const stop = onAiEditDialogRequest(listener);
    renderInspector(false);
    await userEvent.click(screen.getByRole("button", { name: "Ask AI to change this…" }));
    stop();
    expect(listener).toHaveBeenCalledWith(entity.sourceRange);
  });

  it("asks AI about the component with its source range in a Component diagram too", async () => {
    const listener = vi.fn();
    const stop = onAiEditDialogRequest(listener);
    renderInspector(true);
    await userEvent.click(screen.getByRole("button", { name: "Ask AI to change this…" }));
    stop();
    expect(listener).toHaveBeenCalledWith(entity.sourceRange);
  });
});

const rg = { from: 3, to: 9 };
const ent = (id: string, label: string, extra: Partial<ClassEntity> = {}): ClassEntity => ({
  id,
  kind: "class",
  label,
  members: [],
  sourceRange: rg,
  openRange: rg,
  ...extra,
});
const rel = (extra: Partial<ClassRelationship> = {}): ClassRelationship => ({
  id: "r1",
  from: "a",
  to: "b",
  kind: "association",
  arrow: "-->",
  sourceRange: rg,
  ...extra,
});
const pkg = (id: string, label: string, extra: Partial<ClassPackage> = {}): ClassPackage => ({
  id,
  kind: "package",
  label,
  sourceRange: rg,
  openRange: rg,
  closeRange: rg,
  ...extra,
});
const classDoc = {
  entities: [ent("a", "Alpha"), ent("b", "Beta")],
  relationships: [rel()],
  packages: [pkg("p1", "Core"), pkg("p2", "Inner", { parentId: "p1" }), pkg("p3", "Other")],
  notes: [],
} as unknown as ClassDocument;
const pick = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const aiRequests = () => {
  const listener = vi.fn();
  return { listener, stop: onAiEditDialogRequest(listener) };
};

describe("AddClassEntityDialog", () => {
  it("offers class kinds and submits only the filled fields, with members one per line", () => {
    const onAdd = vi.fn();
    render(<AddClassEntityDialog onAdd={onAdd} onClose={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Add Class object" })).toHaveAttribute("aria-modal", "true");
    const kinds = [...(screen.getByLabelText("Class object type") as HTMLSelectElement).options].map((o) => o.value);
    expect(kinds).toEqual(CLASS_KINDS);
    pick("Name", "User");
    fireEvent.click(screen.getByRole("button", { name: "Add object" }));
    expect(onAdd).toHaveBeenLastCalledWith({ kind: "class", label: "User", members: [] });
    pick("Class object type", "interface");
    pick("Alias", "u");
    pick("Generic type", "T");
    pick("Stereotype", "entity");
    pick("Color", "#Red");
    pick("Members", "-id: UUID\n\n+save(): void");
    fireEvent.click(screen.getByRole("button", { name: "Add object" }));
    expect(onAdd).toHaveBeenLastCalledWith({
      kind: "interface",
      label: "User",
      alias: "u",
      generic: "T",
      stereotype: "entity",
      color: "#Red",
      members: ["-id: UUID", "+save(): void"],
    });
  });

  it("offers component kinds in component mode and cancels", () => {
    const onClose = vi.fn();
    render(<AddClassEntityDialog componentMode onAdd={vi.fn()} onClose={onClose} />);
    expect(screen.getByRole("dialog", { name: "Add Component object" })).toBeInTheDocument();
    expect(screen.getByLabelText("Component object type")).toHaveValue("component");
    expect(screen.getByRole("option", { name: "queue" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("ClassEntityInspector", () => {
  const member = (extra: Partial<ClassMember> = {}): ClassMember => ({
    id: "A:member-0",
    text: "+name: String",
    kind: "field",
    name: "name",
    type: "String",
    visibility: "+",
    isStatic: false,
    isAbstract: false,
    sourceRange: rg,
    ...extra,
  });
  const mount = (entity: ClassEntity, props: Partial<Parameters<typeof ClassEntityInspector>[0]> = {}) => {
    const handlers = {
      onChange: vi.fn(),
      onPackageChange: vi.fn(),
      onDelete: vi.fn(),
      onMemberAdd: vi.fn(),
      onMemberChange: vi.fn(),
      onMemberDelete: vi.fn(),
      onMemberMove: vi.fn(),
      onMemberReveal: vi.fn(),
      onClose: vi.fn(),
    };
    const view = render(
      <ClassEntityInspector
        entity={entity}
        entities={[entity, ent("b", "Order Item", { alias: "oi" })]}
        packages={classDoc.packages}
        {...handlers}
        {...props}
      />,
    );
    return { ...handlers, view };
  };

  it("applies a kind change at once and name, alias, generic, stereotype and colour on blur", () => {
    const { onChange } = mount(ent("a", "Alpha"));
    expect(screen.getByRole("complementary", { name: "Class object inspector" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Class inspector" })).toBeInTheDocument();
    pick("Type", "enum");
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "enum" }));
    const fields: Array<[string, string, Record<string, string>]> = [
      ["Name", "Omega", { label: "Omega" }],
      ["Alias", "om", { alias: "om" }],
      ["Generic type", "T", { generic: "T" }],
      ["Stereotype", "svc", { stereotype: "svc" }],
      ["Color", "#Blue", { color: "#Blue" }],
    ];
    for (const [label, value, expected] of fields) {
      pick(label, value);
      fireEvent.blur(screen.getByLabelText(label));
      expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining(expected));
    }
  });

  it("refuses to save an empty name and says so", () => {
    const { onChange } = mount(ent("a", "Alpha"));
    const name = screen.getByLabelText("Name");
    fireEvent.change(name, { target: { value: " " } });
    expect(screen.getByRole("alert")).toHaveTextContent("Enter an object name.");
    expect(name).toHaveAttribute("aria-invalid", "true");
    fireEvent.blur(name);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("moves the object between packages", () => {
    const { onPackageChange } = mount(ent("a", "Alpha", { packageId: "p1" }));
    expect(screen.getByLabelText("Move to package")).toHaveValue("p1");
    pick("Move to package", "p3");
    expect(onPackageChange).toHaveBeenLastCalledWith("p3");
    pick("Move to package", "");
    expect(onPackageChange).toHaveBeenLastCalledWith(undefined);
  });

  it("hides members and generics in component mode and words placement for containers", () => {
    mount(ent("a", "Alpha", { kind: "component" }), { componentMode: true });
    expect(screen.getByRole("complementary", { name: "Component object inspector" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Add class member" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Generic type")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Move to container")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Outside containers" })).toBeInTheDocument();
  });

  it("adds fields, methods and raw declarations, clearing the form after each", () => {
    const { onMemberAdd } = mount(ent("a", "Alpha"));
    const add = screen.getByRole("button", { name: "Add member" });
    expect(add).toBeDisabled();
    pick("New member name", "id");
    pick("New member type", "UUID");
    fireEvent.click(add);
    expect(onMemberAdd).toHaveBeenLastCalledWith({ kind: "field", name: "id", type: "UUID" });
    expect(screen.getByLabelText("New member name")).toHaveValue("");
    pick("New member kind", "method");
    pick("New member name", "save");
    fireEvent.click(add);
    expect(onMemberAdd).toHaveBeenLastCalledWith({ kind: "method", name: "save", type: "" });
    pick("New member kind", "raw");
    expect(screen.queryByLabelText("New member type")).not.toBeInTheDocument();
    pick("New raw declaration", "{static} +x: Int");
    fireEvent.click(add);
    expect(onMemberAdd).toHaveBeenLastCalledWith({ kind: "raw", text: "{static} +x: Int" });
  });

  it("suggests the other objects as types, by alias when they have one", () => {
    const { view } = mount(ent("a", "Alpha"));
    const options = [...view.container.querySelectorAll("datalist option")].map((o) => o.getAttribute("value"));
    expect(options).toContain("oi");
    expect(options).toContain("Alpha");
    expect(options).toContain("orderItem: oi");
  });

  it("edits a field member and reports reveal, move and delete with that member", () => {
    const first = member();
    const second = member({ id: "A:member-1", text: "-age: Int", name: "age", type: "Int", visibility: "-" });
    const { onMemberChange, onMemberReveal, onMemberMove, onMemberDelete } = mount(
      ent("a", "Alpha", { members: [first, second] }),
    );
    expect(screen.getByRole("button", { name: "Move +name: String up" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move -age: Int down" })).toBeDisabled();
    const row = within(screen.getAllByRole("listitem")[0]!);
    fireEvent.click(row.getByRole("button", { name: "Reveal" }));
    expect(onMemberReveal).toHaveBeenCalledWith(first);
    fireEvent.click(screen.getByRole("button", { name: "Move +name: String down" }));
    expect(onMemberMove).toHaveBeenCalledWith(first, 1);
    fireEvent.click(screen.getByRole("button", { name: "Move -age: Int up" }));
    expect(onMemberMove).toHaveBeenCalledWith(second, -1);
    fireEvent.click(screen.getByRole("button", { name: "Delete +name: String" }));
    expect(onMemberDelete).toHaveBeenCalledWith(first);
    fireEvent.change(row.getByLabelText("Visibility"), { target: { value: "#" } });
    expect(onMemberChange).toHaveBeenLastCalledWith(first, expect.objectContaining({ visibility: "#" }));
    fireEvent.change(row.getByLabelText("Visibility"), { target: { value: "" } });
    expect(onMemberChange.mock.calls.at(-1)![1]).not.toHaveProperty("visibility");
    fireEvent.change(row.getByLabelText("Member name"), { target: { value: "title" } });
    fireEvent.blur(row.getByLabelText("Member name"));
    expect(onMemberChange).toHaveBeenLastCalledWith(first, expect.objectContaining({ name: "title" }));
    fireEvent.change(row.getByLabelText("Member type"), { target: { value: "Text" } });
    fireEvent.blur(row.getByLabelText("Member type"));
    expect(onMemberChange).toHaveBeenLastCalledWith(first, expect.objectContaining({ type: "Text" }));
    fireEvent.click(row.getByLabelText("Static"));
    expect(onMemberChange).toHaveBeenLastCalledWith(first, expect.objectContaining({ isStatic: true }));
    fireEvent.click(row.getByLabelText("Abstract"));
    expect(onMemberChange).toHaveBeenLastCalledWith(first, expect.objectContaining({ isAbstract: true }));
  });

  it("edits a raw member's text", () => {
    const raw = member({ id: "A:member-0", kind: "raw", text: "{static} x" });
    const { onMemberChange } = mount(ent("a", "Alpha", { members: [raw] }));
    expect(screen.getByText("Raw member")).toBeInTheDocument();
    const input = screen.getByLabelText("Raw member declaration");
    fireEvent.change(input, { target: { value: "{static} y" } });
    fireEvent.blur(input);
    expect(onMemberChange).toHaveBeenCalledWith(raw, { kind: "raw", text: "{static} y" });
  });

  it("edits method parameters as structured rows", () => {
    const method = member({ kind: "method", text: "save(a: A)", name: "save", parameters: "a: A", type: "" });
    const { onMemberChange } = mount(ent("a", "Alpha", { members: [method] }));
    const editor = within(screen.getByRole("group", { name: "Method parameters" }));
    fireEvent.change(editor.getByLabelText("Parameter 1 name"), { target: { value: "x" } });
    fireEvent.blur(editor.getByLabelText("Parameter 1 name"));
    expect(onMemberChange).toHaveBeenLastCalledWith(method, expect.objectContaining({ parameters: "x: A" }));
    fireEvent.change(editor.getByLabelText("Parameter 1 type"), { target: { value: "B" } });
    fireEvent.blur(editor.getByLabelText("Parameter 1 type"));
    expect(onMemberChange).toHaveBeenLastCalledWith(method, expect.objectContaining({ parameters: "x: B" }));
    fireEvent.click(editor.getByRole("button", { name: "+ Add parameter" }));
    expect(editor.getByLabelText("Parameter 2 name")).toHaveValue("parameter");
    fireEvent.click(editor.getByRole("button", { name: "Remove parameter 2" }));
    expect(onMemberChange).toHaveBeenLastCalledWith(method, expect.objectContaining({ parameters: "x: B" }));
    fireEvent.click(editor.getByRole("button", { name: "Remove parameter 1" }));
    expect(onMemberChange).toHaveBeenLastCalledWith(method, expect.objectContaining({ parameters: "" }));
  });

  it("falls back to raw parameters for syntax it cannot structure and can return to structured fields", () => {
    const method = member({ kind: "method", text: "f(...)", name: "f", parameters: "weird stuff", type: "" });
    const { onMemberChange } = mount(ent("a", "Alpha", { members: [method] }));
    const raw = screen.getByLabelText("Raw parameters");
    expect(raw).toHaveValue("weird stuff");
    const toggle = screen.getByRole("button", { name: "Use structured fields" });
    expect(toggle).toBeDisabled();
    fireEvent.change(raw, { target: { value: "a: A" } });
    fireEvent.blur(raw);
    expect(onMemberChange).toHaveBeenLastCalledWith(method, expect.objectContaining({ parameters: "a: A" }));
    expect(toggle).toBeEnabled();
    fireEvent.click(toggle);
    expect(screen.getByLabelText("Parameter 1 name")).toHaveValue("a");
    fireEvent.click(screen.getByRole("button", { name: "Edit as raw text" }));
    expect(screen.getByLabelText("Raw parameters")).toHaveValue("a: A");
  });

  it("asks AI, deletes and closes", () => {
    const { onDelete, onClose } = mount(ent("a", "Alpha"));
    const { listener, stop } = aiRequests();
    fireEvent.click(screen.getByRole("button", { name: "Ask AI to change this…" }));
    stop();
    expect(listener).toHaveBeenCalledWith(rg);
    fireEvent.click(screen.getByRole("button", { name: "Delete object" }));
    fireEvent.click(screen.getByRole("button", { name: "Close Class object inspector" }));
    expect(onDelete).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("resets the form when another entity is selected", () => {
    const { view, ...handlers } = mount(ent("a", "Alpha"));
    view.rerender(
      <ClassEntityInspector entity={ent("b", "Beta")} entities={classDoc.entities} packages={[]} {...handlers} />,
    );
    expect(screen.getByLabelText("Name")).toHaveValue("Beta");
  });
});

describe("AddClassRelationshipDialog", () => {
  it("defaults to the first two entities and submits an association", () => {
    const onAdd = vi.fn();
    render(<AddClassRelationshipDialog document={classDoc} onAdd={onAdd} onClose={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Add Class relationship" })).toBeInTheDocument();
    expect(screen.getByLabelText("From")).toHaveValue("a");
    expect(screen.getByLabelText("To")).toHaveValue("b");
    fireEvent.click(screen.getByRole("button", { name: "Add relationship" }));
    expect(onAdd).toHaveBeenLastCalledWith({ from: "a", to: "b", kind: "association", lineStyle: "solid" });
    pick("Relationship", "composition");
    pick("Label", "owns");
    pick("From multiplicity", "1");
    pick("To multiplicity", "*");
    pick("Line style", "dashed");
    pick("Color", "#Red");
    fireEvent.click(screen.getByRole("button", { name: "Add relationship" }));
    expect(onAdd).toHaveBeenLastCalledWith({
      from: "a",
      to: "b",
      kind: "composition",
      label: "owns",
      fromMultiplicity: "1",
      toMultiplicity: "*",
      color: "#Red",
      lineStyle: "dashed",
    });
  });

  it("builds a component connection arrow from its type, style and colour", () => {
    const onAdd = vi.fn();
    const onClose = vi.fn();
    render(<AddClassRelationshipDialog componentMode document={classDoc} onAdd={onAdd} onClose={onClose} />);
    expect(screen.getByRole("dialog", { name: "Add Component connection" })).toBeInTheDocument();
    expect(screen.queryByLabelText("From multiplicity")).not.toBeInTheDocument();
    const submit = () => fireEvent.click(screen.getByRole("button", { name: "Add relationship" }));
    submit();
    expect(onAdd.mock.calls.at(-1)![0]).toMatchObject({ kind: "association", arrow: "-->" });
    pick("Connection type", "dependency");
    pick("Line style", "dashed");
    pick("Color", "Red");
    submit();
    expect(onAdd.mock.calls.at(-1)![0]).toMatchObject({ kind: "dependency", arrow: ".[#Red,dashed].>" });
    pick("Connection type", "bidirectional");
    submit();
    expect(onAdd.mock.calls.at(-1)![0]).toMatchObject({ arrow: "<-[#Red,dashed]->" });
    pick("Connection type", "plain");
    submit();
    expect(onAdd.mock.calls.at(-1)![0]).toMatchObject({ arrow: "-[#Red,dashed]-" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("ClassRelationshipInspector", () => {
  const mount = (item = rel(), componentMode = false) => {
    const onChange = vi.fn();
    const onDelete = vi.fn();
    const onClose = vi.fn();
    render(
      <ClassRelationshipInspector
        componentMode={componentMode}
        item={item}
        document={classDoc}
        onChange={onChange}
        onDelete={onDelete}
        onClose={onClose}
      />,
    );
    return { onChange, onDelete, onClose };
  };

  it("changes endpoints and kind immediately, and the kind regenerates the arrow", () => {
    const { onChange } = mount(rel({ label: "uses", arrow: "-->" }));
    expect(screen.getByRole("complementary", { name: "Class relationship inspector" })).toBeInTheDocument();
    pick("from", "b");
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ from: "b" }));
    pick("to", "a");
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ to: "a" }));
    pick("Relationship", "inheritance");
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "inheritance", arrow: undefined }));
    pick("Line style", "bold");
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ lineStyle: "bold", arrow: undefined }));
  });

  it("commits label, multiplicity and colour on blur", () => {
    const { onChange } = mount();
    pick("Label", "has");
    fireEvent.blur(screen.getByLabelText("Label"));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ label: "has" }));
    const multiplicities = screen.getByRole("group", { name: "Multiplicity" });
    const [from, to] = within(multiplicities).getAllByRole("textbox");
    fireEvent.change(from!, { target: { value: "1" } });
    fireEvent.blur(from!);
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ fromMultiplicity: "1" }));
    fireEvent.change(to!, { target: { value: "0..*" } });
    fireEvent.blur(to!);
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ toMultiplicity: "0..*" }));
    pick("Color", "#Gold");
    fireEvent.blur(screen.getByLabelText("Color"));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ color: "#Gold" }));
  });

  it("describes and edits a component connection, including reversing it", () => {
    const { onChange } = mount(rel({ arrow: "..>", kind: "dependency", label: "calls" }), true);
    expect(screen.getByRole("complementary", { name: "Component connection inspector" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Multiplicity" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Connection type")).toHaveValue("dependency");
    pick("Connection type", "bidirectional");
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "association", arrow: "<-->" }));
    fireEvent.click(screen.getByRole("button", { name: "Reverse direction" }));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ from: "b", to: "a", label: "calls", arrow: "<-->" }),
    );
    pick("Line style", "dotted");
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ lineStyle: "dotted", arrow: "<-[dotted]->" }));
    pick("Color", "Red");
    fireEvent.blur(screen.getByLabelText("Color"));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ arrow: "<-[#Red,dotted]->" }));
  });

  it("recognises plain and directed component arrows", () => {
    mount(rel({ arrow: "--", kind: "association" }), true);
    expect(screen.getByLabelText("Connection type")).toHaveValue("plain");
    cleanup();
    mount(rel({ arrow: "-->", kind: "association" }), true);
    expect(screen.getByLabelText("Connection type")).toHaveValue("directed");
  });

  it("asks AI, deletes and closes", () => {
    const { onDelete, onClose } = mount();
    const { listener, stop } = aiRequests();
    fireEvent.click(screen.getByRole("button", { name: "Ask AI to change this…" }));
    stop();
    expect(listener).toHaveBeenCalledWith(rg);
    fireEvent.click(screen.getByRole("button", { name: "Delete relationship" }));
    fireEvent.click(screen.getByRole("button", { name: "Close Class relationship inspector" }));
    expect(onDelete).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("AddClassPackageDialog", () => {
  it("submits a package with optional alias, colour and parent", () => {
    const onAdd = vi.fn();
    const onClose = vi.fn();
    render(<AddClassPackageDialog document={classDoc} onAdd={onAdd} onClose={onClose} />);
    expect(screen.getByRole("dialog", { name: "Add Class package" })).toBeInTheDocument();
    pick("Package name", "Domain");
    fireEvent.click(screen.getByRole("button", { name: "Add package" }));
    expect(onAdd).toHaveBeenLastCalledWith({ kind: "package", label: "Domain" });
    pick("Container type", "namespace");
    pick("Package alias", "dom");
    pick("Color", "#Blue");
    pick("Parent container", "p1");
    fireEvent.click(screen.getByRole("button", { name: "Add package" }));
    expect(onAdd).toHaveBeenLastCalledWith({
      kind: "namespace",
      label: "Domain",
      alias: "dom",
      color: "#Blue",
      parentId: "p1",
    });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("uses container wording in component mode", () => {
    render(<AddClassPackageDialog componentMode document={classDoc} onAdd={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Add Component container" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Add container" })).toBeInTheDocument();
  });
});

describe("ClassPackageInspector", () => {
  const mount = (item: ClassPackage, componentMode = false) => {
    const handlers = { onChange: vi.fn(), onParentChange: vi.fn(), onDelete: vi.fn(), onClose: vi.fn() };
    const view = render(
      <ClassPackageInspector componentMode={componentMode} item={item} packages={classDoc.packages} {...handlers} />,
    );
    return { ...handlers, view };
  };

  it("applies a type change at once and name, alias and colour on blur", () => {
    const { onChange } = mount(pkg("p1", "Core"));
    expect(screen.getByRole("complementary", { name: "Class package inspector" })).toBeInTheDocument();
    pick("Type", "frame");
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "frame" }));
    pick("Package name", "Kernel");
    fireEvent.blur(screen.getByLabelText("Package name"));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ label: "Kernel" }));
    pick("Alias", "k");
    fireEvent.blur(screen.getByLabelText("Alias"));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ alias: "k" }));
    pick("Color", "#Red");
    fireEvent.blur(screen.getByLabelText("Color"));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ color: "#Red" }));
  });

  it("never offers itself or its descendants as a parent", () => {
    const { onParentChange } = mount(pkg("p1", "Core"));
    const options = [...(screen.getByLabelText("Parent container") as HTMLSelectElement).options].map((o) => o.text);
    expect(options).toEqual(["Top level", "Other"]);
    pick("Parent container", "p3");
    expect(onParentChange).toHaveBeenLastCalledWith("p3");
    pick("Parent container", "");
    expect(onParentChange).toHaveBeenLastCalledWith(undefined);
  });

  it("asks AI, removes and closes, with container wording in component mode", () => {
    const { onDelete, onClose } = mount(pkg("p3", "Other", { alias: "o", color: "#Blue" }), true);
    expect(screen.getByRole("complementary", { name: "Component container inspector" })).toBeInTheDocument();
    const { listener, stop } = aiRequests();
    fireEvent.click(screen.getByRole("button", { name: "Ask AI to change this…" }));
    stop();
    expect(listener).toHaveBeenCalledWith(rg);
    fireEvent.click(screen.getByRole("button", { name: "Remove container" }));
    fireEvent.click(screen.getByRole("button", { name: "Close Component container inspector" }));
    expect(onDelete).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("AddClassNoteDialog", () => {
  it("attaches a note to an entity with a position", () => {
    const onAdd = vi.fn();
    render(<AddClassNoteDialog document={classDoc} onAdd={onAdd} onClose={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Add Class note" })).toBeInTheDocument();
    pick("Text", "remember");
    pick("Position", "top");
    pick("Color", "#Yellow");
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    expect(onAdd).toHaveBeenCalledWith({ targetId: "a", placement: "top", text: "remember", color: "#Yellow" });
  });

  it("hides the position for a relationship target and labels it by its ends", () => {
    const onAdd = vi.fn();
    const onClose = vi.fn();
    render(<AddClassNoteDialog componentMode document={classDoc} onAdd={onAdd} onClose={onClose} />);
    expect(screen.getByRole("dialog", { name: "Add Component note" })).toBeInTheDocument();
    pick("Attached to", "r1");
    expect(screen.getByRole("option", { name: "Relationship: Alpha → Beta" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Position")).not.toBeInTheDocument();
    pick("Text", "n");
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    expect(onAdd).toHaveBeenCalledWith({ targetId: "r1", placement: "right", text: "n" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("ClassNoteInspector", () => {
  const note = (extra: Partial<ClassNote> = {}): ClassNote =>
    ({ id: "n1", text: "hello", placement: "left", targetId: "b", sourceRange: rg, ...extra }) as ClassNote;
  const mount = (item = note(), componentMode = false) => {
    const handlers = { onChange: vi.fn(), onDelete: vi.fn(), onClose: vi.fn() };
    render(<ClassNoteInspector componentMode={componentMode} item={item} document={classDoc} {...handlers} />);
    return handlers;
  };

  it("applies target and position changes at once and text and colour on blur", () => {
    const { onChange } = mount();
    expect(screen.getByRole("complementary", { name: "Class note inspector" })).toBeInTheDocument();
    expect(screen.getByLabelText("Attached to")).toHaveValue("b");
    expect(screen.getByLabelText("Position")).toHaveValue("left");
    pick("Position", "bottom");
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ placement: "bottom", targetId: "b" }));
    pick("Attached to", "a");
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ targetId: "a" }));
    pick("Text", "bye");
    fireEvent.blur(screen.getByLabelText("Text"));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ text: "bye" }));
    pick("Color", "#Pink");
    fireEvent.blur(screen.getByLabelText("Color"));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ color: "#Pink" }));
  });

  it("hides the position once attached to a relationship", () => {
    mount();
    pick("Attached to", "r1");
    expect(screen.queryByLabelText("Position")).not.toBeInTheDocument();
  });

  it("falls back to the first entity and right placement", () => {
    mount(note({ targetId: undefined as never, placement: undefined as never }), true);
    expect(screen.getByRole("complementary", { name: "Component note inspector" })).toBeInTheDocument();
    expect(screen.getByLabelText("Attached to")).toHaveValue("a");
    expect(screen.getByLabelText("Position")).toHaveValue("right");
  });

  it("asks AI, deletes and closes", () => {
    const { onDelete, onClose } = mount();
    const { listener, stop } = aiRequests();
    fireEvent.click(screen.getByRole("button", { name: "Ask AI to change this…" }));
    stop();
    expect(listener).toHaveBeenCalledWith(rg);
    fireEvent.click(screen.getByRole("button", { name: "Delete note" }));
    fireEvent.click(screen.getByRole("button", { name: "Close Class note inspector" }));
    expect(onDelete).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("ClassEntityInspector for entity-relationship bodies", () => {
  it("shows the kind and lets a mandatory attribute be unmarked", async () => {
    const [entity] = parseClassDiagram("@startuml\nentity a {\n  * id : int\n}\n@enduml").entities;
    const onMemberChange = vi.fn();
    render(
      <ClassEntityInspector
        entity={entity!}
        entities={[entity!]}
        packages={[]}
        onChange={vi.fn()}
        onPackageChange={vi.fn()}
        onDelete={vi.fn()}
        onMemberAdd={vi.fn()}
        onMemberChange={onMemberChange}
        onMemberDelete={vi.fn()}
        onMemberMove={vi.fn()}
        onMemberReveal={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByRole("heading", { name: "Entity inspector" })).toBeInTheDocument();
    expect(screen.getByLabelText("Member name")).toHaveValue("id");
    await userEvent.click(screen.getByLabelText("Mandatory (*)"));
    expect(onMemberChange).toHaveBeenCalledWith(entity!.members[0], expect.objectContaining({ required: false }));
  });
});
