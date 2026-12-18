// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseWbs } from "@plantuml-studio/diagram-wbs";
import { useWbsController } from "./use-wbs-controller";
import { useWbsWorkspace } from "./use-wbs-workspace";

const source = "@startwbs\n*(root) Root\n**(child) Child\n@endwbs";
const document = parseWbs(source);

function setup() {
  const commitSource = vi.fn((_source: string, _description: string) => true);
  const closeDialog = vi.fn();
  const reportMessage = vi.fn();
  const hook = renderHook(() => {
    const controller = useWbsController("wbs", document);
    const workspace = useWbsWorkspace({ source, document, controller, commitSource, closeDialog, reportMessage });
    return { controller, workspace };
  });
  return { ...hook, commitSource, closeDialog, reportMessage };
}

afterEach(() => vi.restoreAllMocks());

describe("useWbsWorkspace", () => {
  it("groups the document with the single controller instance it was given", () => {
    const { result } = setup();
    expect(result.current.workspace.document).toBe(document);
    expect(result.current.workspace.controller).toBe(result.current.controller);
  });

  it("wires the edit actions to the controller selection", () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const { result, commitSource } = setup();
    const child = document.nodes.find((node) => node.label === "Child")!;
    act(() => result.current.controller.selectNode(child.id));
    expect(result.current.workspace.controller.selectedNode?.id).toBe(child.id);
    act(() => result.current.workspace.actions.removeWbsNode());
    expect(commitSource).toHaveBeenCalledTimes(1);
    expect(vi.mocked(commitSource).mock.calls[0]![0]).not.toContain("Child");
    expect(result.current.controller.selectedNode).toBeUndefined();
  });

  it("does not delete when the confirmation is declined", () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    const { result, commitSource } = setup();
    act(() => result.current.controller.selectNode(document.nodes[1]!.id));
    act(() => result.current.workspace.actions.removeWbsNode());
    expect(commitSource).not.toHaveBeenCalled();
  });

  it("closes the add-node dialog after adding a node", () => {
    const { result, closeDialog } = setup();
    act(() => result.current.workspace.actions.addWbsNode({ label: "Extra" } as never, "child"));
    expect(closeDialog).toHaveBeenCalledWith("add-wbs-node");
  });

  it("keeps the pending delete and relink confirmations", () => {
    const { result } = setup();
    expect(result.current.workspace.pending.deleteNodeId).toBeUndefined();
    act(() => result.current.workspace.pending.setDeleteNodeId("child"));
    act(() => result.current.workspace.pending.setRelink({ nodeId: "child", documentId: "d", targetTaskId: "t" }));
    expect(result.current.workspace.pending.deleteNodeId).toBe("child");
    expect(result.current.workspace.pending.relink?.targetTaskId).toBe("t");
  });
});
