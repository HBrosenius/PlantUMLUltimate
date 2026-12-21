import type { ComponentProps } from "react";
import { featureSlot, previewSlot } from "../../kind-ui-types";

type Props = ComponentProps<typeof import("../../ActivityDiagramPreview").ActivityDiagramPreview>;

/** UI descriptor for the activity kind. Imports only the `import()` thunk, so the preview stays in its own chunk. */
export const activityDescriptor = {
  preview: previewSlot<Props>(
    () => import("../../ActivityDiagramPreview").then((module) => ({ default: module.ActivityDiagramPreview })),
    "the activity preview",
  ),
  dialogs: {
    forms: featureSlot<ComponentProps<typeof import("./ActivityDialogs").ActivityDialogs>>(
      () => import("./ActivityDialogs").then((module) => ({ default: module.ActivityDialogs })),
      "activity forms",
      { silent: true },
    ),
  },
  inspector: {
    inspectors: featureSlot<ComponentProps<typeof import("./ActivityInspectors").ActivityInspectors>>(
      () => import("./ActivityInspectors").then((module) => ({ default: module.ActivityInspectors })),
      "activity inspectors",
      { silent: true },
    ),
  },
};
