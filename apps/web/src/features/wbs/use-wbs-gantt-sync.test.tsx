// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseGantt } from "@plantuml-studio/diagram-gantt";
import { parseWbs } from "@plantuml-studio/diagram-wbs";
import { useWbsGanttSync } from "./use-wbs-gantt-sync";
import { convertWbsToGantt } from "../../wbs-gantt";

type Options = Parameters<typeof useWbsGanttSync>[0];
type Doc = Options["activeDocument"];

const doc = (fields: Record<string, unknown>) => ({ id: "d", fileName: "x.pumlu", ...fields }) as unknown as Doc;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function wbsSide(
  wbsSource: string,
  ganttOverride?: (converted: ReturnType<typeof convertWbsToGantt>) => Record<string, unknown>,
) {
  const converted = convertWbsToGantt(wbsSource);
  const linkedGantt = doc({
    id: "gantt-tab",
    diagramKind: "gantt",
    source: converted.ganttSource,
    wbsGanttLinks: converted.links,
    wbsGanttDependencies: converted.dependencies,
    ...(ganttOverride?.(converted) ?? {}),
  });
  const tabsControls = { activeId: "wbs-tab", updateDocumentSource: vi.fn(), updateDocumentFormat: vi.fn() };
  const history = { canUndo: false, amendLast: vi.fn(() => true) };
  const fns = {
    refreshHistoryControls: vi.fn(),
    updateLinkedSource: vi.fn(),
    setInteractionMessage: vi.fn(),
  };
  const options = {
    activeId: "wbs-tab",
    tabsRef: { current: tabsControls },
    activeDocument: doc({ id: "wbs-tab", diagramKind: "wbs", source: wbsSource }),
    workspace: { source: wbsSource, diagramKind: "wbs" },
    wbsDocument: parseWbs(wbsSource),
    parseResult: { document: parseGantt("@startgantt\n@endgantt").document, diagnostics: [] },
    linkedGantt,
    linkedWbs: undefined,
    activeHistory: history,
    ...fns,
  } as unknown as Options;
  return { options, converted, linkedGantt, tabsControls, history, ...fns };
}

describe("useWbsGanttSync: WBS side", () => {
  const ALIASED =
    "@startwbs\n*(project) Project\n**(draft) Draft\n**(build) Build\ndraft -> build\nbuild -> draft\n@endwbs";

  it("reports dependency warnings after the debounce, keyed by relationship", () => {
    const { options } = wbsSide(ALIASED);
    const { result } = renderHook(() => useWbsGanttSync(options));
    expect(result.current.wbsDependencyWarnings.size).toBe(0);
    act(() => void vi.advanceTimersByTime(300));
    const warnings = [...result.current.wbsDependencyWarnings.values()];
    expect(warnings).toEqual(["Dependency build → draft would create a cycle."]);
  });

  it("gives no warnings without a linked Gantt or for another kind", () => {
    const { options } = wbsSide(ALIASED);
    const none = renderHook(() => useWbsGanttSync({ ...options, linkedGantt: undefined }));
    act(() => void vi.advanceTimersByTime(500));
    expect(none.result.current.wbsDependencyWarnings.size).toBe(0);
    const gantt = renderHook(() => useWbsGanttSync({ ...options, workspace: { source: "", diagramKind: "gantt" } }));
    act(() => void vi.advanceTimersByTime(500));
    expect(gantt.result.current.wbsDependencyWarnings.size).toBe(0);
  });

  it("synchronizes the Gantt schedule from the WBS after the pause", () => {
    const { options, updateLinkedSource, tabsControls, linkedGantt, setInteractionMessage } = wbsSide(ALIASED);
    renderHook(() => useWbsGanttSync(options));
    expect(updateLinkedSource).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(400));
    expect(updateLinkedSource).toHaveBeenCalledWith(
      linkedGantt,
      expect.stringContaining("@startgantt"),
      "gantt",
      "Synchronize schedule from linked WBS",
    );
    expect(tabsControls.updateDocumentSource).not.toHaveBeenCalled();
    expect(setInteractionMessage).toHaveBeenCalledWith(expect.stringContaining("would create a cycle"));
  });

  it("updates the stored links when the conversion changes them", () => {
    const { options, tabsControls } = wbsSide(ALIASED, () => ({ wbsGanttDependencies: [] }));
    renderHook(() => useWbsGanttSync(options));
    act(() => void vi.advanceTimersByTime(400));
    expect(tabsControls.updateDocumentFormat).toHaveBeenCalledWith("gantt-tab", {
      wbsGanttLinks: expect.any(Array),
      wbsGanttDependencies: expect.any(Array),
    });
  });

  it("leaves the stored links alone when nothing changed", () => {
    const { options, tabsControls } = wbsSide("@startwbs\n*(project) Project\n**(draft) Draft\n@endwbs");
    renderHook(() => useWbsGanttSync(options));
    act(() => void vi.advanceTimersByTime(400));
    expect(tabsControls.updateDocumentFormat).not.toHaveBeenCalled();
  });

  it("folds generated aliases into the last edit and refreshes the history controls", () => {
    const bare = "@startwbs\n* Project\n** Draft\n@endwbs";
    const { options, history, tabsControls, refreshHistoryControls } = wbsSide(ALIASED, (converted) => ({
      source: converted.ganttSource,
    }));
    const scenario = {
      ...options,
      workspace: { source: bare, diagramKind: "wbs" },
      wbsDocument: parseWbs(bare),
    } as Options;
    renderHook(() => useWbsGanttSync(scenario));
    act(() => void vi.advanceTimersByTime(400));
    expect(history.amendLast).toHaveBeenCalledWith(bare, expect.stringContaining("(project)"));
    expect(tabsControls.updateDocumentSource).toHaveBeenCalledWith(
      "wbs-tab",
      expect.stringContaining("(project)"),
      "wbs",
    );
    expect(refreshHistoryControls).toHaveBeenCalledOnce();
  });

  it("leaves the source alone after an undo, so the history stays valid", () => {
    const bare = "@startwbs\n* Project\n** Draft\n@endwbs";
    const { options, tabsControls, updateLinkedSource } = wbsSide(ALIASED);
    const scenario = {
      ...options,
      workspace: { source: bare, diagramKind: "wbs" },
      wbsDocument: parseWbs(bare),
      activeHistory: { canUndo: true, amendLast: vi.fn(() => false) },
    } as Options;
    renderHook(() => useWbsGanttSync(scenario));
    act(() => void vi.advanceTimersByTime(400));
    expect(tabsControls.updateDocumentSource).not.toHaveBeenCalled();
    expect(updateLinkedSource).not.toHaveBeenCalled();
  });

  it("does not synchronize when the links are not generated aliases or the WBS has errors", () => {
    const manual = wbsSide(ALIASED, () => ({ wbsGanttLinks: [{ wbsAlias: "project", ganttAlias: "custom" }] }));
    renderHook(() => useWbsGanttSync(manual.options));
    const broken = wbsSide(ALIASED);
    renderHook(() =>
      useWbsGanttSync({
        ...broken.options,
        wbsDocument: { ...broken.options.wbsDocument, diagnostics: [{ severity: "error" }] } as never,
      }),
    );
    act(() => void vi.advanceTimersByTime(500));
    expect(manual.updateLinkedSource).not.toHaveBeenCalled();
    expect(broken.updateLinkedSource).not.toHaveBeenCalled();
  });

  it("cancels a pending synchronization on unmount", () => {
    const { options, updateLinkedSource } = wbsSide(ALIASED);
    const { unmount } = renderHook(() => useWbsGanttSync(options));
    unmount();
    act(() => void vi.advanceTimersByTime(500));
    expect(updateLinkedSource).not.toHaveBeenCalled();
  });
});

describe("useWbsGanttSync: Gantt side", () => {
  const WBS = "@startwbs\n*(project) Project\n**(design) Design\n@endwbs";

  function ganttSide(ganttSource: string, options: { diagnostics?: unknown[]; links?: unknown } = {}) {
    const converted = convertWbsToGantt(WBS);
    const linkedWbs = doc({ id: "wbs-doc", diagramKind: "wbs", source: converted.wbsSource });
    const updateLinkedSource = vi.fn();
    const parsed = parseGantt(ganttSource);
    const hookOptions = {
      activeId: "gantt-tab",
      tabsRef: { current: {} },
      activeDocument: doc({
        id: "gantt-tab",
        diagramKind: "gantt",
        source: ganttSource,
        wbsGanttLinks: options.links ?? converted.links,
      }),
      workspace: { source: ganttSource, diagramKind: "gantt" },
      wbsDocument: parseWbs(""),
      parseResult: { document: parsed.document, diagnostics: options.diagnostics ?? parsed.diagnostics },
      linkedGantt: undefined,
      linkedWbs,
      activeHistory: { canUndo: false, amendLast: vi.fn() },
      refreshHistoryControls: vi.fn(),
      updateLinkedSource,
      setInteractionMessage: vi.fn(),
    } as unknown as Options;
    return { hookOptions, updateLinkedSource, linkedWbs, converted };
  }

  it("flows a renamed Gantt task back into the WBS label, dropping the indent arrows", () => {
    const { converted } = ganttSide("");
    const renamed = converted.ganttSource.replace("[Design]", "[↳ Detailed design]");
    const { hookOptions, updateLinkedSource, linkedWbs } = ganttSide(renamed);
    renderHook(() => useWbsGanttSync(hookOptions));
    act(() => void vi.advanceTimersByTime(400));
    expect(updateLinkedSource).toHaveBeenCalledOnce();
    const [target, next, kind, description] = updateLinkedSource.mock.calls[0]!;
    expect(target).toBe(linkedWbs);
    expect(kind).toBe("wbs");
    expect(description).toBe("Synchronize names from linked Gantt");
    expect(next).toContain("**(design) Detailed design");
    expect(next).toContain("*(project) Project");
  });

  it("keeps the WBS text when the names already match", () => {
    const { converted } = ganttSide("");
    const { hookOptions, updateLinkedSource, linkedWbs } = ganttSide(converted.ganttSource);
    renderHook(() => useWbsGanttSync(hookOptions));
    act(() => void vi.advanceTimersByTime(400));
    expect(updateLinkedSource.mock.calls[0]![1]).toBe(linkedWbs.source);
  });

  it("skips links whose task or node is gone", () => {
    const { converted } = ganttSide("");
    const { hookOptions, updateLinkedSource, linkedWbs } = ganttSide(converted.ganttSource, {
      links: [
        { wbsAlias: "design", ganttAlias: "wbs_missing" },
        { wbsAlias: "missing", ganttAlias: "wbs_design" },
      ],
    });
    renderHook(() => useWbsGanttSync(hookOptions));
    act(() => void vi.advanceTimersByTime(400));
    expect(updateLinkedSource.mock.calls[0]![1]).toBe(linkedWbs.source);
  });

  it("waits while the Gantt has errors, and without links or a linked WBS", () => {
    const { converted } = ganttSide("");
    const errored = ganttSide(converted.ganttSource, { diagnostics: [{ severity: "error" }] });
    renderHook(() => useWbsGanttSync(errored.hookOptions));
    const unlinked = ganttSide(converted.ganttSource, { links: [] });
    renderHook(() => useWbsGanttSync(unlinked.hookOptions));
    const noWbs = ganttSide(converted.ganttSource);
    renderHook(() => useWbsGanttSync({ ...noWbs.hookOptions, linkedWbs: undefined }));
    act(() => void vi.advanceTimersByTime(500));
    expect(errored.updateLinkedSource).not.toHaveBeenCalled();
    expect(unlinked.updateLinkedSource).not.toHaveBeenCalled();
    expect(noWbs.updateLinkedSource).not.toHaveBeenCalled();
  });
});
