import type { ComponentProps } from "react";
import { previewSlot } from "../../kind-ui-types";

type Props = ComponentProps<typeof import("../../MindmapDiagramPreview").MindmapDiagramPreview>;

/** UI descriptor for the mindmap kind. Imports only the `import()` thunk, so the preview stays in its own chunk. */
export const mindmapDescriptor = {
  preview: previewSlot<Props>(
    () => import("../../MindmapDiagramPreview").then((module) => ({ default: module.MindmapDiagramPreview })),
    "the mindmap preview",
  ),
};
