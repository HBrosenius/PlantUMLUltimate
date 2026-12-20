// @vitest-environment jsdom

import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { parseGantt } from "@plantuml-studio/diagram-gantt";
import type { DependencyInspectorValue } from "../../DependencyInspector";
import { useGanttDependencyActions } from "./use-gantt-dependency-actions";

const SOURCE = `@startgantt
-- Phase one --
[A] as [a] lasts 2 days
[B] as [b] lasts 3 days
[B] starts at [A]'s end
Separator just 2 days after [A]'s end
@endgantt`;

const PLAIN = "@startgantt\n[A] lasts 2 days\n[B] lasts 3 days\n@endgantt";

interface Overrides {
  source?: string;
  dependency?: number;
  divider?: number;
  separator?: number;
  commitOk?: boolean;
  confirm?: boolean;
}

function setup(over: Overrides = {}) {
  const source = over.source ?? SOURCE;
  const document = parseGantt(source).document;
  const fns = {
    commit: vi.fn((_source: string, _description: string) => over.commitOk ?? true),
    closeAddDivider: vi.fn(),
    selectDependency: vi.fn(),
    selectDivider: vi.fn(),
    selectVerticalSeparator: vi.fn(),
    report: vi.fn(),
    confirmDelete: vi.fn(() => over.confirm ?? true),
  };
  const { result } = renderHook(() =>
    useGanttDependencyActions({
      source,
      document,
      selectedDependency: over.dependency === undefined ? undefined : document.dependencies[over.dependency],
      selectedDependencyIndex: over.dependency,
      selectedDividerIndex: over.divider,
      selectedVerticalSeparatorIndex: over.separator,
      ...fns,
    }),
  );
  return { actions: result.current, ...fns, committed: () => fns.commit.mock.calls[0]![0] as string };
}

describe("useGanttDependencyActions", () => {
  describe("addDivider", () => {
    it("inserts a horizontal divider before a task", () => {
      const { actions, committed, commit, closeAddDivider, report } = setup({ source: PLAIN });
      actions.addDivider({ kind: "horizontal", label: " Delivery ", beforeTaskId: "b" });
      expect(committed()).toContain("-- Delivery --\n[B] lasts 3 days");
      expect(commit).toHaveBeenCalledWith(expect.any(String), "Add divider Delivery");
      expect(closeAddDivider).toHaveBeenCalledOnce();
      expect(report).toHaveBeenCalledWith("Added divider Delivery");
    });

    it("inserts the divider on its own line before a task with an inline alias", () => {
      const { actions, committed } = setup();
      actions.addDivider({ kind: "horizontal", label: "Delivery", beforeTaskId: "b" });
      expect(committed()).toContain("-- Delivery --\n[B] as [b] lasts 3 days");
    });

    it("appends the divider when no task is named", () => {
      const { actions, committed } = setup();
      actions.addDivider({ kind: "horizontal", label: "End", beforeTaskId: "" });
      expect(committed()).toMatch(/after \[A\]'s end\n-- End --\n@endgantt$/);
    });

    it("inserts the divider on its own line before an aliased task with an inline starts clause", () => {
      const source = "@startgantt\n[A] lasts 2 days\n[B] as [b] starts 2026-09-01 and lasts 3 days\n@endgantt";
      const { actions, committed } = setup({ source });
      actions.addDivider({ kind: "horizontal", label: "Delivery", beforeTaskId: "b" });
      expect(committed()).toContain("\n-- Delivery --\n[B] as [b] starts 2026-09-01 and lasts 3 days");
    });

    it("adds a vertical separator", () => {
      const { actions, committed, commit, report } = setup();
      actions.addDivider({ kind: "vertical", taskLabel: "B", anchor: "start", offset: 1, direction: "before" });
      expect(committed()).toContain("Separator just 1 day before [B]'s start");
      expect(commit).toHaveBeenCalledWith(expect.any(String), "Add vertical separator");
      expect(report).toHaveBeenCalledWith("Added vertical separator");
    });

    it("keeps the dialog open when the commit is refused", () => {
      const { actions, closeAddDivider, report } = setup({ commitOk: false });
      actions.addDivider({ kind: "horizontal", label: "X", beforeTaskId: "a" });
      actions.addDivider({ kind: "vertical", taskLabel: "A", anchor: "end", offset: 1, direction: "after" });
      expect(closeAddDivider).not.toHaveBeenCalled();
      expect(report).not.toHaveBeenCalled();
    });

    it("reports why a divider cannot be added", () => {
      const { actions, commit, report } = setup({ source: "just text" });
      actions.addDivider({ kind: "horizontal", label: "X", beforeTaskId: "" });
      actions.addDivider({ kind: "vertical", taskLabel: "A", anchor: "end", offset: 1, direction: "after" });
      expect(commit).not.toHaveBeenCalled();
      expect(report).toHaveBeenCalledTimes(2);
    });
  });

  describe("reorderDiagramDivider", () => {
    it("moves the divider before a task", () => {
      const { actions, committed, report } = setup();
      actions.reorderDiagramDivider(0, "b");
      expect(committed()).toContain("[A] as [a] lasts 2 days\n-- Phase one --\n[B]");
      expect(report).toHaveBeenCalledWith("Moved Phase one before B");
    });

    it("moves the divider to the end when no task is given", () => {
      const { actions, report } = setup();
      actions.reorderDiagramDivider(0);
      expect(report).toHaveBeenCalledWith("Moved Phase one to the end");
    });

    it("ignores a missing divider and a refused commit", () => {
      const missing = setup();
      missing.actions.reorderDiagramDivider(5, "b");
      expect(missing.commit).not.toHaveBeenCalled();
      const refused = setup({ commitOk: false });
      refused.actions.reorderDiagramDivider(0, "b");
      expect(refused.report).not.toHaveBeenCalled();
    });
  });

  describe("divider inspector", () => {
    it("renames the selected divider", () => {
      const { actions, committed, commit, report } = setup({ divider: 0 });
      actions.applyDividerInspector(" Delivery ");
      expect(committed()).toContain("-- Delivery --");
      expect(commit).toHaveBeenCalledWith(expect.any(String), "Rename divider Phase one");
      expect(report).toHaveBeenCalledWith("Renamed divider to Delivery");
    });

    it("does nothing without a valid selection", () => {
      const none = setup();
      none.actions.applyDividerInspector("x");
      const stale = setup({ divider: 9 });
      stale.actions.applyDividerInspector("x");
      expect(none.commit).not.toHaveBeenCalled();
      expect(stale.commit).not.toHaveBeenCalled();
    });

    it("stays quiet when the commit is refused", () => {
      const { actions, report } = setup({ divider: 0, commitOk: false });
      actions.applyDividerInspector("x");
      expect(report).not.toHaveBeenCalled();
    });

    it("deletes the selected divider after confirmation", () => {
      const { actions, committed, confirmDelete, selectDivider, report } = setup({ divider: 0 });
      actions.deleteSelectedDivider();
      expect(confirmDelete).toHaveBeenCalledWith("Delete divider “Phase one”?");
      expect(committed()).not.toContain("Phase one");
      expect(selectDivider).toHaveBeenCalledWith(undefined);
      expect(report).toHaveBeenCalledWith("Deleted divider Phase one");
    });

    it("keeps the divider when the user declines, nothing is selected or the commit is refused", () => {
      const declined = setup({ divider: 0, confirm: false });
      declined.actions.deleteSelectedDivider();
      expect(declined.commit).not.toHaveBeenCalled();
      const none = setup();
      none.actions.deleteSelectedDivider();
      expect(none.confirmDelete).not.toHaveBeenCalled();
      const refused = setup({ divider: 0, commitOk: false });
      refused.actions.deleteSelectedDivider();
      expect(refused.selectDivider).not.toHaveBeenCalled();
    });
  });

  describe("connectTasks", () => {
    it("writes a dependency between two tasks and commits it", () => {
      const { actions, commit } = setup({ source: "@startgantt\n[A] lasts 2 days\n[B] lasts 3 days\n@endgantt" });
      expect(actions.connectTasks("a", "b", "end", "start")).toBe(true);
      expect(commit).toHaveBeenCalledWith(
        expect.stringContaining("[B] starts at [A]'s end"),
        "Connect A's end to B's start",
      );
    });

    it("returns false for an unknown task or a refused commit", () => {
      const { actions, commit } = setup();
      expect(actions.connectTasks("a", "missing", "end", "start")).toBe(false);
      expect(actions.connectTasks("missing", "a", "end", "start")).toBe(false);
      expect(commit).not.toHaveBeenCalled();
      const refused = setup({ commitOk: false });
      expect(refused.actions.connectTasks("b", "a", "end", "start")).toBe(false);
    });

    it("reports the reason a connection is unavailable", () => {
      const { actions, report, commit } = setup();
      expect(actions.connectTasks("a", "a", "end", "start")).toBe(false);
      expect(report).toHaveBeenCalledWith(expect.any(String));
      expect(commit).not.toHaveBeenCalled();
    });
  });

  describe("deleteDependency", () => {
    it("removes the selected dependency and clears the selection", () => {
      const { actions, committed, commit, selectDependency } = setup({ dependency: 0 });
      actions.deleteDependency();
      expect(commit).toHaveBeenCalledWith(expect.any(String), "Delete dependency");
      expect(committed()).not.toContain("[B] starts at [A]'s end");
      expect(selectDependency).toHaveBeenCalledWith(undefined);
    });

    it("does nothing without a selection, and keeps it when the commit is refused", () => {
      const none = setup();
      none.actions.deleteDependency();
      expect(none.commit).not.toHaveBeenCalled();
      const refused = setup({ dependency: 0, commitOk: false });
      refused.actions.deleteDependency();
      expect(refused.selectDependency).not.toHaveBeenCalled();
    });
  });

  describe("applyDependencyInspector", () => {
    const value = (over: Partial<DependencyInspectorValue> = {}): DependencyInspectorValue => ({
      predecessorId: "a",
      successorId: "b",
      relation: "start-after-end",
      offset: 2,
      direction: "after",
      color: " red ",
      lineStyle: "dashed",
      note: "",
      notePosition: "bottom",
      ...over,
    });

    it("rewrites the dependency with its offset, colour and style as one commit", () => {
      const { actions, committed, commit, report } = setup({ dependency: 0 });
      actions.applyDependencyInspector(value());
      expect(commit).toHaveBeenCalledWith(expect.any(String), "Update dependency");
      expect(committed()).toContain("[b] starts 2 days after [a]'s end");
      expect(committed()).toMatch(/red/);
      expect(report).toHaveBeenCalledWith("Updated dependency");
    });

    it("adds a note in the same commit", () => {
      const { actions, committed } = setup({ dependency: 0 });
      actions.applyDependencyInspector(value({ note: "Handover", color: "" }));
      expect(committed()).toContain("Handover");
    });

    it("ignores a missing dependency, or a task that is gone", () => {
      const none = setup();
      none.actions.applyDependencyInspector(value());
      const gone = setup({ dependency: 0 });
      gone.actions.applyDependencyInspector(value({ successorId: "ghost" }));
      gone.actions.applyDependencyInspector(value({ predecessorId: "ghost" }));
      expect(none.commit).not.toHaveBeenCalled();
      expect(gone.commit).not.toHaveBeenCalled();
    });

    it("stays quiet when the commit is refused", () => {
      const { actions, report } = setup({ dependency: 0, commitOk: false });
      actions.applyDependencyInspector(value());
      expect(report).not.toHaveBeenCalled();
    });
  });

  describe("vertical separators", () => {
    it("updates the selected separator", () => {
      const { actions, committed, commit, report } = setup({ separator: 0 });
      actions.applyVerticalSeparatorInspector({ taskLabel: "B", anchor: "start", offset: 1, direction: "before" });
      expect(committed()).toContain("Separator just 1 day before [B]'s start");
      expect(commit).toHaveBeenCalledWith(expect.any(String), "Update vertical separator");
      expect(report).toHaveBeenCalledWith("Updated vertical separator");
    });

    it("does nothing without a selection", () => {
      const { actions, commit } = setup();
      actions.applyVerticalSeparatorInspector({ taskLabel: "B", anchor: "start", offset: 1, direction: "before" });
      expect(commit).not.toHaveBeenCalled();
    });

    it("deletes the selected separator after confirmation", () => {
      const { actions, committed, confirmDelete, selectVerticalSeparator, report } = setup({ separator: 0 });
      actions.deleteSelectedVerticalSeparator();
      expect(confirmDelete).toHaveBeenCalledWith("Delete this vertical separator?");
      expect(committed()).not.toContain("Separator just");
      expect(selectVerticalSeparator).toHaveBeenCalledWith(undefined);
      expect(report).toHaveBeenCalledWith("Deleted vertical separator");
    });

    it("keeps the separator when declined, unselected or refused", () => {
      const declined = setup({ separator: 0, confirm: false });
      declined.actions.deleteSelectedVerticalSeparator();
      expect(declined.commit).not.toHaveBeenCalled();
      const none = setup();
      none.actions.deleteSelectedVerticalSeparator();
      expect(none.confirmDelete).not.toHaveBeenCalled();
      const refused = setup({ separator: 0, commitOk: false });
      refused.actions.deleteSelectedVerticalSeparator();
      expect(refused.selectVerticalSeparator).not.toHaveBeenCalled();
    });
  });
});
