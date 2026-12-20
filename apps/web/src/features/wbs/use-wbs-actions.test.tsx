// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { parseWbs, type WbsNode, type WbsRelationship } from "@plantuml-studio/diagram-wbs";
import { useWbsActions } from "./use-wbs-actions";

const SOURCE =
  "@startwbs\n*(project) Project\n**(plan) Plan\n***(scope) Scope\n**(deliver) Deliver\nplan -> deliver\n@endwbs";

function setup(
  options: {
    source?: string;
    selected?: string;
    relationship?: boolean;
    commit?: boolean;
    confirm?: boolean;
  } = {},
) {
  const source = options.source ?? SOURCE;
  const document = parseWbs(source);
  const node: WbsNode | undefined = options.selected
    ? document.nodes.find((item) => item.alias === options.selected)
    : undefined;
  const relationship: WbsRelationship | undefined = options.relationship ? document.relationships[0] : undefined;
  const commits: Array<{ source: string; description: string }> = [];
  const fns = {
    closeAddNode: vi.fn(),
    clearSelectedNode: vi.fn(),
    clearSelectedRelationship: vi.fn(),
    reportMessage: vi.fn(),
    confirmDelete: vi.fn(() => options.confirm ?? true),
  };
  const hook = renderHook(() =>
    useWbsActions({
      source,
      document,
      selectedNode: node,
      selectedRelationship: relationship,
      commitSource: (next, description) => {
        if (options.commit === false) return false;
        commits.push({ source: next, description });
        return true;
      },
      ...fns,
    }),
  );
  return { actions: () => hook.result.current, commits, fns, document };
}

describe("useWbsActions", () => {
  describe("addWbsNode", () => {
    it("adds a child under the selected node", () => {
      const { actions, commits, fns } = setup({ selected: "plan" });
      act(() => actions().addWbsNode({ label: "Review" }, "child"));
      expect(commits).toHaveLength(1);
      expect(commits[0]!.description).toBe("Add WBS node Review");
      expect(commits[0]!.source).toContain("***(scope) Scope\n***");
      expect(commits[0]!.source).toContain("Review");
      expect(fns.closeAddNode).toHaveBeenCalledOnce();
      expect(fns.reportMessage).toHaveBeenCalledWith("Added WBS node Review");
    });

    it("adds a sibling after the selected node", () => {
      const { actions, commits } = setup({ selected: "plan" });
      act(() => actions().addWbsNode({ label: "Review" }, "sibling"));
      const nodes = parseWbs(commits[0]!.source).nodes;
      const labels = nodes.map((node) => node.label);
      expect(labels.indexOf("Review")).toBeGreaterThan(labels.indexOf("Scope"));
      expect(nodes.find((node) => node.label === "Review")!.depth).toBe(
        nodes.find((node) => node.label === "Plan")!.depth,
      );
    });

    it("adds at the root level without a selection", () => {
      const { actions, commits } = setup();
      act(() => actions().addWbsNode({ label: "Extra" }, "root"));
      expect(commits[0]!.source).toContain("Extra");
    });
  });

  describe("applyWbsNode", () => {
    it("updates the selected node and returns the new source", () => {
      const { actions, commits, fns } = setup({ selected: "plan" });
      let updated: string | undefined;
      act(() => {
        updated = actions().applyWbsNode({ label: "Planning" });
      });
      expect(updated).toContain("**(plan) Planning");
      expect(commits[0]).toEqual({ source: updated, description: "Update WBS node Plan" });
      expect(fns.reportMessage).toHaveBeenCalledWith("Updated WBS node Planning");
    });

    it("does nothing without a selection", () => {
      const { actions, commits } = setup();
      expect(actions().applyWbsNode({ label: "X" })).toBeUndefined();
      expect(commits).toEqual([]);
    });

    it("stays quiet and returns nothing when the commit is refused", () => {
      const { actions, fns } = setup({ selected: "plan", commit: false });
      expect(actions().applyWbsNode({ label: "Planning" })).toBeUndefined();
      expect(fns.reportMessage).not.toHaveBeenCalled();
    });
  });

  describe("removeWbsNode", () => {
    it("asks first, naming the descendants, then deletes the subtree and clears the selection", () => {
      const { actions, commits, fns } = setup({ selected: "plan" });
      act(() => actions().removeWbsNode());
      expect(fns.confirmDelete).toHaveBeenCalledWith("Delete “Plan” and its 1 descendant?");
      expect(commits[0]!.description).toBe("Delete WBS subtree Plan");
      expect(commits[0]!.source).not.toContain("Scope");
      expect(fns.clearSelectedNode).toHaveBeenCalledOnce();
      expect(fns.clearSelectedRelationship).toHaveBeenCalledOnce();
      expect(fns.reportMessage).toHaveBeenCalledWith("Deleted WBS subtree Plan");
    });

    it("words a leaf delete without descendants, and pluralises many", () => {
      const leaf = setup({ selected: "deliver" });
      act(() => leaf.actions().removeWbsNode());
      expect(leaf.fns.confirmDelete).toHaveBeenCalledWith("Delete “Deliver”?");
      const root = setup({ selected: "project" });
      act(() => root.actions().removeWbsNode());
      expect(root.fns.confirmDelete).toHaveBeenCalledWith("Delete “Project” and its 3 descendants?");
    });

    it("changes nothing when the user declines or nothing is selected", () => {
      const declined = setup({ selected: "plan", confirm: false });
      act(() => declined.actions().removeWbsNode());
      expect(declined.commits).toEqual([]);
      expect(declined.fns.clearSelectedNode).not.toHaveBeenCalled();
      const none = setup();
      act(() => none.actions().removeWbsNode());
      expect(none.fns.confirmDelete).not.toHaveBeenCalled();
    });
  });

  describe("moveWbsNode", () => {
    it("moves a subtree under a new parent", () => {
      const { actions, commits, fns, document } = setup();
      const id = (alias: string) => document.nodes.find((node) => node.alias === alias)!.id;
      act(() => actions().moveWbsNode(id("deliver"), id("plan")));
      expect(commits[0]!.description).toBe("Move WBS subtree Deliver");
      expect(parseWbs(commits[0]!.source).nodes.find((node) => node.alias === "deliver")!.depth).toBe(3);
      expect(fns.reportMessage).toHaveBeenCalledWith("Moved Deliver under Plan");
    });

    it("moves to the root, and reorders before a sibling on a side", () => {
      const { actions, commits, fns, document } = setup({
        source: "@startwbs\n* Project\n-- Research\n++ Delivery\n@endwbs",
      });
      const research = document.nodes.find((node) => node.label === "Research")!;
      const delivery = document.nodes.find((node) => node.label === "Delivery")!;
      act(() => actions().moveWbsNode(research.id, document.nodes[0]!.id, delivery.id, "right"));
      expect(commits[0]!.source).toContain("++ Research\n++ Delivery");
      expect(fns.reportMessage).toHaveBeenCalledWith("Reordered Research on the right");
    });

    it("reports when the subtree cannot be moved there", () => {
      const { actions, commits, fns, document } = setup();
      const id = (alias: string) => document.nodes.find((node) => node.alias === alias)!.id;
      act(() => actions().moveWbsNode(id("plan"), id("scope")));
      expect(commits).toEqual([]);
      expect(fns.reportMessage).toHaveBeenCalledWith(expect.any(String));
    });

    it("ignores an unknown node", () => {
      const { actions, commits, fns } = setup();
      act(() => actions().moveWbsNode("missing"));
      expect(commits).toEqual([]);
      expect(fns.reportMessage).not.toHaveBeenCalled();
    });
  });

  describe("relationships", () => {
    it("connects two nodes with an arrow", () => {
      const { actions, commits, fns, document } = setup();
      const id = (alias: string) => document.nodes.find((node) => node.alias === alias)!.id;
      act(() => actions().createWbsRelationship(id("scope"), id("deliver")));
      expect(commits[0]!.source).toContain("scope -> deliver");
      expect(commits[0]!.description).toBe("Connect Scope to Deliver");
      expect(fns.reportMessage).toHaveBeenCalledWith("Connected Scope to Deliver");
    });

    it("refuses an arrow from a node to itself or to a missing node", () => {
      const { actions, commits, document } = setup();
      const id = document.nodes[1]!.id;
      act(() => actions().createWbsRelationship(id, id));
      act(() => actions().createWbsRelationship(id, "missing"));
      expect(commits).toEqual([]);
    });

    it("recolours the selected arrow", () => {
      const { actions, commits, fns } = setup({ relationship: true });
      act(() => actions().applyWbsRelationshipColor("blue"));
      expect(commits[0]!.source).toContain("plan -> deliver #blue");
      expect(commits[0]!.description).toBe("Update WBS arrow plan to deliver");
      expect(fns.reportMessage).toHaveBeenCalledWith("Updated WBS arrow color");
      const none = setup();
      act(() => none.actions().applyWbsRelationshipColor("blue"));
      expect(none.commits).toEqual([]);
    });

    it("reconnects one end of an arrow", () => {
      const { actions, commits, fns, document } = setup();
      const arrow = document.relationships[0]!;
      const project = document.nodes.find((node) => node.alias === "project")!;
      act(() => actions().reconnectWbsArrow(arrow.id, "from", project.id));
      expect(commits[0]!.source).toContain("project -> deliver");
      expect(commits[0]!.description).toBe("Reconnect from end of WBS arrow");
      expect(fns.reportMessage).toHaveBeenCalledWith("Reconnected WBS arrow to Project");
    });

    it("ignores a reconnect to a missing arrow or node", () => {
      const { actions, commits, document } = setup();
      act(() => actions().reconnectWbsArrow("nope", "to", document.nodes[0]!.id));
      act(() => actions().reconnectWbsArrow(document.relationships[0]!.id, "to", "nope"));
      expect(commits).toEqual([]);
    });

    it("deletes the selected arrow and clears the selection", () => {
      const { actions, commits, fns } = setup({ relationship: true });
      act(() => actions().removeWbsRelationship());
      expect(commits[0]!.source).not.toContain("plan -> deliver");
      expect(fns.clearSelectedRelationship).toHaveBeenCalledOnce();
      expect(fns.reportMessage).toHaveBeenCalledWith("Deleted WBS arrow");
      const none = setup();
      act(() => none.actions().removeWbsRelationship());
      expect(none.commits).toEqual([]);
    });
  });

  describe("applyWbsSettings", () => {
    it("writes a title as one commit", () => {
      const { actions, commits, fns } = setup();
      act(() => actions().applyWbsSettings({ title: "Plan" }));
      expect(commits[0]!.source).toContain("@startwbs\ntitle Plan\n");
      expect(commits[0]!.description).toBe("Update WBS settings");
      expect(fns.reportMessage).toHaveBeenCalledWith("Updated WBS settings");
    });

    it("commits nothing when the title is unchanged", () => {
      const { actions, commits } = setup();
      act(() => actions().applyWbsSettings({ title: "" }));
      expect(commits).toEqual([]);
    });
  });
});
