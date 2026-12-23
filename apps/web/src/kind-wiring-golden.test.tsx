// @vitest-environment jsdom
/**
 * Golden record of the per-kind outline entries, source-cursor selection wiring, stage selection shape and
 * re-resolution, and multi-select rules for every diagram kind (C1 step 7). The snapshot was recorded from the
 * switch-on-kind code before it moved into the kind registry; the adapters below only know how to drive each hook,
 * so the same snapshot proves the registry reproduces the same ids, labels, order, levels and selection effects.
 */
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseSequence } from "@plantuml-studio/diagram-sequence";
import { parseUseCase } from "@plantuml-studio/diagram-usecase";
import { parseClassDiagram } from "@plantuml-studio/diagram-class";
import { parseActivity } from "@plantuml-studio/diagram-activity";
import { parseMindmap } from "@plantuml-studio/diagram-mindmap";
import { parseState } from "@plantuml-studio/diagram-state";
import { applicationGanttAdapter, applicationWbsAdapter } from "./diagram-adapters";
import { parseC4 } from "./c4-source";
import { createSemanticSymbolProvider } from "./semantic-symbol-provider";
import { describeStageSelection } from "./stage/stage-selection";
import { useDiagramOutlineEntries, type useDiagramOutlineEntriesInputs } from "./app/use-diagram-outline-entries";
import { useSourceEditorRenderer, type UseSourceEditorRendererInputs } from "./app/build-source-editor";
import { useStageSelection, type useStageSelectionInputs } from "./app/use-stage-selection";
import { useDiagramMultiSelection } from "./use-diagram-multi-selection";
import { diagramBulkItems } from "./diagram-bulk-operations";
import type { DiagramKind } from "./model";

const editorMock = vi.hoisted(() => ({ props: undefined as any }));
vi.mock("./CodeEditor", () => ({
  CodeEditor: (props: unknown) => {
    editorMock.props = props;
    return null;
  },
}));

const SOURCES: Record<DiagramKind, string> = {
  gantt: [
    "@startgantt",
    "Project starts 2026-01-05",
    "[Design] lasts 5 days",
    "[Build] lasts 10 days",
    "[Launch] happens at 2026-02-20",
    "[Build] starts at [Design]'s end",
    "-- Phase two --",
    "[Test] lasts 3 days",
    "[Test] starts at [Build]'s end",
    "Separator just at [Test]'s end",
    "@endgantt",
  ].join("\n"),
  sequence: [
    "@startuml",
    "participant Alice",
    "participant Bob",
    "Alice -> Bob: Hello",
    "alt ok",
    "Bob --> Alice: fine",
    "else fail",
    "Bob --> Alice: bad",
    "end",
    "note over Alice: remember",
    "activate Bob",
    "deactivate Bob",
    "@enduml",
  ].join("\n"),
  usecase: [
    "@startuml",
    "actor User",
    "package Shop {",
    '  usecase "Buy" as Buy',
    '  usecase "Pay" as Pay',
    "}",
    "User --> Buy",
    "Buy ..> Pay : <<include>>",
    "note right of Buy : checkout",
    "@enduml",
  ].join("\n"),
  class: [
    "@startuml",
    "package model {",
    "  class Order {",
    "    +id: int",
    "    +total(): int",
    "  }",
    "  class Item",
    "}",
    'Order "1" *-- "many" Item : contains',
    "note right of Order : aggregate",
    "@enduml",
  ].join("\n"),
  component: ["@startuml", "component API", "component DB", "API --> DB : uses", "@enduml"].join("\n"),
  activity: [
    "@startuml",
    "|Customer|",
    "start",
    ":Order;",
    "if (in stock?) then (yes)",
    "  :Ship;",
    "else (no)",
    "  :Notify;",
    "endif",
    "note right: check",
    "stop",
    "@enduml",
  ].join("\n"),
  c4: [
    "@startuml",
    "!include <C4/C4_Container>",
    'Person(user, "User")',
    'System_Boundary(sys, "Shop") {',
    '  Container(web, "Web", "React")',
    '  ContainerDb(db, "DB", "Postgres")',
    "}",
    'Rel(user, web, "Uses")',
    'Rel(web, db, "Reads")',
    "@enduml",
  ].join("\n"),
  state: [
    "@startuml",
    "[*] --> Idle",
    "state Idle",
    "state Working {",
    "  [*] --> Busy",
    "  Busy --> [*]",
    "}",
    "Idle --> Working : start",
    "note right of Idle : waiting",
    "@enduml",
  ].join("\n"),
  wbs: ["@startwbs", "* Project", "** Plan", "*** Scope", "** Build", "@endwbs"].join("\n"),
  kanban: ["@startwbs", "* Board <<kanban>>", "** To do (max 1)", "*** Scope", "*** Build", "** Done", "@endwbs"].join(
    "\n",
  ),
  mindmap: ["@startmindmap", "* Root", "** Left", "*** Leaf", "** Right", "@endmindmap"].join("\n"),
  plantuml: ["@startuml", "Alice -> Bob", "@enduml"].join("\n"),
};
const KINDS = Object.keys(SOURCES) as DiagramKind[];

const fmt = (value: unknown): string => (value === undefined ? "undefined" : JSON.stringify(value));

/** The documents App derives for the active kind; the others stay empty, as in `useActiveDocumentModel`. */
function docsFor(kind: DiagramKind) {
  const source = SOURCES[kind];
  const empty = (own: boolean, parse: (s: string) => unknown) => parse(own ? source : "");
  const parseResult = applicationGanttAdapter.parse(kind === "gantt" ? source : "@startgantt\n@endgantt");
  const sequenceDocument = empty(kind === "sequence", parseSequence) as ReturnType<typeof parseSequence>;
  const useCaseDocument = empty(kind === "usecase", parseUseCase) as ReturnType<typeof parseUseCase>;
  const classDocument = empty(kind === "class" || kind === "component", parseClassDiagram) as ReturnType<
    typeof parseClassDiagram
  >;
  const activityDocument = empty(kind === "activity", parseActivity) as ReturnType<typeof parseActivity>;
  const wbsDocument = applicationWbsAdapter.parse(kind === "wbs" ? source : "").document;
  const sequenceStructures = [
    ...sequenceDocument.fragments,
    ...sequenceDocument.activations,
    ...sequenceDocument.notes,
    ...sequenceDocument.timelineItems,
    ...sequenceDocument.references,
    ...sequenceDocument.boxes,
    ...sequenceDocument.autonumbers,
    ...sequenceDocument.creations,
    ...sequenceDocument.durations,
  ];
  const provider = createSemanticSymbolProvider({
    diagramKind: kind,
    source,
    gantt: parseResult.document,
    sequence: sequenceDocument,
    useCase: useCaseDocument,
    classDiagram: classDocument,
    activity: activityDocument,
    wbs: wbsDocument,
  });
  return {
    source,
    parseResult,
    sequenceDocument,
    useCaseDocument,
    classDocument,
    activityDocument,
    wbsDocument,
    sequenceStructures,
    provider,
  };
}

const targetKey = (target: Record<string, any>) =>
  target.type === "semantic"
    ? `semantic:${target.occurrence.kind}:${target.occurrence.key}`
    : `${target.type}:${target.id ?? target.index}`;

beforeEach(() => {
  editorMock.props = undefined;
});
afterEach(cleanup);

describe("kind wiring golden record", () => {
  it("outline entries per kind", () => {
    const record: Record<string, string[]> = {};
    for (const kind of KINDS) {
      const docs = docsFor(kind);
      const inputs = {
        activityDocument: docs.activityDocument,
        classDocument: docs.classDocument,
        outlineVisible: true,
        parseResult: docs.parseResult,
        sequenceDocument: docs.sequenceDocument,
        sequenceStructures: docs.sequenceStructures,
        symbolOccurrences: docs.provider.occurrences,
        useCaseDocument: docs.useCaseDocument,
        wbsDocument: docs.wbsDocument,
        workspace: { diagramKind: kind, source: docs.source },
      } as unknown as useDiagramOutlineEntriesInputs;
      const entries = renderHook(() => useDiagramOutlineEntries(inputs)).result.current.diagramOutlineEntries;
      record[kind] = entries.map(
        (e) =>
          `${e.id} | ${e.kind} | ${e.typeLabel} | ${e.label} | group=${e.group ?? ""} | depth=${e.depth ?? ""} | line=${e.line} | ${e.range.from}-${e.range.to} | ${targetKey(e.target)}`,
      );
    }
    expect(record).toMatchSnapshot();
  });

  it("source cursor selection wiring per kind", () => {
    const record: Record<string, string[]> = {};
    for (const kind of KINDS) {
      const docs = docsFor(kind);
      const log: string[] = [];
      const spy =
        (name: string) =>
        (...args: unknown[]) => {
          log.push(`${name}(${args.map(fmt).join(", ")})`);
        };
      const inputs = {
        editor: {
          repairCategoryFilter: undefined,
          repairHost: undefined,
          repairRequest: undefined,
          selectionRequest: undefined,
          setRepairCategoryFilter: vi.fn(),
          setRepairRequest: vi.fn(),
          setSourceSymbol: spy("setSourceSymbol"),
          setSourceSymbolPosition: spy("setSourceSymbolPosition"),
          setSymbolMenu: vi.fn(),
        },
        activeParticipants: [],
        activityDocument: docs.activityDocument,
        analyzeSource: vi.fn(),
        classDocument: docs.classDocument,
        clearSequenceSelection: spy("clearSequenceSelection"),
        collaboration: undefined,
        collaborationAppliesToActiveDiagram: false,
        commitSource: vi.fn(),
        openFormatSource: vi.fn(),
        parseResult: docs.parseResult,
        problemsOpen: false,
        projectInspectorOpen: false,
        remoteEditFlash: undefined,
        requestSymbolRename: vi.fn(),
        resourcePanelOpen: false,
        selectActivityFromSource: spy("selectActivityFromSource"),
        selectClassFromSource: spy("selectClassFromSource"),
        selectSequenceMessage: spy("selectSequenceMessage"),
        selectSequenceParticipant: spy("selectSequenceParticipant"),
        selectSequenceStructure: spy("selectSequenceStructure"),
        selectUseCaseFromSource: spy("selectUseCaseFromSource"),
        selectWbsFromSource: spy("selectWbsFromSource"),
        mindmap: {
          document: parseMindmap(kind === "mindmap" ? docs.source : ""),
          selectFromSource: spy("mindmap.selectFromSource"),
        },
        c4: { selectFromSource: spy("c4.selectFromSource") },
        state: { selectFromSource: spy("state.selectFromSource") },
        sequenceDocument: docs.sequenceDocument,
        setProblemPreview: vi.fn(),
        setProblemsOpen: vi.fn(),
        setSourceHighlightedSequenceParticipantId: spy("setSourceHighlightedSequenceParticipantId"),
        setSourceHighlightedTaskId: spy("setSourceHighlightedTaskId"),
        setUnsupportedOpen: vi.fn(),
        symbolAt: docs.provider.occurrenceAt,
        symbolHighlights: [],
        tabs: { activeId: "doc" },
        unsupportedOpen: false,
        update: vi.fn(),
        updateCollaborationSelection: vi.fn(),
        useCaseDocument: docs.useCaseDocument,
        wbsDocument: docs.wbsDocument,
        workspace: { diagramKind: kind, source: docs.source, cursor: { line: 1, column: 1 } },
      } as unknown as UseSourceEditorRendererInputs;
      const { result } = renderHook(() => useSourceEditorRenderer(inputs));
      const view = render(result.current.renderSourceEditor());
      const props = editorMock.props;
      const lines: string[] = [];
      for (const changed of [false, true]) {
        for (let position = 0; position <= docs.source.length; position += 4) {
          log.length = 0;
          props.onCursorChange(1, 1, position, position, position, changed);
          lines.push(`${changed ? "changed" : "moved"} @${position}: ${log.join("; ") || "nothing"}`);
        }
      }
      lines.push(`rename=${props.onRenameRequest ? "yes" : "no"} menu=${props.onSymbolContextMenu ? "yes" : "no"}`);
      view.unmount();
      record[kind] = lines;
    }
    expect(record).toMatchSnapshot();
  });

  it("stage selection shape for gantt and sequence", () => {
    const gantt = docsFor("gantt");
    const sequence = docsFor("sequence");
    const task = gantt.parseResult.document.tasks[0]!;
    const record = {
      task: describeStageSelection({ diagramKind: "gantt", task }),
      milestone: describeStageSelection({
        diagramKind: "gantt",
        task: { ...task, milestone: true } as unknown as typeof task,
      }),
      dependency: describeStageSelection({
        diagramKind: "gantt",
        dependency: gantt.parseResult.document.dependencies[0]!,
        dependencyIndex: 0,
      }),
      divider: describeStageSelection({
        diagramKind: "gantt",
        dividerIndex: 0,
        divider: gantt.parseResult.document.dividers[0]!,
        selectionRange: { from: 1, to: 3 },
      }),
      separator: describeStageSelection({
        diagramKind: "gantt",
        items: { "gantt-separator": gantt.parseResult.document.verticalSeparators[0]! },
        selectionRange: { from: 2, to: 9 },
      }),
      ganttNothing: describeStageSelection({ diagramKind: "gantt", otherId: "x" }),
      message: describeStageSelection({ diagramKind: "sequence", message: sequence.sequenceDocument.messages[0]! }),
      participant: describeStageSelection({
        diagramKind: "sequence",
        participant: sequence.sequenceDocument.participants[0]!,
      }),
      structure: describeStageSelection({ diagramKind: "sequence", structure: sequence.sequenceStructures[0]! }),
      sequenceNothing: describeStageSelection({ diagramKind: "sequence", otherId: "x" }),
      other: describeStageSelection({ diagramKind: "class", otherId: "x", selectionRange: { from: 4, to: 8 } }),
      empty: describeStageSelection({ diagramKind: "mindmap" }) ?? "undefined",
    };
    expect(record).toMatchSnapshot();
  });

  it("stage selection re-resolved after a lens rename, per kind", () => {
    const record: Record<string, string[]> = {};
    for (const kind of KINDS) {
      const docs = docsFor(kind);
      const lines: string[] = [];
      const log: string[] = [];
      const spy =
        (name: string) =>
        (...args: unknown[]) => {
          log.push(`${name}(${args.map(fmt).join(", ")})`);
        };
      const baseInputs = (selection: Record<string, unknown>, range: { from: number; to: number }) =>
        ({
          activityDocument: docs.activityDocument,
          c4Selection: {
            document: parseC4(kind === "c4" ? docs.source : ""),
            select: spy("c4.select"),
            ...(selection.c4 as object),
          },
          stateSelection: {
            document: parseState(kind === "state" ? docs.source : ""),
            select: spy("state.select"),
            ...(selection.state as object),
          },
          classDocument: docs.classDocument,
          diagramMulti: { multiple: false },
          parseResult: docs.parseResult,
          selectActivityFromSource: spy("selectActivityFromSource"),
          selectClassFromSource: spy("selectClassFromSource"),
          selectSequenceMessage: spy("selectSequenceMessage"),
          selectSequenceParticipant: spy("selectSequenceParticipant"),
          selectSequenceStructure: spy("selectSequenceStructure"),
          selectTask: spy("selectTask"),
          selectUseCaseFromSource: spy("selectUseCaseFromSource"),
          selectWbsFromSource: spy("selectWbsFromSource"),
          selectionRequest: range,
          sequenceDocument: docs.sequenceDocument,
          setSourceHighlightedActivityId: vi.fn(),
          setSourceHighlightedClassEntityId: vi.fn(),
          setSourceHighlightedSequenceParticipantId: vi.fn(),
          setSourceHighlightedTaskId: vi.fn(),
          setSourceHighlightedUseCaseId: vi.fn(),
          setSourceHighlightedWbsNodeId: vi.fn(),
          setStageInspectorOpen: vi.fn(),
          setStageLensExpanded: vi.fn(),
          stageActive: true,
          symbolAt: docs.provider.occurrenceAt,
          useCaseDocument: docs.useCaseDocument,
          wbsDocument: docs.wbsDocument,
          workspace: { diagramKind: kind, source: docs.source },
          ...(selection.top as object),
        }) as unknown as useStageSelectionInputs;
      for (let position = 1; position <= docs.source.length; position += 5) {
        const range = { from: position - 1, to: position + 2 };
        const ranged = { sourceRange: range, range };
        const selected: Record<string, unknown> = {
          gantt: { top: { selectedTask: { id: "t", label: "T", declarations: [], ...ranged } } },
          sequence: { top: { selectedSequenceMessage: { id: "m", label: "M", ...ranged } } },
          usecase: { top: { selectedUseCaseObjectId: "x" } },
          class: { top: { selectedClassObjectId: "x" } },
          component: { top: { selectedClassObjectId: "x" } },
          activity: { top: { selectedActivityObjectId: "x" } },
          wbs: { top: { selectedWbsNodeId: "x" } },
          kanban: { top: {} },
          c4: { c4: { selectedElement: { id: "x", label: "X", category: "system", range } } },
          state: { state: { selectedState: { id: "x", name: "x", sourceRange: range } } },
          mindmap: { top: {} },
          plantuml: { top: {} },
        }[kind]!;
        const { result, rerender } = renderHook((props: useStageSelectionInputs) => useStageSelection(props), {
          initialProps: baseInputs(selected, range),
        });
        const had = result.current.stageSelection?.kind ?? "none";
        result.current.stageLensFocusRef.current = true;
        log.length = 0;
        rerender(baseInputs({}, range));
        lines.push(`@${position} (${had}): ${log.join("; ") || "nothing"}`);
      }
      record[kind] = lines;
    }
    expect(record).toMatchSnapshot();
  });

  it("multi-select rules per kind", () => {
    vi.stubGlobal("CSS", { escape: (value: string) => value });
    vi.stubGlobal("confirm", () => true);
    window.confirm = (message?: string) => {
      current.log.push(`confirm: ${message}`);
      return true;
    };
    const current = { log: [] as string[] };
    const record: Record<string, string[]> = {};
    for (const kind of KINDS) {
      if (kind === "gantt") {
        record[kind] = ["gantt has no bulk items"];
        continue;
      }
      const source = SOURCES[kind];
      const items = diagramBulkItems(kind, source);
      const log = (current.log = [] as string[]);
      const root = document.createElement("div");
      root.innerHTML = `<div class="diagram"><svg>${items
        .map(
          (item) =>
            `<rect data-key="${item.key}" ${item.attribute}="${item.id}"></rect><text ${item.attribute}="${item.id}"></text>`,
        )
        .join("")}<circle data-testid="background"></circle></svg></div>`;
      document.body.append(root);
      const rects = [...root.querySelectorAll("rect")];
      const background = root.querySelector("circle")!;
      const { result, unmount } = renderHook(() =>
        useDiagramMultiSelection({
          kind,
          source,
          documentId: "d",
          root: { current: root },
          commit: (next, description) => {
            log.push(`commit "${description}" ${next === source ? "same" : fmt(next)}`);
            return true;
          },
          report: (message) => log.push(`report: ${message}`),
          readOnly: false,
        }),
      );
      const event = (target: Element | undefined, extra: Record<string, unknown> = {}) => {
        const stopped = { value: false };
        return {
          stopped,
          event: {
            button: 0,
            target,
            clientX: 0,
            clientY: 0,
            shiftKey: false,
            ctrlKey: false,
            metaKey: false,
            key: "",
            preventDefault: () => undefined,
            stopPropagation: () => {
              stopped.value = true;
            },
            ...extra,
          } as never,
        };
      };
      const selected = () => result.current.selected.map((item) => item.id).join(",") || "-";
      log.push(`items: ${items.map((item) => `${item.attribute}=${item.id}[${item.label}]`).join(" ")}`);
      const step = (name: string, run: () => string | void) => {
        let note: string | void = "";
        act(() => {
          note = run();
        });
        log.push(`${name}: selected=${selected()}${note ? ` ${note}` : ""}`);
      };
      const first = rects[0];
      const second = rects[1];
      step("shift pointerdown first", () => {
        const { event: e, stopped } = event(first, { shiftKey: true });
        result.current.onPointerDownCapture(e);
        return `stopped=${stopped.value}`;
      });
      step("shift pointerup", () => {
        window.dispatchEvent(new MouseEvent("pointerup", { shiftKey: true }));
      });
      step("ctrl pointerdown second", () => {
        const { event: e, stopped } = event(second, { ctrlKey: true });
        result.current.onPointerDownCapture(e);
        return `stopped=${stopped.value}`;
      });
      step("escape", () => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });
      step("plain pointerdown+click first", () => {
        const down = event(first);
        result.current.onPointerDownCapture(down.event);
        result.current.onClickCapture(event(first).event);
      });
      step("plain click on background", () => {
        result.current.onPointerDownCapture(event(background).event);
        result.current.onClickCapture(event(background).event);
      });
      step("enter on first", () => {
        const { event: e, stopped } = event(first, { key: "Enter" });
        result.current.onKeyDownCapture(e);
        return `stopped=${stopped.value}`;
      });
      step("ctrl+enter on first", () => {
        const { event: e, stopped } = event(first, { key: "Enter", ctrlKey: true });
        result.current.onKeyDownCapture(e);
        return `stopped=${stopped.value}`;
      });
      step("shift+enter on first", () => {
        const { event: e, stopped } = event(first, { key: "Enter", shiftKey: true });
        result.current.onKeyDownCapture(e);
        return `stopped=${stopped.value}`;
      });
      step("escape again", () => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });
      const selectAll = () =>
        step("select all", () => {
          first?.dispatchEvent(new KeyboardEvent("keydown", { key: "a", ctrlKey: true, bubbles: true }));
        });
      selectAll();
      step("copy", () => result.current.copy());
      step("paste", () => result.current.paste());
      selectAll();
      step("duplicate", () => result.current.duplicate());
      selectAll();
      step("change color", () => result.current.change("color", "Red"));
      selectAll();
      step("set boxless", () => result.current.setBoxless(true));
      selectAll();
      step("set side left", () => result.current.setSide("left"));
      selectAll();
      step("remove", () => result.current.remove());
      unmount();
      root.remove();
      record[kind] = log;
    }
    vi.unstubAllGlobals();
    expect(record).toMatchSnapshot();
  });

  it("records every kind", () => {
    expect(KINDS).toHaveLength(12);
    expect(Object.keys(SOURCES)).toEqual(expect.arrayContaining(KINDS));
  });
});
