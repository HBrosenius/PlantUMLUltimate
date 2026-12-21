import type { ComponentProps } from "react";
import { featureSlot, previewSlot } from "../../kind-ui-types";

type Props = ComponentProps<typeof import("../../ClassDiagramPreview").ClassDiagramPreview>;

/** UI descriptor for the class kind. Imports only the `import()` thunk, so the preview stays in its own chunk. */
export const classDescriptor = {
  preview: previewSlot<Props>(
    () => import("../../ClassDiagramPreview").then((module) => ({ default: module.ClassDiagramPreview })),
    "the class preview",
  ),
  dialogs: {
    forms: featureSlot<ComponentProps<typeof import("./ClassDialogs").ClassDialogs>>(
      () => import("./ClassDialogs").then((module) => ({ default: module.ClassDialogs })),
      "class forms",
      { silent: true },
    ),
  },
  inspector: {
    inspectors: featureSlot<ComponentProps<typeof import("./ClassInspectors").ClassInspectors>>(
      () => import("./ClassInspectors").then((module) => ({ default: module.ClassInspectors })),
      "class inspectors",
      { silent: true },
    ),
  },
};
