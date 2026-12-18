import { useCallback, useMemo, useReducer, type Dispatch, type SetStateAction } from "react";

export type DiagramSelectionState = {
  selectedTaskId: string | undefined;
  selectedDependencyIndex: number | undefined;
  selectedDividerIndex: number | undefined;
  selectedVerticalSeparatorIndex: number | undefined;
  sourceHighlightedTaskId: string | undefined;
};

export const initialDiagramSelectionState: DiagramSelectionState = {
  selectedTaskId: undefined,
  selectedDependencyIndex: undefined,
  selectedDividerIndex: undefined,
  selectedVerticalSeparatorIndex: undefined,
  sourceHighlightedTaskId: undefined,
};

type SetDiagramSelectionAction = {
  [K in keyof DiagramSelectionState]: {
    type: "set";
    key: K;
    value: SetStateAction<DiagramSelectionState[K]>;
  };
}[keyof DiagramSelectionState];

type DiagramSelectionAction =
  SetDiagramSelectionAction | { type: "reset-transient-tab-selection" } | { type: "dismiss-inspector-selection" };

export function diagramSelectionReducer(
  state: DiagramSelectionState,
  action: DiagramSelectionAction,
): DiagramSelectionState {
  if (action.type === "set") {
    const previous = state[action.key];
    const value =
      typeof action.value === "function"
        ? (action.value as (current: typeof previous) => typeof previous)(previous)
        : action.value;
    if (value === previous) return state;
    // The canvas outline prefers the source-cursor highlight over the selection. Selecting a different task
    // without moving the cursor (Duplicate, Paste) must not leave the outline on the previously highlighted task.
    // A cursor move that follows the selection sets the highlight again afterwards.
    if (
      action.key === "selectedTaskId" &&
      value !== undefined &&
      state.sourceHighlightedTaskId !== undefined &&
      state.sourceHighlightedTaskId !== value
    )
      return { ...state, selectedTaskId: value as string, sourceHighlightedTaskId: undefined };
    return { ...state, [action.key]: value };
  }
  if (action.type === "reset-transient-tab-selection") {
    return {
      ...state,
      selectedDependencyIndex: undefined,
    };
  }
  return {
    ...state,
    selectedTaskId: undefined,
    selectedDependencyIndex: undefined,
    selectedDividerIndex: undefined,
    selectedVerticalSeparatorIndex: undefined,
  };
}

type SelectionSetter<K extends keyof DiagramSelectionState> = Dispatch<SetStateAction<DiagramSelectionState[K]>>;

export function useDiagramSelection() {
  const [state, dispatch] = useReducer(diagramSelectionReducer, initialDiagramSelectionState);
  const setters = useMemo(() => {
    const setter =
      <K extends keyof DiagramSelectionState>(key: K): SelectionSetter<K> =>
      (value) =>
        dispatch({ type: "set", key, value } as SetDiagramSelectionAction);
    return {
      setSelectedTaskId: setter("selectedTaskId"),
      setSelectedDependencyIndex: setter("selectedDependencyIndex"),
      setSelectedDividerIndex: setter("selectedDividerIndex"),
      setSelectedVerticalSeparatorIndex: setter("selectedVerticalSeparatorIndex"),
      setSourceHighlightedTaskId: setter("sourceHighlightedTaskId"),
    };
  }, []);
  const resetTransientTabSelection = useCallback(() => dispatch({ type: "reset-transient-tab-selection" }), []);
  const dismissInspectorSelection = useCallback(() => dispatch({ type: "dismiss-inspector-selection" }), []);
  return { ...state, ...setters, resetTransientTabSelection, dismissInspectorSelection };
}

export type DiagramSelection = ReturnType<typeof useDiagramSelection>;
