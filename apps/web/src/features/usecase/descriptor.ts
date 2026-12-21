import type { ComponentProps } from "react";
import { featureSlot, previewSlot } from "../../kind-ui-types";

type Props = ComponentProps<typeof import("../../UseCaseDiagramPreview").UseCaseDiagramPreview>;

/** UI descriptor for the usecase kind. Imports only the `import()` thunk, so the preview stays in its own chunk. */
export const usecaseDescriptor = {
  preview: previewSlot<Props>(
    () => import("../../UseCaseDiagramPreview").then((module) => ({ default: module.UseCaseDiagramPreview })),
    "the use case preview",
  ),
  dialogs: {
    forms: featureSlot<ComponentProps<typeof import("./UseCaseDialogs").UseCaseDialogs>>(
      () => import("./UseCaseDialogs").then((module) => ({ default: module.UseCaseDialogs })),
      "use case forms",
      { silent: true },
    ),
  },
  inspector: {
    inspectors: featureSlot<ComponentProps<typeof import("./UseCaseInspectors").UseCaseInspectors>>(
      () => import("./UseCaseInspectors").then((module) => ({ default: module.UseCaseInspectors })),
      "use case inspectors",
      { silent: true },
    ),
  },
};
