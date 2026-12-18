// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseSequence } from "@plantuml-studio/diagram-sequence";
import { useSequenceController } from "./use-sequence-controller";
import { useSequenceWorkspace } from "./use-sequence-workspace";

const source = "@startuml\nparticipant Alice\nparticipant Bob as B\nAlice -> B : hello\nB --> Alice : hi\n@enduml";
const document = parseSequence(source);
const structures = [
  ...document.fragments,
  ...document.activations,
  ...document.notes,
  ...document.timelineItems,
  ...document.references,
  ...document.boxes,
  ...document.autonumbers,
  ...document.creations,
  ...document.durations,
];

function setup() {
  const commitSource = vi.fn((_source: string, _description: string) => true);
  const mapProjectRename = vi.fn(async () => {});
  const closeDialog = vi.fn();
  const reportMessage = vi.fn();
  const hook = renderHook(() => {
    const controller = useSequenceController("sequence", document, structures, vi.fn());
    const workspace = useSequenceWorkspace({
      source,
      document,
      structures,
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

afterEach(() => vi.restoreAllMocks());

describe("useSequenceWorkspace", () => {
  it("groups the document and structures with the single controller instance it was given", () => {
    const { result } = setup();
    expect(result.current.workspace.document).toBe(document);
    expect(result.current.workspace.structures).toBe(structures);
    expect(result.current.workspace.controller).toBe(result.current.controller);
  });

  it("derives participant names (alias first) for the dialogs and inspectors", () => {
    const { result } = setup();
    expect(result.current.workspace.participantNames).toEqual(["Alice", "B"]);
    expect(result.current.workspace.messageAnchors).toEqual([]);
  });

  it("wires the edit actions to the controller selection", () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const { result, commitSource } = setup();
    const message = document.messages[0]!;
    act(() => result.current.controller.selectMessage(message.id, false));
    expect(result.current.workspace.controller.selectedMessage?.id).toBe(message.id);
    act(() => result.current.workspace.actions.removeSequenceMessage());
    expect(commitSource).toHaveBeenCalledTimes(1);
    expect(vi.mocked(commitSource).mock.calls[0]![0]).not.toContain("Alice -> B : hello");
  });

  it("does not delete when the confirmation is declined", () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    const { result, commitSource } = setup();
    act(() => result.current.controller.selectParticipant(document.participants[0]!.id, false));
    act(() => result.current.workspace.actions.removeSequenceParticipant());
    expect(commitSource).not.toHaveBeenCalled();
  });

  it("closes the add dialog of the matching kind", () => {
    const { result, closeDialog } = setup();
    act(() => result.current.workspace.actions.addSequenceParticipant({ kind: "actor", label: "Carol" }));
    expect(closeDialog).toHaveBeenCalledWith("add-sequence-participant");
  });
});
