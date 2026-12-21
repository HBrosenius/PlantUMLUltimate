import type { ComponentProps } from "react";
import { featureSlot, previewSlot } from "../../kind-ui-types";

type Props = ComponentProps<typeof import("../../StateDiagramPreview").StateDiagramPreview>;

/** UI descriptor for the state kind. Imports only the `import()` thunk, so the preview stays in its own chunk. */
export const stateDescriptor = {
  preview: previewSlot<Props>(
    () => import("../../StateDiagramPreview").then((module) => ({ default: module.StateDiagramPreview })),
    "the state preview",
  ),
  dialogs: {
    panels: featureSlot<ComponentProps<typeof import("./StatePanels").StatePanels>>(
      () => import("./StatePanels").then((module) => ({ default: module.StatePanels })),
      "the state editor",
    ),
  },
  inspector: "with-dialogs" as const,
};
