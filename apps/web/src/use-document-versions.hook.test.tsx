// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDocumentVersions } from "./use-document-versions";
import { createDocumentVersion, loadDocumentVersions, type DocumentSnapshot } from "./workspace-storage";
import { resetStorageHealth } from "./storage-health";

let counter = 0;
const newHistory = () => `history-${(counter += 1)}`;

function setup(overrides: { baselineVersionId?: string; historyId?: string; source?: string } = {}) {
  const historyId = overrides.historyId ?? newHistory();
  const activeDocument = {
    id: "doc-1",
    historyId,
    source: overrides.source ?? "@startuml\nA -> B\n@enduml",
    fileName: "a.puml",
    diagramKind: "sequence",
    baselineVersionId: overrides.baselineVersionId,
  } as unknown as DocumentSnapshot;
  const spies = {
    setBaselineVersionId: vi.fn(),
    commitSource: vi.fn(() => true),
    reportError: vi.fn(),
    setInteractionMessage: vi.fn(),
  };
  const view = renderHook(() =>
    useDocumentVersions({
      activeDocument,
      workspace: { source: activeDocument.source, fileName: "a.puml", diagramKind: "sequence" } as never,
      ...spies,
    }),
  );
  return { ...view, ...spies, historyId, activeDocument };
}

beforeEach(() => {
  resetStorageHealth();
  Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: new IDBFactory() });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("initial version", () => {
  it("captures the opened document as the first version", async () => {
    const h = setup();
    await waitFor(async () => expect(await loadDocumentVersions(h.historyId)).toHaveLength(1));
    const [first] = await loadDocumentVersions(h.historyId);
    expect(first).toMatchObject({ label: "Initial version", reason: "opened", pinned: false });
    expect(h.reportError).not.toHaveBeenCalled();
  });

  it("reports storage failures instead of throwing", async () => {
    Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: undefined });
    const h = setup();
    await waitFor(() => expect(h.reportError).toHaveBeenCalled());
  });
});

describe("version history", () => {
  it("opens the dialog with the versions and records the reviewed source", async () => {
    const h = setup();
    await act(() => h.result.current.openVersionHistory());
    expect(h.result.current.versionHistoryOpen).toBe(true);
    expect(h.result.current.documentVersions.map((v) => v.label)).toEqual(["Initial version"]);
    act(() => h.result.current.setVersionHistoryOpen(false));
    expect(h.result.current.versionHistoryOpen).toBe(false);
  });

  it("reports a failing open instead of showing the dialog", async () => {
    const h = setup();
    await waitFor(async () => expect(await loadDocumentVersions(h.historyId)).toHaveLength(1));
    Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: undefined });
    await act(() => h.result.current.openVersionHistory());
    expect(h.reportError).toHaveBeenCalled();
    expect(h.result.current.versionHistoryOpen).toBe(false);
  });
});

describe("recordDocumentVersion", () => {
  it("chains to the previous version, trims labels and pins manual and before-restore versions", async () => {
    const h = setup();
    const manual = await act(() => h.result.current.recordDocumentVersion("manual", "  Release  "));
    expect(manual).toMatchObject({ label: "Release", pinned: true, reason: "manual" });
    const versions = await loadDocumentVersions(h.historyId);
    expect(manual.parentVersionId).toBe(versions.find((v) => v.label === "Initial version")?.id);
    const saved = await act(() => h.result.current.recordDocumentVersion("saved", "   "));
    expect(saved.label).toBeUndefined();
    expect(saved.pinned).toBe(false);
    const restore = await act(() => h.result.current.recordDocumentVersion("before-restore"));
    expect(restore.pinned).toBe(true);
    await waitFor(() => expect(h.result.current.documentVersions.length).toBe(4));
  });

  it("uses overrides (collaboration author, other history) without refreshing the active list", async () => {
    const h = setup();
    await waitFor(async () => expect(await loadDocumentVersions(h.historyId)).toHaveLength(1));
    const other = newHistory();
    const author = { id: "p", name: "Peer", color: "#123456" };
    const version = await act(() =>
      h.result.current.recordDocumentVersion("collaboration", undefined, {
        historyId: other,
        source: "remote source",
        fileName: "remote.puml",
        diagramKind: "class",
        author,
      }),
    );
    expect(version).toMatchObject({ historyId: other, source: "remote source", fileName: "remote.puml", author });
    expect(h.result.current.documentVersions).toHaveLength(0);
  });
});

describe("editing versions", () => {
  async function withVersion() {
    const h = setup();
    const version = await act(() => h.result.current.recordDocumentVersion("manual", "Keep"));
    return { h, version };
  }

  it("edits label and pin state and announces it", async () => {
    const { h, version } = await withVersion();
    await act(() => h.result.current.editDocumentVersion(version, { label: "Renamed", pinned: false }));
    expect(h.setInteractionMessage).toHaveBeenLastCalledWith("Updated document version");
    const stored = (await loadDocumentVersions(h.historyId)).find((v) => v.id === version.id);
    expect(stored).toMatchObject({ label: "Renamed", pinned: false });
  });

  it("reports edit failures", async () => {
    const { h, version } = await withVersion();
    Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: undefined });
    await act(() => h.result.current.editDocumentVersion(version, { label: "x" }));
    expect(h.reportError).toHaveBeenCalled();
    expect(h.setInteractionMessage).not.toHaveBeenCalledWith("Updated document version");
  });

  it("deletes only after confirmation", async () => {
    const { h, version } = await withVersion();
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
    await act(() => h.result.current.removeDocumentVersion(version));
    expect(confirm.mock.calls[0]?.[0]).toContain("Keep");
    expect(await loadDocumentVersions(h.historyId)).toHaveLength(2);
    await act(() => h.result.current.removeDocumentVersion(version));
    expect((await loadDocumentVersions(h.historyId)).some((v) => v.id === version.id)).toBe(false);
    expect(h.setInteractionMessage).toHaveBeenLastCalledWith("Deleted document version");
    expect(h.setBaselineVersionId).not.toHaveBeenCalled();
  });

  it("clears the baseline when the baseline version is deleted", async () => {
    const h0 = setup();
    const baseline = await act(() => h0.result.current.recordDocumentVersion("manual", "Base"));
    cleanup();
    const h = setup({ historyId: h0.historyId, baselineVersionId: baseline.id });
    await waitFor(() => expect(h.result.current.baselineVersion?.id).toBe(baseline.id));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    await act(() => h.result.current.removeDocumentVersion(baseline));
    expect(h.setBaselineVersionId).toHaveBeenCalledWith("doc-1", undefined);
    expect(h.result.current.baselineVersion).toBeUndefined();
  });

  it("reports delete failures", async () => {
    const { h, version } = await withVersion();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: undefined });
    await act(() => h.result.current.removeDocumentVersion(version));
    expect(h.reportError).toHaveBeenCalled();
  });
});

describe("restoring", () => {
  it("snapshots the current text first, then commits the old source and closes the dialog", async () => {
    const h = setup({ source: "current text" });
    const old = await createDocumentVersion({
      historyId: h.historyId,
      source: "old text",
      fileName: "a.puml",
      diagramKind: "sequence",
      reason: "saved",
      label: "Old",
    });
    await act(() => h.result.current.openVersionHistory());
    await act(() => h.result.current.restoreDocumentVersion(old));
    const versions = await loadDocumentVersions(h.historyId);
    expect(versions.find((v) => v.reason === "before-restore")).toMatchObject({ source: "current text", pinned: true });
    expect(h.commitSource).toHaveBeenCalledWith("old text", expect.stringContaining("Restore version from"), false);
    expect(h.setInteractionMessage).toHaveBeenLastCalledWith("Restored Old");
    expect(h.result.current.versionHistoryOpen).toBe(false);
  });

  it("does not overwrite the document when the safety snapshot fails", async () => {
    const h = setup();
    const version = await act(() => h.result.current.recordDocumentVersion("manual", "x"));
    Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: undefined });
    await act(() => h.result.current.restoreDocumentVersion(version));
    expect(h.commitSource).not.toHaveBeenCalled();
    expect(h.reportError).toHaveBeenCalled();
  });
});

describe("baseline", () => {
  it("selects a baseline, pinning it, and clears it again", async () => {
    const h = setup();
    const version = await act(() => h.result.current.recordDocumentVersion("saved", "Candidate"));
    expect(version.pinned).toBe(false);
    await act(() => h.result.current.setBaseline(version));
    expect(h.setBaselineVersionId).toHaveBeenCalledWith("doc-1", version.id);
    expect(h.result.current.baselineVersion).toMatchObject({ id: version.id, pinned: true });
    expect((await loadDocumentVersions(h.historyId)).find((v) => v.id === version.id)?.pinned).toBe(true);
    expect(h.setInteractionMessage).toHaveBeenLastCalledWith("Baseline version selected");
    await act(() => h.result.current.setBaseline(undefined));
    expect(h.result.current.baselineVersion).toBeUndefined();
    expect(h.setInteractionMessage).toHaveBeenLastCalledWith("Baseline cleared");
    act(() => h.result.current.clearBaseline());
    expect(h.setBaselineVersionId).toHaveBeenLastCalledWith("doc-1", undefined);
  });

  it("reports baseline failures", async () => {
    const h = setup();
    const version = await act(() => h.result.current.recordDocumentVersion("saved", "Candidate"));
    Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: undefined });
    await act(() => h.result.current.setBaseline(version));
    expect(h.reportError).toHaveBeenCalled();
  });

  it("loads the stored baseline version on mount and reports load failures", async () => {
    const h0 = setup();
    const version = await act(() => h0.result.current.recordDocumentVersion("manual", "Base"));
    cleanup();
    const h = setup({ historyId: h0.historyId, baselineVersionId: version.id });
    await waitFor(() => expect(h.result.current.baselineVersion?.label).toBe("Base"));
    cleanup();
    Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: undefined });
    const broken = setup({ historyId: h0.historyId, baselineVersionId: version.id });
    await waitFor(() => expect(broken.reportError).toHaveBeenCalled());
  });
});
