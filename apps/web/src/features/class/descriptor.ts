import type { ComponentProps } from "react";
import { previewSlot } from "../../kind-ui-types";

type Props = ComponentProps<typeof import("../../ClassDiagramPreview").ClassDiagramPreview>;

/** UI descriptor for the class kind. Imports only the `import()` thunk, so the preview stays in its own chunk. */
export const classDescriptor = {
  preview: previewSlot<Props>(
    () => import("../../ClassDiagramPreview").then((module) => ({ default: module.ClassDiagramPreview })),
    "the class preview",
  ),
};
