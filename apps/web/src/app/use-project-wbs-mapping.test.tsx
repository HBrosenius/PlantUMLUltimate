// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseWbs } from "@plantuml-studio/diagram-wbs";
import { useProjectWbsMapping, type ProjectWbsLink, type UseProjectWbsMappingInputs } from "./use-project-wbs-mapping";

const SOURCE = "@startwbs\n* Root\n** Child\n@endwbs\n";
const RENAMED = "@startwbs\n* Root\n** Renamed\n@endwbs\n";
const childFrom = () => parseWbs(SOURCE).nodes.find((n) => n.label === "Child")!.sourceRange.from;

function makeProject(from = childFrom(), symbolKey = "Child") {
  const declaration = { kind: "wbs-node", symbolKey, from, to: from + 8 };
  return {
    manifest: {
      projectId: "p1",
      documents: [{ id: "doc-a", path: "a.puml" }],
      elements: [{ id: "el-1", documentId: "doc-a", kind: "wbs-node", locator: { from, symbolKey } }],
    },
    resolutions: new Map([["el-1", { state: "resolved", declaration }]]),
    members: [
      { documentId: "doc-a", path: "a.puml", source: SOURCE },
      { documentId: "doc-b", path: "b.puml", source: SOURCE },
    ],
  } as never;
}

function setup(overrides: Partial<UseProjectWbsMappingInputs> = {}) {
  const applyRenameMappings = vi.fn(async () => {});
  const openSingleFileMember = vi.fn(async () => "tab-b" as string | undefined);
  const openLegacyMember = vi.fn(async () => {});
  const selectWbsNode = vi.fn();
  const setPendingProjectWbsSelection = vi.fn();
  const inputs: UseProjectWbsMappingInputs = {
    active: { project: makeProject(), historyId: "project-history-p1-doc-a", fileName: "a.puml" },
    applyRenameMappings: applyRenameMappings as never,
    members: { usingSingleFileProject: true, openSingleFileMember, openLegacyMember },
    selectWbsNode,
    setPendingProjectWbsSelection,
    ...overrides,
  };
  return {
    inputs,
    applyRenameMappings,
    openSingleFileMember,
    openLegacyMember,
    selectWbsNode,
    setPendingProjectWbsSelection,
  };
}

afterEach(() => vi.useRealTimers());

describe("useProjectWbsMapping", () => {
  it("maps a renamed WBS node to its project element with the new declaration", async () => {
    const { inputs, applyRenameMappings } = setup();
    const { result } = renderHook(() => useProjectWbsMapping(inputs));
    const node = parseWbs(SOURCE).nodes.find((n) => n.label === "Child")!;
    result.current.mapWbsProjectEdit(node, RENAMED);
    await vi.waitFor(() => expect(applyRenameMappings).toHaveBeenCalledTimes(1));
    const [documentId, mappings, source] = applyRenameMappings.mock.calls[0] as unknown as [string, any[], string];
    expect(documentId).toBe("doc-a");
    expect(source).toBe(RENAMED);
    expect(mappings[0].elementId).toBe("el-1");
    expect(mappings[0].declaration).toMatchObject({
      kind: "wbs-node",
      symbolKey: "Renamed",
      from: node.sourceRange.from,
    });
    expect(mappings[0].declaration.declarationHash).toEqual(expect.any(String));
  });

  it("does nothing when the edited node no longer exists in the new source", async () => {
    const { inputs, applyRenameMappings } = setup();
    const { result } = renderHook(() => useProjectWbsMapping(inputs));
    const node = parseWbs(SOURCE).nodes.find((n) => n.label === "Child")!;
    result.current.mapWbsProjectEdit(node, "@startwbs\n@endwbs\n");
    await Promise.resolve();
    expect(applyRenameMappings).not.toHaveBeenCalled();
  });

  it("skips an unlinked node (no project element at that offset)", async () => {
    const { inputs, applyRenameMappings } = setup();
    const { result } = renderHook(() => useProjectWbsMapping(inputs));
    await result.current.mapProjectRename("wbs-node", 999, { symbolKey: "x", from: 999, to: 1000 }, SOURCE);
    expect(applyRenameMappings).not.toHaveBeenCalled();
  });

  it("does nothing without a project", async () => {
    const { inputs, applyRenameMappings } = setup();
    inputs.active = { project: undefined, historyId: "h", fileName: "a.puml" };
    const { result } = renderHook(() => useProjectWbsMapping(inputs));
    await result.current.mapProjectRename("wbs-node", 0, { symbolKey: "x", from: 0, to: 1 }, SOURCE);
    expect(applyRenameMappings).not.toHaveBeenCalled();
  });

  it("finds the member by file name when the history id is not a project history id", async () => {
    const { inputs, applyRenameMappings } = setup();
    inputs.active = { ...inputs.active, historyId: "plain-history" };
    const { result } = renderHook(() => useProjectWbsMapping(inputs));
    const from = childFrom();
    await result.current.mapProjectRename(
      "wbs-node",
      from,
      { symbolKey: "Renamed", from, to: from + 11 },
      RENAMED,
      "Child",
    );
    expect(applyRenameMappings).toHaveBeenCalledTimes(1);
  });

  it("skips a rename whose previous symbol key does not match (missing target)", async () => {
    const { inputs, applyRenameMappings } = setup();
    const { result } = renderHook(() => useProjectWbsMapping(inputs));
    const from = childFrom();
    await result.current.mapProjectRename("wbs-node", from, { symbolKey: "x", from, to: from + 1 }, RENAMED, "Other");
    expect(applyRenameMappings).not.toHaveBeenCalled();
  });

  const link = (from: number): ProjectWbsLink =>
    ({ linkId: "l", documentId: "doc-b", path: "b.puml", declaration: { from } }) as ProjectWbsLink;

  it("opens a linked node in a single-file project and requests its selection", async () => {
    const { inputs, openSingleFileMember, setPendingProjectWbsSelection } = setup();
    const { result } = renderHook(() => useProjectWbsMapping(inputs));
    await result.current.openProjectWbsNode(link(childFrom()));
    expect(openSingleFileMember).toHaveBeenCalledWith("doc-b");
    const node = parseWbs(SOURCE).nodes.find((n) => n.label === "Child")!;
    expect(setPendingProjectWbsSelection).toHaveBeenCalledWith({ tabId: "tab-b", nodeId: node.id });
  });

  it("does not request a selection when the single-file member fails to open", async () => {
    const { inputs, setPendingProjectWbsSelection } = setup();
    (inputs.members.openSingleFileMember as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    const { result } = renderHook(() => useProjectWbsMapping(inputs));
    await result.current.openProjectWbsNode(link(childFrom()));
    expect(setPendingProjectWbsSelection).not.toHaveBeenCalled();
  });

  it("opens a legacy member and selects the node after a short delay", async () => {
    vi.useFakeTimers();
    const { inputs, openLegacyMember, selectWbsNode } = setup();
    inputs.members = { ...inputs.members, usingSingleFileProject: false };
    const { result } = renderHook(() => useProjectWbsMapping(inputs));
    await result.current.openProjectWbsNode(link(childFrom()));
    expect(openLegacyMember).toHaveBeenCalledWith("doc-b");
    expect(selectWbsNode).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    const node = parseWbs(SOURCE).nodes.find((n) => n.label === "Child")!;
    expect(selectWbsNode).toHaveBeenCalledWith(node.id);
  });

  it("opens nothing when the link target has no matching node or member", async () => {
    const { inputs, openSingleFileMember, openLegacyMember } = setup();
    const { result } = renderHook(() => useProjectWbsMapping(inputs));
    await result.current.openProjectWbsNode(link(12345));
    await result.current.openProjectWbsNode({ ...link(childFrom()), documentId: "missing" });
    expect(openSingleFileMember).not.toHaveBeenCalled();
    expect(openLegacyMember).not.toHaveBeenCalled();
  });

  it("returns stable callbacks while inputs are unchanged, and new ones when the project changes", () => {
    const { inputs } = setup();
    const { result, rerender } = renderHook((props: UseProjectWbsMappingInputs) => useProjectWbsMapping(props), {
      initialProps: inputs,
    });
    const first = result.current;
    rerender({ ...inputs, active: { ...inputs.active }, members: { ...inputs.members } });
    expect(result.current.mapProjectRename).toBe(first.mapProjectRename);
    expect(result.current.mapWbsProjectEdit).toBe(first.mapWbsProjectEdit);
    expect(result.current.openProjectWbsNode).toBe(first.openProjectWbsNode);
    rerender({ ...inputs, active: { ...inputs.active, project: makeProject() } });
    expect(result.current.mapProjectRename).not.toBe(first.mapProjectRename);
  });
});
