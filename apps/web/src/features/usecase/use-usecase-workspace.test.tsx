// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseUseCase } from "@plantuml-studio/diagram-usecase";
import { useUseCaseController } from "./use-usecase-controller";
import { useUseCaseWorkspace } from "./use-usecase-workspace";

const source = "@startuml\nactor User\nusecase (Login) as Login\nUser --> Login\n@enduml";
const document = parseUseCase(source);

function setup() {
  const commitSource = vi.fn((_source: string, _description: string) => true);
  const closeDialog = vi.fn();
  const reportMessage = vi.fn();
  const hook = renderHook(() => {
    const controller = useUseCaseController("usecase", document);
    const workspace = useUseCaseWorkspace({ source, document, controller, commitSource, closeDialog, reportMessage });
    return { controller, workspace };
  });
  return { ...hook, commitSource, closeDialog, reportMessage };
}

afterEach(() => vi.restoreAllMocks());

describe("useUseCaseWorkspace", () => {
  it("groups the document with the single controller instance it was given", () => {
    const { result } = setup();
    expect(result.current.workspace.document).toBe(document);
    expect(result.current.workspace.controller).toBe(result.current.controller);
  });

  it("wires the edit actions to the controller selection", () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const { result, commitSource } = setup();
    const element = document.elements.find((item) => item.label === "User")!;
    act(() => result.current.controller.selectObject(element.id));
    expect(result.current.workspace.controller.selectedElement?.id).toBe(element.id);
    act(() => result.current.workspace.actions.removeUseCaseElement());
    expect(commitSource).toHaveBeenCalledTimes(1);
    expect(vi.mocked(commitSource).mock.calls[0]![0]).not.toContain("actor User");
  });

  it("does not delete when the confirmation is declined", () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    const { result, commitSource } = setup();
    act(() => result.current.controller.selectObject(document.elements[0]!.id));
    act(() => result.current.workspace.actions.removeUseCaseElement());
    expect(commitSource).not.toHaveBeenCalled();
  });

  it("closes the add dialog of the matching kind", () => {
    const { result, closeDialog } = setup();
    act(() => result.current.workspace.actions.addUseCaseElement({ kind: "actor", label: "Admin" }));
    expect(closeDialog).toHaveBeenCalledWith("add-usecase-element");
  });
});
