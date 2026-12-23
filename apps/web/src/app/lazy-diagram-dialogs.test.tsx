// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as lazy from "./lazy-diagram-dialogs";

const stub = (name: string) => () => <div data-testid={`stub-${name}`}>{name}</div>;

vi.mock("../features/wbs/WbsDialogs", () => ({ AddWbsNodeDialog: stub("AddWbsNodeDialog") }));
vi.mock("../features/mindmap/MindmapPanels", () => ({ MindmapPanels: stub("MindmapPanels") }));
vi.mock("../features/c4/C4Panels", () => ({ C4Panels: stub("C4Panels") }));
vi.mock("../features/kanban/KanbanPanels", () => ({ KanbanPanels: stub("KanbanPanels") }));
vi.mock("../features/state/StatePanels", () => ({ StatePanels: stub("StatePanels") }));
vi.mock("../features/wbs/WbsInspectors", () => ({
  WbsSettingsInspector: stub("WbsSettingsInspector"),
  WbsNodeInspector: stub("WbsNodeInspector"),
  WbsRelationshipInspector: stub("WbsRelationshipInspector"),
}));
vi.mock("../features/wbs/WbsRelinkDialog", () => ({ WbsRelinkDialog: stub("WbsRelinkDialog") }));
vi.mock("../features/wbs/WbsLinkedDeleteDialog", () => ({ WbsLinkedDeleteDialog: stub("WbsLinkedDeleteDialog") }));
vi.mock("../features/activity/ActivityDialogs", () => ({ ActivityDialogs: stub("ActivityDialogs") }));
vi.mock("../features/sequence/SequenceDialogs", () => ({ SequenceDialogs: stub("SequenceDialogs") }));
vi.mock("../features/usecase/UseCaseDialogs", () => ({ UseCaseDialogs: stub("UseCaseDialogs") }));
vi.mock("../projects/LinkedWorkPreviewDialog", () => ({ LinkedWorkPreviewDialog: stub("LinkedWorkPreviewDialog") }));
vi.mock("../features/git/ProposeChangeDialog", () => ({ ProposeChangeDialog: stub("ProposeChangeDialog") }));
vi.mock("../features/git/ProposeNewFileDialog", () => ({ ProposeNewFileDialog: stub("ProposeNewFileDialog") }));
vi.mock("../features/git/OpenFromGitDialog", () => ({ OpenFromGitDialog: stub("OpenFromGitDialog") }));
vi.mock("../features/git/OpenFromLinkDialog", () => ({ OpenFromLinkDialog: stub("OpenFromLinkDialog") }));
vi.mock("../NewDocumentDialog", () => ({ NewDocumentDialog: stub("NewDocumentDialog") }));

afterEach(cleanup);

describe("lazy diagram dialogs", () => {
  const exportsByName = Object.entries(lazy) as [string, React.ComponentType<object>][];

  it("exposes one lazy wrapper per feature chunk", () => {
    expect(exportsByName.map(([name]) => name).sort()).toEqual([
      "ActivityDialogs",
      "AddWbsNodeDialog",
      "C4Panels",
      "KanbanPanels",
      "LinkedWorkPreviewDialog",
      "MindmapPanels",
      "NewDocumentDialog",
      "OpenFromGitDialog",
      "OpenFromLinkDialog",
      "ProposeChangeDialog",
      "ProposeNewFileDialog",
      "SequenceDialogs",
      "StatePanels",
      "UseCaseDialogs",
      "WbsLinkedDeleteDialog",
      "WbsNodeInspector",
      "WbsRelationshipInspector",
      "WbsRelinkDialog",
      "WbsSettingsInspector",
    ]);
  });

  it.each(Object.keys(lazy))("%s loads the real feature component when rendered", async (name) => {
    const Component = (lazy as unknown as Record<string, React.ComponentType<object>>)[name]!;
    render(<Component />);
    expect(await screen.findByTestId(`stub-${name}`)).toBeTruthy();
  });
});
