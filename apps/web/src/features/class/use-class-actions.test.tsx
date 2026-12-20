// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { parseClassDiagram, type ClassDocument } from "@plantuml-studio/diagram-class";
import { parseClassSettings } from "../../class-settings";
import { useClassActions } from "./use-class-actions";

const SOURCE = `@startuml
package Shop {
class Order {
  +id : int
  +total() : money
}
}
class Customer
Customer --> Order : places
note right of Order : Keep small
@enduml`;

type Selection = "entity" | "relationship" | "package" | "note";

function setup(selected: Selection[] = [], over: { componentMode?: boolean; source?: string } = {}) {
  const source = over.source ?? SOURCE;
  const document = parseClassDiagram(source);
  const commits: Array<{ source: string; description: string }> = [];
  const fns = {
    mapProjectRename: vi.fn(() => Promise.resolve()),
    closeDialog: vi.fn(),
    selectObject: vi.fn(),
    reportMessage: vi.fn(),
  };
  const pick = (kind: Selection) => selected.includes(kind);
  const hook = renderHook(() =>
    useClassActions({
      componentMode: over.componentMode ?? false,
      source,
      document,
      selectedEntity: pick("entity") ? document.entities.find((item) => item.label === "Order") : undefined,
      selectedRelationship: pick("relationship") ? document.relationships[0] : undefined,
      selectedPackage: pick("package") ? document.packages[0] : undefined,
      selectedNote: pick("note") ? document.notes[0] : undefined,
      commitSource: (next, description) => {
        commits.push({ source: next, description });
        return true;
      },
      ...fns,
    }),
  );
  return { actions: () => hook.result.current, commits, document, ...fns };
}

const entityId = (document: ClassDocument, label: string) => document.entities.find((item) => item.label === label)!.id;

describe("useClassActions: dragging", () => {
  it("creates an association between two objects", () => {
    const { actions, commits, document, reportMessage } = setup();
    act(() => actions().createClassRelationshipByDrag(entityId(document, "Order"), entityId(document, "Customer")));
    expect(commits[0]!.source).toContain("Order --> Customer");
    expect(commits[0]!.description).toBe("Connect Class objects");
    expect(reportMessage).toHaveBeenCalledWith("Added Class association");
  });

  it("words the same action for components", () => {
    const { actions, commits, document, reportMessage } = setup([], { componentMode: true });
    act(() => actions().createClassRelationshipByDrag(entityId(document, "Order"), entityId(document, "Customer")));
    expect(commits[0]!.description).toBe("Connect components");
    expect(reportMessage).toHaveBeenCalledWith("Added Component connection");
  });

  it("reconnects one end of a relationship, keeping its label", () => {
    const { actions, commits, document } = setup();
    const relationship = document.relationships[0]!;
    act(() => actions().reconnectClassRelationshipByDrag(relationship.id, "from", entityId(document, "Order")));
    expect(commits[0]!.source).toContain("Order --> Order : places");
    expect(commits[0]!.description).toBe("Reconnect Class relationship");
    act(() => actions().reconnectClassRelationshipByDrag(relationship.id, "to", entityId(document, "Customer")));
    expect(commits[1]!.source).toContain("Customer --> Customer : places");
  });

  it("ignores a reconnect of an unknown relationship", () => {
    const { actions, commits } = setup();
    act(() => actions().reconnectClassRelationshipByDrag("ghost", "to", "x"));
    expect(commits).toEqual([]);
  });

  it("moves an object into a package and out again", () => {
    const { actions, commits, document } = setup();
    const shop = document.packages[0]!.id;
    act(() => actions().moveClassEntityByDrag(entityId(document, "Customer"), shop));
    expect(commits[0]!.source.indexOf("class Customer")).toBeLessThan(commits[0]!.source.indexOf("class Customer") + 1);
    expect(commits[0]!.source).toMatch(/package Shop \{[\s\S]*class Customer[\s\S]*\n\}/);
    expect(commits[0]!.description).toBe("Move Class object");
    act(() => actions().moveClassEntityByDrag(entityId(document, "Order")));
    expect(commits[1]!.source).not.toMatch(/package Shop \{[\s\S]*class Order[\s\S]*\n\}\nclass Customer/);
    act(() => actions().moveClassEntityByDrag("ghost"));
    expect(commits).toHaveLength(2);
  });

  it("reorders objects", () => {
    const { actions, commits, document } = setup([], { source: "@startuml\nclass A\nclass B\nclass C\n@enduml" });
    act(() => actions().reorderClassEntityByDrag(entityId(document, "C"), entityId(document, "A"), "before"));
    expect(commits[0]!.description).toBe("Reorder Class objects");
    expect(commits[0]!.source).toContain("class C\nclass A\nclass B");
    act(() => actions().reorderClassEntityByDrag("ghost", entityId(document, "A"), "after"));
    act(() => actions().reorderClassEntityByDrag(entityId(document, "A"), "ghost", "after"));
    expect(commits).toHaveLength(1);
  });
});

describe("useClassActions: entities and members", () => {
  it("adds an entity and closes the dialog", () => {
    const { actions, commits, closeDialog } = setup();
    act(() => actions().addClassEntity({ kind: "interface", label: "Payable", members: ["+pay()"] }));
    expect(commits[0]!.source).toContain('interface "Payable"');
    expect(commits[0]!.source).toContain("+pay()");
    expect(commits[0]!.description).toBe("Add Class object");
    expect(closeDialog).toHaveBeenCalledWith("entity");
  });

  it("renames the selected entity and maps the rename through the project", () => {
    const { actions, commits, mapProjectRename } = setup(["entity"]);
    act(() => actions().applyClassEntity({ kind: "class", label: "Purchase order", alias: "PO", members: [] }));
    expect(commits[0]!.source).toContain('class "Purchase order" as PO');
    expect(commits[0]!.description).toBe("Update Class object");
    expect(mapProjectRename).toHaveBeenCalledWith(
      "class-entity",
      expect.any(Number),
      expect.objectContaining({ symbolKey: "PO" }),
      commits[0]!.source,
    );
  });

  it("maps the rename of an entity that has no alias", () => {
    const { actions, mapProjectRename } = setup(["entity"]);
    act(() => actions().applyClassEntity({ kind: "class", label: "PurchaseOrder", members: [] }));
    expect(mapProjectRename).toHaveBeenCalledOnce();
    expect(mapProjectRename).toHaveBeenCalledWith(
      "class-entity",
      expect.any(Number),
      expect.objectContaining({ symbolKey: "PurchaseOrder" }),
      expect.any(String),
    );
  });

  it("maps the rename of an entity that already has a mixed-case alias", () => {
    const source = SOURCE.replace("class Order {", 'class "Order" as OrderRef {');
    const { actions, mapProjectRename } = setup(["entity"], { source });
    act(() => actions().applyClassEntity({ kind: "class", label: "Order", alias: "PurchaseOrder", members: [] }));
    expect(mapProjectRename).toHaveBeenCalledOnce();
    expect(mapProjectRename).toHaveBeenCalledWith(
      "class-entity",
      expect.any(Number),
      expect.objectContaining({ symbolKey: "PurchaseOrder" }),
      expect.any(String),
    );
  });

  it("maps a capitalised rename in component mode too", () => {
    const { actions, mapProjectRename } = setup(["entity"], { componentMode: true });
    act(() => actions().applyClassEntity({ kind: "class", label: "PurchaseOrder", members: [] }));
    expect(mapProjectRename).toHaveBeenCalledOnce();
  });

  it("deletes the selected entity and clears the selection", () => {
    const { actions, commits, selectObject } = setup(["entity"]);
    act(() => actions().removeClassEntity());
    expect(commits[0]!.source).not.toContain("class Order");
    expect(commits[0]!.description).toBe("Delete Class object");
    expect(selectObject).toHaveBeenCalledWith(undefined);
  });

  it("adds, updates and deletes a member of the selected entity", () => {
    const { actions, commits, document } = setup(["entity"]);
    const order = document.entities.find((item) => item.label === "Order")!;
    act(() => actions().addClassMember({ kind: "field", name: "date", type: "Date", visibility: "-" }));
    expect(commits[0]!.source).toContain("-date: Date");
    expect(commits[0]!.description).toBe("Add Class member");
    act(
      () =>
        void actions().applyClassMember(order.members[0]!, {
          kind: "field",
          name: "number",
          type: "int",
          visibility: "+",
        }),
    );
    expect(commits[1]!.source).toContain("+number: int");
    act(() => actions().removeClassMember(order.members[0]!));
    expect(commits[2]!.source).not.toContain("+id : int");
    expect(commits[2]!.description).toBe("Delete Class member");
  });

  it("moves a member down, and refuses to move one past the end", () => {
    const { actions, commits, document } = setup(["entity"]);
    const [first, second] = document.entities.find((item) => item.label === "Order")!.members;
    act(() => actions().moveClassMember(first!, 1));
    expect(commits[0]!.description).toBe("Reorder Class members");
    expect(commits[0]!.source.indexOf("+total()")).toBeLessThan(commits[0]!.source.indexOf("+id : int"));
    act(() => actions().moveClassMember(second!, 1));
    act(() => actions().moveClassMember(first!, -1));
    expect(commits).toHaveLength(1);
  });

  it("moves the selected entity into a package", () => {
    const { actions, commits, document } = setup(["entity"]);
    act(() => actions().moveSelectedClassEntity());
    expect(commits[0]!.description).toBe("Move Class object");
    expect(document.packages).toHaveLength(1);
  });
});

describe("useClassActions: relationships, packages and notes", () => {
  it("adds, updates and deletes a relationship", () => {
    const { actions, commits, closeDialog, selectObject } = setup(["relationship"]);
    act(() => actions().addClassRelationship({ from: "Order", to: "Customer", kind: "dependency", label: "uses" }));
    expect(commits[0]!.source).toContain("Order ..> Customer : uses");
    expect(closeDialog).toHaveBeenCalledWith("relationship");
    act(() => actions().applyClassRelationship({ from: "Customer", to: "Order", kind: "composition" }));
    expect(commits[1]!.source).toContain("Customer *--> Order");
    expect(commits[1]!.description).toBe("Update Class relationship");
    act(() => actions().removeClassRelationship());
    expect(commits[2]!.source).not.toContain("places");
    expect(selectObject).toHaveBeenCalledWith(undefined);
  });

  it("adds, updates, moves and deletes a package", () => {
    const { actions, commits, closeDialog, selectObject } = setup(["package"]);
    act(() => actions().addClassPackage({ kind: "package", label: "Billing" }));
    expect(commits[0]!.source).toContain('package "Billing"');
    expect(closeDialog).toHaveBeenCalledWith("package");
    act(() => actions().applyClassPackage({ kind: "package", label: "Store" }));
    expect(commits[1]!.source).toContain('package "Store"');
    expect(commits[1]!.description).toBe("Update Class package");
    act(() => actions().moveSelectedClassPackage());
    expect(commits[2]!.description).toBe("Move Class package");
    act(() => actions().removeClassPackage());
    expect(commits[3]!.source).not.toContain("package Shop");
    expect(selectObject).toHaveBeenCalledWith(undefined);
  });

  it("adds a note and closes the dialog", () => {
    const { actions, commits, closeDialog, document } = setup();
    act(() => actions().addClassNote({ text: "Hello", placement: "left", targetId: entityId(document, "Customer") }));
    expect(commits[0]!.source).toContain("note left of Customer : Hello");
    expect(closeDialog).toHaveBeenCalledWith("note");
  });

  it("updates the selected note, reselects the rewritten note and deletes it", () => {
    const { actions, commits, document, selectObject } = setup(["note"]);
    const target = document.notes[0]!.targetId;
    act(() => actions().applyClassNote({ text: " Short ", placement: "left", targetId: target! }));
    expect(commits[0]!.source).toContain("note left of Order : Short");
    expect(commits[0]!.description).toBe("Update Class note");
    expect(selectObject).toHaveBeenCalledWith(expect.any(String));
    act(() => actions().removeClassNote());
    expect(commits[1]!.source).not.toContain("Keep small");
    expect(selectObject).toHaveBeenLastCalledWith(undefined);
  });

  it("writes settings for classes and components", () => {
    const classes = setup();
    act(() => classes.actions().applyClassSettings({ ...parseClassSettings(SOURCE), title: "Shop model" }));
    expect(classes.commits[0]!.source).toContain("title Shop model");
    expect(classes.commits[0]!.description).toBe("Update Class settings");
    expect(classes.reportMessage).toHaveBeenCalledWith("Updated Class settings");
    const components = setup([], { componentMode: true });
    act(() => components.actions().applyClassSettings(parseClassSettings(SOURCE)));
    expect(components.commits[0]!.description).toBe("Update Component settings");
    expect(components.reportMessage).toHaveBeenCalledWith("Updated Component settings");
  });

  it("does nothing for any edit without a selection", () => {
    const { actions, commits, document, selectObject } = setup();
    const member = document.entities[0]!.members[0]!;
    act(() => {
      actions().applyClassEntity({ kind: "class", label: "X", members: [] });
      actions().removeClassEntity();
      actions().addClassMember({ kind: "raw", text: "x" });
      actions().removeClassMember(member);
      actions().moveClassMember(member, 1);
      actions().applyClassRelationship({ from: "a", to: "b", kind: "association" });
      actions().removeClassRelationship();
      actions().applyClassPackage({ kind: "package", label: "x" });
      actions().removeClassPackage();
      actions().moveSelectedClassPackage();
      actions().moveSelectedClassEntity();
      actions().applyClassNote({ text: "x", placement: "left", targetId: "x" });
      actions().removeClassNote();
    });
    expect(commits).toEqual([]);
    expect(selectObject).not.toHaveBeenCalled();
  });
});
