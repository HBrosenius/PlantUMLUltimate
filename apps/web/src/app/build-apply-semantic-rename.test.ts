import { describe, expect, it, vi } from "vitest";
import { buildApplySemanticRename, type buildApplySemanticRenameInputs } from "./build-apply-semantic-rename";

type Kind =
  | "participant"
  | "actor"
  | "usecase"
  | "class-entity"
  | "activity-action"
  | "activity-partition"
  | "wbs-node"
  | "c4-element"
  | "state";

function setup(overrides: Partial<buildApplySemanticRenameInputs> = {}, rename: unknown = { source: "new source" }) {
  const spies = {
    commitGeneratedSource: vi.fn(() => true),
    commitSource: vi.fn(() => true),
    mapWbsProjectEdit: vi.fn(),
    renameCapacity: vi.fn(),
    renameC4Selection: vi.fn(),
    renameStateSelection: vi.fn(),
    restoreRenamedDiagramFocus: vi.fn(),
    setInteractionMessage: vi.fn(),
    setReferenceSymbol: vi.fn(),
    setResourceFilter: vi.fn(),
    setSourceHighlightedActivityId: vi.fn(),
    setSourceHighlightedClassEntityId: vi.fn(),
    setSourceHighlightedSequenceParticipantId: vi.fn(),
    setSourceHighlightedUseCaseId: vi.fn(),
    setSourceHighlightedWbsNodeId: vi.fn(),
  };
  const providerRename = vi.fn(() => rename);
  const inputs = {
    commandReadOnly: false,
    referenceSymbol: undefined,
    symbolProvider: { rename: providerRename },
    wbsDocument: { nodes: [{ id: "n1" }] },
    ...spies,
    ...overrides,
  } as unknown as buildApplySemanticRenameInputs;
  return { ...spies, providerRename, apply: buildApplySemanticRename(inputs).applySemanticRename };
}

const target = (kind: Kind, key = "old", value = "Old") =>
  ({ mode: "symbol", occurrence: { kind, key, value } }) as never;

describe("buildApplySemanticRename", () => {
  it("does nothing when the command is read-only", () => {
    const s = setup({ commandReadOnly: true });
    expect(s.apply(target("participant"), "x")).toBe(false);
    expect(s.providerRename).not.toHaveBeenCalled();
  });

  it("reports the provider error", () => {
    const s = setup({}, { error: "Name taken" });
    expect(s.apply(target("participant"), "x")).toBe(false);
    expect(s.setInteractionMessage).toHaveBeenCalledWith("Name taken");
    expect(s.commitSource).not.toHaveBeenCalled();
  });

  it("reports a no-op rename", () => {
    const s = setup({}, {});
    expect(s.apply(target("participant"), "x")).toBe(false);
    expect(s.setInteractionMessage).toHaveBeenCalledWith("Rename made no changes");
  });

  it("commits generated sources through the validating commit and stops when it refuses", () => {
    const s = setup(
      { commitGeneratedSource: vi.fn(() => false) },
      { source: "s", validateGenerated: true, nextKey: "k" },
    );
    expect(s.apply(target("participant"), "x")).toBe(false);
    expect(s.commitSource).not.toHaveBeenCalled();
    expect(s.restoreRenamedDiagramFocus).not.toHaveBeenCalled();
  });

  it("commits a plain source, announces the rename and restores focus", () => {
    const s = setup();
    expect(s.apply(target("participant"), "  New ")).toBe(true);
    expect(s.commitSource).toHaveBeenCalledWith("new source", "Rename symbol");
    expect(s.setInteractionMessage).toHaveBeenCalledWith("Renamed Old to New");
    expect(s.restoreRenamedDiagramFocus).toHaveBeenCalledWith("participant", undefined);
  });

  it("maps a renamed WBS node back to the project, only when the node exists", () => {
    const s = setup({}, { source: "s", nextKey: "n2" });
    s.apply(target("wbs-node", "n1"), "x");
    expect(s.mapWbsProjectEdit).toHaveBeenCalledWith({ id: "n1" }, "s");
    expect(s.setSourceHighlightedWbsNodeId).toHaveBeenCalledWith("n2");
    s.mapWbsProjectEdit.mockClear();
    s.apply(target("wbs-node", "missing"), "x");
    expect(s.mapWbsProjectEdit).not.toHaveBeenCalled();
  });

  it("renames the capacity entry and the matching resource filter for a person", () => {
    const s = setup({}, { source: "s", personRename: { from: "Ann", to: "Anna" } });
    s.apply(target("participant"), "Anna");
    expect(s.renameCapacity).toHaveBeenCalledWith("Ann", "Anna");
    const updater = s.setResourceFilter.mock.calls[0]![0] as (c: string) => string;
    expect(updater("ANN")).toBe("Anna");
    expect(updater("Bob")).toBe("Bob");
  });

  it.each([
    ["participant", "setSourceHighlightedSequenceParticipantId"],
    ["actor", "setSourceHighlightedUseCaseId"],
    ["usecase", "setSourceHighlightedUseCaseId"],
    ["class-entity", "setSourceHighlightedClassEntityId"],
    ["activity-action", "setSourceHighlightedActivityId"],
    ["activity-partition", "setSourceHighlightedActivityId"],
  ] as const)("moves the %s highlight to the new key", (kind, setter) => {
    const s = setup({}, { source: "s", nextKey: "next" });
    s.apply(target(kind), "x");
    expect(s[setter]).toHaveBeenCalledWith("next");
  });

  it("makes C4 and state selections follow the rename", () => {
    const s = setup({}, { source: "s", nextKey: "next" });
    s.apply(target("c4-element", "a"), "x");
    expect(s.renameC4Selection).toHaveBeenCalledWith("a", "next");
    s.apply(target("state", "b"), "x");
    expect(s.renameStateSelection).toHaveBeenCalledWith("b", "next");
  });

  it("tolerates missing optional selection callbacks", () => {
    const s = setup({ renameC4Selection: undefined, renameStateSelection: undefined } as never, {
      source: "s",
      nextKey: "n",
    });
    expect(s.apply(target("c4-element"), "x")).toBe(true);
    expect(s.apply(target("state"), "x")).toBe(true);
  });

  it("re-points the reference symbol when it was the one renamed", () => {
    const ref = { kind: "participant" as const, key: "old", label: "Old" };
    const s = setup({ referenceSymbol: ref }, { source: "s", nextKey: "next" });
    s.apply(target("participant"), " New ");
    expect(s.setReferenceSymbol).toHaveBeenCalledWith({ kind: "participant", key: "next", label: "New" });
  });

  it("keeps the old key when the rename gives no next key, and ignores other reference symbols", () => {
    const s = setup({ referenceSymbol: { kind: "participant", key: "old", label: "Old" } });
    s.apply(target("participant"), "x");
    expect(s.setReferenceSymbol).toHaveBeenCalledWith({ kind: "participant", key: "old", label: "x" });
    const t = setup({ referenceSymbol: { kind: "participant", key: "other", label: "O" } });
    t.apply(target("participant"), "x");
    expect(t.setReferenceSymbol).not.toHaveBeenCalled();
  });
});
