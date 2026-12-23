import { hasTreeMarkers, kindTagSuffix } from "@plantuml-studio/review-core";
import type { DiagramKind } from "./model";

/** The `@start…` / `@end…` suffix PlantUML uses for each kind (a column of the `KindMeta` registry). */
export const diagramTagSuffix = kindTagSuffix;

/** Kinds that are a tree of `*`/`+`/`-` depth-marker lines (WBS, Kanban and mindmap). */
export function isTreeKind(kind: DiagramKind): kind is "wbs" | "kanban" | "mindmap" {
  return hasTreeMarkers(kind);
}
