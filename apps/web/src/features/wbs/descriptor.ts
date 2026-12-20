import type { ComponentProps } from "react";
import { previewSlot } from "../../kind-ui-types";

type Props = ComponentProps<typeof import("../../WbsDiagramPreview").WbsDiagramPreview>;

/** UI descriptor for the wbs kind. Imports only the `import()` thunk, so the preview stays in its own chunk. */
export const wbsDescriptor = {
  preview: previewSlot<Props>(
    () => import("../../WbsDiagramPreview").then((module) => ({ default: module.WbsDiagramPreview })),
    "the WBS preview",
  ),
};
