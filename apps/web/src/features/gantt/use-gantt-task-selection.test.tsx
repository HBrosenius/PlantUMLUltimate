// @vitest-environment jsdom

import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseGantt } from "@plantuml-studio/diagram-gantt";
import { useGanttTaskSelection } from "./use-gantt-task-selection";

const SOURCE = `@startgantt
Project starts 2026-10-05
[Design] as [design] starts 2026-10-05
[Design] as [design] lasts 3 days
[Build] as [build] starts 2026-10-08
[Build] as [build] lasts 5 days
[Test] as [test] lasts 2 days
@endgantt`;

afterEach(() => vi.unstubAllGlobals());

interface Overrides {
  source?: string;
  diagramKind?: string;
  selectedTaskId?: string;
  selectedTaskIds?: string[];
  clipboard?: string;
  commitOk?: boolean;
}

function setup(over: Overrides = {}) {
  const source = over.source ?? SOURCE;
  const taskClipboard = { current: over.clipboard };
  const fns = {
    setSelectedTaskId: vi.fn(),
    setExtraSelectedTaskIds: vi.fn(),
    setResourcePanelOpen: vi.fn(),
    setProjectInspectorOpen: vi.fn(),
    setSelectedDividerIndex: vi.fn(),
    setFocusNoteTaskId: vi.fn(),
    setSelectionRequest: vi.fn(),
    rememberSelectedTask: vi.fn(),
    commitGeneratedSource: vi.fn(() => over.commitOk ?? true),
    setInteractionMessage: vi.fn(),
  };
  const { result } = renderHook(() =>
    useGanttTaskSelection({
      source,
      diagramKind: over.diagramKind ?? "gantt",
      parseResult: parseGantt(source),
      selectedTaskId: over.selectedTaskId,
      selectedTaskIds: over.selectedTaskIds ?? (over.selectedTaskId ? [over.selectedTaskId] : []),
      taskClipboard,
      ...fns,
    }),
  );
  return { actions: result.current, taskClipboard, ...fns };
}

describe("useGanttTaskSelection", () => {
  describe("selectTask", () => {
    it("selects the task, resets the other selections and asks to reveal its declaration", () => {
      const { actions, ...fns } = setup();
      actions.selectTask("build");
      expect(fns.setExtraSelectedTaskIds).toHaveBeenCalledWith([]);
      expect(fns.setResourcePanelOpen).toHaveBeenCalledWith(false);
      expect(fns.setProjectInspectorOpen).toHaveBeenCalledWith(false);
      expect(fns.setSelectedTaskId).toHaveBeenCalledWith("build");
      expect(fns.setSelectedDividerIndex).toHaveBeenCalledWith(undefined);
      expect(fns.setFocusNoteTaskId).toHaveBeenCalledWith(undefined);
      expect(fns.rememberSelectedTask).toHaveBeenCalledWith("build");
      const range = fns.setSelectionRequest.mock.calls[0]![0] as { from: number; to: number };
      expect(SOURCE.slice(range.from, range.to)).toContain("[Build]");
    });

    it("ignores an unknown task", () => {
      const { actions, ...fns } = setup();
      actions.selectTask("nope");
      expect(fns.setSelectedTaskId).not.toHaveBeenCalled();
      expect(fns.setSelectionRequest).not.toHaveBeenCalled();
    });
  });

  describe("toggleTaskSelection", () => {
    it("selects normally when nothing is selected, and ignores unknown tasks", () => {
      const { actions, ...fns } = setup();
      actions.toggleTaskSelection("nope");
      expect(fns.setSelectedTaskId).not.toHaveBeenCalled();
      actions.toggleTaskSelection("design");
      expect(fns.setSelectedTaskId).toHaveBeenCalledWith("design");
    });

    it("adds and removes an extra task through the state updater", () => {
      const { actions, setExtraSelectedTaskIds } = setup({ selectedTaskId: "design" });
      actions.toggleTaskSelection("build");
      const update = setExtraSelectedTaskIds.mock.calls[0]![0] as (current: string[]) => string[];
      expect(update([])).toEqual(["build"]);
      expect(update(["build", "test"])).toEqual(["test"]);
    });

    it("hands the primary role to the next task when the primary is toggled off", () => {
      const { actions, ...fns } = setup({ selectedTaskId: "design", selectedTaskIds: ["design", "build", "test"] });
      actions.toggleTaskSelection("design");
      expect(fns.setSelectedTaskId).toHaveBeenCalledWith("build");
      expect(fns.setExtraSelectedTaskIds).toHaveBeenLastCalledWith(["test"]);
    });

    it("keeps a lone primary selected", () => {
      const { actions, ...fns } = setup({ selectedTaskId: "design" });
      actions.toggleTaskSelection("design");
      expect(fns.setSelectedTaskId).not.toHaveBeenCalled();
      expect(fns.setExtraSelectedTaskIds).not.toHaveBeenCalled();
    });
  });

  describe("applyBulkTaskChange", () => {
    const result = {
      source: "next",
      applied: ["design"],
      skipped: [{ id: "x", label: "Test", reason: "no explicit date." }],
    };

    it("commits, then reports with the skipped tasks", () => {
      const { actions, commitGeneratedSource, setInteractionMessage, setSelectedTaskId } = setup();
      actions.applyBulkTaskChange("Moved", result);
      expect(commitGeneratedSource).toHaveBeenCalledWith("next", "Moved 1 tasks");
      expect(setInteractionMessage).toHaveBeenCalledWith("Moved 1 task · skipped Test (no explicit date)");
      expect(setSelectedTaskId).not.toHaveBeenCalled();
    });

    it("clears the selection when asked not to keep it", () => {
      const { actions, setSelectedTaskId } = setup();
      actions.applyBulkTaskChange("Deleted", result, false);
      expect(setSelectedTaskId).toHaveBeenCalledWith(undefined);
    });

    it("does not report when the commit is refused", () => {
      const { actions, setInteractionMessage, setSelectedTaskId } = setup({ commitOk: false });
      actions.applyBulkTaskChange("Deleted", result, false);
      expect(setInteractionMessage).not.toHaveBeenCalled();
      expect(setSelectedTaskId).not.toHaveBeenCalled();
    });

    it("skips the commit when nothing applied but still explains why", () => {
      const { actions, commitGeneratedSource, setInteractionMessage } = setup();
      actions.applyBulkTaskChange("Moved", { ...result, applied: [] });
      expect(commitGeneratedSource).not.toHaveBeenCalled();
      expect(setInteractionMessage).toHaveBeenCalledWith(expect.stringContaining("Moved 0 tasks"));
    });
  });

  describe("copySelectedTasks", () => {
    it("keeps the lines in the clipboard ref, the system clipboard and says so", () => {
      const writeText = vi.fn(() => Promise.resolve());
      vi.stubGlobal("navigator", { clipboard: { writeText } });
      const { actions, taskClipboard, setInteractionMessage } = setup({
        selectedTaskId: "design",
        selectedTaskIds: ["design", "build"],
      });
      actions.copySelectedTasks();
      expect(taskClipboard.current).toContain("[Design] as [design] lasts 3 days");
      expect(taskClipboard.current).toContain("[Build]");
      expect(writeText).toHaveBeenCalledWith(taskClipboard.current);
      expect(setInteractionMessage).toHaveBeenCalledWith(expect.stringContaining("Copied 2 tasks"));
    });

    it("uses the singular for one task and survives a missing or failing clipboard", async () => {
      vi.stubGlobal("navigator", { clipboard: { writeText: () => Promise.reject(new Error("denied")) } });
      const first = setup({ selectedTaskId: "design" });
      first.actions.copySelectedTasks();
      expect(first.setInteractionMessage).toHaveBeenCalledWith(expect.stringContaining("Copied 1 task ·"));
      await Promise.resolve();
      vi.stubGlobal("navigator", {});
      const second = setup({ selectedTaskId: "design" });
      expect(() => second.actions.copySelectedTasks()).not.toThrow();
    });

    it("copies nothing for an empty selection", () => {
      const { actions, taskClipboard, setInteractionMessage } = setup();
      actions.copySelectedTasks();
      expect(taskClipboard.current).toBeUndefined();
      expect(setInteractionMessage).not.toHaveBeenCalled();
    });
  });

  describe("pasteCopiedTasks", () => {
    const clipboard = "[Design] as [design] lasts 3 days";

    it("pastes renamed copies, selects the first and reports", () => {
      const { actions, commitGeneratedSource, setSelectedTaskId, setExtraSelectedTaskIds, setInteractionMessage } =
        setup({
          clipboard: `${clipboard}\n[Extra] as [extra] lasts 1 day`,
        });
      actions.pasteCopiedTasks();
      const [next, description] = commitGeneratedSource.mock.calls[0]! as unknown as [string, string];
      expect(description).toBe("Paste 2 tasks");
      expect(next).toContain("[design_copy] as [design_copy] lasts 3 days");
      expect(next).toContain("[extra_copy] as [extra_copy] lasts 1 day");
      expect(setSelectedTaskId).toHaveBeenCalledWith("design_copy");
      expect(setExtraSelectedTaskIds).toHaveBeenCalledWith(["extra_copy"]);
      expect(setInteractionMessage).toHaveBeenCalledWith("Pasted 2 tasks");
    });

    it("uses the singular for one pasted task", () => {
      const { actions, setInteractionMessage } = setup({ clipboard });
      actions.pasteCopiedTasks();
      expect(setInteractionMessage).toHaveBeenCalledWith("Pasted 1 task");
    });

    it("does nothing without clipboard text or outside a Gantt chart", () => {
      const empty = setup();
      empty.actions.pasteCopiedTasks();
      const wrongKind = setup({ clipboard, diagramKind: "wbs" });
      wrongKind.actions.pasteCopiedTasks();
      expect(empty.commitGeneratedSource).not.toHaveBeenCalled();
      expect(wrongKind.commitGeneratedSource).not.toHaveBeenCalled();
    });

    it("does nothing when the text holds no task or the commit is refused", () => {
      const noTask = setup({ clipboard: "just words" });
      noTask.actions.pasteCopiedTasks();
      expect(noTask.commitGeneratedSource).not.toHaveBeenCalled();
      const refused = setup({ clipboard, commitOk: false });
      refused.actions.pasteCopiedTasks();
      expect(refused.setSelectedTaskId).not.toHaveBeenCalled();
      expect(refused.setInteractionMessage).not.toHaveBeenCalled();
    });
  });

  describe("duplicateSelectedTasks", () => {
    it("commits the copies, selects them and reports", () => {
      const { actions, commitGeneratedSource, setSelectedTaskId, setExtraSelectedTaskIds, setInteractionMessage } =
        setup({
          selectedTaskId: "design",
          selectedTaskIds: ["design", "build"],
        });
      actions.duplicateSelectedTasks();
      expect(commitGeneratedSource).toHaveBeenCalledWith(expect.any(String), "Duplicate 2 tasks");
      const copies = [setSelectedTaskId.mock.calls[0]![0], ...(setExtraSelectedTaskIds.mock.calls[0]![0] as string[])];
      expect(copies).toHaveLength(2);
      for (const id of copies) expect(commitGeneratedSource.mock.calls[0]![0]).toContain(`[${id}]`);
      expect(setInteractionMessage).toHaveBeenCalledWith(expect.stringContaining("Duplicated 2 tasks"));
    });

    it("only explains when no task could be duplicated", () => {
      const { actions, commitGeneratedSource, setInteractionMessage } = setup();
      actions.duplicateSelectedTasks();
      expect(commitGeneratedSource).not.toHaveBeenCalled();
      expect(setInteractionMessage).toHaveBeenCalledWith("Duplicated 0 tasks");
    });

    it("selects nothing when the commit is refused", () => {
      const { actions, setSelectedTaskId, setInteractionMessage } = setup({
        selectedTaskId: "design",
        commitOk: false,
      });
      actions.duplicateSelectedTasks();
      expect(setSelectedTaskId).not.toHaveBeenCalled();
      expect(setInteractionMessage).not.toHaveBeenCalled();
    });
  });
});
