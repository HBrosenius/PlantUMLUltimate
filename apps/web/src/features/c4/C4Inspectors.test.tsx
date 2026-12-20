// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";

const requestAiEditDialog = vi.hoisted(() => vi.fn());
vi.mock("../ai-edits/ai-edit-bridge", () => ({ requestAiEditDialog }));

import { parseC4 } from "../../c4-source";
import { C4ElementInspector, C4RelationshipInspector, C4SettingsInspector, C4UnmanagedInspector } from "./C4Inspectors";

afterEach(() => {
  cleanup();
  requestAiEditDialog.mockClear();
});

const SOURCE = `@startuml
!include <C4/C4_Container>
LAYOUT_LEFT_RIGHT()
SHOW_LEGEND()
Person(user, "User")
System_Boundary(shop, "Shop") {
  Container(web, "Web", "React", "The site")
  Container(api, "API", "Java")
}
Rel_R(user, web, "Uses", "HTTPS")
@enduml`;
const doc = parseC4(SOURCE);
const element = (id: string) => doc.elements.find((item) => item.id === id)!;

describe("C4ElementInspector", () => {
  const setup = (id: string, overrides: Partial<Parameters<typeof C4ElementInspector>[0]> = {}) => {
    const props = {
      element: element(id),
      document: doc,
      onUpdate: vi.fn(() => undefined as string | undefined),
      onMacro: vi.fn(() => undefined as string | undefined),
      onMove: vi.fn(() => undefined as string | undefined),
      onDelete: vi.fn(),
      onClose: vi.fn(),
      ...overrides,
    };
    render(<C4ElementInspector {...props} />);
    return props;
  };

  it("shows the element's fields under an accessible name", () => {
    setup("web");
    expect(screen.getByRole("complementary", { name: "C4 element inspector" })).toBeInTheDocument();
    expect(screen.getByLabelText("Alias")).toHaveValue("web");
    expect(screen.getByLabelText("Alias")).toHaveAttribute("readonly");
    expect(screen.getByLabelText("Label")).toHaveValue("Web");
    expect(screen.getByLabelText("Technology")).toHaveValue("React");
    expect(screen.getByLabelText("Description")).toHaveValue("The site");
    expect(screen.getByRole("combobox", { name: "Placed in" })).toHaveValue("shop");
  });

  it("writes a field to the source when it is committed with Enter", () => {
    const { onUpdate } = setup("web");
    const label = screen.getByLabelText("Label");
    fireEvent.change(label, { target: { value: "  Storefront " } });
    fireEvent.keyDown(label, { key: "Enter" });
    expect(onUpdate).toHaveBeenCalledWith("label", "Storefront");
  });

  it("refuses an empty required label without calling out, and shows an update refusal", () => {
    const { onUpdate } = setup("web", { onUpdate: vi.fn(() => "Not allowed") });
    const label = screen.getByLabelText("Label");
    fireEvent.change(label, { target: { value: "" } });
    fireEvent.blur(label);
    expect(screen.getByRole("alert")).toHaveTextContent("This field is required.");
    expect(onUpdate).not.toHaveBeenCalled();
    fireEvent.change(label, { target: { value: "New" } });
    fireEvent.blur(label);
    expect(screen.getByRole("alert")).toHaveTextContent("Not allowed");
  });

  it("changes the type, and moves the element into or out of a boundary", () => {
    const { onMacro, onMove } = setup("web");
    fireEvent.change(screen.getByRole("combobox", { name: "Type" }), { target: { value: "ContainerDb" } });
    expect(onMacro).toHaveBeenCalledWith("ContainerDb");
    fireEvent.change(screen.getByRole("combobox", { name: "Placed in" }), { target: { value: "" } });
    expect(onMove).toHaveBeenCalledWith(undefined);
  });

  it("does not offer the element's own descendants or itself as a parent", () => {
    setup("shop");
    const options = within(screen.getByRole("combobox", { name: "Placed in" })).getAllByRole("option");
    expect(options.map((item) => item.textContent)).toEqual(["Top level"]);
  });

  it("uses boundary wording and labels for a boundary", () => {
    setup("shop");
    expect(screen.getByRole("heading", { name: /boundary inspector/i })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Type" })).toHaveValue("System_Boundary");
    expect(screen.getByRole("button", { name: /^Delete .*boundary/i })).toBeInTheDocument();
  });

  it("asks AI about its own source range, deletes and closes", () => {
    const { onDelete, onClose } = setup("user");
    fireEvent.click(screen.getByRole("button", { name: "Ask AI to change this…" }));
    expect(requestAiEditDialog).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Delete element" }));
    expect(onDelete).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Close C4 element inspector" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("locks the form and explains why for an element inside a procedure or condition", () => {
    const scoped = { ...element("web"), scope: "procedure", line: 12 } as unknown as ReturnType<typeof element>;
    setup("web", { element: scoped });
    expect(screen.getByRole("note")).toHaveTextContent("line 12");
    expect(screen.getByLabelText("Label")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Delete element" })).toBeDisabled();
    expect(screen.getByRole("combobox", { name: "Placed in" })).toBeDisabled();
  });

  it("keeps a macro it does not list selectable", () => {
    const custom = { ...element("web"), macro: "Container_Weird" } as ReturnType<typeof element>;
    setup("web", { element: custom });
    expect(screen.getByRole("combobox", { name: "Type" })).toHaveValue("Container_Weird");
  });
});

describe("C4RelationshipInspector", () => {
  const relationship = doc.relationships[0]!;
  const setup = (overrides: Partial<Parameters<typeof C4RelationshipInspector>[0]> = {}) => {
    const props = {
      relationship,
      document: doc,
      onUpdate: vi.fn(() => undefined as string | undefined),
      onDirection: vi.fn(() => undefined as string | undefined),
      onReverse: vi.fn(() => undefined as string | undefined),
      onBothWays: vi.fn(() => undefined as string | undefined),
      onDelete: vi.fn(),
      onClose: vi.fn(),
      ...overrides,
    };
    render(<C4RelationshipInspector {...props} />);
    return props;
  };

  it("shows the connection and its description", () => {
    setup();
    expect(screen.getByRole("complementary", { name: "C4 relationship inspector" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "From" })).toHaveValue("user");
    expect(screen.getByRole("combobox", { name: "To" })).toHaveValue("web");
    expect(screen.getByRole("combobox", { name: "Direction" })).toHaveValue("right");
    expect(screen.getByLabelText("Label")).toHaveValue("Uses");
    expect(screen.getByLabelText("Technology")).toHaveValue("HTTPS");
    expect(screen.getByLabelText("Both ways")).not.toBeChecked();
  });

  it("commits endpoint and direction changes", () => {
    const { onUpdate, onDirection } = setup();
    fireEvent.change(screen.getByRole("combobox", { name: "To" }), { target: { value: "api" } });
    expect(onUpdate).toHaveBeenCalledWith("to", "api");
    fireEvent.change(screen.getByRole("combobox", { name: "From" }), { target: { value: "api" } });
    expect(onUpdate).toHaveBeenCalledWith("from", "api");
    fireEvent.change(screen.getByRole("combobox", { name: "Direction" }), { target: { value: "down" } });
    expect(onDirection).toHaveBeenCalledWith("down");
  });

  it("reverses and toggles both ways, showing a refusal", () => {
    const { onReverse, onBothWays } = setup({ onReverse: vi.fn(() => "Cannot reverse") });
    fireEvent.click(screen.getByRole("button", { name: "Reverse" }));
    expect(onReverse).toHaveBeenCalledOnce();
    expect(screen.getByRole("alert")).toHaveTextContent("Cannot reverse");
    fireEvent.click(screen.getByLabelText("Both ways"));
    expect(onBothWays).toHaveBeenCalledWith(true);
  });

  it("commits the label, requiring a value", () => {
    const { onUpdate } = setup();
    const label = screen.getByLabelText("Label");
    fireEvent.change(label, { target: { value: "Talks to" } });
    fireEvent.blur(label);
    expect(onUpdate).toHaveBeenCalledWith("label", "Talks to");
    fireEvent.change(label, { target: { value: "" } });
    fireEvent.blur(label);
    expect(screen.getByRole("alert")).toHaveTextContent("required");
  });

  it("lists an endpoint that is not a known element", () => {
    setup({ relationship: { ...relationship, from: "ghost" } });
    expect(screen.getByRole("combobox", { name: "From" })).toHaveValue("ghost");
  });

  it("is read-only for numbered relationships", () => {
    setup({ relationship: { ...relationship, macro: "RelIndex" } });
    expect(screen.getByRole("note")).toHaveTextContent("RelIndex");
    expect(screen.getByRole("button", { name: "Reverse" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Delete relationship" })).toBeDisabled();
  });

  it("asks AI, deletes and closes", () => {
    const { onDelete, onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Ask AI to change this…" }));
    expect(requestAiEditDialog).toHaveBeenCalledWith(relationship.range);
    fireEvent.click(screen.getByRole("button", { name: "Delete relationship" }));
    expect(onDelete).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Close C4 relationship inspector" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("C4UnmanagedInspector", () => {
  it("explains an undeclared element by alias", () => {
    const onClose = vi.fn();
    render(<C4UnmanagedInspector item={{ kind: "unmanaged", alias: "gen" }} onClose={onClose} />);
    expect(screen.getByRole("complementary", { name: "C4 shape inspector" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Element" })).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("“gen”");
    fireEvent.click(screen.getByRole("button", { name: "Close C4 shape inspector" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("explains an undeclared relationship by its ends", () => {
    render(<C4UnmanagedInspector item={{ kind: "unmanaged", from: "a", to: "b" }} onClose={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Relationship" })).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("relationship from a to b");
  });
});

describe("C4SettingsInspector", () => {
  it("shows the current layout and legend and applies changes", () => {
    const onApply = vi.fn(() => undefined as string | undefined);
    const onClose = vi.fn();
    render(<C4SettingsInspector document={doc} onApply={onApply} onClose={onClose} />);
    expect(screen.getByRole("complementary", { name: "C4 diagram settings" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Layout" })).toHaveValue("left-right");
    expect(screen.getByRole("combobox", { name: "Legend" })).toHaveValue("show");
    fireEvent.change(screen.getByRole("combobox", { name: "Layout" }), { target: { value: "" } });
    expect(onApply).toHaveBeenLastCalledWith({ layout: null });
    fireEvent.change(screen.getByRole("combobox", { name: "Layout" }), { target: { value: "landscape" } });
    expect(onApply).toHaveBeenLastCalledWith({ layout: "landscape" });
    fireEvent.change(screen.getByRole("combobox", { name: "Legend" }), { target: { value: "with-legend" } });
    expect(onApply).toHaveBeenLastCalledWith({ legend: "with-legend" });
    fireEvent.click(screen.getByRole("button", { name: "Close C4 diagram settings" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("defaults to no layout and no legend, and recognises layout-with-legend", () => {
    const bare = parseC4("@startuml\n!include <C4/C4_Context>\n@enduml");
    const view = render(<C4SettingsInspector document={bare} onApply={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole("combobox", { name: "Layout" })).toHaveValue("");
    expect(screen.getByRole("combobox", { name: "Legend" })).toHaveValue("none");
    view.unmount();
    const withLegend = parseC4("@startuml\n!include <C4/C4_Context>\nLAYOUT_WITH_LEGEND()\nLAYOUT_TOP_DOWN()\n@enduml");
    render(<C4SettingsInspector document={withLegend} onApply={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole("combobox", { name: "Legend" })).toHaveValue("with-legend");
    expect(screen.getByRole("combobox", { name: "Layout" })).toHaveValue("top-down");
  });
});
