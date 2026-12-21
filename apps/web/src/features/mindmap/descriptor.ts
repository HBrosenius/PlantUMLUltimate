import type { ComponentProps } from "react";
import { featureSlot, kindMenus, previewSlot } from "../../kind-ui-types";
import { mindmapWiring } from "./kind-wiring";
import { mindmapAnalysis } from "./kind-analysis";

type Props = ComponentProps<typeof import("../../MindmapDiagramPreview").MindmapDiagramPreview>;

/** UI descriptor for the mindmap kind. Imports only the `import()` thunk, so the preview stays in its own chunk. */
export const mindmapDescriptor = {
  preview: previewSlot<Props>(
    () => import("../../MindmapDiagramPreview").then((module) => ({ default: module.MindmapDiagramPreview })),
    "the mindmap preview",
  ),
  dialogs: {
    panels: featureSlot<ComponentProps<typeof import("./MindmapPanels").MindmapPanels>>(
      () => import("./MindmapPanels").then((module) => ({ default: module.MindmapPanels })),
      "the mindmap editor",
    ),
  },
  inspector: "with-dialogs" as const,
  ...mindmapWiring,
  analysis: mindmapAnalysis,
  menus: kindMenus({
    add: () => [{ id: "mindmapNode", label: "Mindmap node…", key: "N", dialog: { kind: "add-mindmap-node" } }],
    commands: {
      lead: [
        {
          id: "edit.add-mindmap-node",
          label: "Add mindmap node…",
          category: "Edit",
          key: "N",
          dialog: { kind: "add-mindmap-node" },
        },
        { id: "edit.mindmap-settings", label: "Mindmap settings…", category: "Edit", action: "mindmap-settings" },
      ],
      plan: [],
      creation: [],
    },
    // Source-only until visual editing exists: nothing to add from the stage.
    stageAdd: [],
    stageRelate: "none",
    settings: { ribbon: "mindmap-settings-toolbar" },
  }),
};
