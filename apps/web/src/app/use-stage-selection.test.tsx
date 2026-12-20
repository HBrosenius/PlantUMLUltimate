// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const finders = vi.hoisted(() => ({
  findTaskAt: vi.fn(),
  findSequenceObjectAt: vi.fn(),
  findUseCaseObjectAt: vi.fn(),
  findClassObjectAt: vi.fn(),
  findActivityObjectAt: vi.fn(),
  findWbsNodeAt: vi.fn(),
  c4SelectionAtPosition: vi.fn(),
  stateSelectionAtPosition: vi.fn(),
}));
vi.mock("@plantuml-studio/diagram-gantt", () => ({ findTaskAt: finders.findTaskAt }));
vi.mock("@plantuml-studio/diagram-sequence", () => ({ findSequenceObjectAt: finders.findSequenceObjectAt }));
vi.mock("@plantuml-studio/diagram-usecase", () => ({ findUseCaseObjectAt: finders.findUseCaseObjectAt }));
vi.mock("@plantuml-studio/diagram-class", () => ({ findClassObjectAt: finders.findClassObjectAt }));
vi.mock("@plantuml-studio/diagram-activity", () => ({ findActivityObjectAt: finders.findActivityObjectAt }));
vi.mock("@plantuml-studio/diagram-wbs", () => ({ findWbsNodeAt: finders.findWbsNodeAt }));
vi.mock("../features/c4/c4-forms", () => ({ c4SelectionAtPosition: finders.c4SelectionAtPosition }));
vi.mock("../features/state/state-forms", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../features/state/state-forms")>()),
  stateSelectionAtPosition: finders.stateSelectionAtPosition,
}));

import { useStageSelection, type useStageSelectionInputs } from "./use-stage-selection";

function make(overrides: Record<string, unknown> = {}) {
  const spies = {
    selectActivityFromSource: vi.fn(),
    selectClassFromSource: vi.fn(),
    selectSequenceMessage: vi.fn(),
    selectSequenceParticipant: vi.fn(),
    selectSequenceStructure: vi.fn(),
    selectTask: vi.fn(),
    selectUseCaseFromSource: vi.fn(),
    selectWbsFromSource: vi.fn(),
    setSourceHighlightedActivityId: vi.fn(),
    setSourceHighlightedClassEntityId: vi.fn(),
    setSourceHighlightedSequenceParticipantId: vi.fn(),
    setSourceHighlightedTaskId: vi.fn(),
    setSourceHighlightedUseCaseId: vi.fn(),
    setSourceHighlightedWbsNodeId: vi.fn(),
    setStageInspectorOpen: vi.fn(),
    setStageLensExpanded: vi.fn(),
    symbolAt: vi.fn(() => ({ key: "sym" })),
  };
  const c4Select = vi.fn();
  const stateSelect = vi.fn();
  const base = {
    c4Selection: { document: "c4doc", select: c4Select },
    stateSelection: { document: "statedoc", select: stateSelect },
    diagramMulti: { multiple: false },
    sequenceDocument: { participants: [{ id: "p" }], messages: [], structures: [] },
    parseResult: { document: "gdoc" },
    classDocument: "cdoc",
    useCaseDocument: "udoc",
    activityDocument: "adoc",
    wbsDocument: "wdoc",
    stageActive: true,
    workspace: { diagramKind: "gantt", source: "x".repeat(100) },
    selectionRequest: undefined,
    ...spies,
    ...overrides,
  };
  return { spies, c4Select, stateSelect, inputs: base as unknown as useStageSelectionInputs };
}

const task = { id: "t1", label: "Task", declarations: [], range: { from: 5, to: 9 } };

beforeEach(() => vi.clearAllMocks());

describe("useStageSelection selection", () => {
  it("describes the selected Gantt task", () => {
    const { inputs } = make({ selectedTask: task });
    const { result } = renderHook(() => useStageSelection(inputs));
    expect(result.current.stageSelection).toMatchObject({ kind: "gantt-task", id: "t1", label: "Task" });
  });

  it("has no selection when stage is inactive or several objects are selected", () => {
    const off = make({ selectedTask: task, stageActive: false });
    expect(renderHook(() => useStageSelection(off.inputs)).result.current.stageSelection).toBeUndefined();
    const multi = make({ selectedTask: task, diagramMulti: { multiple: true } });
    expect(renderHook(() => useStageSelection(multi.inputs)).result.current.stageSelection).toBeUndefined();
  });

  it("splits C4 elements into elements and boundaries, and describes relationships", () => {
    const el = make({
      workspace: { diagramKind: "c4", source: "" },
      c4Selection: {
        document: {},
        select: vi.fn(),
        selectedElement: { id: "a", label: "A", category: "system", range: { from: 1, to: 2 } },
      },
    });
    expect(renderHook(() => useStageSelection(el.inputs)).result.current.stageSelection).toMatchObject({
      kind: "c4-element",
      id: "a",
    });
    const bd = make({
      workspace: { diagramKind: "c4", source: "" },
      c4Selection: { document: {}, select: vi.fn(), selectedElement: { id: "b", label: "B", category: "node" } },
    });
    expect(renderHook(() => useStageSelection(bd.inputs)).result.current.stageSelection).toMatchObject({
      kind: "c4-boundary",
      id: "b",
    });
    const rel = make({
      workspace: { diagramKind: "c4", source: "" },
      c4Selection: {
        document: {},
        select: vi.fn(),
        selectedRelationship: { index: 3, label: "", range: { from: 1, to: 2 } },
      },
    });
    expect(renderHook(() => useStageSelection(rel.inputs)).result.current.stageSelection).toMatchObject({
      kind: "c4-relationship",
      id: "rel:3",
      label: "Relationship",
    });
  });

  it("describes state nodes, transitions and notes, skipping synthetic states", () => {
    const state = (extra: Record<string, unknown>) =>
      make({
        workspace: { diagramKind: "state", source: "" },
        stateSelection: { document: {}, select: vi.fn(), ...extra },
      });
    const real = state({ selectedState: { id: "Idle", name: "Idle", sourceRange: { from: 1, to: 2 } } });
    expect(renderHook(() => useStageSelection(real.inputs)).result.current.stageSelection?.kind).toBe("state-node");
    const synthetic = state({ selectedState: { id: "[*]", synthetic: true } });
    expect(renderHook(() => useStageSelection(synthetic.inputs)).result.current.stageSelection).toBeUndefined();
    const transition = state({ selectedTransition: { id: "t", label: "", sourceRange: { from: 1, to: 2 } } });
    expect(renderHook(() => useStageSelection(transition.inputs)).result.current.stageSelection).toMatchObject({
      kind: "state-transition",
      label: "Transition",
    });
    const note = state({ selectedNote: { id: "n", sourceRange: { from: 1, to: 2 } } });
    expect(renderHook(() => useStageSelection(note.inputs)).result.current.stageSelection).toMatchObject({
      kind: "state-note",
      label: "Note",
    });
  });
});

describe("useStageSelection effects", () => {
  it("closes the inspector when there is no selection, and the lens when stage goes inactive", () => {
    const { inputs, spies } = make({ stageActive: false });
    renderHook(() => useStageSelection(inputs));
    expect(spies.setStageInspectorOpen).toHaveBeenCalledWith(false);
    expect(spies.setStageLensExpanded).toHaveBeenCalledWith(false);
  });

  it("does not collapse the lens or clear highlights while a selection exists", () => {
    const { inputs, spies } = make({ selectedTask: task });
    renderHook(() => useStageSelection(inputs));
    expect(spies.setStageLensExpanded).not.toHaveBeenCalled();
    expect(spies.setStageInspectorOpen).not.toHaveBeenCalled();
    expect(spies.setSourceHighlightedTaskId).not.toHaveBeenCalled();
  });

  it("drops stale source highlights when Stage is active with no selection", () => {
    const { inputs, spies } = make();
    renderHook(() => useStageSelection(inputs));
    for (const name of [
      "setSourceHighlightedTaskId",
      "setSourceHighlightedSequenceParticipantId",
      "setSourceHighlightedUseCaseId",
      "setSourceHighlightedClassEntityId",
      "setSourceHighlightedActivityId",
      "setSourceHighlightedWbsNodeId",
    ] as const)
      expect(spies[name]).toHaveBeenCalledWith(undefined);
  });
});

describe("useStageSelection re-resolving a selection lost during a lens rename", () => {
  /** Render with a selection, then drop it, with the lens focused. */
  function lose(overrides: Record<string, unknown>, selected: Record<string, unknown>, focused = true) {
    const m = make({ ...overrides, ...selected });
    const hook = renderHook((props: useStageSelectionInputs) => useStageSelection(props), { initialProps: m.inputs });
    hook.result.current.stageLensFocusRef.current = focused;
    const cleared = Object.fromEntries(Object.keys(selected).map((k) => [k, undefined]));
    hook.rerender({ ...m.inputs, ...cleared } as useStageSelectionInputs);
    return m;
  }
  const range = { from: 10, to: 20 };
  const gantt = { selectedTask: { ...task, range } };

  it("reselects the Gantt task under the old start, clamped to the source length", () => {
    finders.findTaskAt.mockReturnValue({ id: "renamed" });
    const m = lose({}, gantt);
    expect(finders.findTaskAt).toHaveBeenCalledWith("gdoc", 11);
    expect(m.spies.selectTask).toHaveBeenCalledWith("renamed");
  });

  it("does nothing when the lens was not focused, or the element cannot be found", () => {
    const m = lose({}, gantt, false);
    expect(finders.findTaskAt).not.toHaveBeenCalled();
    expect(m.spies.selectTask).not.toHaveBeenCalled();
    finders.findTaskAt.mockReturnValue(undefined);
    const n = lose({}, gantt);
    expect(n.spies.selectTask).not.toHaveBeenCalled();
  });

  it("clamps the position to the end of the source", () => {
    finders.findTaskAt.mockReturnValue(undefined);
    lose({ workspace: { diagramKind: "gantt", source: "abc" } }, gantt);
    expect(finders.findTaskAt).toHaveBeenCalledWith("gdoc", 3);
  });

  const seqSel = { selectedSequenceMessage: { id: "m", label: "L", range } };
  const seq = { workspace: { diagramKind: "sequence", source: "x".repeat(50) } };

  it("reselects a sequence participant, message or structure by what was found", () => {
    const participant = { id: "p" };
    finders.findSequenceObjectAt.mockReturnValue(participant);
    const doc = { participants: [participant], messages: [], structures: [] };
    const a = lose({ ...seq, sequenceDocument: doc }, seqSel);
    expect(a.spies.selectSequenceParticipant).toHaveBeenCalledWith("p", false);
    finders.findSequenceObjectAt.mockReturnValue({ id: "m", from: "a" });
    const b = lose({ ...seq, sequenceDocument: doc }, seqSel);
    expect(b.spies.selectSequenceMessage).toHaveBeenCalledWith("m", false);
    finders.findSequenceObjectAt.mockReturnValue({ id: "s" });
    const c = lose({ ...seq, sequenceDocument: doc }, seqSel);
    expect(c.spies.selectSequenceStructure).toHaveBeenCalledWith("s", false);
    finders.findSequenceObjectAt.mockReturnValue(undefined);
    const d = lose({ ...seq, sequenceDocument: doc }, seqSel);
    expect(d.spies.selectSequenceParticipant).not.toHaveBeenCalled();
  });

  it("re-resolves use case, class, component, activity and WBS selections through the source symbol", () => {
    finders.findUseCaseObjectAt.mockReturnValue({ id: "u" });
    const u = lose(
      { workspace: { diagramKind: "usecase", source: "x".repeat(50) } },
      { selectedUseCaseElement: { id: "e", label: "E", range } },
    );
    expect(u.spies.selectUseCaseFromSource).toHaveBeenCalledWith("sym", "u");
    finders.findClassObjectAt.mockReturnValue({ id: "c" });
    for (const kind of ["class", "component"]) {
      const c = lose(
        { workspace: { diagramKind: kind, source: "x".repeat(50) } },
        { selectedClassEntity: { id: "e", label: "E", range } },
      );
      expect(c.spies.selectClassFromSource).toHaveBeenCalledWith("sym", undefined, "c");
    }
    finders.findActivityObjectAt.mockReturnValue(undefined);
    const a = lose(
      { workspace: { diagramKind: "activity", source: "x".repeat(50) } },
      { selectedActivityAction: { id: "e", label: "E", range } },
    );
    expect(a.spies.selectActivityFromSource).toHaveBeenCalledWith("sym", undefined);
    finders.findWbsNodeAt.mockReturnValue({ id: "w" });
    const w = lose(
      { workspace: { diagramKind: "wbs", source: "x".repeat(50) } },
      { selectedWbsNode: { id: "e", label: "E", range } },
    );
    expect(w.spies.selectWbsFromSource).toHaveBeenCalledWith("sym", "w");
  });

  it("selects through the c4 and state selection objects", () => {
    const c4select = vi.fn();
    const stselect = vi.fn();
    finders.c4SelectionAtPosition.mockReturnValue({ r: 1 });
    finders.stateSelectionAtPosition.mockReturnValue({ r: 2 });
    const mk = (kind: string, selKey: string, sel: Record<string, unknown>) => {
      const m = make({
        workspace: { diagramKind: kind, source: "x".repeat(50) },
        c4Selection: { document: "c4doc", select: c4select, ...(selKey === "c4" ? sel : {}) },
        stateSelection: { document: "statedoc", select: stselect, ...(selKey === "state" ? sel : {}) },
      });
      const hook = renderHook((p: useStageSelectionInputs) => useStageSelection(p), { initialProps: m.inputs });
      hook.result.current.stageLensFocusRef.current = true;
      hook.rerender({
        ...m.inputs,
        c4Selection: { document: "c4doc", select: c4select },
        stateSelection: { document: "statedoc", select: stselect },
      } as unknown as useStageSelectionInputs);
    };
    mk("c4", "c4", { selectedElement: { id: "a", label: "A", category: "system", range } });
    expect(c4select).toHaveBeenCalledWith({ r: 1 });
    mk("state", "state", { selectedState: { id: "S", name: "S", sourceRange: range } });
    expect(stselect).toHaveBeenCalledWith({ r: 2 });
    finders.c4SelectionAtPosition.mockReturnValue(undefined);
    c4select.mockClear();
    mk("c4", "c4", { selectedElement: { id: "a", label: "A", category: "system", range } });
    expect(c4select).not.toHaveBeenCalled();
  });

  it("restores nothing for mindmaps, and only once per lost selection", () => {
    const m = lose(
      { workspace: { diagramKind: "mindmap", source: "x".repeat(50) } },
      { selectedTask: { ...task, range } },
    );
    expect(finders.findTaskAt).not.toHaveBeenCalled();
    expect(m.spies.selectTask).not.toHaveBeenCalled();
  });
});
