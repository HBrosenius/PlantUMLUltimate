// @vitest-environment jsdom
import { act, fireEvent, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useInspectorDismissal,
  useInspectorOutsideClick,
  type UseInspectorDismissalInputs,
} from "./use-inspector-dismissal";
import type { KindOpenState } from "./use-kind-selections";

type InspectorOpenState = KindOpenState & { projectInspectorOpen: boolean };

function makeInputs() {
  const fns = {
    dismissInspectorSelection: vi.fn(),
    dismissSequenceInspector: vi.fn(),
    dismissUseCaseInspector: vi.fn(),
    dismissClassInspector: vi.fn(),
    dismissActivityInspector: vi.fn(),
    dismissMindmapInspectors: vi.fn(),
    dismissC4Inspector: vi.fn(),
    dismissStateInspector: vi.fn(),
    setFocusNoteTaskId: vi.fn(),
    setLegendInspectorOpen: vi.fn(),
    setLegendFocusColor: vi.fn(),
    clearSelectedWbsNode: vi.fn(),
    clearSelectedWbsRelationship: vi.fn(),
    closeWbsSettings: vi.fn(),
    setExtraSelectedTaskIds: vi.fn(),
    clearMulti: vi.fn(),
    setProjectNavigatorOpen: vi.fn(),
    setTaskTableInspector: vi.fn(),
    setTaskTablePane: vi.fn(),
    setTaskViewDocument: vi.fn(),
  };
  const inputs: UseInspectorDismissalInputs = {
    dismissers: {
      dismissInspectorSelection: fns.dismissInspectorSelection,
      dismissSequenceInspector: fns.dismissSequenceInspector,
      dismissUseCaseInspector: fns.dismissUseCaseInspector,
      dismissClassInspector: fns.dismissClassInspector,
      dismissActivityInspector: fns.dismissActivityInspector,
      dismissMindmapInspectors: fns.dismissMindmapInspectors,
      dismissC4Inspector: fns.dismissC4Inspector,
      dismissStateInspector: fns.dismissStateInspector,
      setFocusNoteTaskId: fns.setFocusNoteTaskId,
    },
    legend: { setLegendInspectorOpen: fns.setLegendInspectorOpen, setLegendFocusColor: fns.setLegendFocusColor },
    wbs: {
      clearSelectedWbsNode: fns.clearSelectedWbsNode,
      clearSelectedWbsRelationship: fns.clearSelectedWbsRelationship,
      closeWbsSettings: fns.closeWbsSettings,
    },
    setExtraSelectedTaskIds: fns.setExtraSelectedTaskIds,
    clearDiagramMultiSelection: { current: fns.clearMulti },
    setProjectNavigatorOpen: fns.setProjectNavigatorOpen,
    tasksView: {
      activeId: "doc-1",
      setTaskTableInspector: fns.setTaskTableInspector,
      setTaskTablePane: fns.setTaskTablePane,
      setTaskViewDocument: fns.setTaskViewDocument,
    },
  };
  return { fns, inputs };
}

const PROPERTY_DISMISSERS = [
  "dismissInspectorSelection",
  "dismissSequenceInspector",
  "dismissUseCaseInspector",
  "dismissClassInspector",
  "dismissActivityInspector",
  "dismissMindmapInspectors",
  "dismissC4Inspector",
  "dismissStateInspector",
] as const;

function cancelSidePanelChanges() {
  const cancel = (event: Event) => event.preventDefault();
  window.addEventListener("before-side-panel-change", cancel);
  return () => window.removeEventListener("before-side-panel-change", cancel);
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("useInspectorDismissal", () => {
  it("dismissPropertyInspectors closes every kind and clears the focused note", () => {
    const { fns, inputs } = makeInputs();
    const { result } = renderHook(() => useInspectorDismissal(inputs));
    act(() => result.current.dismissPropertyInspectors());
    for (const name of PROPERTY_DISMISSERS) expect(fns[name]).toHaveBeenCalledTimes(1);
    expect(fns.setFocusNoteTaskId).toHaveBeenCalledWith(undefined);
    expect(fns.setProjectNavigatorOpen).not.toHaveBeenCalled();
  });

  it("prepareUtilityPanel closes inspectors, selection, WBS state and the navigator, and returns true", () => {
    const { fns, inputs } = makeInputs();
    const { result } = renderHook(() => useInspectorDismissal(inputs));
    let ok: boolean | undefined;
    act(() => {
      ok = result.current.prepareUtilityPanel();
    });
    expect(ok).toBe(true);
    for (const name of PROPERTY_DISMISSERS) expect(fns[name]).toHaveBeenCalledTimes(1);
    expect(fns.setLegendInspectorOpen).toHaveBeenCalledWith(false);
    expect(fns.setLegendFocusColor).toHaveBeenCalledWith(undefined);
    expect(fns.setExtraSelectedTaskIds).toHaveBeenCalledWith([]);
    expect(fns.clearMulti).toHaveBeenCalledTimes(1);
    expect(fns.clearSelectedWbsNode).toHaveBeenCalledTimes(1);
    expect(fns.clearSelectedWbsRelationship).toHaveBeenCalledTimes(1);
    expect(fns.closeWbsSettings).toHaveBeenCalledTimes(1);
    expect(fns.setProjectNavigatorOpen).toHaveBeenCalledWith(false);
  });

  it("prepareUtilityPanel does nothing and returns false when the side-panel change is cancelled", () => {
    const { fns, inputs } = makeInputs();
    const restore = cancelSidePanelChanges();
    const { result } = renderHook(() => useInspectorDismissal(inputs));
    let ok: boolean | undefined;
    act(() => {
      ok = result.current.prepareUtilityPanel();
    });
    restore();
    expect(ok).toBe(false);
    expect(fns.dismissInspectorSelection).not.toHaveBeenCalled();
    expect(fns.setProjectNavigatorOpen).not.toHaveBeenCalled();
  });

  it("openTasksView shows the task table for the active document", () => {
    const { fns, inputs } = makeInputs();
    const { result } = renderHook(() => useInspectorDismissal(inputs));
    act(() => result.current.openTasksView());
    expect(fns.setTaskTableInspector).toHaveBeenCalledWith(false);
    expect(fns.setTaskTablePane).toHaveBeenCalledWith("table");
    expect(fns.setTaskViewDocument).toHaveBeenCalledWith("doc-1");
  });

  it("openTasksView does nothing when the side-panel change is cancelled", () => {
    const { fns, inputs } = makeInputs();
    const restore = cancelSidePanelChanges();
    const { result } = renderHook(() => useInspectorDismissal(inputs));
    act(() => result.current.openTasksView());
    restore();
    expect(fns.setTaskViewDocument).not.toHaveBeenCalled();
  });

  it("keeps the callbacks stable across re-renders with equal inputs", () => {
    const { inputs } = makeInputs();
    const { result, rerender } = renderHook(() =>
      useInspectorDismissal({ ...inputs, dismissers: { ...inputs.dismissers }, wbs: { ...inputs.wbs } }),
    );
    const first = result.current;
    rerender();
    expect(result.current.dismissPropertyInspectors).toBe(first.dismissPropertyInspectors);
    expect(result.current.prepareUtilityPanel).toBe(first.prepareUtilityPanel);
    expect(result.current.openTasksView).toBe(first.openTasksView);
  });
});

const CLOSED: KindOpenState = {
  selectedTaskId: undefined,
  selectedDependencyIndex: undefined,
  selectedDividerIndex: undefined,
  selectedVerticalSeparatorIndex: undefined,
  selectedSequenceParticipantId: undefined,
  selectedSequenceMessageId: undefined,
  selectedSequenceStructureId: undefined,
  selectedUseCaseObjectId: undefined,
  selectedClassObjectId: undefined,
  selectedActivityObjectId: undefined,
  useCaseSettingsOpen: false,
  classSettingsOpen: false,
  activitySettingsOpen: false,
  c4SelectedKey: undefined,
  c4SettingsOpen: false,
  stateSelectedKey: undefined,
  stateSettingsOpen: false,
};

/** Dispatches a click after the effect registered, so its timestamp is later than the registration. */
async function laterClick(target: Element) {
  await new Promise((resolve) => setTimeout(resolve, 5));
  act(() => {
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true, cancelable: true }));
  });
}

describe("useInspectorOutsideClick", () => {
  function setup(open: Partial<InspectorOpenState>) {
    const dismissProperty = vi.fn();
    const setProject = vi.fn();
    const hook = renderHook(
      (state: Partial<InspectorOpenState>) =>
        useInspectorOutsideClick(dismissProperty, setProject, state.projectInspectorOpen ?? false, {
          ...CLOSED,
          ...state,
        }),
      { initialProps: open },
    );
    return { dismissProperty, setProject, ...hook };
  }

  it("dismissAllInspectors closes property inspectors and the project inspector", () => {
    const { result, dismissProperty, setProject } = setup({});
    act(() => result.current());
    expect(dismissProperty).toHaveBeenCalledTimes(1);
    expect(setProject).toHaveBeenCalledWith(false);
  });

  it("dismisses on an outside click while an inspector is open", async () => {
    const { dismissProperty, setProject } = setup({ selectedTaskId: "t1" });
    await laterClick(document.body);
    expect(dismissProperty).toHaveBeenCalledTimes(1);
    expect(setProject).toHaveBeenCalledWith(false);
  });

  it("arms the listener for each kind of open state", async () => {
    const states: Partial<InspectorOpenState>[] = [
      { selectedDependencyIndex: 0 },
      { selectedDividerIndex: 0 },
      { selectedVerticalSeparatorIndex: 0 },
      { selectedSequenceParticipantId: "p" },
      { selectedSequenceMessageId: "m" },
      { selectedSequenceStructureId: "s" },
      { selectedUseCaseObjectId: "u" },
      { selectedClassObjectId: "c" },
      { selectedActivityObjectId: "a" },
      { projectInspectorOpen: true },
      { useCaseSettingsOpen: true },
      { classSettingsOpen: true },
      { activitySettingsOpen: true },
      { c4SelectedKey: "k" },
      { c4SettingsOpen: true },
      { stateSelectedKey: "k" },
      { stateSettingsOpen: true },
    ];
    for (const open of states) {
      const { dismissProperty, unmount } = setup(open);
      await laterClick(document.body);
      expect(dismissProperty, JSON.stringify(open)).toHaveBeenCalledTimes(1);
      unmount();
    }
  });

  it("does not listen while nothing is open", async () => {
    const { dismissProperty } = setup({});
    await laterClick(document.body);
    expect(dismissProperty).not.toHaveBeenCalled();
  });

  it("ignores clicks inside the inspector, on triggers and view controls, and prevented clicks", async () => {
    const { dismissProperty } = setup({ selectedTaskId: "t1" });
    document.body.innerHTML = `
      <aside class="task-inspector"><button id="inside">x</button></aside>
      <button id="trigger" data-inspector-trigger>t</button>
      <div data-view-control><span id="zoom">z</span></div>
      <div data-task-id="t2"><span id="bar">b</span></div>
      <div id="plain"></div>`;
    for (const id of ["inside", "trigger", "zoom", "bar"]) await laterClick(document.getElementById(id)!);
    expect(dismissProperty).not.toHaveBeenCalled();
    await laterClick(document.getElementById("plain")!);
    expect(dismissProperty).toHaveBeenCalledTimes(1);
    dismissProperty.mockClear();
    const prevent = (event: Event) => event.preventDefault();
    document.body.addEventListener("click", prevent);
    await laterClick(document.getElementById("plain")!);
    document.body.removeEventListener("click", prevent);
    expect(dismissProperty).not.toHaveBeenCalled();
  });

  it("ignores the click that opened the inspector (event stamped before registration)", () => {
    const { dismissProperty } = setup({ selectedTaskId: "t1" });
    const event = new MouseEvent("click", { bubbles: true });
    Object.defineProperty(event, "timeStamp", { value: 0 });
    act(() => {
      document.body.dispatchEvent(event);
    });
    expect(dismissProperty).not.toHaveBeenCalled();
  });

  it("treats a click whose composed path crosses an inspector as inside", async () => {
    const { dismissProperty } = setup({ selectedTaskId: "t1" });
    const host = document.createElement("div");
    host.className = "task-inspector";
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `<button id="deep">d</button>`;
    document.body.append(host);
    await laterClick(shadow.getElementById("deep")!);
    expect(dismissProperty).not.toHaveBeenCalled();
  });

  it("removes the listener when the inspector closes and on unmount", async () => {
    const { dismissProperty, unmount, rerender } = setup({ selectedTaskId: "t1" });
    rerender({});
    await laterClick(document.body);
    expect(dismissProperty).not.toHaveBeenCalled();
    rerender({ selectedTaskId: "t1" });
    unmount();
    await laterClick(document.body);
    fireEvent.click(document.body);
    expect(dismissProperty).not.toHaveBeenCalled();
  });
});
