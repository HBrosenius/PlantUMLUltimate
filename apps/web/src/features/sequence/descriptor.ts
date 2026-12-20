import type { ComponentProps } from "react";
import { previewSlot } from "../../kind-ui-types";

type Props = ComponentProps<typeof import("../../SequenceDiagramPreview").SequenceDiagramPreview>;

/** UI descriptor for the sequence kind. Imports only the `import()` thunk, so the preview stays in its own chunk. */
export const sequenceDescriptor = {
  preview: previewSlot<Props>(
    () => import("../../SequenceDiagramPreview").then((module) => ({ default: module.SequenceDiagramPreview })),
    "the sequence preview",
  ),
};
