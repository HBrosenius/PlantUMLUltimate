// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { parseClassDiagram } from "@plantuml-studio/diagram-class";
import { useClassController } from "./use-class-controller";
import { useClassWorkspace } from "./use-class-workspace";

const source = "@startuml\nclass Customer {\n  +name: String\n}\nclass Order\nCustomer --> Order\n@enduml";
const document = parseClassDiagram(source);

function setup(diagramKind = "class" as const) {
  const commitSource = vi.fn((_source: string, _description: string) => true);
  const mapProjectRename = vi.fn(async () => {});
  const closeDialog = vi.fn();
  const reportMessage = vi.fn();
  const hook = renderHook(() => {
    const controller = useClassController(diagramKind, document, vi.fn());
    const workspace = useClassWorkspace({
      diagramKind,
      source,
      document,
      controller,
      commitSource,
      mapProjectRename,
      closeDialog,
      reportMessage,
    });
    return { controller, workspace };
  });
  return { ...hook, commitSource, closeDialog };
}

describe("useClassWorkspace", () => {
  it("groups the document with the single controller instance it was given", () => {
    const { result } = setup();
    expect(result.current.workspace.document).toBe(document);
    expect(result.current.workspace.controller).toBe(result.current.controller);
  });

  it("wires the edit actions to the controller selection", () => {
    const { result, commitSource } = setup();
    const order = document.entities.find((item) => item.label === "Order")!;
    act(() => result.current.controller.selectObject(order.id));
    expect(result.current.workspace.controller.selectedEntity?.id).toBe(order.id);
    act(() => result.current.workspace.actions.removeClassEntity());
    expect(commitSource).toHaveBeenCalledTimes(1);
    expect(vi.mocked(commitSource).mock.calls[0]![0]).not.toContain("class Order");
  });

  it("clears the selection through the controller after a delete", () => {
    const { result } = setup();
    act(() => result.current.controller.selectObject(document.entities[1]!.id));
    act(() => result.current.workspace.actions.removeClassEntity());
    expect(result.current.controller.selectedObjectId).toBeUndefined();
  });

  it("keeps member selection on the same controller", () => {
    const { result } = setup();
    const customer = document.entities[0]!;
    const member = customer.members[0]!;
    act(() => result.current.workspace.controller.selectMember(customer.id, member.id));
    expect(result.current.controller.sourceHighlightedMemberId).toBe(member.id);
  });

  it("closes the add dialog of the matching kind", () => {
    const { result, closeDialog } = setup();
    act(() => result.current.workspace.closeDialog("entity"));
    expect(closeDialog).toHaveBeenCalledWith("add-class-entity");
    closeDialog.mockClear();
    act(() => result.current.workspace.actions.addClassEntity({ kind: "class", label: "Invoice", members: [] }));
    expect(closeDialog).toHaveBeenCalledWith("add-class-entity");
  });
});
