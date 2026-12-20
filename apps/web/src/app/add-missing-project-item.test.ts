// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const wbsGantt = vi.hoisted(() => ({ convertWbsToGantt: vi.fn(), addMissingGanttTasksToWbs: vi.fn() }));
const parse = vi.hoisted(() => ({ parseWbs: vi.fn() }));
vi.mock("../wbs-gantt", () => wbsGantt);
vi.mock("@plantuml-studio/diagram-wbs", () => parse);

import { createAddMissingProjectItem } from "./add-missing-project-item";

const result = {
  wbsSource: "WBS2",
  ganttSource: "GANTT2",
  warnings: ["careful."],
  links: [{ wbsAlias: "wa", ganttAlias: "TaskA" }],
  dependencies: [{ from: "a", to: "b" }],
};

function build(
  opts: {
    portable?: unknown;
    tabs?: unknown[];
    collaboration?: unknown;
    members?: Record<string, string | undefined>;
  } = {},
) {
  const portable =
    "portable" in opts
      ? opts.portable
      : {
          projectId: "p1",
          diagrams: [
            { id: "w", name: "WBS", document: { current: { source: "WBS1" } } },
            {
              id: "g",
              name: "Gantt",
              document: { current: { source: "GANTT1" } },
              wbsGantt: { wbsDiagramId: "w", links: [], dependencies: [] },
            },
          ],
        };
  const tabsRef = {
    current: {
      documents: opts.tabs ?? [
        { id: "tw", source: "WBS1" },
        { id: "tg", source: "GANTT1" },
      ],
      updateDocumentFormat: vi.fn(),
      activateDocument: vi.fn(),
    },
  };
  const linkedWorkContext = { current: { portable, collaboration: opts.collaboration } };
  const members = opts.members ?? { g: "tg", w: "tw" };
  const singleFileProject = { openMember: vi.fn(async (id: string) => members[id]) };
  const set = {
    setInteractionMessage: vi.fn(),
    setLinkedWorkPreview: vi.fn(),
    setPendingProjectWbsSelection: vi.fn(),
    setSelectedTaskId: vi.fn(),
    updateLinkedSource: vi.fn(),
  };
  const { addMissingProjectItem } = createAddMissingProjectItem({
    linkedWorkContext,
    portable,
    singleFileProject,
    tabsRef,
    ...set,
  } as never);
  return { add: addMissingProjectItem, tabsRef, linkedWorkContext, singleFileProject, ...set };
}

const wbsItem = {
  kind: "wbs",
  key: "n1",
  label: "Node",
  documentId: "w",
  counterpartDocumentId: "g",
  diagramName: "WBS",
} as never;
const ganttItem = {
  kind: "gantt",
  key: "taska",
  label: "Task",
  documentId: "g",
  counterpartDocumentId: "w",
  diagramName: "Gantt",
} as never;

beforeEach(() => {
  wbsGantt.convertWbsToGantt.mockReturnValue(result);
  wbsGantt.addMissingGanttTasksToWbs.mockReturnValue(result);
  parse.parseWbs.mockReturnValue({ nodes: [{ id: "n1", alias: "wa" }] });
});
afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("createAddMissingProjectItem", () => {
  it("does nothing without a project, a counterpart diagram or a connection", async () => {
    const a = build({ portable: undefined });
    await a.add(wbsItem);
    expect(a.singleFileProject.openMember).not.toHaveBeenCalled();
    const b = build();
    await b.add({ ...(wbsItem as object), counterpartDocumentId: "nope" } as never);
    expect(b.setLinkedWorkPreview).not.toHaveBeenCalled();
    const c = build({
      portable: {
        projectId: "p1",
        diagrams: [
          { id: "w", name: "W", document: { current: { source: "" } } },
          { id: "g", name: "G", document: { current: { source: "" } } },
        ],
      },
    });
    await c.add(wbsItem);
    expect(c.singleFileProject.openMember).not.toHaveBeenCalled();
  });

  it("stops when either tab cannot be opened", async () => {
    const a = build({ members: { g: "tg" } });
    await a.add(wbsItem);
    expect(a.setLinkedWorkPreview).not.toHaveBeenCalled();
  });

  it("previews a WBS node being added to the Gantt", async () => {
    const a = build();
    await a.add(wbsItem);
    expect(wbsGantt.convertWbsToGantt).toHaveBeenCalledWith("WBS1", "GANTT1", [], [], "keep-scheduled", true, ["n1"]);
    const preview = a.setLinkedWorkPreview.mock.calls[0]![0];
    expect(preview.label).toBe("Node");
    expect(preview.warnings).toEqual(["careful."]);
    expect(preview.diagrams).toEqual([
      { id: "tw", name: "WBS", before: "WBS1", after: "WBS2" },
      { id: "tg", name: "Gantt", before: "GANTT1", after: "GANTT2" },
    ]);
  });

  it("falls back to the stored document source when a tab has no source", async () => {
    const a = build({ tabs: [] });
    await a.add(ganttItem);
    expect(wbsGantt.addMissingGanttTasksToWbs).toHaveBeenCalledWith("WBS1", "GANTT1", [], [], ["taska"]);
  });

  it("uses the tab's own link metadata over the stored connection", async () => {
    const links = [{ wbsAlias: "x", ganttAlias: "Y" }];
    const a = build({
      tabs: [
        { id: "tw", source: "WBS1" },
        { id: "tg", source: "GANTT1", wbsGanttLinks: links, wbsGanttDependencies: [] },
      ],
    });
    await a.add(wbsItem);
    expect(wbsGantt.convertWbsToGantt.mock.calls[0]![2]).toBe(links);
  });

  it("applies a WBS-to-Gantt addition: writes both sources, metadata, and selects the new task", async () => {
    vi.useFakeTimers();
    const a = build();
    await a.add(wbsItem);
    const apply = a.setLinkedWorkPreview.mock.calls[0]![0].apply as () => boolean;
    expect(apply()).toBe(true);
    expect(a.updateLinkedSource).toHaveBeenNthCalledWith(
      1,
      { id: "tw", source: "WBS1" },
      "WBS2",
      "wbs",
      "Add missing linked work",
    );
    expect(a.updateLinkedSource).toHaveBeenNthCalledWith(
      2,
      { id: "tg", source: "GANTT1" },
      "GANTT2",
      "gantt",
      "Add missing linked work",
    );
    expect(a.tabsRef.current.updateDocumentFormat).toHaveBeenCalledWith("tg", {
      wbsGanttLinks: result.links,
      wbsGanttDependencies: result.dependencies,
    });
    expect(a.setInteractionMessage).toHaveBeenCalledWith("Added Node to Gantt. careful.");
    expect(a.tabsRef.current.activateDocument).toHaveBeenCalledWith("tg");
    vi.advanceTimersByTime(100);
    expect(a.setSelectedTaskId).toHaveBeenCalledWith("taska");
  });

  it("applies a Gantt-to-WBS addition and queues the WBS node selection", async () => {
    parse.parseWbs.mockReturnValue({ nodes: [{ id: "n9", alias: "wa" }] });
    const a = build();
    await a.add(ganttItem);
    const apply = a.setLinkedWorkPreview.mock.calls[0]![0].apply as () => boolean;
    expect(apply()).toBe(true);
    expect(a.setInteractionMessage).toHaveBeenCalledWith("Added Task to WBS. careful.");
    expect(a.tabsRef.current.activateDocument).toHaveBeenCalledWith("tw");
    expect(a.setPendingProjectWbsSelection).toHaveBeenCalledWith({ tabId: "tw", nodeId: "n9" });
  });

  it("omits the warning suffix and selection when nothing matches", async () => {
    wbsGantt.convertWbsToGantt.mockReturnValue({ ...result, warnings: [], links: [] });
    const a = build();
    await a.add(wbsItem);
    const apply = a.setLinkedWorkPreview.mock.calls[0]![0].apply as () => boolean;
    apply();
    expect(a.setInteractionMessage).toHaveBeenCalledWith("Added Node to Gantt");
    expect(a.setSelectedTaskId).not.toHaveBeenCalled();
    wbsGantt.addMissingGanttTasksToWbs.mockReturnValue({ ...result, links: [] });
    const b = build();
    await b.add(ganttItem);
    (b.setLinkedWorkPreview.mock.calls[0]![0].apply as () => boolean)();
    expect(b.setPendingProjectWbsSelection).not.toHaveBeenCalled();
  });

  it.each([
    [
      "the project changed",
      (a: ReturnType<typeof build>) => {
        a.linkedWorkContext.current.portable = { projectId: "other", diagrams: [] } as never;
      },
    ],
    [
      "the WBS is gone",
      (a: ReturnType<typeof build>) => {
        (a.linkedWorkContext.current.portable as { diagrams: unknown[] }).diagrams = [
          { id: "g", wbsGantt: { wbsDiagramId: "w" } },
        ];
      },
    ],
    [
      "the gantt points elsewhere",
      (a: ReturnType<typeof build>) => {
        (
          a.linkedWorkContext.current.portable as { diagrams: { wbsGantt?: { wbsDiagramId: string } }[] }
        ).diagrams[1]!.wbsGantt!.wbsDiagramId = "z";
      },
    ],
    [
      "the user became a viewer",
      (a: ReturnType<typeof build>) => {
        a.linkedWorkContext.current.collaboration = { sharedDocumentId: "p1", role: "viewer" } as never;
      },
    ],
    [
      "the WBS source changed",
      (a: ReturnType<typeof build>) => {
        (a.tabsRef.current.documents[0] as { source: string }).source = "edited";
      },
    ],
    [
      "the gantt source changed",
      (a: ReturnType<typeof build>) => {
        (a.tabsRef.current.documents[1] as { source: string }).source = "edited";
      },
    ],
    [
      "the link metadata changed",
      (a: ReturnType<typeof build>) => {
        (a.tabsRef.current.documents[1] as Record<string, unknown>).wbsGanttLinks = [
          { wbsAlias: "q", ganttAlias: "Q" },
        ];
      },
    ],
  ])("refuses to apply a stale preview when %s", async (_name, mutate) => {
    const a = build();
    await a.add(wbsItem);
    mutate(a);
    const apply = a.setLinkedWorkPreview.mock.calls[0]![0].apply as () => boolean;
    expect(apply()).toBe(false);
    expect(a.setInteractionMessage).toHaveBeenCalledWith(
      "The connected document changed. Cancel and create a fresh preview.",
    );
    expect(a.updateLinkedSource).not.toHaveBeenCalled();
  });

  it("reports conversion errors, with a fallback for non-Error throws", async () => {
    wbsGantt.convertWbsToGantt.mockImplementation(() => {
      throw new Error("boom");
    });
    const a = build();
    await a.add(wbsItem);
    expect(a.setInteractionMessage).toHaveBeenCalledWith("boom");
    wbsGantt.addMissingGanttTasksToWbs.mockImplementation(() => {
      throw "x";
    });
    const b = build();
    await b.add(ganttItem);
    expect(b.setInteractionMessage).toHaveBeenCalledWith("Could not add linked work");
  });
});
