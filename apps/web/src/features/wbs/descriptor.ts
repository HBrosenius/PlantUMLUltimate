import type { ComponentProps } from "react";
import { featureSlot, kindMenus, previewSlot } from "../../kind-ui-types";
import { wbsWiring } from "./kind-wiring";
import { wbsAnalysis } from "./kind-analysis";

type Props = ComponentProps<typeof import("../../WbsDiagramPreview").WbsDiagramPreview>;

/** UI descriptor for the wbs kind. Imports only the `import()` thunk, so the preview stays in its own chunk. */
export const wbsDescriptor = {
  preview: previewSlot<Props>(
    () => import("../../WbsDiagramPreview").then((module) => ({ default: module.WbsDiagramPreview })),
    "the WBS preview",
  ),
  dialogs: {
    addNode: featureSlot<ComponentProps<typeof import("./WbsDialogs").AddWbsNodeDialog>>(
      () => import("./WbsDialogs").then((module) => ({ default: module.AddWbsNodeDialog })),
      "the WBS node form",
    ),
    relink: featureSlot<ComponentProps<typeof import("./WbsRelinkDialog").WbsRelinkDialog>>(
      () => import("./WbsRelinkDialog").then((module) => ({ default: module.WbsRelinkDialog })),
      "the relink review",
    ),
    linkedDelete: featureSlot<ComponentProps<typeof import("./WbsLinkedDeleteDialog").WbsLinkedDeleteDialog>>(
      () => import("./WbsLinkedDeleteDialog").then((module) => ({ default: module.WbsLinkedDeleteDialog })),
      "the linked delete review",
    ),
  },
  inspector: {
    settings: featureSlot<ComponentProps<typeof import("./WbsInspectors").WbsSettingsInspector>>(
      () => import("./WbsInspectors").then((module) => ({ default: module.WbsSettingsInspector })),
      "WBS settings",
    ),
    node: featureSlot<ComponentProps<typeof import("./WbsInspectors").WbsNodeInspector>>(
      () => import("./WbsInspectors").then((module) => ({ default: module.WbsNodeInspector })),
      "the WBS node inspector",
    ),
    relationship: featureSlot<ComponentProps<typeof import("./WbsInspectors").WbsRelationshipInspector>>(
      () => import("./WbsInspectors").then((module) => ({ default: module.WbsRelationshipInspector })),
      "the WBS relationship inspector",
    ),
  },
  ...wbsWiring,
  analysis: wbsAnalysis,
  menus: kindMenus({
    add: () => [{ id: "wbsNode", label: "WBS node…", key: "N", dialog: { kind: "add-wbs-node" } }],
    commands: {
      lead: [
        {
          id: "edit.add-wbs-node",
          label: "Add WBS node…",
          category: "Edit",
          key: "N",
          dialog: { kind: "add-wbs-node" },
        },
        { id: "edit.wbs-settings", label: "WBS settings…", category: "Edit", action: "wbs-settings" },
      ],
      plan: [],
      creation: [],
    },
    stageAdd: [{ id: "node", label: "Node", dialog: { kind: "add-wbs-node" } }],
    stageRelate: "none",
    settings: { ribbon: "wbs-settings-toolbar" },
  }),
};
