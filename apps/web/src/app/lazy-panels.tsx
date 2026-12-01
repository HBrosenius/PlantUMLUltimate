import type { ComponentProps } from "react";
import { lazyFeature } from "../lazy-feature";

/**
 * Panels that are never on screen at first paint: each is gated by a selection or an open project, so its
 * chunk loads the first time the gate opens instead of weighing down the entry chunk. They render nothing
 * while loading (`silent`) because the gate itself is the user's cue.
 */
export const GanttForecastView = lazyFeature<ComponentProps<typeof import("../GanttForecastView").GanttForecastView>>(
  () => import("../GanttForecastView").then((module) => ({ default: module.GanttForecastView })),
  "the forecast",
  { silent: true },
);

export const ProjectNavigator = lazyFeature<
  ComponentProps<typeof import("../projects/ProjectNavigator").ProjectNavigator>
>(
  () => import("../projects/ProjectNavigator").then((module) => ({ default: module.ProjectNavigator })),
  "the project navigator",
  { silent: true },
);

export const TaskInspector = lazyFeature<ComponentProps<typeof import("../TaskInspector").TaskInspector>>(
  () => import("../TaskInspector").then((module) => ({ default: module.TaskInspector })),
  "the task inspector",
  { silent: true },
);
