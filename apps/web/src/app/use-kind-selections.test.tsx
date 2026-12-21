// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { isKindOpen, useKindSelections, type KindSelectionsInputs } from "./use-kind-selections";

function closed(): KindSelectionsInputs {
  return {
    diagram: {
      selectedTaskId: undefined,
      selectedDependencyIndex: undefined,
      selectedDividerIndex: undefined,
      selectedVerticalSeparatorIndex: undefined,
    },
    sequence: {
      selectedParticipantId: undefined,
      selectedMessageId: undefined,
      selectedStructureId: undefined,
      settingsOpen: false,
    },
    useCase: { selectedObjectId: undefined, settingsOpen: false },
    classDiagram: { selectedObjectId: undefined, settingsOpen: false },
    activity: { selectedObjectId: undefined, settingsOpen: false },
    wbs: { selectedNodeId: undefined, selectedRelationshipId: undefined, settingsOpen: false },
    mindmap: { selectedNodeId: undefined, settingsOpen: false },
    c4: { selectedKey: undefined, settingsOpen: false },
    state: { selectedKey: undefined, settingsOpen: false },
    legendInspectorOpen: false,
  };
}

describe("useKindSelections", () => {
  it("reports nothing selected when every kind is closed", () => {
    const { result } = renderHook(() => useKindSelections(closed()));
    expect(result.current.propertySelection).toBeUndefined();
    expect(isKindOpen(result.current.open)).toBe(false);
  });

  it("maps each kind's selection into the open state", () => {
    const input = closed();
    input.diagram = { ...input.diagram, selectedTaskId: "t", selectedDependencyIndex: 0 };
    input.sequence = {
      selectedParticipantId: "p",
      selectedMessageId: "m",
      selectedStructureId: "s",
      settingsOpen: true,
    };
    input.useCase = { selectedObjectId: "u", settingsOpen: true };
    input.classDiagram = { selectedObjectId: "c", settingsOpen: true };
    input.activity = { selectedObjectId: "a", settingsOpen: true };
    input.c4 = { selectedKey: "k4", settingsOpen: true };
    input.state = { selectedKey: "ks", settingsOpen: true };
    const { open } = renderHook(() => useKindSelections(input)).result.current;
    expect(open).toMatchObject({
      selectedTaskId: "t",
      selectedDependencyIndex: 0,
      selectedSequenceParticipantId: "p",
      selectedSequenceMessageId: "m",
      selectedSequenceStructureId: "s",
      selectedUseCaseObjectId: "u",
      selectedClassObjectId: "c",
      selectedActivityObjectId: "a",
      useCaseSettingsOpen: true,
      classSettingsOpen: true,
      activitySettingsOpen: true,
      c4SelectedKey: "k4",
      c4SettingsOpen: true,
      stateSelectedKey: "ks",
      stateSettingsOpen: true,
    });
    expect(isKindOpen(open)).toBe(true);
  });

  it("treats index 0 as open and each single selection as open", () => {
    const cases: Array<(i: KindSelectionsInputs) => void> = [
      (i) => (i.diagram.selectedDividerIndex = 0),
      (i) => (i.diagram.selectedVerticalSeparatorIndex = 0),
      (i) => (i.sequence.selectedMessageId = "m"),
      (i) => (i.c4.settingsOpen = true),
      (i) => (i.state.selectedKey = "k"),
    ];
    for (const mutate of cases) {
      const input = closed();
      input.diagram = { ...input.diagram };
      input.sequence = { ...input.sequence };
      input.c4 = { ...input.c4 };
      input.state = { ...input.state };
      mutate(input);
      expect(isKindOpen(renderHook(() => useKindSelections(input)).result.current.open)).toBe(true);
    }
  });

  it("includes wbs, mindmap, settings and legend selections in propertySelection only", () => {
    for (const mutate of [
      (i: KindSelectionsInputs) => (i.wbs = { ...i.wbs, selectedNodeId: "n" }),
      (i: KindSelectionsInputs) => (i.wbs = { ...i.wbs, selectedRelationshipId: "r" }),
      (i: KindSelectionsInputs) => (i.wbs = { ...i.wbs, settingsOpen: true }),
      (i: KindSelectionsInputs) => (i.mindmap = { selectedNodeId: "m", settingsOpen: false }),
      (i: KindSelectionsInputs) => (i.mindmap = { selectedNodeId: undefined, settingsOpen: true }),
      (i: KindSelectionsInputs) => (i.sequence = { ...i.sequence, settingsOpen: true }),
      (i: KindSelectionsInputs) => (i.legendInspectorOpen = true),
    ]) {
      const input = closed();
      mutate(input);
      const { result } = renderHook(() => useKindSelections(input));
      expect(result.current.propertySelection).toBeDefined();
    }
    const wbsOnly = closed();
    wbsOnly.wbs = { ...wbsOnly.wbs, selectedNodeId: "n" };
    expect(isKindOpen(renderHook(() => useKindSelections(wbsOnly)).result.current.open)).toBe(false);
  });

  it("keeps identities across renders with equal values, even for fresh controller objects", () => {
    const { result, rerender } = renderHook(() => useKindSelections(closed()));
    const first = result.current;
    rerender();
    expect(result.current.open).toBe(first.open);
    expect(result.current.propertySelection).toBe(first.propertySelection);
  });

  it("changes identity and the selection key when a value changes", () => {
    const { result, rerender } = renderHook((input: KindSelectionsInputs) => useKindSelections(input), {
      initialProps: closed(),
    });
    const first = result.current;
    const next = closed();
    next.useCase = { selectedObjectId: "u", settingsOpen: false };
    rerender(next);
    expect(result.current.open).not.toBe(first.open);
    expect(result.current.propertySelection).not.toBe(first.propertySelection);
    expect(result.current.open.selectedUseCaseObjectId).toBe("u");
  });
});
