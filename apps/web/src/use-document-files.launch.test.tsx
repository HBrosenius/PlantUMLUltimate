// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./file-service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./file-service")>()),
  openDocumentFile: vi.fn(),
}));
vi.mock("./recent-files", () => ({ rememberRecentFile: vi.fn(async () => undefined) }));

import { useDocumentFiles } from "./use-document-files";
import { openDocumentFile } from "./file-service";
import { pendingMermaidReports } from "./mermaid-events";

const SOURCE = "@startuml\nA -> B\n@enduml";
const NATIVE = "PUMLUDOC";

/** The real launch queue registration over a stand-in for the browser's queue. */
function setup(onProjectLaunch?: () => Promise<boolean>) {
  let consumer: (params: { files: unknown[] }) => void = () => undefined;
  Object.defineProperty(window, "launchQueue", {
    configurable: true,
    value: { setConsumer: (next: typeof consumer) => (consumer = next) },
  });
  const spies = {
    addDocument: vi.fn(() => "new-1"),
    closeNewDocumentDialog: vi.fn(),
    reportError: vi.fn(),
    setInteractionMessage: vi.fn(),
  };
  const view = renderHook(() =>
    useDocumentFiles({
      hydrated: true,
      workspace: { source: SOURCE, fileName: "a.puml" } as never,
      setWorkspace: vi.fn(),
      tabs: { activeId: "a", documents: [], addDocument: spies.addDocument, getDocument: () => undefined } as never,
      fileHandles: { current: new Map() },
      fileSnapshots: { current: new Map() },
      externalCheckSnoozedUntil: { current: new Map() },
      recordDocumentVersion: vi.fn(async () => ({})),
      refreshHistoryControls: vi.fn(),
      resetSelection: vi.fn(),
      reportError: spies.reportError,
      setInteractionMessage: spies.setInteractionMessage,
      closeNewDocumentDialog: spies.closeNewDocumentDialog,
      ...(onProjectLaunch ? { onProjectLaunch } : {}),
    }),
  );
  const launch = async (...files: [name: string, content: string][]) => {
    await act(async () => {
      consumer({
        files: files.map(([name, content]) => ({ name, getFile: async () => new File([content], name) })),
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  };
  return { ...view, ...spies, launch };
}

const tooLarge = "x".repeat(500_001);

beforeEach(() => void pendingMermaidReports.splice(0));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("launched files", () => {
  it("closes the start screen once a PlantUML file or a project has opened", async () => {
    const onProjectLaunch = vi.fn(async () => false);
    const h = setup(onProjectLaunch);
    await h.launch(["one.puml", SOURCE]);
    expect(h.addDocument).toHaveBeenCalledTimes(1);
    expect(h.closeNewDocumentDialog).toHaveBeenCalledTimes(1);
    onProjectLaunch.mockResolvedValueOnce(true);
    await h.launch(["plan.pumlu", NATIVE]);
    expect(h.closeNewDocumentDialog).toHaveBeenCalledTimes(2);
  });

  it("says why a PlantUML file could not be opened, with its name, and not in the status bar", async () => {
    const h = setup();
    await h.launch(["big.puml", tooLarge]);
    expect(pendingMermaidReports).toEqual([{ failure: "big.puml: PlantUML source exceeds the 500 kB text limit" }]);
    expect(h.reportError).not.toHaveBeenCalled();
    expect(h.setInteractionMessage).not.toHaveBeenCalled();
    expect(h.closeNewDocumentDialog).not.toHaveBeenCalled();
  });

  it("says why a project could not be opened, once, without trying it again as a plain document", async () => {
    const h = setup(vi.fn(() => Promise.reject(new Error("Document payload is damaged"))));
    await h.launch(["plan.pumlu", NATIVE]);
    expect(pendingMermaidReports).toEqual([{ failure: "plan.pumlu: Document payload is damaged" }]);
    expect(h.reportError).not.toHaveBeenCalled();
    expect(h.addDocument).not.toHaveBeenCalled();
    expect(h.closeNewDocumentDialog).not.toHaveBeenCalled();
  });

  it("says nothing, and asks no second time, when the user cancelled a project", async () => {
    const prompt = vi.spyOn(window, "prompt");
    const h = setup(vi.fn(async () => false));
    await h.launch(["locked.pumlu", NATIVE]);
    expect(prompt).not.toHaveBeenCalled();
    expect(pendingMermaidReports).toEqual([]);
    expect(h.reportError).not.toHaveBeenCalled();
    expect(h.addDocument).not.toHaveBeenCalled();
    expect(h.closeNewDocumentDialog).not.toHaveBeenCalled();
  });

  it("keeps every failure from files launched together while another one opens", async () => {
    const h = setup();
    await h.launch(["big.puml", tooLarge], ["good.puml", SOURCE], ["huge.puml", tooLarge]);
    expect(pendingMermaidReports.map((entry) => "failure" in entry && entry.failure.split(":")[0]).sort()).toEqual([
      "big.puml",
      "huge.puml",
    ]);
    expect(h.addDocument).toHaveBeenCalledTimes(1);
    expect(h.closeNewDocumentDialog).toHaveBeenCalledTimes(1);
  });

  it("leaves a failed ordinary Open in the status bar channel", async () => {
    const failure = new Error("Could not read");
    vi.mocked(openDocumentFile).mockRejectedValueOnce(failure);
    const h = setup();
    await act(() => h.result.current.openDocument());
    expect(h.reportError).toHaveBeenCalledWith(failure);
    expect(pendingMermaidReports).toEqual([]);
  });
});
