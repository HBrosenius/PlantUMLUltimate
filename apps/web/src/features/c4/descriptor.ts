import type { ComponentProps } from "react";
import { featureSlot, previewSlot } from "../../kind-ui-types";

type Props = ComponentProps<typeof import("../../C4DiagramPreview").C4DiagramPreview>;

/** UI descriptor for the c4 kind. Imports only the `import()` thunk, so the preview stays in its own chunk. */
export const c4Descriptor = {
  preview: previewSlot<Props>(
    () => import("../../C4DiagramPreview").then((module) => ({ default: module.C4DiagramPreview })),
    "the C4 preview",
  ),
  dialogs: {
    panels: featureSlot<ComponentProps<typeof import("./C4Panels").C4Panels>>(
      () => import("./C4Panels").then((module) => ({ default: module.C4Panels })),
      "the C4 editor",
    ),
  },
  inspector: "with-dialogs" as const,
};
