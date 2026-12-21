import type { ComponentProps } from "react";
import { previewSlot } from "../../kind-ui-types";

type Props = ComponentProps<typeof import("../../PlantUmlPreview").PlantUmlPreview>;

/** UI descriptor for the plantuml kind. Imports only the `import()` thunk, so the preview stays in its own chunk. */
export const plantumlDescriptor = {
  preview: previewSlot<Props>(
    () => import("../../PlantUmlPreview").then((module) => ({ default: module.PlantUmlPreview })),
    "the PlantUML preview",
  ),
  dialogs: "none" as const,
  inspector: "none" as const,
};
