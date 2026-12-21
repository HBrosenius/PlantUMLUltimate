import type { ComponentProps } from "react";
import { featureSlot, kindMenus, previewSlot } from "../../kind-ui-types";
import { activityWiring } from "./kind-wiring";
import { activityAnalysis } from "./kind-analysis";

type Props = ComponentProps<typeof import("../../ActivityDiagramPreview").ActivityDiagramPreview>;

/** UI descriptor for the activity kind. Imports only the `import()` thunk, so the preview stays in its own chunk. */
export const activityDescriptor = {
  preview: previewSlot<Props>(
    () => import("../../ActivityDiagramPreview").then((module) => ({ default: module.ActivityDiagramPreview })),
    "the activity preview",
  ),
  dialogs: {
    forms: featureSlot<ComponentProps<typeof import("./ActivityDialogs").ActivityDialogs>>(
      () => import("./ActivityDialogs").then((module) => ({ default: module.ActivityDialogs })),
      "activity forms",
      { silent: true },
    ),
  },
  inspector: {
    inspectors: featureSlot<ComponentProps<typeof import("./ActivityInspectors").ActivityInspectors>>(
      () => import("./ActivityInspectors").then((module) => ({ default: module.ActivityInspectors })),
      "activity inspectors",
      { silent: true },
    ),
  },
  ...activityWiring,
  analysis: activityAnalysis,
  menus: kindMenus({
    add: () => [
      { id: "activityAction", label: "Action…", dialog: { kind: "add-activity-action" } },
      { id: "activityStructure", label: "Flow structure…", dialog: { kind: "add-activity-structure" } },
      { id: "activityTerminal", label: "Terminal…", dialog: { kind: "add-activity-terminal" } },
      { id: "activityArrow", label: "Flow arrow…", dialog: { kind: "add-activity-arrow" } },
      { id: "activityPartition", label: "Partition…", dialog: { kind: "add-activity-partition" } },
      { id: "activityNote", label: "Note…", dialog: { kind: "add-activity-note" } },
    ],
    commands: {
      lead: [],
      plan: [],
      creation: [
        {
          id: "edit.add-activity-action",
          label: "Add action…",
          category: "Edit",
          dialog: { kind: "add-activity-action" },
        },
        {
          id: "edit.add-activity-partition",
          label: "Add partition…",
          category: "Edit",
          dialog: { kind: "add-activity-partition" },
        },
        { id: "edit.add-activity-note", label: "Add note…", category: "Edit", dialog: { kind: "add-activity-note" } },
        {
          id: "edit.add-activity-structure",
          label: "Add structure…",
          category: "Edit",
          dialog: { kind: "add-activity-structure" },
        },
        {
          id: "edit.add-activity-terminal",
          label: "Add terminal…",
          category: "Edit",
          dialog: { kind: "add-activity-terminal" },
        },
        {
          id: "edit.add-activity-arrow",
          label: "Add arrow…",
          category: "Edit",
          dialog: { kind: "add-activity-arrow" },
        },
      ],
    },
    stageAdd: [
      { id: "action", label: "Action", dialog: { kind: "add-activity-action" } },
      { id: "arrow", label: "Arrow", dialog: { kind: "add-activity-arrow" } },
    ],
    stageRelate: () => ({ kind: "add-activity-arrow" }),
    settings: { ribbon: "activity-settings", command: "activity-settings" },
  }),
};
