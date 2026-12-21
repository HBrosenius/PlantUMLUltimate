// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useViewModeState, type UseViewModeStateInputs } from "./use-view-mode-state";

type Listener = () => void;

function stubMatchMedia(matches: boolean) {
  const listeners = new Map<string, Set<Listener>>();
  const state = { matches };
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return state.matches;
    },
    media: query,
    addEventListener: (_: string, l: Listener) => {
      (listeners.get(query) ?? listeners.set(query, new Set()).get(query)!).add(l);
    },
    removeEventListener: (_: string, l: Listener) => listeners.get(query)?.delete(l),
  }));
  window.matchMedia = globalThis.matchMedia;
  return {
    set(value: boolean) {
      state.matches = value;
      for (const set of listeners.values()) for (const l of set) l();
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete (window as { matchMedia?: unknown }).matchMedia;
});

function setup(overrides: Partial<UseViewModeStateInputs> = {}) {
  const setWorkspace = vi.fn();
  const inputs: UseViewModeStateInputs = {
    activeId: "doc1",
    diagramKind: "gantt",
    source: "@startgantt\n@endgantt",
    viewMode: "split",
    setWorkspace,
    ...overrides,
  };
  const hook = renderHook((p: UseViewModeStateInputs) => useViewModeState(p), { initialProps: inputs });
  return { ...hook, setWorkspace, inputs };
}

describe("useViewModeState", () => {
  it("uses the persisted view mode on a wide screen and persists a selection", () => {
    stubMatchMedia(false);
    const { result, setWorkspace } = setup();
    expect(result.current.viewMode).toBe("split");
    expect(result.current.narrow).toBe(false);
    expect(result.current.mobileListActive).toBe(false);
    act(() => result.current.selectViewMode("code"));
    const updater = setWorkspace.mock.calls[0]![0] as (w: { viewMode: string }) => { viewMode: string };
    expect(updater({ viewMode: "split" }).viewMode).toBe("code");
  });

  it("shows the task view as split on a wide screen and leaves it when a mode is selected", () => {
    stubMatchMedia(false);
    const { result } = setup({ viewMode: "diagram" });
    act(() => result.current.setTaskViewDocument("doc1"));
    expect(result.current.taskViewActive).toBe(true);
    expect(result.current.viewMode).toBe("split");
    act(() => result.current.setTaskTableInspector(true));
    act(() => result.current.selectViewMode("diagram"));
    expect(result.current.taskViewActive).toBe(false);
    expect(result.current.taskTableInspector).toBe(false);
    expect(result.current.viewMode).toBe("diagram");
  });

  it("does not treat the task view of another document, or of a non-Gantt diagram, as active", () => {
    stubMatchMedia(false);
    const { result, rerender, inputs } = setup();
    act(() => result.current.setTaskViewDocument("other"));
    expect(result.current.taskViewActive).toBe(false);
    act(() => result.current.setTaskViewDocument("doc1"));
    rerender({ ...inputs, diagramKind: "sequence" });
    expect(result.current.taskViewActive).toBe(false);
  });

  it("on a narrow screen maps the task view panes to code (table) and diagram (chart)", () => {
    stubMatchMedia(true);
    const { result } = setup();
    expect(result.current.tasksNarrow).toBe(true);
    act(() => result.current.setTaskViewDocument("doc1"));
    expect(result.current.viewMode).toBe("code");
    act(() => result.current.setTaskTablePane("chart"));
    expect(result.current.viewMode).toBe("diagram");
  });

  it("follows the media query when the screen width changes", () => {
    const media = stubMatchMedia(false);
    const { result } = setup();
    expect(result.current.tasksNarrow).toBe(false);
    act(() => media.set(true));
    expect(result.current.tasksNarrow).toBe(true);
    expect(result.current.narrow).toBe(true);
  });

  it("shows the phone work list for kinds that have one, until the diagram is chosen", () => {
    stubMatchMedia(true);
    const { result } = setup({ viewMode: "split" });
    expect(result.current.mobileSupported).toBe(true);
    expect(result.current.mobileListActive).toBe(true);
    expect(result.current.viewMode).toBe("code");
    act(() => result.current.selectViewMode("diagram"));
    expect(result.current.mobileListActive).toBe(false);
    expect(result.current.viewMode).toBe("diagram");
  });

  it("opens the work list from the mobile sheet even on a wide screen", () => {
    stubMatchMedia(false);
    const { result } = setup({ viewMode: "diagram" });
    expect(result.current.mobileListActive).toBe(false);
    act(() => result.current.setMobileSheetOpen(true));
    expect(result.current.mobileSupported).toBe(true);
    expect(result.current.mobileListActive).toBe(true);
    expect(result.current.viewMode).toBe("code");
  });

  it("only exposes a mobile reveal that matches the active document, kind and source", () => {
    stubMatchMedia(false);
    const { result, rerender, inputs } = setup();
    const reveal = { documentId: "doc1", kind: "gantt" as const, id: "t1", source: inputs.source };
    act(() => result.current.setMobileReveal(reveal));
    expect(result.current.mobileRevealActive).toEqual(reveal);
    rerender({ ...inputs, source: "changed" });
    expect(result.current.mobileRevealActive).toBeUndefined();
    rerender({ ...inputs, activeId: "doc2" });
    expect(result.current.mobileRevealActive).toBeUndefined();
    act(() => result.current.selectViewMode("code"));
    rerender(inputs);
    expect(result.current.mobileRevealActive).toBeUndefined();
  });

  it("keeps viewModeRef current and survives a missing matchMedia", () => {
    const { result } = setup();
    expect(result.current.tasksNarrow).toBe(false);
    expect(result.current.viewModeRef.current).toBe(result.current.viewMode);
  });
});
