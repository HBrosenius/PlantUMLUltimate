// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { parseActivity } from "@plantuml-studio/diagram-activity";
import { parseActivitySettings } from "../../activity-settings";
import { useActivityActions } from "./use-activity-actions";

const SOURCE = `@startuml
start
partition "Ops" {
:Receive;
if (Ready?) then (yes)
-[#Blue,dashed]-> [go]
:Ship;
endif
:Archive;
note right
Done soon
end note
}
partition "Audit" {
:Review;
}
stop
@enduml`;

type Selection = "action" | "terminal" | "partition" | "note" | "control" | "arrow";

function setup(selected: Selection[] = [], over: { source?: string } = {}) {
  const source = over.source ?? SOURCE;
  const document = parseActivity(source);
  const commits: Array<{ source: string; description: string }> = [];
  const fns = { closeDialog: vi.fn(), clearSelection: vi.fn(), reportMessage: vi.fn() };
  const pick = (kind: Selection) => selected.includes(kind);
  const hook = renderHook(() =>
    useActivityActions({
      source,
      document,
      selectedAction: pick("action") ? document.nodes.find((node) => node.label === "Receive") : undefined,
      selectedTerminal: pick("terminal") ? document.nodes.find((node) => node.kind === "start") : undefined,
      selectedPartition: pick("partition") ? document.partitions.find((item) => item.label === "Ops") : undefined,
      selectedNote: pick("note") ? document.notes[0] : undefined,
      selectedControl: pick("control") ? document.controls[0] : undefined,
      selectedArrow: pick("arrow") ? document.arrows[0] : undefined,
      commitSource: (next, description) => {
        commits.push({ source: next, description });
        return true;
      },
      ...fns,
    }),
  );
  return { actions: () => hook.result.current, commits, document, ...fns };
}

const nodeId = (document: ReturnType<typeof parseActivity>, label: string) =>
  document.nodes.find((node) => node.label === label)!.id;

describe("useActivityActions: adding", () => {
  it("adds an action in a partition and closes the dialog", () => {
    const { actions, commits, document, closeDialog } = setup();
    const partitionId = document.partitions.find((item) => item.label === "Audit")!.id;
    act(() => actions().addActivityAction({ label: "Sign off", partitionId }));
    expect(commits[0]!.description).toBe("Add Activity action");
    expect(commits[0]!.source).toMatch(/:Review;\n:Sign off;\n}/);
    expect(closeDialog).toHaveBeenCalledWith("action");
  });

  it("adds a partition", () => {
    const { actions, commits, closeDialog } = setup();
    act(() => actions().addActivityPartition({ label: "Billing", color: "LightBlue" }));
    expect(commits[0]!.source).toContain('partition "Billing"');
    expect(commits[0]!.description).toBe("Add Activity partition");
    expect(closeDialog).toHaveBeenCalledWith("partition");
  });

  it("adds a note, a flow structure, a terminal and an arrow", () => {
    const { actions, commits, closeDialog } = setup();
    act(() => actions().addActivityNote({ text: "Remember", placement: "left" }));
    act(() => actions().addActivityStructure({ kind: "while", condition: "More?", actionLabel: "Loop" }));
    act(() => actions().addActivityTerminal("kill"));
    act(() => actions().addActivityArrow({ label: "next", color: "Red" }));
    expect(commits.map((item) => item.description)).toEqual([
      "Add Activity note",
      "Add Activity flow structure",
      "Add Activity kill",
      "Add Activity flow arrow",
    ]);
    expect(commits[0]!.source).toContain("Remember");
    expect(commits[1]!.source).toContain("while (More?)");
    expect(commits[2]!.source).toContain("kill");
    expect(commits[3]!.source).toContain("next");
    expect(closeDialog.mock.calls.map(([kind]) => kind)).toEqual(["note", "structure", "terminal", "arrow"]);
  });

  it("writes the settings and reports", () => {
    const { actions, commits, reportMessage } = setup();
    act(() => actions().applyActivitySettings({ ...parseActivitySettings(SOURCE), title: "Order flow" }));
    expect(commits[0]!.source).toContain("title Order flow");
    expect(commits[0]!.description).toBe("Update Activity settings");
    expect(reportMessage).toHaveBeenCalledWith("Updated Activity settings");
  });
});

describe("useActivityActions: actions", () => {
  it("updates the selected action", () => {
    const { actions, commits } = setup(["action"]);
    act(() => actions().applyActivityAction({ label: "Accept" }));
    expect(commits[0]!.source).toContain(":Accept;");
    expect(commits[0]!.source).not.toContain(":Receive;");
    expect(commits[0]!.description).toBe("Update Activity action");
  });

  it("moves the selected action to another partition and clears the selection", () => {
    const { actions, commits, document, clearSelection } = setup(["action"]);
    const audit = document.partitions.find((item) => item.label === "Audit")!.id;
    act(() => actions().moveActivityActionPartition(audit));
    expect(commits[0]!.description).toBe("Move Activity action");
    expect(commits[0]!.source.indexOf(":Receive;")).toBeGreaterThan(commits[0]!.source.indexOf('partition "Audit"'));
    expect(clearSelection).toHaveBeenCalledOnce();
  });

  it("deletes the selected action and clears the selection", () => {
    const { actions, commits, clearSelection } = setup(["action"]);
    act(() => actions().removeActivityAction());
    expect(commits[0]!.source).not.toContain(":Receive;");
    expect(commits[0]!.description).toBe("Delete Activity action");
    expect(clearSelection).toHaveBeenCalledOnce();
  });

  it("deletes the selected terminal", () => {
    const { actions, commits, clearSelection } = setup(["terminal"]);
    act(() => actions().removeActivityTerminal());
    expect(commits[0]!.source).not.toMatch(/^start$/m);
    expect(commits[0]!.description).toBe("Delete Activity terminal");
    expect(clearSelection).toHaveBeenCalledOnce();
  });
});

describe("useActivityActions: partitions", () => {
  it("renames the selected partition", () => {
    const { actions, commits } = setup(["partition"]);
    act(() => actions().applyActivityPartition({ label: "Operations" }));
    expect(commits[0]!.source).toContain('partition "Operations"');
    expect(commits[0]!.description).toBe("Update Activity partition");
  });

  it("moves the selected partition under another and clears the selection", () => {
    const { actions, commits, document, clearSelection } = setup(["partition"]);
    const parentId = document.partitions.find((item) => item.label === "Audit")!.id;
    act(() => actions().moveSelectedActivityPartition(parentId));
    expect(commits[0]!.description).toBe("Move Activity partition");
    expect(clearSelection).toHaveBeenCalledOnce();
  });

  it("deletes the selected partition", () => {
    const { actions, commits, clearSelection } = setup(["partition"]);
    act(() => actions().removeActivityPartition());
    expect(commits[0]!.source).not.toContain('partition "Ops"');
    expect(commits[0]!.description).toBe("Delete Activity partition");
    expect(clearSelection).toHaveBeenCalledOnce();
  });
});

describe("useActivityActions: notes, controls and arrows", () => {
  it("updates and deletes the selected note", () => {
    const { actions, commits, clearSelection } = setup(["note"]);
    act(() => actions().applyActivityNote({ text: "Soon", placement: "left" }));
    expect(commits[0]!.source).toContain("note left\nSoon\nend note");
    act(() => actions().removeActivityNote());
    expect(commits[1]!.source).not.toContain("Done soon");
    expect(commits[1]!.description).toBe("Delete Activity note");
    expect(clearSelection).toHaveBeenCalledOnce();
  });

  it("updates and deletes the selected flow structure", () => {
    const { actions, commits, clearSelection } = setup(["control"]);
    act(() => actions().applyActivityControl({ condition: "Stocked?", label: "no" }));
    expect(commits[0]!.source).toContain("if (Stocked?) then (no)");
    expect(commits[0]!.description).toBe("Update Activity control");
    act(() => actions().removeActivityControl());
    expect(commits[1]!.source).not.toContain("endif");
    expect(commits[1]!.description).toBe("Delete Activity flow structure");
    expect(clearSelection).toHaveBeenCalledOnce();
  });

  it("updates and deletes the selected arrow", () => {
    const { actions, commits, clearSelection } = setup(["arrow"]);
    act(() => actions().applyActivityArrow({ label: "ship it", color: "Green", lineStyle: "bold" }));
    expect(commits[0]!.source).toContain("-> ship it;");
    expect(commits[0]!.description).toBe("Update Activity flow arrow");
    act(() => actions().removeActivityArrow());
    expect(commits[1]!.source).not.toContain("-[#Blue,dashed]->");
    expect(clearSelection).toHaveBeenCalledOnce();
  });

  it("does nothing for any edit without a selection", () => {
    const { actions, commits, clearSelection } = setup();
    act(() => {
      actions().applyActivityAction({ label: "x" });
      actions().moveActivityActionPartition();
      actions().removeActivityAction();
      actions().applyActivityPartition({ label: "x" });
      actions().moveSelectedActivityPartition();
      actions().removeActivityPartition();
      actions().applyActivityNote({ text: "x", placement: "left" });
      actions().removeActivityNote();
      actions().applyActivityControl({});
      actions().removeActivityControl();
      actions().removeActivityTerminal();
      actions().applyActivityArrow({});
      actions().removeActivityArrow();
    });
    expect(commits).toEqual([]);
    expect(clearSelection).not.toHaveBeenCalled();
  });
});

describe("useActivityActions: dragging", () => {
  it("reorders an action next to another", () => {
    const { actions, commits, document } = setup([], { source: "@startuml\n:A;\n:B;\n:C;\n@enduml" });
    act(() => actions().reorderActivityActionByDrag(nodeId(document, "C"), nodeId(document, "A"), "before"));
    expect(commits[0]!.description).toBe("Reorder Activity action");
    expect(commits[0]!.source).toContain(":C;\n:A;\n:B;");
  });

  it("reorders a flow structure by its id", () => {
    const { actions, commits, document } = setup();
    const control = document.controls[0]!;
    act(() => actions().reorderActivityActionByDrag(control.id, nodeId(document, "Archive"), "after"));
    expect(commits[0]!.description).toBe("Reorder Activity flow structure");
    expect(commits[0]!.source.indexOf("endif")).toBeGreaterThan(commits[0]!.source.indexOf(":Archive;"));
  });

  it("ignores a reorder with an unknown item or target", () => {
    const { actions, commits, document } = setup();
    act(() => actions().reorderActivityActionByDrag("ghost", nodeId(document, "Archive"), "after"));
    act(() => actions().reorderActivityActionByDrag(nodeId(document, "Archive"), "ghost", "after"));
    expect(commits).toEqual([]);
  });

  it("connects two actions in the same partition and says so", () => {
    const { actions, commits, document, reportMessage } = setup();
    act(() => actions().connectActivityActionsByDrag(nodeId(document, "Receive"), nodeId(document, "Archive")));
    expect(commits[0]!.description).toBe("Connect Activity actions Receive to Archive");
    expect(reportMessage).toHaveBeenCalledWith("Connected Receive to Archive");
  });

  it("explains when two actions cannot be connected", () => {
    const { actions, commits, document, reportMessage } = setup();
    act(() => actions().connectActivityActionsByDrag(nodeId(document, "Receive"), nodeId(document, "Receive")));
    expect(commits).toEqual([]);
    expect(reportMessage).toHaveBeenCalledWith(
      "Activity transitions can connect distinct actions in the same partition",
    );
  });

  it("ignores a connection to an unknown node", () => {
    const { actions, commits, document, reportMessage } = setup();
    act(() => actions().connectActivityActionsByDrag(nodeId(document, "Receive"), "ghost"));
    act(() => actions().connectActivityActionsByDrag("ghost", nodeId(document, "Receive")));
    expect(commits).toEqual([]);
    expect(reportMessage).not.toHaveBeenCalled();
  });

  it("attaches a note to the dragged-onto action", () => {
    const { actions, commits, document, reportMessage } = setup();
    act(() => actions().attachActivityNoteByDrag(document.notes[0]!.id, nodeId(document, "Receive")));
    expect(commits[0]!.description).toBe("Attach Activity note to Receive");
    expect(commits[0]!.source.indexOf("Done soon")).toBeLessThan(commits[0]!.source.indexOf(":Archive;"));
    expect(reportMessage).toHaveBeenCalledWith("Attached note to Receive");
  });

  it("only attaches notes to actions", () => {
    const { actions, commits, document } = setup();
    const start = document.nodes.find((node) => node.kind === "start")!;
    act(() => actions().attachActivityNoteByDrag(document.notes[0]!.id, start.id));
    act(() => actions().attachActivityNoteByDrag("ghost", nodeId(document, "Receive")));
    expect(commits).toEqual([]);
  });
});
