// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { buildStageDock, type buildStageDockInputs } from "./build-stage-dock";

function setup(overrides: Record<string, unknown> = {}) {
  const fns = new Proxy({} as Record<string, ReturnType<typeof vi.fn>>, {
    get(target, key: string) {
      return (target[key] ??= vi.fn());
    },
  });
  const inputs = {
    commandReadOnly: false,
    parseResult: { document: { tasks: [] } },
    sequenceDocument: { messages: [{ id: "m1" }, { id: "m2" }], participants: [{ id: "p1" }, { id: "p2" }] },
    stagePendingMessage: { current: undefined },
    stageSelection: undefined,
    workspace: { diagramKind: "gantt" },
    // Every remaining handler is a spy created on first access.
    ...Object.fromEntries(
      [
        "addClassMember",
        "addWbsNode",
        "deleteDependency",
        "deleteSelectedDivider",
        "deleteSelectedTask",
        "deleteSelectedVerticalSeparator",
        "duplicateTaskOccurrence",
        "moveGanttTask",
        "openDialog",
        "removeActivityAction",
        "removeActivityArrow",
        "removeActivityControl",
        "removeActivityNote",
        "removeActivityPartition",
        "removeActivityTerminal",
        "removeClassEntity",
        "removeClassNote",
        "removeClassPackage",
        "removeClassRelationship",
        "removeC4Selected",
        "removeStateSelected",
        "removeSequenceMessage",
        "removeSequenceParticipant",
        "removeSequenceStructure",
        "removeUseCaseElement",
        "removeUseCaseNote",
        "removeUseCasePackage",
        "removeUseCaseRelationship",
        "removeWbsNode",
        "removeWbsRelationship",
        "reorderSequenceMessage",
        "reorderSequenceParticipant",
        "resizeGanttTask",
      ].map((name) => [name, fns[name]]),
    ),
    ...overrides,
  };
  return { fns, built: buildStageDock(inputs as unknown as buildStageDockInputs), inputs };
}

const sel = (kind: string, id = "x") => ({ kind, id, label: id }) as never;
const action = (actions: { id: string; run: () => void }[], id: string) => actions.find((a) => a.id === id)!;

describe("buildStageDock add items", () => {
  it.each([
    ["gantt", ["task", "milestone", "divider"]],
    ["sequence", ["participant", "message", "fragment", "note"]],
    ["usecase", ["actor", "usecase", "relationship"]],
    ["class", ["entity", "relationship"]],
    ["component", ["entity", "relationship"]],
    ["activity", ["action", "arrow"]],
    ["wbs", ["node"]],
    ["c4", ["person", "system", "container", "component", "boundary", "relationship"]],
    ["state", ["state", "composite", "choice", "transition", "note"]],
    ["mindmap", []],
    ["plantuml", []],
  ])("lists the add items for %s", (kind, ids) => {
    const { built } = setup({ workspace: { diagramKind: kind } });
    expect(built.stageAddItems.map((i) => i.id)).toEqual(ids);
  });

  it("offers a dependency only when a Gantt has two tasks", () => {
    const two = setup({ parseResult: { document: { tasks: [1, 2] } } });
    expect(two.built.stageAddItems.map((i) => i.id)).toContain("dependency");
    action(two.built.stageAddItems, "dependency").run();
    expect(two.fns.openDialog).toHaveBeenCalledWith({ kind: "add-dependency" });
  });

  it("opens the matching dialog with its arguments", () => {
    const s = setup({ workspace: { diagramKind: "sequence" } });
    action(s.built.stageAddItems, "fragment").run();
    expect(s.fns.openDialog).toHaveBeenCalledWith({ kind: "add-sequence-structure", structureKind: "fragment" });
    const c4 = setup({ workspace: { diagramKind: "c4" } });
    action(c4.built.stageAddItems, "container").run();
    expect(c4.fns.openDialog).toHaveBeenCalledWith({ kind: "add-c4-element", elementKind: "container" });
    const st = setup({ workspace: { diagramKind: "state" } });
    action(st.built.stageAddItems, "choice").run();
    expect(st.fns.openDialog).toHaveBeenCalledWith({ kind: "add-state-node", nodeKind: "choice" });
  });

  it("returns no dock actions without a selection", () => {
    expect(setup().built.stageDockActions).toEqual([]);
  });
});

describe("buildStageDock dock actions", () => {
  it("routes Gantt task actions", () => {
    const s = setup({ stageSelection: sel("gantt-task", "t1") });
    const a = s.built.stageDockActions;
    action(a, "shorter").run();
    expect(s.fns.resizeGanttTask).toHaveBeenCalledWith("t1", -1);
    action(a, "link").run();
    expect(s.fns.openDialog).toHaveBeenCalledWith({ kind: "add-dependency" });
    action(a, "duplicate").run();
    expect(s.fns.duplicateTaskOccurrence).toHaveBeenCalledWith({ kind: "task", key: "t1" });
    action(a, "delete").run();
    expect(s.fns.deleteSelectedTask).toHaveBeenCalled();
  });

  it("routes milestone moves", () => {
    const s = setup({ stageSelection: sel("gantt-milestone", "m") });
    action(s.built.stageDockActions, "later").run();
    expect(s.fns.moveGanttTask).toHaveBeenCalledWith("m", 1);
  });

  it("marks actions disabled when the command is read-only", () => {
    const s = setup({ commandReadOnly: true, stageSelection: sel("gantt-dependency") });
    expect(s.built.stageDockActions[0]).toMatchObject({ disabled: true, title: "Viewing only" });
  });

  it("moves a sequence message and queues its reselection", () => {
    const pending = { current: undefined as unknown };
    const s = setup({ stageSelection: sel("sequence-message", "m1"), stagePendingMessage: pending });
    action(s.built.stageDockActions, "down").run();
    expect(s.fns.reorderSequenceMessage).toHaveBeenCalledWith("m1", "m2", "after");
    expect(pending.current).toMatchObject({ index: 1 });
    action(s.built.stageDockActions, "up").run();
    expect(s.fns.reorderSequenceMessage).toHaveBeenCalledTimes(1);
  });

  it("moves an earlier message before its neighbour", () => {
    const s = setup({ stageSelection: sel("sequence-message", "m2") });
    action(s.built.stageDockActions, "up").run();
    expect(s.fns.reorderSequenceMessage).toHaveBeenCalledWith("m2", "m1", "before");
  });

  it("moves participants, ignoring moves past either end", () => {
    const s = setup({ stageSelection: sel("sequence-participant", "p1") });
    action(s.built.stageDockActions, "right").run();
    expect(s.fns.reorderSequenceParticipant).toHaveBeenCalledWith("p1", "p2", "after");
    action(s.built.stageDockActions, "left").run();
    expect(s.fns.reorderSequenceParticipant).toHaveBeenCalledTimes(1);
  });

  it("deletes sequence items through the matching remover", () => {
    const m = setup({ stageSelection: sel("sequence-message") });
    action(m.built.stageDockActions, "delete").run();
    expect(m.fns.removeSequenceMessage).toHaveBeenCalled();
    const st = setup({ stageSelection: sel("sequence-structure") });
    action(st.built.stageDockActions, "delete").run();
    expect(st.fns.removeSequenceStructure).toHaveBeenCalled();
  });

  it("asks the source lens to take focus on rename", () => {
    const heard = vi.fn();
    window.addEventListener("stage-focus-lens", heard);
    const s = setup({ stageSelection: sel("usecase-element"), workspace: { diagramKind: "usecase" } });
    action(s.built.stageDockActions, "rename").run();
    window.removeEventListener("stage-focus-lens", heard);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["c4", "c4-element", { kind: "add-c4-relationship" }],
    ["usecase", "usecase-element", { kind: "add-usecase-relationship" }],
    ["activity", "activity-action", { kind: "add-activity-arrow" }],
    ["class", "class-entity", { kind: "add-class-relationship" }],
  ])("relates in a %s diagram", (diagramKind, selKind, dialog) => {
    const s = setup({ stageSelection: sel(selKind), workspace: { diagramKind } });
    const a = s.built.stageDockActions;
    action(a, a.some((x) => x.id === "arrow") ? "arrow" : "relate").run();
    expect(s.fns.openDialog).toHaveBeenCalledWith(dialog);
  });

  it("starts a state transition from the selected state", () => {
    const s = setup({ stageSelection: sel("state-node", "state:Idle"), workspace: { diagramKind: "state" } });
    action(s.built.stageDockActions, "relate").run();
    expect(s.fns.openDialog).toHaveBeenCalledWith({ kind: "add-state-transition", from: "Idle" });
  });

  it("starts a state transition without a source when no state is selected", () => {
    const s = setup({ stageSelection: sel("state-note"), workspace: { diagramKind: "state" } });
    // state-note has no relate action; use a class-entity dock in a state workspace to hit the branch.
    const t = setup({ stageSelection: sel("class-entity"), workspace: { diagramKind: "state" } });
    action(t.built.stageDockActions, "relate").run();
    expect(t.fns.openDialog).toHaveBeenCalledWith({ kind: "add-state-transition" });
    expect(s.built.stageDockActions.map((a) => a.id)).toEqual(["rename", "delete"]);
  });

  it("adds a class member and WBS nodes with defaults", () => {
    const c = setup({ stageSelection: sel("class-entity") });
    action(c.built.stageDockActions, "member").run();
    expect(c.fns.addClassMember).toHaveBeenCalledWith({
      kind: "field",
      name: "newField",
      type: "String",
      visibility: "-",
    });
    const w = setup({ stageSelection: sel("wbs-node") });
    action(w.built.stageDockActions, "child").run();
    action(w.built.stageDockActions, "sibling").run();
    expect(w.fns.addWbsNode).toHaveBeenNthCalledWith(1, { label: "New item" }, "child");
    expect(w.fns.addWbsNode).toHaveBeenNthCalledWith(2, { label: "New item" }, "sibling");
  });

  it.each([
    ["gantt-separator", "deleteSelectedVerticalSeparator"],
    ["usecase-relationship", "removeUseCaseRelationship"],
    ["class-package", "removeClassPackage"],
    ["activity-arrow", "removeActivityArrow"],
    ["c4-boundary", "removeC4Selected"],
    ["state-transition", "removeStateSelected"],
    ["wbs-relationship", "removeWbsRelationship"],
  ])("deletes a %s through %s", (kind, handler) => {
    const s = setup({ stageSelection: sel(kind) });
    action(s.built.stageDockActions, "delete").run();
    expect(s.fns[handler]).toHaveBeenCalled();
  });
});

describe("buildStageDock exhaustive wiring", () => {
  it.each(["gantt", "sequence", "usecase", "class", "component", "activity", "wbs", "c4", "state"])(
    "every %s add item opens a dialog",
    (kind) => {
      const s = setup({ workspace: { diagramKind: kind }, parseResult: { document: { tasks: [1, 2] } } });
      for (const item of s.built.stageAddItems) item.run();
      expect(s.fns.openDialog).toHaveBeenCalledTimes(s.built.stageAddItems.length);
      expect(s.built.stageAddItems.every((i) => i.label.length > 0)).toBe(true);
    },
  );

  it.each([
    ["usecase-element", "removeUseCaseElement"],
    ["usecase-package", "removeUseCasePackage"],
    ["usecase-note", "removeUseCaseNote"],
    ["class-entity", "removeClassEntity"],
    ["class-note", "removeClassNote"],
    ["class-relationship", "removeClassRelationship"],
    ["activity-action", "removeActivityAction"],
    ["activity-partition", "removeActivityPartition"],
    ["activity-note", "removeActivityNote"],
    ["activity-control", "removeActivityControl"],
    ["activity-terminal", "removeActivityTerminal"],
    ["c4-element", "removeC4Selected"],
    ["c4-relationship", "removeC4Selected"],
    ["state-node", "removeStateSelected"],
    ["state-note", "removeStateSelected"],
    ["wbs-node", "removeWbsNode"],
  ])("deletes a %s through %s", (kind, handler) => {
    const s = setup({ stageSelection: sel(kind) });
    action(s.built.stageDockActions, "delete").run();
    expect(s.fns[handler]).toHaveBeenCalledTimes(1);
  });

  it("routes the remaining Gantt and sequence dock buttons", () => {
    const task = setup({ stageSelection: sel("gantt-task", "t") });
    action(task.built.stageDockActions, "longer").run();
    expect(task.fns.resizeGanttTask).toHaveBeenCalledWith("t", 1);
    const ms = setup({ stageSelection: sel("gantt-milestone", "m") });
    action(ms.built.stageDockActions, "earlier").run();
    action(ms.built.stageDockActions, "link").run();
    action(ms.built.stageDockActions, "delete").run();
    expect(ms.fns.moveGanttTask).toHaveBeenCalledWith("m", -1);
    expect(ms.fns.deleteSelectedTask).toHaveBeenCalled();
    const dep = setup({ stageSelection: sel("gantt-dependency") });
    action(dep.built.stageDockActions, "delete").run();
    expect(dep.fns.deleteDependency).toHaveBeenCalled();
    const div = setup({ stageSelection: sel("gantt-divider") });
    action(div.built.stageDockActions, "delete").run();
    expect(div.fns.deleteSelectedDivider).toHaveBeenCalled();
    const part = setup({ stageSelection: sel("sequence-participant", "p2") });
    action(part.built.stageDockActions, "left").run();
    expect(part.fns.reorderSequenceParticipant).toHaveBeenCalledWith("p2", "p1", "before");
    action(part.built.stageDockActions, "delete").run();
    expect(part.fns.removeSequenceParticipant).toHaveBeenCalled();
  });
});
