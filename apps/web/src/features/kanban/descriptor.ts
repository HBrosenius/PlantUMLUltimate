import type { ComponentProps } from "react";
import { NO_KIND_MENUS, previewSlot } from "../../kind-ui-types";
import { kanbanWiring } from "./kind-wiring";
import { kanbanAnalysis } from "./kind-analysis";

type Props = ComponentProps<typeof import("../../PlantUmlPreview").PlantUmlPreview>;

/**
 * UI descriptor for the Kanban kind (plan step 1): the plain picture with zoom, fit and pan. Board tools, dialogs
 * and the side panel are step 2.
 */
export const kanbanDescriptor = {
  preview: previewSlot<Props>(
    () => import("../../PlantUmlPreview").then((module) => ({ default: module.PlantUmlPreview })),
    "the Kanban preview",
  ),
  dialogs: "none" as const,
  inspector: "none" as const,
  ...kanbanWiring,
  analysis: kanbanAnalysis,
  menus: NO_KIND_MENUS,
};
