// @vitest-environment jsdom

import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseWbs } from "@plantuml-studio/diagram-wbs";
import { useWbsGanttLinkActions } from "./use-wbs-gantt-link-actions";
import { convertWbsToGantt } from "../../wbs-gantt";

const WBS = "@startwbs\n*(project) Project\n**(design) Design\n**(build) Build\n@endwbs";

const DESIGN_ID = parseWbs(WBS).nodes.find((node) => node.label === "Design")!.id;

type Options = Parameters<typeof useWbsGanttLinkActions>[0];
type Doc = Options["activeDocument"];

function makeDoc(overrides: Record<string, unknown>): Doc {
  return { id: "doc", diagramKind: "wbs", source: "", fileName: "plan.pumlu", ...overrides } as unknown as Doc;
}

function setup(
  over: { wbs?: string; gantt?: Doc; wbsDoc?: Doc; activeKind?: "wbs" | "gantt"; commitOk?: boolean } = {},
) {
  const wbsSource = over.wbs ?? WBS;
  const tabs = {
    activeId: "wbs-tab",
    documents: over.gantt ? [over.gantt] : [],
    updateDocumentFormat: vi.fn(),
    activateDocument: vi.fn(),
    addDocument: vi.fn(),
  };
  const updateLinkedSource = vi.fn();
  const commitGeneratedSource = vi.fn(() => over.commitOk ?? true);
  const setInteractionMessage = vi.fn();
  const setSelectedTaskId = vi.fn();
  const setPendingProjectWbsSelection = vi.fn();
  const activeDocument =
    over.activeKind === "gantt" ? (over.gantt as Doc) : makeDoc({ id: "wbs-tab", source: wbsSource });
  const options = {
    tabs,
    activeDocument,
    workspace: {
      source: over.activeKind === "gantt" ? (over.gantt as { source: string }).source : wbsSource,
      fileName: "plan.pumlu",
      diagramKind: over.activeKind ?? "wbs",
    },
    wbsDocument: parseWbs(wbsSource),
    linkedGantt: over.activeKind === "gantt" ? undefined : over.gantt,
    linkedWbs: over.activeKind === "gantt" ? over.wbsDoc : undefined,
    updateLinkedSource,
    commitGeneratedSource,
    setInteractionMessage,
    setSelectedTaskId,
    setPendingProjectWbsSelection,
  } as unknown as Options;
  const { result } = renderHook(() => useWbsGanttLinkActions(options));
  return {
    actions: result.current,
    tabs,
    updateLinkedSource,
    commitGeneratedSource,
    setInteractionMessage,
    setSelectedTaskId,
    setPendingProjectWbsSelection,
  };
}

function linkedGanttDoc() {
  const converted = convertWbsToGantt(WBS);
  return {
    converted,
    gantt: makeDoc({
      id: "gantt-tab",
      diagramKind: "gantt",
      source: converted.ganttSource,
      wbsGanttLinks: converted.links,
      wbsGanttDependencies: converted.dependencies,
      linkedWbsDocumentId: "wbs-tab",
    }),
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("useWbsGanttLinkActions", () => {
  describe("convertCurrentWbs", () => {
    it("creates a linked Gantt tab with an alias-bearing WBS when none exists", () => {
      const { actions, tabs, updateLinkedSource, setInteractionMessage } = setup();
      actions.convertCurrentWbs();
      expect(updateLinkedSource).toHaveBeenCalledWith(
        { id: "wbs-tab", source: WBS },
        expect.stringContaining("@startwbs"),
        "wbs",
        "Add WBS aliases for Gantt",
      );
      const added = tabs.addDocument.mock.calls[0]![0];
      expect(added).toMatchObject({
        diagramKind: "gantt",
        fileName: "plan-schedule.pumlu",
        dirty: true,
        linkedWbsDocumentId: "wbs-tab",
      });
      expect(added.ganttSource ?? added.source).toContain("@startgantt");
      expect(added.wbsGanttLinks).toHaveLength(3);
      expect(setInteractionMessage).toHaveBeenCalledWith("Linked 3 WBS nodes to Gantt entries");
    });

    it("updates and activates the linked Gantt when one exists", () => {
      const { gantt } = linkedGanttDoc();
      const { actions, tabs, updateLinkedSource, setInteractionMessage } = setup({ gantt });
      actions.convertCurrentWbs();
      expect(updateLinkedSource).toHaveBeenCalledWith(gantt, expect.any(String), "gantt", "Update schedule from WBS");
      expect(tabs.updateDocumentFormat).toHaveBeenCalledWith(
        "gantt-tab",
        expect.objectContaining({ wbsGanttLinks: expect.any(Array) }),
      );
      expect(tabs.activateDocument).toHaveBeenCalledWith("gantt-tab");
      expect(tabs.addDocument).not.toHaveBeenCalled();
      expect(setInteractionMessage).toHaveBeenCalledWith("Linked 3 WBS nodes to Gantt entries");
    });
  });

  describe("importCurrentGanttToWbs", () => {
    function ganttWithExtraTask() {
      const { converted } = linkedGanttDoc();
      const ganttSource = converted.ganttSource.replace("@endgantt", "[Review] requires 3 days\n@endgantt");
      return {
        converted,
        gantt: makeDoc({
          id: "gantt-tab",
          diagramKind: "gantt",
          source: ganttSource,
          wbsGanttLinks: converted.links,
          wbsGanttDependencies: converted.dependencies,
        }),
        wbsDoc: makeDoc({ id: "wbs-doc", source: converted.wbsSource }),
      };
    }

    it("does nothing without a linked WBS", () => {
      const { gantt } = ganttWithExtraTask();
      const { actions, setInteractionMessage, updateLinkedSource } = setup({ gantt, activeKind: "gantt" });
      actions.importCurrentGanttToWbs();
      expect(setInteractionMessage).not.toHaveBeenCalled();
      expect(updateLinkedSource).not.toHaveBeenCalled();
    });

    it("adds the missing task to the WBS and records the new links", () => {
      const { gantt, wbsDoc } = ganttWithExtraTask();
      const { actions, tabs, updateLinkedSource, commitGeneratedSource, setInteractionMessage } = setup({
        gantt,
        wbsDoc,
        activeKind: "gantt",
      });
      actions.importCurrentGanttToWbs();
      expect(commitGeneratedSource).toHaveBeenCalledWith(expect.any(String), "Link Gantt tasks to WBS");
      expect(updateLinkedSource).toHaveBeenCalledWith(
        wbsDoc,
        expect.stringContaining("Review"),
        "wbs",
        "Add Gantt tasks to WBS",
      );
      expect(tabs.updateDocumentFormat).toHaveBeenCalledWith("wbs-tab", {
        wbsGanttLinks: expect.any(Array),
        wbsGanttDependencies: expect.any(Array),
      });
      expect(setInteractionMessage).toHaveBeenCalledWith(expect.stringMatching(/^Added 1 Gantt task to WBS/));
    });

    it("stops without touching the WBS when the Gantt commit is refused", () => {
      const { gantt, wbsDoc } = ganttWithExtraTask();
      const { actions, updateLinkedSource, tabs } = setup({
        gantt,
        wbsDoc,
        activeKind: "gantt",
        commitOk: false,
      });
      actions.importCurrentGanttToWbs();
      expect(updateLinkedSource).not.toHaveBeenCalled();
      expect(tabs.updateDocumentFormat).not.toHaveBeenCalled();
    });

    it("says so when every task already has a node", () => {
      const { converted } = linkedGanttDoc();
      const gantt = makeDoc({
        id: "gantt-tab",
        diagramKind: "gantt",
        source: converted.ganttSource,
        wbsGanttLinks: converted.links,
        wbsGanttDependencies: converted.dependencies,
      });
      const wbsDoc = makeDoc({ id: "wbs-doc", source: converted.wbsSource });
      const { actions, setInteractionMessage, updateLinkedSource } = setup({ gantt, wbsDoc, activeKind: "gantt" });
      actions.importCurrentGanttToWbs();
      expect(setInteractionMessage).toHaveBeenCalledWith("All Gantt tasks already have WBS nodes");
      expect(updateLinkedSource).not.toHaveBeenCalled();
    });

    it("reports an error thrown while importing", () => {
      const { converted } = linkedGanttDoc();
      const gantt = makeDoc({
        id: "g",
        diagramKind: "gantt",
        source: converted.ganttSource,
        wbsGanttLinks: converted.links,
      });
      const wbsDoc = makeDoc({ id: "w", source: undefined });
      const { actions, setInteractionMessage } = setup({ gantt, wbsDoc, activeKind: "gantt" });
      actions.importCurrentGanttToWbs();
      expect(setInteractionMessage).toHaveBeenCalledWith(expect.any(String));
    });
  });

  describe("navigating the link", () => {
    it("opens the linked Gantt task after the tab switch", () => {
      const { gantt } = linkedGanttDoc();
      const { actions, tabs, setSelectedTaskId } = setup({ gantt });
      actions.openLinkedGanttTask("design");
      expect(tabs.activateDocument).toHaveBeenCalledWith("gantt-tab");
      expect(setSelectedTaskId).not.toHaveBeenCalled();
      vi.runAllTimers();
      expect(setSelectedTaskId).toHaveBeenCalledWith("wbs_design");
    });

    it("ignores an alias with no link, and a WBS without a Gantt", () => {
      const { gantt } = linkedGanttDoc();
      const withGantt = setup({ gantt });
      withGantt.actions.openLinkedGanttTask("missing");
      expect(withGantt.tabs.activateDocument).not.toHaveBeenCalled();
      const without = setup();
      without.actions.openLinkedGanttTask("design");
      expect(without.tabs.activateDocument).not.toHaveBeenCalled();
    });

    it("opens the linked WBS node and asks for it to be selected", () => {
      const { converted } = linkedGanttDoc();
      const gantt = makeDoc({
        id: "gantt-tab",
        diagramKind: "gantt",
        source: converted.ganttSource,
        wbsGanttLinks: converted.links,
      });
      const wbsDoc = makeDoc({ id: "wbs-doc", source: converted.wbsSource });
      const { actions, tabs, setPendingProjectWbsSelection } = setup({ gantt, wbsDoc, activeKind: "gantt" });
      actions.openLinkedWbsNode("wbs_build");
      const node = parseWbs(converted.wbsSource).nodes.find((item) => item.alias === "build")!;
      expect(tabs.activateDocument).toHaveBeenCalledWith("wbs-doc");
      expect(setPendingProjectWbsSelection).toHaveBeenCalledWith({ tabId: "wbs-doc", nodeId: node.id });
    });

    it("does nothing for an unlinked task or a Gantt without a WBS", () => {
      const { converted } = linkedGanttDoc();
      const gantt = makeDoc({
        id: "g",
        diagramKind: "gantt",
        source: converted.ganttSource,
        wbsGanttLinks: converted.links,
      });
      const wbsDoc = makeDoc({ id: "wbs-doc", source: converted.wbsSource });
      const linked = setup({ gantt, wbsDoc, activeKind: "gantt" });
      linked.actions.openLinkedWbsNode("nope");
      expect(linked.tabs.activateDocument).not.toHaveBeenCalled();
      const noWbs = setup({ gantt, activeKind: "gantt" });
      noWbs.actions.openLinkedWbsNode("wbs_build");
      expect(noWbs.tabs.activateDocument).not.toHaveBeenCalled();
    });
  });

  describe("applyWbsRelink", () => {
    function relinkSetup() {
      const converted = convertWbsToGantt(WBS);
      const ganttSource = converted.ganttSource.replace("@endgantt", "[Review] as [review] requires 3 days\n@endgantt");
      const gantt = makeDoc({
        id: "gantt-tab",
        diagramKind: "gantt",
        source: ganttSource,
        wbsGanttLinks: converted.links,
        wbsGanttDependencies: converted.dependencies,
      });
      return { converted, gantt, ...setup({ gantt }) };
    }

    it("ignores an unknown node or document", () => {
      const { actions, updateLinkedSource } = relinkSetup();
      actions.applyWbsRelink("nope", "gantt-tab", "review", "keep");
      actions.applyWbsRelink(DESIGN_ID, "nope", "review", "keep");
      expect(updateLinkedSource).not.toHaveBeenCalled();
    });

    it("relinks a node to another task, writing both sources and the link table", () => {
      const { actions, updateLinkedSource, tabs, setInteractionMessage } = relinkSetup();
      actions.applyWbsRelink(DESIGN_ID, "gantt-tab", "review", "keep");
      expect(updateLinkedSource).toHaveBeenCalledTimes(2);
      expect(updateLinkedSource.mock.calls[0]).toEqual([
        { id: "wbs-tab", source: WBS },
        expect.stringContaining("(design)"),
        "wbs",
        "Link WBS to Gantt",
      ]);
      expect(updateLinkedSource.mock.calls[1]![3]).toBe("Link Gantt to WBS");
      expect(tabs.updateDocumentFormat).toHaveBeenCalledWith(
        "gantt-tab",
        expect.objectContaining({ linkedWbsDocumentId: "wbs-tab", wbsGanttLinks: expect.any(Array) }),
      );
      expect(setInteractionMessage).toHaveBeenCalledWith(expect.stringMatching(/^Linked Design to /));
    });

    it("mentions the removed task when the policy is delete", () => {
      const { actions, setInteractionMessage } = relinkSetup();
      actions.applyWbsRelink(DESIGN_ID, "gantt-tab", "review", "delete");
      expect(setInteractionMessage.mock.calls.at(-1)![0]).toMatch(/; removed the former task$/);
    });

    it("reports the error when the target task does not exist", () => {
      const { actions, setInteractionMessage, updateLinkedSource } = relinkSetup();
      actions.applyWbsRelink(DESIGN_ID, "gantt-tab", "ghost", "keep");
      expect(updateLinkedSource).not.toHaveBeenCalled();
      expect(setInteractionMessage).toHaveBeenCalledWith(expect.any(String));
    });
  });
});
