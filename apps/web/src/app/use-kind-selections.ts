import { useMemo } from "react";

/**
 * Read-only views of the per-kind selection state. Each kind's controller (or selection hook) owns its state; they
 * are handed in whole, since each already exposes these field names. Only the fields named here are read.
 */
export interface KindSelectionsInputs {
  diagram: {
    selectedTaskId: string | undefined;
    selectedDependencyIndex: number | undefined;
    selectedDividerIndex: number | undefined;
    selectedVerticalSeparatorIndex: number | undefined;
  };
  sequence: {
    selectedParticipantId: string | undefined;
    selectedMessageId: string | undefined;
    selectedStructureId: string | undefined;
    settingsOpen: boolean;
  };
  useCase: { selectedObjectId: string | undefined; settingsOpen: boolean };
  classDiagram: { selectedObjectId: string | undefined; settingsOpen: boolean };
  activity: { selectedObjectId: string | undefined; settingsOpen: boolean };
  wbs: { selectedNodeId: string | undefined; selectedRelationshipId: string | undefined; settingsOpen: boolean };
  mindmap: { selectedNodeId: string | undefined; settingsOpen: boolean };
  c4: { selectedKey: string | undefined; settingsOpen: boolean };
  state: { selectedKey: string | undefined; settingsOpen: boolean };
  legendInspectorOpen: boolean;
}

/** The kind-owned inspector state that arms the outside-click listener (undefined or false when nothing is open). */
export interface KindOpenState {
  selectedTaskId: string | undefined;
  selectedDependencyIndex: number | undefined;
  selectedDividerIndex: number | undefined;
  selectedVerticalSeparatorIndex: number | undefined;
  selectedSequenceParticipantId: string | undefined;
  selectedSequenceMessageId: string | undefined;
  selectedSequenceStructureId: string | undefined;
  selectedUseCaseObjectId: string | undefined;
  selectedClassObjectId: string | undefined;
  selectedActivityObjectId: string | undefined;
  useCaseSettingsOpen: boolean;
  classSettingsOpen: boolean;
  activitySettingsOpen: boolean;
  c4SelectedKey: string | undefined;
  c4SettingsOpen: boolean;
  stateSelectedKey: string | undefined;
  stateSettingsOpen: boolean;
}

/** True when any kind has an inspector-opening selection (the condition that arms the outside-click listener). */
export function isKindOpen(open: KindOpenState): boolean {
  return Boolean(
    open.selectedTaskId ||
    open.selectedDependencyIndex !== undefined ||
    open.selectedDividerIndex !== undefined ||
    open.selectedVerticalSeparatorIndex !== undefined ||
    open.selectedSequenceParticipantId ||
    open.selectedSequenceMessageId ||
    open.selectedSequenceStructureId ||
    open.selectedUseCaseObjectId ||
    open.selectedClassObjectId ||
    open.selectedActivityObjectId ||
    open.useCaseSettingsOpen ||
    open.classSettingsOpen ||
    open.activitySettingsOpen ||
    open.c4SelectedKey ||
    open.c4SettingsOpen ||
    open.stateSelectedKey ||
    open.stateSettingsOpen,
  );
}

/**
 * Groups what every diagram kind has selected into two memoised values: `open` (for the outside-click listener) and
 * `propertySelection`, a string that changes whenever any property inspector's selection changes and is undefined
 * when none is selected (the side-panel state closes utility panels on a change). Both keep their identity until a
 * selected value changes.
 *
 * It derives from the controllers rather than owning their state: each selection setter is bound to document
 * parsing, source highlighting and reveal callbacks inside its controller, so moving the state here would reorder
 * hooks.
 */
export function useKindSelections({
  diagram: { selectedTaskId, selectedDependencyIndex, selectedDividerIndex, selectedVerticalSeparatorIndex },
  sequence: {
    selectedParticipantId: selectedSequenceParticipantId,
    selectedMessageId: selectedSequenceMessageId,
    selectedStructureId: selectedSequenceStructureId,
    settingsOpen: sequenceSettingsOpen,
  },
  useCase: { selectedObjectId: selectedUseCaseObjectId, settingsOpen: useCaseSettingsOpen },
  classDiagram: { selectedObjectId: selectedClassObjectId, settingsOpen: classSettingsOpen },
  activity: { selectedObjectId: selectedActivityObjectId, settingsOpen: activitySettingsOpen },
  wbs: {
    selectedNodeId: selectedWbsNodeId,
    selectedRelationshipId: selectedWbsRelationshipId,
    settingsOpen: wbsSettingsOpen,
  },
  mindmap: { selectedNodeId: mindmapNodeId, settingsOpen: mindmapSettingsOpen },
  c4: { selectedKey: c4SelectedKey, settingsOpen: c4SettingsOpen },
  state: { selectedKey: stateSelectedKey, settingsOpen: stateSettingsOpen },
  legendInspectorOpen,
}: KindSelectionsInputs) {
  const open = useMemo<KindOpenState>(
    () => ({
      selectedTaskId,
      selectedDependencyIndex,
      selectedDividerIndex,
      selectedVerticalSeparatorIndex,
      selectedSequenceParticipantId,
      selectedSequenceMessageId,
      selectedSequenceStructureId,
      selectedUseCaseObjectId,
      selectedClassObjectId,
      selectedActivityObjectId,
      useCaseSettingsOpen,
      classSettingsOpen,
      activitySettingsOpen,
      c4SelectedKey,
      c4SettingsOpen,
      stateSelectedKey,
      stateSettingsOpen,
    }),
    [
      selectedTaskId,
      selectedDependencyIndex,
      selectedDividerIndex,
      selectedVerticalSeparatorIndex,
      selectedSequenceParticipantId,
      selectedSequenceMessageId,
      selectedSequenceStructureId,
      selectedUseCaseObjectId,
      selectedClassObjectId,
      selectedActivityObjectId,
      useCaseSettingsOpen,
      classSettingsOpen,
      activitySettingsOpen,
      c4SelectedKey,
      c4SettingsOpen,
      stateSelectedKey,
      stateSettingsOpen,
    ],
  );
  const propertySelection = useMemo(() => {
    const selections = [
      selectedTaskId,
      selectedDependencyIndex,
      selectedDividerIndex,
      selectedVerticalSeparatorIndex,
      selectedSequenceParticipantId,
      selectedSequenceMessageId,
      selectedSequenceStructureId,
      selectedUseCaseObjectId,
      selectedClassObjectId,
      selectedActivityObjectId,
      selectedWbsNodeId,
      selectedWbsRelationshipId,
      sequenceSettingsOpen || undefined,
      useCaseSettingsOpen || undefined,
      classSettingsOpen || undefined,
      activitySettingsOpen || undefined,
      wbsSettingsOpen || undefined,
      mindmapNodeId,
      mindmapSettingsOpen || undefined,
      c4SelectedKey,
      c4SettingsOpen || undefined,
      stateSelectedKey,
      stateSettingsOpen || undefined,
      legendInspectorOpen || undefined,
    ];
    return selections.some((value) => value !== undefined) ? JSON.stringify(selections) : undefined;
  }, [
    selectedTaskId,
    selectedDependencyIndex,
    selectedDividerIndex,
    selectedVerticalSeparatorIndex,
    selectedSequenceParticipantId,
    selectedSequenceMessageId,
    selectedSequenceStructureId,
    selectedUseCaseObjectId,
    selectedClassObjectId,
    selectedActivityObjectId,
    selectedWbsNodeId,
    selectedWbsRelationshipId,
    sequenceSettingsOpen,
    useCaseSettingsOpen,
    classSettingsOpen,
    activitySettingsOpen,
    wbsSettingsOpen,
    mindmapNodeId,
    mindmapSettingsOpen,
    c4SelectedKey,
    c4SettingsOpen,
    stateSelectedKey,
    stateSettingsOpen,
    legendInspectorOpen,
  ]);
  return { open, propertySelection };
}
