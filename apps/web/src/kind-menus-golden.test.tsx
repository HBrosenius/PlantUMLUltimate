// @vitest-environment jsdom
/**
 * Golden record of what the Add menu, the command palette's per-kind commands and the stage dock offer for every
 * diagram kind (C1 step 6). The snapshot was recorded from the switch-on-kind code before it moved into the kind
 * registry; only the small adapters at the top of this file know how each surface is wired, so the same snapshot
 * proves the registry renders the same ids, labels, shortcuts, order and enabled states.
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AddMenu } from "./AddMenu";
import { buildStageDock, type buildStageDockInputs } from "./app/build-stage-dock";
import { useAppCommands, type useAppCommandsInputs } from "./app/use-app-commands";
import type { DiagramKind } from "./model";

const KINDS: DiagramKind[] = [
  "gantt",
  "sequence",
  "usecase",
  "class",
  "component",
  "activity",
  "c4",
  "state",
  "wbs",
  "mindmap",
  "plantuml",
];

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 0;
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// ---- Add menu adapter -------------------------------------------------------------------------------------
// Old wiring: the handler each AddMenu prop had in RibbonChrome (copied from there before the move).
const openDialog = (dialog: unknown) => dialog;
const MENU_HANDLERS: Record<string, () => unknown> = {
  onTask: () => openDialog({ kind: "add-task" }),
  onMilestone: () => openDialog({ kind: "add-milestone" }),
  onClosedDay: () => "closed-day",
  onDivider: () => openDialog({ kind: "add-divider" }),
  onParticipant: () => openDialog({ kind: "add-sequence-participant" }),
  onMessage: () => openDialog({ kind: "add-sequence-message" }),
  onFragment: () => openDialog({ kind: "add-sequence-structure", structureKind: "fragment" }),
  onActivation: () => openDialog({ kind: "add-sequence-structure", structureKind: "activation" }),
  onNote: () => openDialog({ kind: "add-sequence-structure", structureKind: "note" }),
  onSequenceSpacing: () => openDialog({ kind: "add-sequence-structure", structureKind: "separator" }),
  onReference: () => openDialog({ kind: "add-sequence-structure", structureKind: "reference" }),
  onParticipantBox: () => openDialog({ kind: "add-sequence-structure", structureKind: "box" }),
  onUseCaseActor: () => openDialog({ kind: "add-usecase-element", elementKind: "actor" }),
  onUseCase: () => openDialog({ kind: "add-usecase-element", elementKind: "usecase" }),
  onUseCaseRelationship: () => openDialog({ kind: "add-usecase-relationship" }),
  onUseCasePackage: () => openDialog({ kind: "add-usecase-package" }),
  onUseCaseNote: () => openDialog({ kind: "add-usecase-note" }),
  onClassEntity: () => openDialog({ kind: "add-class-entity" }),
  onClassRelationship: () => openDialog({ kind: "add-class-relationship" }),
  onClassPackage: () => openDialog({ kind: "add-class-package" }),
  onClassNote: () => openDialog({ kind: "add-class-note" }),
  onActivityAction: () => openDialog({ kind: "add-activity-action" }),
  onActivityPartition: () => openDialog({ kind: "add-activity-partition" }),
  onActivityNote: () => openDialog({ kind: "add-activity-note" }),
  onActivityStructure: () => openDialog({ kind: "add-activity-structure" }),
  onActivityTerminal: () => openDialog({ kind: "add-activity-terminal" }),
  onActivityArrow: () => openDialog({ kind: "add-activity-arrow" }),
  onWbsNode: () => openDialog({ kind: "add-wbs-node" }),
  onMindmapNode: () => openDialog({ kind: "add-mindmap-node" }),
  onC4Person: () => openDialog({ kind: "add-c4-element", elementKind: "person" }),
  onC4System: () => openDialog({ kind: "add-c4-element", elementKind: "system" }),
  onC4Container: () => openDialog({ kind: "add-c4-element", elementKind: "container" }),
  onC4Component: () => openDialog({ kind: "add-c4-element", elementKind: "component" }),
  onC4Boundary: () => openDialog({ kind: "add-c4-boundary" }),
  onC4Node: () => openDialog({ kind: "add-c4-boundary", boundaryKind: "Deployment_Node" }),
  onC4Relationship: () => openDialog({ kind: "add-c4-relationship" }),
  onStateState: () => openDialog({ kind: "add-state-node", nodeKind: "state" }),
  onStateComposite: () => openDialog({ kind: "add-state-node", nodeKind: "composite" }),
  onStateInitial: () => openDialog({ kind: "add-state-transition", from: "[*]" }),
  onStateFinal: () => openDialog({ kind: "add-state-transition", to: "[*]" }),
  onStateChoice: () => openDialog({ kind: "add-state-node", nodeKind: "choice" }),
  onStateForkJoin: () => openDialog({ kind: "add-state-node", nodeKind: "fork" }),
  onStateTransition: () => openDialog({ kind: "add-state-transition" }),
  onStateNote: () => openDialog({ kind: "add-state-note" }),
  onStateHistory: () => openDialog({ kind: "add-state-history" }),
  onStateDeepHistory: () => openDialog({ kind: "add-state-history", deep: true }),
  onStateEntryPoint: () => openDialog({ kind: "add-state-node", nodeKind: "entryPoint" }),
  onStateExitPoint: () => openDialog({ kind: "add-state-node", nodeKind: "exitPoint" }),
  onIcon: () => openDialog({ kind: "insert-icon" }),
  onNewProject: () => openDialog({ kind: "new-project" }),
};

type MenuRecord = { text: string; shortcut: string | null; keys: string | null; disabled: boolean; opens: unknown };

function recordAddMenu(kind: DiagramKind, stateHasComposite: boolean, disabled: boolean): MenuRecord[] {
  const handlers = Object.fromEntries(
    Object.entries(MENU_HANDLERS).map(([name, make]) => [name, vi.fn(() => make())]),
  ) as Record<string, ReturnType<typeof vi.fn>>;
  const view = render(
    <AddMenu
      inline
      diagramKind={kind}
      stateHasComposite={stateHasComposite}
      disabled={disabled}
      {...(handlers as object as never)}
    />,
  );
  const group = screen.getByRole("group", { name: "New diagram elements" });
  const records = (within(group).getAllByRole("button") as HTMLButtonElement[]).map((button) => {
    for (const mock of Object.values(handlers)) mock.mockClear();
    if (!button.disabled) fireEvent.click(button);
    const called = Object.values(handlers).flatMap((mock) => mock.mock.results.map((r) => r.value as unknown));
    return {
      text: button.textContent ?? "",
      shortcut: button.querySelector("kbd")?.textContent ?? null,
      keys: button.getAttribute("aria-keyshortcuts"),
      disabled: button.disabled,
      opens: called.length ? called[0] : null,
    };
  });
  view.unmount();
  return records;
}

describe("kind menus golden record", () => {
  it("Add menu items per kind", () => {
    const record: Record<string, MenuRecord[]> = {};
    for (const kind of KINDS) {
      record[kind] = recordAddMenu(kind, false, false);
      if (kind === "state") record["state+composite"] = recordAddMenu(kind, true, false);
      record[`${kind} (viewer)`] = recordAddMenu(kind, kind === "state", true);
    }
    expect(record).toMatchSnapshot();
  });

  // ---- Command palette adapter ----------------------------------------------------------------------------
  it("per-kind commands in the command palette", () => {
    const record: Record<string, unknown> = {};
    for (const kind of KINDS) {
      for (const [readOnly, taskCount] of [
        [false, 1],
        [false, 2],
        [true, 2],
      ] as const) {
        const fnNames = [
          "openDialog",
          "openProjectInspector",
          "openReports",
          "openResourcePanel",
          "openMindmapSettings",
          "openWbsSettings",
          "openSequenceSettings",
          "openUseCaseSettingsFromToolbar",
          "openClassSettingsFromToolbar",
          "openActivitySettingsFromToolbar",
          "openC4SettingsFromToolbar",
          "openStateSettingsFromToolbar",
          "setLegendInspectorOpen",
          "setJiraDialogOpen",
        ];
        const fns = Object.fromEntries(fnNames.map((name) => [name, vi.fn()])) as Record<
          string,
          ReturnType<typeof vi.fn>
        >;
        const props = {
          ...fns,
          activeHistory: { canUndo: true, canRedo: false },
          renameCommandTarget: () => undefined,
          collaboration: undefined,
          commandReadOnly: readOnly,
          dependencyTaskCount: taskCount,
          exportReady: true,
          gitHostName: "GitHub",
          result: { svg: "<svg/>" },
          tabs: { activeId: "b", documents: [{ id: "a" }, { id: "b" }] },
          viewMode: "split",
          viewModes: ["code", "split", "diagram"],
          workspace: { diagramKind: kind, zoom: 1 },
          update: vi.fn(),
          setProblemsOpen: vi.fn(),
          setSettingsOpen: vi.fn(),
          setSettingsCategory: vi.fn(),
        };
        const { result } = renderHook(() => useAppCommands(props as unknown as useAppCommandsInputs));
        const commands = result.current.commands;
        const kindSpecific = commands.filter(
          (c) =>
            /^edit\.(add|project|legend|mindmap|wbs|diagram-settings|insert)/.test(c.id) ||
            ["view.reports", "view.resource-workload", "view.delivery-scenario", "plan.jira"].includes(c.id),
        );
        record[`${kind} readOnly=${readOnly} tasks=${taskCount}`] = {
          order: commands.map((c) => c.id),
          kindSpecific: kindSpecific.map((c) => {
            for (const mock of Object.values(fns)) mock.mockClear();
            void c.run();
            const calls = Object.entries(fns).flatMap(([name, mock]) => mock.mock.calls.map((args) => [name, ...args]));
            return {
              id: c.id,
              label: c.label,
              category: c.category,
              shortcut: c.shortcut ?? null,
              enabled: c.enabled ?? true,
              calls,
            };
          }),
        };
      }
    }
    expect(record).toMatchSnapshot();
  });

  // ---- Stage dock adapter ---------------------------------------------------------------------------------
  it("stage dock add items and the relate action per kind", () => {
    const record: Record<string, unknown> = {};
    for (const kind of KINDS) {
      for (const tasks of [0, 2]) {
        const openDialogSpy = vi.fn();
        const proxy = new Proxy({} as Record<string, ReturnType<typeof vi.fn>>, {
          get: (target, key: string) => (target[key] ??= vi.fn()),
        });
        const relateSelection: Record<string, string> = {
          gantt: "gantt-task",
          usecase: "usecase-element",
          class: "class-entity",
          component: "class-entity",
          activity: "activity-action",
          c4: "c4-element",
          state: "state-node",
        };
        const selection = relateSelection[kind]
          ? ({ kind: relateSelection[kind], id: kind === "state" ? "state:Idle" : "x", label: "x" } as never)
          : undefined;
        const inputs = {
          commandReadOnly: false,
          parseResult: { document: { tasks: Array.from({ length: tasks }) } },
          sequenceDocument: { messages: [], participants: [] },
          stagePendingMessage: { current: undefined },
          stageSelection: selection,
          workspace: { diagramKind: kind },
          openDialog: openDialogSpy,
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
            ].map((name) => [name, proxy[name]]),
          ),
        };
        const built = buildStageDock(inputs as unknown as buildStageDockInputs);
        const items = built.stageAddItems.map((item) => {
          openDialogSpy.mockClear();
          item.run();
          return { id: item.id, label: item.label, opens: openDialogSpy.mock.calls.map((args) => args[0] as unknown) };
        });
        openDialogSpy.mockClear();
        built.stageDockActions.find((action) => ["relate", "arrow"].includes(action.id))?.run();
        record[`${kind} tasks=${tasks}`] = {
          items,
          relate: openDialogSpy.mock.calls.map((args) => args[0] as unknown),
        };
      }
    }
    expect(record).toMatchSnapshot();
  });
});
