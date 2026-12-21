import type { ComponentProps } from "react";
import { featureSlot, previewSlot } from "../../kind-ui-types";

type Props = ComponentProps<typeof import("../../SequenceDiagramPreview").SequenceDiagramPreview>;

/** UI descriptor for the sequence kind. Imports only the `import()` thunk, so the preview stays in its own chunk. */
export const sequenceDescriptor = {
  preview: previewSlot<Props>(
    () => import("../../SequenceDiagramPreview").then((module) => ({ default: module.SequenceDiagramPreview })),
    "the sequence preview",
  ),
  dialogs: {
    forms: featureSlot<ComponentProps<typeof import("./SequenceDialogs").SequenceDialogs>>(
      () => import("./SequenceDialogs").then((module) => ({ default: module.SequenceDialogs })),
      "sequence forms",
      { silent: true },
    ),
  },
  inspector: {
    inspectors: featureSlot<ComponentProps<typeof import("./SequenceInspectors").SequenceInspectors>>(
      () => import("./SequenceInspectors").then((module) => ({ default: module.SequenceInspectors })),
      "sequence inspectors",
      { silent: true },
    ),
  },
};
