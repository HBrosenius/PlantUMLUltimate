// @vitest-environment jsdom
import { cleanup, render, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSourceEditorRenderer, type UseSourceEditorRendererInputs } from "./build-source-editor";

/* eslint-disable @typescript-eslint/no-explicit-any */
const mocks = vi.hoisted(() => ({
  editorProps: undefined as any,
  setLiveCursor: vi.fn(),
  reportEditorSelection: vi.fn(),
  findTaskAt: vi.fn(),
  findSequenceObjectAt: vi.fn(),
  findUseCaseObjectAt: vi.fn(),
  findClassObjectAt: vi.fn(),
  findActivityObjectAt: vi.fn(),
  findWbsNodeAt: vi.fn(),
  findMindmapNodeAt: vi.fn(),
}));

vi.mock("../CodeEditor", () => ({
  CodeEditor: (props: unknown) => {
    mocks.editorProps = props;
    return <div data-testid="editor" />;
  },
}));
vi.mock("./cursor-store", () => ({ setLiveCursor: mocks.setLiveCursor }));
vi.mock("../features/ai-edits/ai-edit-bridge", () => ({ reportEditorSelection: mocks.reportEditorSelection }));
vi.mock("@plantuml-studio/diagram-gantt", () => ({ findTaskAt: mocks.findTaskAt, parseGantt: vi.fn() }));
vi.mock("@plantuml-studio/diagram-sequence", () => ({ findSequenceObjectAt: mocks.findSequenceObjectAt }));
vi.mock("@plantuml-studio/diagram-usecase", () => ({ findUseCaseObjectAt: mocks.findUseCaseObjectAt }));
vi.mock("@plantuml-studio/diagram-class", () => ({ findClassObjectAt: mocks.findClassObjectAt }));
vi.mock("@plantuml-studio/diagram-activity", () => ({ findActivityObjectAt: mocks.findActivityObjectAt }));
vi.mock("@plantuml-studio/diagram-wbs", () => ({ findWbsNodeAt: mocks.findWbsNodeAt }));
vi.mock("@plantuml-studio/diagram-mindmap", () => ({ findMindmapNodeAt: mocks.findMindmapNodeAt }));

function inputs(kind: string, overrides: Record<string, unknown> = {}) {
  const fn = () => vi.fn();
  const base = {
    editor: {
      repairCategoryFilter: undefined,
      repairHost: "host",
      repairRequest: "req",
      selectionRequest: { from: 1, to: 2 },
      setRepairCategoryFilter: fn(),
      setRepairRequest: fn(),
      setSourceSymbol: fn(),
      setSourceSymbolPosition: fn(),
      setSymbolMenu: fn(),
    },
    activeParticipants: ["p1"],
    activityDocument: { id: "act" },
    analyzeSource: fn(),
    classDocument: {
      entities: [{ id: "E", members: [{ id: "m1", sourceRange: { from: 10, to: 20 } }] }],
    },
    clearSequenceSelection: fn(),
    collaboration: undefined,
    collaborationAppliesToActiveDiagram: false,
    commitSource: fn(),
    openFormatSource: fn(),
    parseResult: { document: { id: "gantt" } },
    problemsOpen: false,
    projectInspectorOpen: false,
    remoteEditFlash: "flash",
    requestSymbolRename: fn(),
    resourcePanelOpen: false,
    selectActivityFromSource: fn(),
    selectClassFromSource: fn(),
    selectSequenceMessage: fn(),
    selectSequenceParticipant: fn(),
    selectSequenceStructure: fn(),
    selectUseCaseFromSource: fn(),
    selectWbsFromSource: fn(),
    mindmap: { document: { id: "mm" }, selectFromSource: fn() },
    c4: { selectFromSource: fn() },
    state: { selectFromSource: fn() },
    sequenceDocument: { participants: [] as unknown[] },
    setProblemPreview: fn(),
    setProblemsOpen: fn(),
    setSourceHighlightedSequenceParticipantId: fn(),
    setSourceHighlightedTaskId: fn(),
    setUnsupportedOpen: fn(),
    symbolAt: vi.fn((): { kind: string; key: string } | undefined => ({ kind: "task", key: "k" })),
    symbolHighlights: [],
    tabs: { activeId: "doc" },
    unsupportedOpen: false,
    update: fn(),
    updateCollaborationSelection: fn(),
    useCaseDocument: { id: "uc" },
    wbsDocument: { id: "wbs" },
    workspace: { diagramKind: kind, source: "SRC", cursor: { line: 1, column: 1 } },
    ...overrides,
  };
  return base as unknown as UseSourceEditorRendererInputs & typeof base;
}

function mount(i: UseSourceEditorRendererInputs) {
  const { result } = renderHook(() => useSourceEditorRenderer(i));
  render(result.current.renderSourceEditor({ visibleRange: { from: 0, to: 5 }, revealWithoutFocus: true }));
  return mocks.editorProps as any;
}
const move = (props: any, position = 5, sourceChanged = false) =>
  props.onCursorChange(2, 3, position, 4, 6, sourceChanged);

beforeEach(() => {
  mocks.editorProps = undefined;
  for (const key of [
    "setLiveCursor",
    "reportEditorSelection",
    "findTaskAt",
    "findSequenceObjectAt",
    "findUseCaseObjectAt",
    "findClassObjectAt",
    "findActivityObjectAt",
    "findWbsNodeAt",
    "findMindmapNodeAt",
  ] as const)
    mocks[key].mockReset();
});
afterEach(cleanup);

describe("useSourceEditorRenderer editor props", () => {
  it("passes the document, source and lens to the editor", () => {
    const i = inputs("gantt");
    const props = mount(i);
    expect(props.documentId).toBe("doc");
    expect(props.value).toBe("SRC");
    expect(props.diagramKind).toBe("gantt");
    expect(props.visibleRange).toEqual({ from: 0, to: 5 });
    expect(props.revealWithoutFocus).toBe(true);
    expect(props.selectedRange).toEqual({ from: 1, to: 2 });
    expect(props.remoteParticipants).toEqual([]);
    expect(props.remoteEditFlash).toBeUndefined();
  });

  it("is read-only only for a viewer of the collaborating diagram, and shares remote state only then", () => {
    expect(mount(inputs("gantt", { collaboration: { role: "viewer" } })).readOnly).toBe(false);
    cleanup();
    const props = mount(
      inputs("gantt", { collaboration: { role: "viewer" }, collaborationAppliesToActiveDiagram: true }),
    );
    expect(props.readOnly).toBe(true);
    expect(props.remoteParticipants).toEqual(["p1"]);
    expect(props.remoteEditFlash).toBe("flash");
    cleanup();
    expect(
      mount(inputs("gantt", { collaboration: { role: "editor" }, collaborationAppliesToActiveDiagram: true })).readOnly,
    ).toBe(false);
  });

  it("commits edits and pending renders", () => {
    const i = inputs("gantt");
    const props = mount(i);
    props.onChange("new");
    expect(i.commitSource).toHaveBeenCalledWith("new", expect.any(String), false);
    props.onRenderPending("pending");
    expect(i.update).toHaveBeenCalledWith("source", "pending");
    props.onFormatSource();
    expect(i.openFormatSource).toHaveBeenCalled();
  });

  it("applies a fix to the source and keeps the repair filter in step", () => {
    const i = inputs("gantt");
    const props = mount(i);
    props.onApplyFix("fixed", "Add end");
    expect(i.commitSource).toHaveBeenCalledWith("fixed", "Apply fix: Add end", false);
    const updater = (i.editor.setRepairCategoryFilter as any).mock.calls[0][0];
    expect(updater({ source: "old", documentId: "doc", category: "c" })).toEqual({
      source: "fixed",
      documentId: "doc",
      category: "c",
    });
    expect(updater(undefined)).toBeUndefined();
  });

  it("scopes the repair category filter to the current source and document", () => {
    const filter = { source: "SRC", documentId: "doc", category: "syntax" };
    expect(
      mount(inputs("gantt", { editor: { ...inputs("gantt").editor, repairCategoryFilter: filter } }))
        .repairCategoryFilter,
    ).toBe("syntax");
    cleanup();
    expect(
      mount(
        inputs("gantt", { editor: { ...inputs("gantt").editor, repairCategoryFilter: { ...filter, source: "OLD" } } }),
      ).repairCategoryFilter,
    ).toBeUndefined();
    cleanup();
    expect(
      mount(
        inputs("gantt", {
          editor: { ...inputs("gantt").editor, repairCategoryFilter: { ...filter, documentId: "x" } },
        }),
      ).repairCategoryFilter,
    ).toBeUndefined();
    cleanup();
    const i = inputs("gantt");
    mount(i).onFilterRepairCategory("syntax");
    expect(i.editor.setRepairCategoryFilter).toHaveBeenCalledWith({
      source: "SRC",
      documentId: "doc",
      category: "syntax",
    });
  });

  it("opens and closes the repair workspace", () => {
    const i = inputs("gantt");
    const props = mount(i);
    props.onOpenRepairWorkspace();
    expect(i.setProblemPreview).toHaveBeenCalledWith(undefined);
    expect(i.setProblemsOpen).toHaveBeenCalledWith(true);
    props.onCloseRepairWorkspace();
    expect(i.setProblemsOpen).toHaveBeenLastCalledWith(false);
    expect(i.setUnsupportedOpen).toHaveBeenCalledWith(false);
    props.onRepairRequestHandled();
    expect(i.editor.setRepairRequest).toHaveBeenCalledWith(undefined);
  });

  it("offers rename and the symbol menu only for kinds that support symbol rename", () => {
    const i = inputs("gantt");
    const props = mount(i);
    expect(props.onRenameRequest).toBe(i.requestSymbolRename);
    expect(props.onSymbolContextMenu(7, 10, 20)).toBe(true);
    expect(i.editor.setSymbolMenu).toHaveBeenCalledWith({ position: 7, x: 10, y: 20 });
    (i.symbolAt as any).mockReturnValueOnce(undefined);
    expect(props.onSymbolContextMenu(8, 1, 1)).toBe(false);
    expect(i.editor.setSymbolMenu).toHaveBeenCalledTimes(1);
    cleanup();
    const unsupported = mount(inputs("plantuml"));
    expect(unsupported.onRenameRequest).toBeUndefined();
    expect(unsupported.onSymbolContextMenu).toBeUndefined();
  });
});

describe("useSourceEditorRenderer cursor handling", () => {
  it("always records the live cursor and the editor selection, and shares it when collaborating", () => {
    const i = inputs("gantt", { collaborationAppliesToActiveDiagram: true });
    move(mount(i));
    expect(mocks.setLiveCursor).toHaveBeenCalledWith("doc", { line: 2, column: 3 }, { line: 1, column: 1 });
    expect(mocks.reportEditorSelection).toHaveBeenCalledWith(4, 6);
    expect(i.updateCollaborationSelection).toHaveBeenCalledWith(2, 3, 4, 6);
  });

  it("does not share the cursor when not collaborating", () => {
    const i = inputs("gantt");
    move(mount(i));
    expect(i.updateCollaborationSelection).not.toHaveBeenCalled();
  });

  it.each([["problemsOpen"], ["unsupportedOpen"], ["projectInspectorOpen"], ["resourcePanelOpen"]])(
    "leaves the selection alone while the %s panel is open",
    (flag) => {
      const i = inputs("gantt", { [flag]: true });
      move(mount(i));
      expect(i.editor.setSourceSymbol).not.toHaveBeenCalled();
      expect(i.setSourceHighlightedTaskId).not.toHaveBeenCalled();
      expect(mocks.setLiveCursor).toHaveBeenCalled();
    },
  );

  it("selects the task under the cursor in a Gantt, by symbol first and by position otherwise", () => {
    const i = inputs("gantt");
    const props = mount(i);
    move(props, 5);
    expect(i.editor.setSourceSymbol).toHaveBeenCalledWith({ kind: "task", key: "k" });
    expect(i.editor.setSourceSymbolPosition).toHaveBeenCalledWith(5);
    expect(i.setSourceHighlightedTaskId).toHaveBeenCalledWith("k");
    (i.symbolAt as any).mockReturnValue(undefined);
    mocks.findTaskAt.mockReturnValue({ id: "from-range" });
    move(props, 6);
    expect(mocks.findTaskAt).toHaveBeenCalledWith(i.parseResult.document, 6);
    expect(i.editor.setSourceSymbol).toHaveBeenLastCalledWith(undefined);
    expect(i.editor.setSourceSymbolPosition).toHaveBeenLastCalledWith(undefined);
    expect(i.setSourceHighlightedTaskId).toHaveBeenLastCalledWith("from-range");
    (i.symbolAt as any).mockReturnValue({ kind: "person", key: "ada" });
    mocks.findTaskAt.mockReturnValue(undefined);
    move(props, 7);
    expect(i.setSourceHighlightedTaskId).toHaveBeenLastCalledWith(undefined);
  });

  it("in a sequence diagram highlights the participant and selects the object under the cursor", () => {
    const participant = { id: "P" };
    const i = inputs("sequence", { sequenceDocument: { participants: [participant] } });
    const props = mount(i);
    mocks.findSequenceObjectAt.mockReturnValue(participant);
    move(props);
    expect(i.setSourceHighlightedSequenceParticipantId).toHaveBeenCalledWith("k");
    expect(i.selectSequenceParticipant).toHaveBeenCalledWith("P", false);
    mocks.findSequenceObjectAt.mockReturnValue({ id: "M", from: "A" });
    move(props);
    expect(i.selectSequenceMessage).toHaveBeenCalledWith("M", false);
    mocks.findSequenceObjectAt.mockReturnValue({ id: "S" });
    move(props);
    expect(i.selectSequenceStructure).toHaveBeenCalledWith("S", false);
  });

  it("in a sequence diagram clears the selection only when nothing is under the cursor", () => {
    const i = inputs("sequence");
    const props = mount(i);
    mocks.findSequenceObjectAt.mockReturnValue(undefined);
    move(props);
    expect(i.clearSequenceSelection).not.toHaveBeenCalled();
    (i.symbolAt as any).mockReturnValue(undefined);
    move(props);
    expect(i.clearSequenceSelection).toHaveBeenCalledTimes(1);
  });

  it("in a sequence diagram ignores a cursor reported by a source edit", () => {
    const i = inputs("sequence");
    move(mount(i), 5, true);
    expect(i.editor.setSourceSymbol).not.toHaveBeenCalled();
    expect(i.selectSequenceMessage).not.toHaveBeenCalled();
  });

  it("selects use case, activity and WBS objects from the source", () => {
    mocks.findUseCaseObjectAt.mockReturnValue({ id: "uc1" });
    const uc = inputs("usecase");
    move(mount(uc));
    expect(uc.selectUseCaseFromSource).toHaveBeenCalledWith("k", "uc1");
    cleanup();
    mocks.findActivityObjectAt.mockReturnValue({ id: "a1" });
    const act = inputs("activity");
    move(mount(act));
    expect(act.selectActivityFromSource).toHaveBeenCalledWith("k", "a1");
    cleanup();
    mocks.findWbsNodeAt.mockReturnValue({ id: "w1" });
    const wbs = inputs("wbs");
    move(mount(wbs));
    expect(wbs.selectWbsFromSource).toHaveBeenCalledWith("k", "w1");
  });

  it("falls back to the WBS selection for kinds without their own branch", () => {
    mocks.findWbsNodeAt.mockReturnValue(undefined);
    const i = inputs("wbs");
    (i.symbolAt as any).mockReturnValue(undefined);
    move(mount(i));
    expect(i.selectWbsFromSource).toHaveBeenCalledWith(undefined, undefined);
    expect(i.editor.setSourceSymbol).toHaveBeenCalledWith(undefined);
  });

  it.each(["class", "component"])("selects the class entity, member and object for %s diagrams", (kind) => {
    mocks.findClassObjectAt.mockReturnValue({ id: "obj" });
    const i = inputs(kind);
    const props = mount(i);
    move(props, 15);
    expect(i.selectClassFromSource).toHaveBeenLastCalledWith("k", "m1", "obj");
    (i.symbolAt as any).mockReturnValue(undefined);
    move(props, 12);
    expect(i.selectClassFromSource).toHaveBeenLastCalledWith("E", "m1", "obj");
    move(props, 99);
    expect(i.selectClassFromSource).toHaveBeenLastCalledWith(undefined, undefined, "obj");
  });

  it("selects the mind map node from the source, but not while a source edit is in flight", () => {
    mocks.findMindmapNodeAt.mockReturnValue({ id: "n1" });
    const i = inputs("mindmap");
    const props = mount(i);
    move(props);
    expect(i.mindmap.selectFromSource).toHaveBeenCalledWith("n1");
    (i.mindmap.selectFromSource as any).mockClear();
    move(props, 5, true);
    expect(i.mindmap.selectFromSource).not.toHaveBeenCalled();
    expect(i.editor.setSourceSymbol).toHaveBeenLastCalledWith({ kind: "task", key: "k" });
  });

  it.each(["c4", "state"] as const)("highlights the %s shape under the cursor and skips it for edits", (kind) => {
    const i = inputs(kind);
    const target = i[kind === "c4" ? "c4" : "state"].selectFromSource as any;
    const props = mount(i);
    move(props, 9);
    expect(target).toHaveBeenLastCalledWith(9);
    expect(i.editor.setSourceSymbol).toHaveBeenLastCalledWith({ kind: "task", key: "k" });
    move(props, 9, true);
    expect(target).toHaveBeenLastCalledWith(undefined);
    expect(i.editor.setSourceSymbol).toHaveBeenLastCalledWith(undefined);
    expect(i.editor.setSourceSymbolPosition).toHaveBeenLastCalledWith(undefined);
  });
});
