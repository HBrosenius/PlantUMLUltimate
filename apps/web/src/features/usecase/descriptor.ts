import type { ComponentProps } from "react";
import { previewSlot } from "../../kind-ui-types";

type Props = ComponentProps<typeof import("../../UseCaseDiagramPreview").UseCaseDiagramPreview>;

/** UI descriptor for the usecase kind. Imports only the `import()` thunk, so the preview stays in its own chunk. */
export const usecaseDescriptor = {
  preview: previewSlot<Props>(
    () => import("../../UseCaseDiagramPreview").then((module) => ({ default: module.UseCaseDiagramPreview })),
    "the use case preview",
  ),
};
