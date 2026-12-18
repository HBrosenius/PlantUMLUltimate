// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { parseActivity } from "@plantuml-studio/diagram-activity";
import { useActivityController } from "./use-activity-controller";
import { useActivityWorkspace } from "./use-activity-workspace";

const source = "@startuml\nstart\n:Check order;\n:Ship;\nstop\n@enduml";
const document = parseActivity(source);

function setup(overrides: { commitSource?: (source: string, description: string) => boolean } = {}) {
  const commitSource = overrides.commitSource ?? vi.fn(() => true);
  const closeDialog = vi.fn();
  const reportMessage = vi.fn();
  const hook = renderHook(() => {
    const controller = useActivityController("activity", document, "tab");
    const workspace = useActivityWorkspace({ source, document, controller, commitSource, closeDialog, reportMessage });
    return { controller, workspace };
  });
  return { ...hook, commitSource, closeDialog, reportMessage };
}

describe("useActivityWorkspace", () => {
  it("groups the document with the single controller instance it was given", () => {
    const { result } = setup();
    expect(result.current.workspace.document).toBe(document);
    expect(result.current.workspace.controller).toBe(result.current.controller);
  });

  it("wires the edit actions to the controller selection", () => {
    const { result, commitSource } = setup();
    const action = document.nodes.find((item) => item.kind === "action" && item.label === "Check order")!;
    act(() => result.current.controller.selectObject(action.id));
    expect(result.current.workspace.controller.selectedAction?.id).toBe(action.id);
    act(() => result.current.workspace.actions.removeActivityAction());
    expect(commitSource).toHaveBeenCalledTimes(1);
    expect(vi.mocked(commitSource).mock.calls[0]![0]).not.toContain("Check order");
  });

  it("clears the selection through the controller after a delete", () => {
    const { result } = setup();
    const action = document.nodes.find((item) => item.kind === "action")!;
    act(() => result.current.controller.selectObject(action.id));
    act(() => result.current.workspace.actions.removeActivityAction());
    expect(result.current.controller.selectedObjectId).toBeUndefined();
  });

  it("closes the add dialog of the matching kind", () => {
    const { result, closeDialog } = setup();
    act(() => result.current.workspace.actions.addActivityAction({ label: "Pack" }));
    expect(closeDialog).toHaveBeenCalledWith("add-activity-action");
  });
});
