// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  build: vi.fn(),
  c4: vi.fn(),
  state: vi.fn(),
  mindmap: vi.fn(),
}));
vi.mock("@plantuml-studio/diagram-mindmap", () => ({ parseMindmap: mocks.mindmap }));
vi.mock("../c4-outline", () => ({ c4OutlineEntries: mocks.c4 }));
vi.mock("../state-outline", () => ({ stateOutlineEntries: mocks.state }));
vi.mock("../diagram-outline", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../diagram-outline")>()),
  buildDiagramOutlineEntries: mocks.build,
}));

import { useDiagramOutlineEntries, type useDiagramOutlineEntriesInputs } from "./use-diagram-outline-entries";

const r = (from: number, to = from + 1) => ({ from, to });
const SOURCE = "line one\nline two\nline three\nline four\n";

const emptyDocs = () => ({
  activityDocument: { controls: [], notes: [], arrows: [], partitions: [], nodes: [] },
  classDocument: { relationships: [], notes: [], packages: [], entities: [] },
  parseResult: { document: { tasks: [], dependencies: [], dividers: [], verticalSeparators: [] } },
  sequenceDocument: { messages: [], participants: [] },
  useCaseDocument: { relationships: [], notes: [], packages: [], elements: [] },
  wbsDocument: { relationships: [], nodes: [] },
  sequenceStructures: [],
  symbolOccurrences: [],
});

function run(diagramKind: string, patch: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  const docs = emptyDocs();
  const inputs = {
    ...docs,
    ...patch,
    outlineVisible: true,
    workspace: { diagramKind, source: SOURCE },
    ...extra,
  } as unknown as useDiagramOutlineEntriesInputs;
  return renderHook(() => useDiagramOutlineEntries(inputs)).result.current.diagramOutlineEntries;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.build.mockReturnValue([]);
  mocks.c4.mockReturnValue([]);
  mocks.state.mockReturnValue([]);
  mocks.mindmap.mockReturnValue({ nodes: [] });
});

describe("useDiagramOutlineEntries", () => {
  it("returns nothing while the outline is hidden, without building anything", () => {
    expect(run("gantt", {}, { outlineVisible: false })).toEqual([]);
    expect(mocks.build).not.toHaveBeenCalled();
  });

  it("describes Gantt dependencies by task label, dividers and separators, sorted by position", () => {
    const entries = run("gantt", {
      parseResult: {
        document: {
          tasks: [{ id: "a", label: "Alpha" }],
          dependencies: [{ predecessorTaskId: "a", successorTaskId: "zz", sourceRange: r(20) }],
          dividers: [{ label: "Phase", sourceRange: r(5) }],
          verticalSeparators: [
            { taskLabel: "Alpha", anchor: "end", direction: "after", offset: -1, sourceRange: r(40) },
            { taskLabel: "Alpha", anchor: "start", direction: "before", offset: 3, sourceRange: r(30) },
          ],
        },
      },
    });
    expect(entries.map((e) => e.label)).toEqual([
      "Phase",
      "Alpha → zz",
      "Alpha start before 3 days",
      "Alpha end after 1 day",
    ]);
    expect(entries[1]).toMatchObject({
      kind: "gantt-dependency",
      group: "Dependencies",
      target: { type: "gantt-dependency", index: 0 },
      line: 3,
    });
    expect(entries[0]!.group).toBeUndefined();
  });

  it("describes sequence messages grouped by their participants", () => {
    const entries = run("sequence", {
      sequenceDocument: {
        messages: [
          { id: "m1", label: "", from: "p1", to: "p2", sourceRange: r(0) },
          { id: "m2", label: "hello", from: "p1", to: "p2", sourceRange: r(10) },
        ],
        participants: [
          { id: "p1", label: "Alice" },
          { id: "p2", label: "Bob" },
        ],
      },
    });
    expect(entries.map((e) => e.label)).toEqual(["Alice → Bob", "hello"]);
    expect(entries[1]).toMatchObject({ group: "Alice → Bob", target: { type: "sequence-message", id: "m2" } });
  });

  it.each([
    [{ branches: [], label: "alt" }, "Fragment", "alt"],
    [{ placement: "left", text: "A note" }, "Note", "A note"],
    [{ participant: "Bob", kind: "activate" }, "Activation", "activate Bob"],
    [{ fromAnchor: "a", label: "2s" }, "Duration", "2s"],
    [{ participants: ["a"], multiline: true, text: "ref text" }, "Reference", "ref text"],
    [{ participants: ["a"], label: "box" }, "Participant box", "box"],
    [{ command: "start", value: "10" }, "Autonumber", "start 10"],
    [{ participantKind: "actor", participant: "Eve" }, "Creation", "create Eve"],
    [{ other: 1 }, "Timeline item", "Timeline item"],
  ])("labels the sequence structure %j as %s", (structure, typeLabel, label) => {
    const entries = run("sequence", {
      sequenceStructures: [{ id: "s", sourceRange: r(3), ...structure }],
    });
    expect(entries[0]).toMatchObject({
      typeLabel,
      label,
      kind: `sequence-${typeLabel.toLowerCase().replaceAll(" ", "-")}`,
      target: { type: "sequence-structure", id: "s" },
    });
  });

  it("describes use case relationships and notes", () => {
    const entries = run("usecase", {
      useCaseDocument: {
        relationships: [
          { id: "r1", label: "", from: "e1", to: "e2", sourceRange: r(0) },
          { id: "r2", label: "uses", from: "e1", to: "e2", sourceRange: r(5) },
        ],
        notes: [{ id: "n1", text: "Note", sourceRange: r(9) }],
        packages: [],
        elements: [
          { id: "e1", label: "Customer" },
          { id: "e2", label: "Pay" },
        ],
      },
    });
    expect(entries.map((e) => [e.kind, e.label])).toEqual([
      ["usecase-relationship", "Customer → Pay"],
      ["usecase-relationship", "uses"],
      ["usecase-note", "Note"],
    ]);
  });

  it.each(["class", "component"])("describes %s relationships and notes", (kind) => {
    const entries = run(kind, {
      classDocument: {
        relationships: [{ id: "r", label: "", from: "a", to: "b", sourceRange: r(0) }],
        notes: [{ id: "n", text: "Hi", sourceRange: r(5) }],
        packages: [],
        entities: [
          { id: "a", label: "A" },
          { id: "b", label: "B" },
        ],
      },
    });
    expect(entries.map((e) => [e.kind, e.label])).toEqual([
      ["class-relationship", "A → B"],
      ["class-note", "Hi"],
    ]);
  });

  it("describes activity controls, notes and arrows with fallbacks", () => {
    const entries = run("activity", {
      activityDocument: {
        controls: [
          { id: "c1", condition: "ok?", kind: "if", sourceRange: r(0) },
          { id: "c2", label: "loop", kind: "while", sourceRange: r(3) },
          { id: "c3", kind: "fork", sourceRange: r(6) },
        ],
        notes: [{ id: "n", text: "N", sourceRange: r(9) }],
        arrows: [
          { id: "a1", label: "go", sourceRange: r(12) },
          { id: "a2", sourceRange: r(15) },
        ],
        partitions: [],
        nodes: [],
      },
    });
    expect(entries.map((e) => e.label)).toEqual(["ok?", "loop", "fork", "N", "go", "Arrow"]);
  });

  it("describes WBS relationships through node labels", () => {
    const entries = run("wbs", {
      wbsDocument: {
        relationships: [{ id: "r", from: "a", to: "unknown", sourceRange: r(0) }],
        nodes: [{ id: "a", label: "Root" }],
      },
    });
    expect(entries[0]).toMatchObject({ kind: "wbs-relationship", label: "Root → unknown" });
  });

  it("takes C4 and state entries from their own outline builders and nothing for mindmaps", () => {
    mocks.c4.mockReturnValue([{ id: "c4", range: r(4) }]);
    mocks.state.mockReturnValue([{ id: "st", range: r(2) }]);
    expect(run("c4").map((e) => e.id)).toEqual(["c4"]);
    expect(mocks.c4).toHaveBeenCalledWith(SOURCE);
    expect(run("state").map((e) => e.id)).toEqual(["st"]);
    expect(run("mindmap")).toEqual([]);
  });

  describe("semantic entries", () => {
    const semantic = (key: string, from = 0) => ({
      id: `s:${key}`,
      kind: "x",
      typeLabel: "X",
      label: key,
      range: r(from),
      line: 1,
      target: { type: "semantic", occurrence: { key } },
    });

    it("merges semantic entries with extras in source order", () => {
      mocks.build.mockReturnValue([semantic("a", 30)]);
      const entries = run("wbs", {
        wbsDocument: { relationships: [{ id: "r", from: "a", to: "b", sourceRange: r(10) }], nodes: [] },
      });
      expect(entries.map((e) => e.id)).toEqual(["wbs:r", "s:a"]);
      expect(mocks.build).toHaveBeenCalledWith(SOURCE, [], "wbs");
    });

    it("marks milestones and non-action activity nodes", () => {
      mocks.build.mockReturnValue([semantic("m", 0), semantic("t", 5), semantic("act", 9)]);
      const entries = run("activity", {
        parseResult: {
          document: { tasks: [{ id: "m", milestone: {} }], dependencies: [], dividers: [], verticalSeparators: [] },
        },
        activityDocument: {
          ...emptyDocs().activityDocument,
          nodes: [
            { id: "t", kind: "start" },
            { id: "act", kind: "action", label: "Do" },
          ],
        },
      });
      expect(entries[0]).toMatchObject({ kind: "gantt-milestone", typeLabel: "Milestone" });
      expect(entries[1]).toMatchObject({ kind: "activity-terminal", typeLabel: "Terminal" });
      expect(entries[2]).toMatchObject({ kind: "x" });
    });

    it("groups WBS nodes under their ancestors, stopping at cycles and unknown parents", () => {
      mocks.build.mockReturnValue([semantic("c", 0), semantic("orphan", 4), semantic("loopy", 8)]);
      const entries = run("wbs", {
        wbsDocument: {
          relationships: [],
          nodes: [
            { id: "root", label: "Root" },
            { id: "mid", label: "Mid", parentId: "root" },
            { id: "c", label: "Child", parentId: "mid" },
            { id: "orphan", label: "O", parentId: "ghost" },
            { id: "loopy", label: "L", parentId: "loopb" },
            { id: "loopb", label: "B", parentId: "loopy" },
          ],
        },
      });
      expect(entries[0]).toMatchObject({ group: "Root / Mid", depth: 2 });
      expect(entries[1]!.group).toBeUndefined();
      expect(entries[2]).toMatchObject({ group: "B", depth: 1 });
    });

    it("groups mindmap nodes from the parsed mindmap", () => {
      mocks.mindmap.mockReturnValue({
        nodes: [
          { id: "p", label: "Parent" },
          { id: "k", label: "Kid", parentId: "p" },
        ],
      });
      mocks.build.mockReturnValue([semantic("k")]);
      expect(run("mindmap")[0]).toMatchObject({ group: "Parent", depth: 1 });
    });

    it("groups use case elements by package, and class entities and activity nodes likewise", () => {
      mocks.build.mockReturnValue([semantic("e")]);
      const uc = run("usecase", {
        useCaseDocument: {
          ...emptyDocs().useCaseDocument,
          packages: [{ id: "p", label: "Pkg" }],
          elements: [{ id: "e", label: "E", packageId: "p" }],
        },
      });
      expect(uc[0]!.group).toBe("Pkg");
      const cls = run("class", {
        classDocument: {
          ...emptyDocs().classDocument,
          packages: [{ id: "p", label: "Core" }],
          entities: [{ id: "e", label: "E", packageId: "p" }],
        },
      });
      expect(cls[0]!.group).toBe("Core");
      const comp = run("component", {
        classDocument: {
          ...emptyDocs().classDocument,
          packages: [{ id: "p", label: "Core" }],
          entities: [{ id: "e", label: "E", packageId: "p" }],
        },
      });
      expect(comp[0]!.group).toBe("Core");
      const act = run("activity", {
        activityDocument: {
          ...emptyDocs().activityDocument,
          partitions: [{ id: "lane", label: "Lane" }],
          nodes: [{ id: "e", kind: "action", partitionId: "lane" }],
        },
      });
      expect(act[0]!.group).toBe("Lane");
    });

    it("never groups entries whose target is not a semantic occurrence", () => {
      mocks.build.mockReturnValue([{ ...semantic("x"), target: { type: "other" } }]);
      expect(
        run("wbs", {
          wbsDocument: {
            relationships: [],
            nodes: [
              { id: "e", label: "E", parentId: "p" },
              { id: "p", label: "P" },
            ],
          },
        })[0]!.group,
      ).toBeUndefined();
    });
  });

  it("returns the same array for unchanged inputs", () => {
    const docs = emptyDocs();
    const inputs = {
      ...docs,
      outlineVisible: true,
      workspace: { diagramKind: "mindmap", source: SOURCE },
    } as unknown as useDiagramOutlineEntriesInputs;
    const hook = renderHook(() => useDiagramOutlineEntries(inputs));
    const first = hook.result.current.diagramOutlineEntries;
    hook.rerender();
    expect(hook.result.current.diagramOutlineEntries).toBe(first);
  });
});
