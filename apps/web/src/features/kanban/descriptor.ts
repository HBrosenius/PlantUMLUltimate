import type { ComponentProps } from "react";
import { featureSlot, kindMenus, previewSlot } from "../../kind-ui-types";
import { kanbanAnalysis } from "./kind-analysis";
import { kanbanWiring } from "./kind-wiring";
import { requestKanban } from "./kanban-bridge";

type Props = ComponentProps<typeof import("./KanbanDiagramPreview").KanbanDiagramPreview>;

const addColumn = { kind: "add-kanban-column" } as const;
const addCard = { kind: "add-kanban-card" } as const;

/** UI descriptor for the Kanban kind. Imports only the `import()` thunks, so the board stays in its own chunks. */
export const kanbanDescriptor = {
  preview: previewSlot<Props>(
    () => import("./KanbanDiagramPreview").then((module) => ({ default: module.KanbanDiagramPreview })),
    "the Kanban board",
  ),
  dialogs: {
    panels: featureSlot<ComponentProps<typeof import("./KanbanPanels").KanbanPanels>>(
      () => import("./KanbanPanels").then((module) => ({ default: module.KanbanPanels })),
      "the Kanban editor",
    ),
  },
  inspector: "with-dialogs" as const,
  ...kanbanWiring,
  analysis: kanbanAnalysis,
  menus: kindMenus({
    add: () => [
      { id: "kanbanColumn", label: "Column…", dialog: addColumn },
      { id: "kanbanCard", label: "Card…", key: "N", dialog: addCard },
    ],
    commands: {
      lead: [
        { id: "edit.add-kanban-column", label: "Add column…", category: "Edit", dialog: addColumn },
        { id: "edit.add-kanban-card", label: "Add card…", category: "Edit", key: "N", dialog: addCard },
        { id: "edit.kanban-settings", label: "Board settings…", category: "Edit", action: "wbs-settings" },
        {
          id: "export.copy-board",
          label: "Copy with board look",
          category: "Export",
          action: "copy-board",
          enabled: () => true,
        },
      ],
      plan: [],
      creation: [],
    },
    stageAdd: [
      { id: "column", label: "Column", dialog: addColumn },
      { id: "card", label: "Card", dialog: addCard },
    ],
    stageRelate: "none",
    settings: { ribbon: "wbs-settings-toolbar" },
    fileCopy: { label: "Copy with board look", run: () => requestKanban("copy") },
  }),
};
