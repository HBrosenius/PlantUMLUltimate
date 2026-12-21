// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DiagramInspectors, type DiagramInspectorsProps } from "./DiagramInspectors";

/* eslint-disable @typescript-eslint/no-explicit-any */
const { seen, stub } = vi.hoisted(() => {
  const seen = {} as Record<string, any>;
  const stub = (name: string) => (props: unknown) => {
    seen[name] = props;
    return <div data-testid={name} />;
  };
  return { seen, stub };
});
vi.mock("../features/usecase/UseCaseInspectors", () => ({ UseCaseInspectors: stub("UseCaseInspectors") }));
vi.mock("../features/class/ClassInspectors", () => ({ ClassInspectors: stub("ClassInspectors") }));
vi.mock("../features/activity/ActivityInspectors", () => ({ ActivityInspectors: stub("ActivityInspectors") }));
vi.mock("../features/class/ClassDialogs", () => ({ ClassDialogs: stub("ClassDialogs") }));
vi.mock("../features/sequence/SequenceInspectors", () => ({ SequenceInspectors: stub("SequenceInspectors") }));
vi.mock("../BulkDiagramInspector", () => ({ BulkDiagramInspector: stub("BulkDiagramInspector") }));
vi.mock("../BulkTaskInspector", () => ({ BulkTaskInspector: stub("BulkTaskInspector") }));
vi.mock("../gantt-bulk-operations", () => ({
  moveTasksByDays: (...a: unknown[]) => ["move", ...a],
  setTasksColor: (...a: unknown[]) => ["color", ...a],
  setTasksCompletion: (...a: unknown[]) => ["completion", ...a],
  setTasksResource: (...a: unknown[]) => ["resource", ...a],
  deleteTasks: (...a: unknown[]) => ["delete", ...a],
}));

const fnProxy = (): any =>
  new Proxy({} as Record<string, unknown>, {
    get(target, key: string) {
      return (target[key] ??= vi.fn());
    },
  });

function build(kind: string, overrides: Record<string, unknown> = {}) {
  const useCase = {
    controller: { selectedElement: "uc-el", ...fnProxy() },
    document: { elements: ["e"], packages: ["p"] },
    actions: fnProxy(),
  };
  const classDiagram = {
    controller: { selectedEntity: "cls-ent", settingsOpen: true, ...fnProxy() },
    document: { name: "doc" },
    actions: fnProxy(),
    closeDialog: vi.fn(),
  };
  const activity = { controller: { selectedAction: "act", ...fnProxy() }, document: {}, actions: fnProxy() };
  const sequence = {
    controller: {
      selectedMessage: "msg",
      setSelectedParticipantId: vi.fn(),
      setSelectedMessageId: vi.fn(),
      setSelectedStructureId: vi.fn(),
    },
    document: { participants: ["A"] },
    participantNames: ["A"],
    messageAnchors: [],
    actions: fnProxy(),
  };
  const wbs = { controller: fnProxy() };
  const gantt = {
    selection: { setSelectedTaskId: vi.fn() },
    model: { selectedTaskIds: ["t1", "t2"], multipleTasksSelected: false },
    actions: { applyBulkTaskChange: vi.fn(), copySelectedTasks: vi.fn(), duplicateSelectedTasks: vi.fn() },
  };
  const props = {
    activity,
    classDiagram,
    sequence,
    wbs,
    gantt,
    useCase,
    activityInspectorSettings: {},
    classDialogKind: undefined,
    classInspectorSettings: {},
    diagramMulti: { multiple: false, selected: [], readOnly: false, ...fnProxy() },
    dismissAllInspectors: vi.fn(),
    parseResult: { document: { symbols: { tasks: new Map([["t1", { label: "Task One" }]]) } } },
    resourceNames: ["Ada"],
    sequenceInspectorSettings: {},
    setSelectionRequest: vi.fn(),
    tabs: { activeId: "doc" },
    update: vi.fn(),
    useCaseInspectorSettings: {},
    viewMode: "split",
    workspace: { diagramKind: kind, source: "SRC" },
    ...overrides,
  };
  // Proxy-backed `diagramMulti` must keep own fields readable.
  return props as unknown as DiagramInspectorsProps & typeof props & Record<string, any>;
}

beforeEach(() => {
  for (const key of Object.keys(seen)) delete seen[key];
});
afterEach(cleanup);

describe("DiagramInspectors per diagram kind", () => {
  it("shows only the use case inspectors for a use case diagram and wires the selection", async () => {
    const p = build("usecase");
    render(<DiagramInspectors {...p} />);
    await screen.findByTestId("UseCaseInspectors");
    expect(screen.queryByTestId("ClassInspectors")).toBeNull();
    expect(screen.queryByTestId("SequenceInspectors")).toBeNull();
    expect(seen.UseCaseInspectors.selectedElement).toBe("uc-el");
    expect(seen.UseCaseInspectors.elements).toEqual(["e"]);
    expect(seen.UseCaseInspectors.packages).toEqual(["p"]);
    seen.UseCaseInspectors.onElementDelete();
    expect(p.useCase.actions.removeUseCaseElement).toHaveBeenCalled();
  });

  it("hides every selected object from the inspectors during a multi selection", async () => {
    const p = build("usecase", { diagramMulti: Object.assign(fnProxy(), { multiple: true, selected: ["a", "b"] }) });
    render(<DiagramInspectors {...p} />);
    await screen.findByTestId("UseCaseInspectors");
    expect(seen.UseCaseInspectors.selectedElement).toBeUndefined();
    expect(seen.UseCaseInspectors.selectedRelationship).toBeUndefined();
    expect(seen.UseCaseInspectors.selectedPackage).toBeUndefined();
    expect(seen.UseCaseInspectors.selectedNote).toBeUndefined();
    expect(await screen.findByTestId("BulkDiagramInspector")).toBeTruthy();
  });

  it.each(["class", "component"])("shows class inspectors and dialogs for %s diagrams", async (kind) => {
    const p = build(kind);
    render(<DiagramInspectors {...p} />);
    await screen.findByTestId("ClassInspectors");
    await screen.findByTestId("ClassDialogs");
    expect(seen.ClassInspectors.componentMode).toBe(kind === "component");
    expect(seen.ClassDialogs.componentMode).toBe(kind === "component");
    expect(seen.ClassInspectors.selectedEntity).toBe("cls-ent");
  });

  it("reveals a class member in the source, leaving the diagram-only view first", async () => {
    const p = build("class", { viewMode: "diagram" });
    render(<DiagramInspectors {...p} />);
    await screen.findByTestId("ClassInspectors");
    seen.ClassInspectors.onMemberReveal({ sourceRange: { from: 3, to: 9 } });
    expect(p.update).toHaveBeenCalledWith("viewMode", "split");
    expect(p.setSelectionRequest).toHaveBeenCalledWith({ from: 3, to: 9 });
  });

  it("keeps the view mode when revealing a member from code or split view", async () => {
    const p = build("class", { viewMode: "split" });
    render(<DiagramInspectors {...p} />);
    await screen.findByTestId("ClassInspectors");
    seen.ClassInspectors.onMemberReveal({ sourceRange: { from: 1, to: 2 } });
    expect(p.update).not.toHaveBeenCalled();
    expect(p.setSelectionRequest).toHaveBeenCalledWith({ from: 1, to: 2 });
  });

  it("closes the active class dialog, and ignores close when none is open", async () => {
    const p = build("class", { classDialogKind: "entity" });
    const { unmount } = render(<DiagramInspectors {...p} />);
    await screen.findByTestId("ClassDialogs");
    seen.ClassDialogs.onClose();
    expect(p.classDiagram.closeDialog).toHaveBeenCalledWith("entity");
    unmount();
    cleanup();
    const none = build("class");
    render(<DiagramInspectors {...none} />);
    await screen.findByTestId("ClassDialogs");
    seen.ClassDialogs.onClose();
    expect(none.classDiagram.closeDialog).not.toHaveBeenCalled();
  });

  it("shows the activity inspectors for activity diagrams", async () => {
    const p = build("activity");
    render(<DiagramInspectors {...p} />);
    await screen.findByTestId("ActivityInspectors");
    expect(seen.ActivityInspectors.selectedAction).toBe("act");
    seen.ActivityInspectors.onActionDelete();
    expect(p.activity.actions.removeActivityAction).toHaveBeenCalled();
  });

  it("shows the sequence inspectors and clears the matching selection on close", async () => {
    const p = build("sequence");
    render(<DiagramInspectors {...p} />);
    await screen.findByTestId("SequenceInspectors");
    const props = seen.SequenceInspectors;
    expect(props.participants).toEqual(["A"]);
    expect(props.participantOrder).toEqual(["A"]);
    expect(props.selectedMessage).toBe("msg");
    props.onCloseParticipant();
    props.onCloseMessage();
    props.onCloseStructure();
    expect(p.sequence.controller.setSelectedParticipantId).toHaveBeenCalledWith(undefined);
    expect(p.sequence.controller.setSelectedMessageId).toHaveBeenCalledWith(undefined);
    expect(p.sequence.controller.setSelectedStructureId).toHaveBeenCalledWith(undefined);
  });

  it("renders no kind-specific inspector for a Gantt diagram", () => {
    render(<DiagramInspectors {...build("gantt")} />);
    for (const id of [
      "UseCaseInspectors",
      "ClassInspectors",
      "ActivityInspectors",
      "SequenceInspectors",
      "ClassDialogs",
    ])
      expect(screen.queryByTestId(id)).toBeNull();
  });
});

describe("DiagramInspectors bulk inspectors", () => {
  const multi = (extra: Record<string, unknown> = {}) =>
    Object.assign(fnProxy(), { multiple: true, selected: ["a", "b"], readOnly: true, ...extra });

  it("offers boxless, side and delete for several mind map nodes", async () => {
    const diagramMulti = multi();
    render(<DiagramInspectors {...build("mindmap", { diagramMulti })} />);
    await screen.findByTestId("BulkDiagramInspector");
    const props = seen.BulkDiagramInspector;
    expect(props.items).toEqual(["a", "b"]);
    expect(props.readOnly).toBe(true);
    expect(props.onBoxless).toBe(diagramMulti.setBoxless);
    expect(props.onSide).toBe(diagramMulti.setSide);
    expect(props.onDelete).toBe(diagramMulti.remove);
  });

  it.each(["c4", "state"])("offers only delete for several %s objects", async (kind) => {
    const diagramMulti = multi();
    render(<DiagramInspectors {...build(kind, { diagramMulti })} />);
    await screen.findByTestId("BulkDiagramInspector");
    expect(seen.BulkDiagramInspector.onDelete).toBe(diagramMulti.remove);
    expect(seen.BulkDiagramInspector.onBoxless).toBeUndefined();
  });

  it("offers neither extra action for other kinds, and clears everything on close", async () => {
    const diagramMulti = multi();
    const p = build("wbs", { diagramMulti });
    render(<DiagramInspectors {...p} />);
    await screen.findByTestId("BulkDiagramInspector");
    expect(seen.BulkDiagramInspector.onDelete).toBeUndefined();
    seen.BulkDiagramInspector.onClose();
    expect(diagramMulti.clear).toHaveBeenCalled();
    expect(p.dismissAllInspectors).toHaveBeenCalled();
    expect(p.wbs.controller.clearSelectedNode).toHaveBeenCalled();
    expect(p.wbs.controller.clearSelectedRelationship).toHaveBeenCalled();
  });

  it("is absent for a single selection", () => {
    render(<DiagramInspectors {...build("wbs")} />);
    expect(screen.queryByTestId("BulkDiagramInspector")).toBeNull();
  });

  it("edits several Gantt tasks at once through the bulk operations", async () => {
    const p = build("gantt");
    p.gantt.model.multipleTasksSelected = true;
    render(<DiagramInspectors {...p} />);
    await screen.findByTestId("BulkTaskInspector");
    const props = seen.BulkTaskInspector;
    const ids = ["t1", "t2"];
    expect(props.labels).toEqual(["Task One", "t2"]);
    expect(props.resourceNames).toEqual(["Ada"]);
    props.onMove(3);
    props.onColor("red");
    props.onCompletion(50);
    props.onResource("Ada");
    props.onDelete();
    const calls = p.gantt.actions.applyBulkTaskChange.mock.calls;
    expect(calls).toEqual([
      ["Moved", ["move", "SRC", ids, 3]],
      ["Recoloured", ["color", "SRC", ids, "red"]],
      ["Updated", ["completion", "SRC", ids, 50]],
      ["Assigned", ["resource", "SRC", ids, "Ada"]],
      ["Deleted", ["delete", "SRC", ids], false],
    ]);
    expect(props.onDuplicate).toBe(p.gantt.actions.duplicateSelectedTasks);
    expect(props.onCopy).toBe(p.gantt.actions.copySelectedTasks);
    props.onClose();
    expect(p.gantt.selection.setSelectedTaskId).toHaveBeenCalledWith(undefined);
  });

  it("does not show the task bulk inspector for a single task", () => {
    render(<DiagramInspectors {...build("gantt")} />);
    expect(screen.queryByTestId("BulkTaskInspector")).toBeNull();
  });
});
