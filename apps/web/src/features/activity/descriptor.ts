import type { ComponentProps } from "react";
import { previewSlot } from "../../kind-ui-types";

type Props = ComponentProps<typeof import("../../ActivityDiagramPreview").ActivityDiagramPreview>;

/** UI descriptor for the activity kind. Imports only the `import()` thunk, so the preview stays in its own chunk. */
export const activityDescriptor = {
  preview: previewSlot<Props>(
    () => import("../../ActivityDiagramPreview").then((module) => ({ default: module.ActivityDiagramPreview })),
    "the activity preview",
  ),
};
