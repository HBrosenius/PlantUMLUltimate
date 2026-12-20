// @vitest-environment jsdom

import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DiagramOutlineEntry } from "../../diagram-outline";
import type { SemanticSymbolOccurrence } from "../../semantic-symbol-provider";
import { useOutlineReveal } from "./use-outline-reveal";

function setup() {
  const fns = {
    showSourceView: vi.fn(),
    setOutlineReveal: vi.fn(),
    setSourceSymbol: vi.fn(),
    setSourceSymbolPosition: vi.fn(),
    setSelectionRequest: vi.fn(),
    setSelectedTaskId: vi.fn(),
    setSelectedDividerIndex: vi.fn(),
    setSelectedVerticalSeparatorIndex: vi.fn(),
    setSelectedDependencyIndex: vi.fn(),
    selectTask: vi.fn(),
    selectSequenceParticipant: vi.fn(),
    selectSequenceMessage: vi.fn(),
    selectSequenceStructure: vi.fn(),
    selectUseCaseObject: vi.fn(),
    selectClassObject: vi.fn(),
    selectActivityObject: vi.fn(),
    selectWbsNode: vi.fn(),
    selectWbsRelationship: vi.fn(),
    selectC4FromOutline: vi.fn(),
    selectStateFromOutline: vi.fn(),
  };
  const { result } = renderHook(() => useOutlineReveal(fns));
  return { reveal: result.current.revealOutlineEntry, fns };
}

const entry = (target: unknown): DiagramOutlineEntry =>
  ({ range: { from: 3, to: 9 }, target }) as unknown as DiagramOutlineEntry;
const semantic = (kind: string, key = "k"): DiagramOutlineEntry =>
  entry({ type: "semantic", occurrence: { kind, key, range: { from: 4, to: 6 } } as SemanticSymbolOccurrence });

describe("useOutlineReveal", () => {
  it("records the entry, shows the source and requests its range", () => {
    const { reveal, fns } = setup();
    reveal(entry({ type: "sequence-message", id: "m1" }));
    expect(fns.setOutlineReveal).toHaveBeenCalledWith({
      entry: expect.objectContaining({ range: { from: 3, to: 9 } }),
    });
    expect(fns.showSourceView).toHaveBeenCalledOnce();
    expect(fns.setSelectionRequest).toHaveBeenCalledWith({ from: 3, to: 9 });
    expect(fns.selectSequenceMessage).toHaveBeenCalledWith("m1");
  });

  it("keeps the view when showSource is false", () => {
    const { reveal, fns } = setup();
    reveal(entry({ type: "sequence-structure", id: "s1" }), false);
    expect(fns.showSourceView).not.toHaveBeenCalled();
    expect(fns.selectSequenceStructure).toHaveBeenCalledWith("s1");
  });

  it.each([
    ["task", "selectTask"],
    ["participant", "selectSequenceParticipant"],
    ["actor", "selectUseCaseObject"],
    ["usecase", "selectUseCaseObject"],
    ["usecase-package", "selectUseCaseObject"],
    ["class-entity", "selectClassObject"],
    ["class-package", "selectClassObject"],
    ["activity-action", "selectActivityObject"],
    ["activity-partition", "selectActivityObject"],
    ["wbs-node", "selectWbsNode"],
  ] as const)("routes a %s symbol to %s and moves the source symbol", (kind, selector) => {
    const { reveal, fns } = setup();
    reveal(semantic(kind, "abc"));
    expect(fns[selector]).toHaveBeenCalledWith("abc");
    expect(fns.setSourceSymbol).toHaveBeenCalledWith({ kind, key: "abc" });
    expect(fns.setSourceSymbolPosition).toHaveBeenCalledWith(4);
    expect(fns.setSelectionRequest).toHaveBeenLastCalledWith({ from: 4, to: 6 });
    expect(fns.showSourceView).toHaveBeenCalled();
  });

  it("selects nothing for a symbol kind that has no diagram object", () => {
    const { reveal, fns } = setup();
    reveal(semantic("other"));
    expect(fns.setSourceSymbol).toHaveBeenCalledOnce();
    expect(fns.selectTask).not.toHaveBeenCalled();
    expect(fns.selectWbsNode).not.toHaveBeenCalled();
  });

  it("selects a gantt dependency and clears the other gantt selections", () => {
    const { reveal, fns } = setup();
    reveal(entry({ type: "gantt-dependency", index: 2 }));
    expect(fns.setSelectedTaskId).toHaveBeenCalledWith(undefined);
    expect(fns.setSelectedDividerIndex).toHaveBeenCalledWith(undefined);
    expect(fns.setSelectedVerticalSeparatorIndex).toHaveBeenCalledWith(undefined);
    expect(fns.setSelectedDependencyIndex).toHaveBeenCalledWith(2);
  });

  it("selects a gantt divider and clears the other gantt selections", () => {
    const { reveal, fns } = setup();
    reveal(entry({ type: "gantt-divider", index: 1 }));
    expect(fns.setSelectedDependencyIndex).toHaveBeenCalledWith(undefined);
    expect(fns.setSelectedVerticalSeparatorIndex).toHaveBeenCalledWith(undefined);
    expect(fns.setSelectedDividerIndex).toHaveBeenCalledWith(1);
  });

  it("selects a gantt separator and clears the other gantt selections", () => {
    const { reveal, fns } = setup();
    reveal(entry({ type: "gantt-separator", index: 0 }));
    expect(fns.setSelectedDividerIndex).toHaveBeenCalledWith(undefined);
    expect(fns.setSelectedDependencyIndex).toHaveBeenCalledWith(undefined);
    expect(fns.setSelectedVerticalSeparatorIndex).toHaveBeenCalledWith(0);
  });

  it.each([
    ["usecase-object", "selectUseCaseObject"],
    ["class-object", "selectClassObject"],
    ["activity-object", "selectActivityObject"],
    ["wbs-relationship", "selectWbsRelationship"],
    ["c4-element", "selectC4FromOutline"],
    ["state-object", "selectStateFromOutline"],
  ] as const)("routes a %s target to %s", (type, selector) => {
    const { reveal, fns } = setup();
    reveal(entry({ type, id: "x" }));
    expect(fns[selector]).toHaveBeenCalledWith("x");
  });
});
