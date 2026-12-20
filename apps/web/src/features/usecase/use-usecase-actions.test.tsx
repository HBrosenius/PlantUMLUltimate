// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { parseUseCase } from "@plantuml-studio/diagram-usecase";
import { parseUseCaseSettings } from "../../usecase-settings";
import { useUseCaseActions } from "./use-usecase-actions";

const SOURCE = `@startuml
actor "Customer" as C
rectangle Shop {
usecase "Place order" as Order
usecase "Pay" as Pay
}
usecase "Browse" as Browse
C --> Order : places
C --> Pay
note right of C : VIP
@enduml`;

type Selection = "element" | "relationship" | "package" | "note";

function setup(selected: Selection[] = [], over: { confirm?: boolean; commitOk?: boolean; element?: string } = {}) {
  const document = parseUseCase(SOURCE);
  const commits: Array<{ source: string; description: string }> = [];
  const fns = {
    confirmDelete: vi.fn(() => over.confirm ?? true),
    closeDialog: vi.fn(),
    selectObject: vi.fn(),
    reportMessage: vi.fn(),
  };
  const pick = (kind: Selection) => selected.includes(kind);
  const hook = renderHook(() =>
    useUseCaseActions({
      source: SOURCE,
      document,
      selectedElement: pick("element")
        ? document.elements.find((item) => item.label === (over.element ?? "Customer"))
        : undefined,
      selectedRelationship: pick("relationship") ? document.relationships[0] : undefined,
      selectedPackage: pick("package") ? document.packages[0] : undefined,
      selectedNote: pick("note") ? document.notes[0] : undefined,
      commitSource: (next, description) => {
        commits.push({ source: next, description });
        return over.commitOk ?? true;
      },
      ...fns,
    }),
  );
  return { actions: () => hook.result.current, commits, document, ...fns };
}

const elementId = (document: ReturnType<typeof parseUseCase>, label: string) =>
  document.elements.find((item) => item.label === label)!.id;

describe("useUseCaseActions: elements", () => {
  it("adds an actor and reports it as an actor", () => {
    const { actions, commits, closeDialog, reportMessage } = setup();
    act(() => actions().addUseCaseElement({ kind: "actor", label: " Admin ", color: "LightBlue" }));
    expect(commits[0]!.source).toContain('actor "Admin" #LightBlue');
    expect(commits[0]!.description).toBe("Add actor Admin");
    expect(closeDialog).toHaveBeenCalledWith("element");
    expect(reportMessage).toHaveBeenCalledWith("Added actor Admin");
  });

  it("reports any other element as a use case", () => {
    const { actions, reportMessage } = setup();
    act(() => actions().addUseCaseElement({ kind: "usecase", label: "Refund" }));
    expect(reportMessage).toHaveBeenCalledWith("Added use case Refund");
  });

  it("updates the selected element and selects it by its new alias", () => {
    const { actions, commits, selectObject } = setup(["element"]);
    act(() => actions().applyUseCaseElement({ kind: "actor", label: "Buyer", alias: "B" }));
    expect(commits[0]!.source).toContain('actor "Buyer" as B');
    expect(commits[0]!.description).toBe("Update actor Customer");
    expect(selectObject).toHaveBeenCalledWith("b");
  });

  it("selects by the label when no alias is given", () => {
    const { actions, selectObject } = setup(["element"]);
    act(() => actions().applyUseCaseElement({ kind: "actor", label: "Buyer" }));
    expect(selectObject).toHaveBeenCalledWith("buyer");
  });

  it("deletes after confirmation, naming the connected relationships", () => {
    const { actions, commits, confirmDelete, selectObject } = setup(["element"]);
    act(() => actions().removeUseCaseElement());
    expect(confirmDelete).toHaveBeenCalledWith("Delete “Customer” and 2 connected relationships?");
    expect(commits[0]!.source).not.toContain('actor "Customer"');
    expect(commits[0]!.description).toBe("Delete actor Customer");
    expect(selectObject).toHaveBeenCalledWith(undefined);
  });

  it("words a delete with one or no connected relationship", () => {
    const one = setup(["element"], { element: "Place order" });
    act(() => one.actions().removeUseCaseElement());
    expect(one.confirmDelete).toHaveBeenCalledWith("Delete “Place order” and 1 connected relationship?");
    const none = setup(["element"], { element: "Browse" });
    act(() => none.actions().removeUseCaseElement());
    expect(none.confirmDelete).toHaveBeenCalledWith("Delete “Browse”?");
  });

  it("keeps the element when the user declines", () => {
    const { actions, commits, selectObject } = setup(["element"], { confirm: false });
    act(() => actions().removeUseCaseElement());
    expect(commits).toEqual([]);
    expect(selectObject).not.toHaveBeenCalled();
  });

  it("moves the selected element into a package, or out of it", () => {
    const { actions, commits, document } = setup(["element"], { element: "Browse" });
    act(() => actions().moveSelectedUseCaseElementToPackage(document.packages[0]!.id));
    expect(commits[0]!.source).toMatch(/rectangle Shop \{[\s\S]*usecase "Browse" as Browse[\s\S]*\n\}/);
    expect(commits[0]!.description).toBe("Move Browse");
    act(() => actions().moveSelectedUseCaseElementToPackage());
    expect(commits[1]!.description).toBe("Move Browse");
  });
});

describe("useUseCaseActions: relationships", () => {
  it("adds a relationship", () => {
    const { actions, commits, closeDialog, reportMessage, document } = setup();
    act(() =>
      actions().addUseCaseRelationship({
        from: elementId(document, "Place order"),
        to: elementId(document, "Pay"),
        kind: "include",
      }),
    );
    expect(commits[0]!.source).toContain("<<include>>");
    expect(commits[0]!.description).toBe("Add Use Case relationship");
    expect(closeDialog).toHaveBeenCalledWith("relationship");
    expect(reportMessage).toHaveBeenCalledWith("Added Use Case relationship");
  });

  it("updates the selected relationship and reselects it", () => {
    const { actions, commits, selectObject, document } = setup(["relationship"]);
    act(() => actions().applyUseCaseRelationship({ from: "C", to: "Order", kind: "association", label: "buys" }));
    expect(commits[0]!.source).toContain("C --> Order : buys");
    expect(commits[0]!.description).toBe("Update Use Case relationship");
    expect(selectObject).toHaveBeenCalledWith(document.relationships[0]!.id);
  });

  it("does not reselect when the commit is refused", () => {
    const { actions, selectObject } = setup(["relationship"], { commitOk: false });
    act(() => actions().applyUseCaseRelationship({ from: "C", to: "Order", kind: "association" }));
    expect(selectObject).not.toHaveBeenCalled();
  });

  it("deletes the selected relationship", () => {
    const { actions, commits, selectObject } = setup(["relationship"]);
    act(() => actions().removeUseCaseRelationship());
    expect(commits[0]!.source).not.toContain("places");
    expect(commits[0]!.description).toBe("Delete Use Case relationship");
    expect(selectObject).toHaveBeenCalledWith(undefined);
  });

  it("connects two objects by dragging", () => {
    const { actions, commits, reportMessage, document } = setup();
    act(() =>
      actions().createUseCaseRelationshipByDrag(elementId(document, "Customer"), elementId(document, "Browse")),
    );
    expect(commits[0]!.source).toContain("C --> Browse");
    expect(commits[0]!.description).toBe("Connect Use Case objects");
    expect(reportMessage).toHaveBeenCalledWith("Added association");
  });

  it("reconnects an end, keeping the label of an association", () => {
    const { actions, commits, reportMessage, document } = setup();
    const relationship = document.relationships[0]!;
    act(() => actions().reconnectUseCaseRelationshipByDrag(relationship.id, "to", elementId(document, "Browse")));
    expect(commits[0]!.source).toContain("C --> Browse : places");
    expect(commits[0]!.description).toBe("Reconnect Use Case relationship");
    expect(reportMessage).toHaveBeenCalledWith("Reconnected to endpoint");
    act(() => actions().reconnectUseCaseRelationshipByDrag(relationship.id, "from", elementId(document, "Pay")));
    expect(reportMessage).toHaveBeenLastCalledWith("Reconnected from endpoint");
    act(() => actions().reconnectUseCaseRelationshipByDrag("ghost", "to", "x"));
    expect(commits).toHaveLength(2);
  });
});

describe("useUseCaseActions: packages and notes", () => {
  it("adds, updates and removes a package", () => {
    const { actions, commits, closeDialog, selectObject } = setup(["package"]);
    act(() => actions().addUseCasePackage({ kind: "rectangle", label: "Billing" }));
    expect(commits[0]!.source).toContain('rectangle "Billing"');
    expect(commits[0]!.description).toBe("Add rectangle Billing");
    expect(closeDialog).toHaveBeenCalledWith("package");
    act(() => actions().applyUseCasePackage({ kind: "package", label: "Store", alias: "S" }));
    expect(commits[1]!.description).toBe("Update rectangle Shop");
    expect(selectObject).toHaveBeenLastCalledWith("s");
    act(() => actions().removeUseCasePackage());
    expect(commits[2]!.description).toBe("Remove rectangle Shop");
    expect(selectObject).toHaveBeenLastCalledWith(undefined);
  });

  it("adds, updates and removes a note", () => {
    const { actions, commits, closeDialog, selectObject, document } = setup(["note"]);
    act(() => actions().addUseCaseNote({ text: "Hello", placement: "left", targetId: elementId(document, "Browse") }));
    expect(commits[0]!.source).toContain("note left of Browse : Hello");
    expect(closeDialog).toHaveBeenCalledWith("note");
    act(() =>
      actions().applyUseCaseNote({ text: "Gold", placement: "left", targetId: elementId(document, "Customer") }),
    );
    expect(commits[1]!.source).toContain("Gold");
    expect(commits[1]!.description).toBe("Update Use Case note");
    act(() => actions().removeUseCaseNote());
    expect(commits[2]!.source).not.toContain("VIP");
    expect(selectObject).toHaveBeenCalledWith(undefined);
  });

  it("does nothing for any edit without a selection", () => {
    const { actions, commits, confirmDelete, selectObject } = setup();
    act(() => {
      actions().applyUseCaseElement({ kind: "actor", label: "x" });
      actions().removeUseCaseElement();
      actions().applyUseCaseRelationship({ from: "a", to: "b", kind: "association" });
      actions().removeUseCaseRelationship();
      actions().applyUseCasePackage({ kind: "package", label: "x" });
      actions().removeUseCasePackage();
      actions().applyUseCaseNote({ text: "x", placement: "left" });
      actions().removeUseCaseNote();
      actions().moveSelectedUseCaseElementToPackage();
    });
    expect(commits).toEqual([]);
    expect(confirmDelete).not.toHaveBeenCalled();
    expect(selectObject).not.toHaveBeenCalled();
  });
});

describe("useUseCaseActions: dragging into and within containers", () => {
  it("moves an object into a package", () => {
    const { actions, commits, reportMessage, document } = setup();
    act(() => actions().moveUseCaseElementByDrag(elementId(document, "Browse"), document.packages[0]!.id));
    expect(commits[0]!.description).toBe("Move Browse into Shop");
    expect(reportMessage).toHaveBeenCalledWith("Moved Browse into Shop");
  });

  it("ignores a move with an unknown object or package", () => {
    const { actions, commits, document } = setup();
    act(() => actions().moveUseCaseElementByDrag("ghost", document.packages[0]!.id));
    act(() => actions().moveUseCaseElementByDrag(elementId(document, "Browse"), "ghost"));
    expect(commits).toEqual([]);
  });

  it("reorders objects in the same container", () => {
    const { actions, commits, document } = setup();
    act(() =>
      actions().reorderUseCaseElementByDrag(elementId(document, "Pay"), elementId(document, "Place order"), "before"),
    );
    expect(commits[0]!.description).toBe("Reorder Pay");
    expect(commits[0]!.source.indexOf('"Pay"')).toBeLessThan(commits[0]!.source.indexOf('"Place order"'));
  });

  it("explains when objects live in different containers", () => {
    const { actions, commits, reportMessage, document } = setup();
    act(() =>
      actions().reorderUseCaseElementByDrag(elementId(document, "Browse"), elementId(document, "Pay"), "before"),
    );
    expect(commits).toEqual([]);
    expect(reportMessage).toHaveBeenCalledWith("Objects can be reordered only within the same container");
    act(() => actions().reorderUseCaseElementByDrag("ghost", elementId(document, "Pay"), "before"));
    expect(reportMessage).toHaveBeenCalledOnce();
  });
});

describe("useUseCaseActions: settings", () => {
  it("writes the settings and reports", () => {
    const { actions, commits, reportMessage } = setup();
    act(() => actions().applyUseCaseSettings({ ...parseUseCaseSettings(SOURCE), title: "Shop use cases" }));
    expect(commits[0]!.source).toContain("title Shop use cases");
    expect(commits[0]!.description).toBe("Update Use Case settings");
    expect(reportMessage).toHaveBeenCalledWith("Updated Use Case settings");
  });
});
