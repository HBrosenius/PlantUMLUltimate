import type { DiagramKind } from "./diagram-kind";
import { DIAGRAM_KIND_ORDER, KIND_META, type DiagramCapabilities, type DiagramCapability } from "./diagram-kinds";

/** The capability column of the `KindMeta` registry (diagram-kinds.ts), in display order. */
export const DIAGRAM_CAPABILITIES: Readonly<Record<DiagramKind, DiagramCapabilities>> = {
  sequence: KIND_META.sequence.capabilities,
  gantt: KIND_META.gantt.capabilities,
  c4: KIND_META.c4.capabilities,
  state: KIND_META.state.capabilities,
  mindmap: KIND_META.mindmap.capabilities,
  wbs: KIND_META.wbs.capabilities,
  kanban: KIND_META.kanban.capabilities,
  class: KIND_META.class.capabilities,
  usecase: KIND_META.usecase.capabilities,
  activity: KIND_META.activity.capabilities,
  component: KIND_META.component.capabilities,
  plantuml: KIND_META.plantuml.capabilities,
};

export const hasSemanticReview = (kind: DiagramKind): boolean => DIAGRAM_CAPABILITIES[kind].semanticReview;
export const supportsAiEdit = (kind: DiagramKind): boolean => DIAGRAM_CAPABILITIES[kind].aiEdit;
export const hasWorkList = (kind: DiagramKind): kind is "gantt" | "wbs" => DIAGRAM_CAPABILITIES[kind].workList;
export const usesClassModel = (kind: DiagramKind): kind is "class" | "component" =>
  DIAGRAM_CAPABILITIES[kind].classModel;
export const hasTreeMarkers = (kind: DiagramKind): kind is "wbs" | "kanban" | "mindmap" =>
  DIAGRAM_CAPABILITIES[kind].treeMarkers;
export const supportsPersonalStarter = (kind: DiagramKind): boolean => DIAGRAM_CAPABILITIES[kind].personalStarter;
export const hasKindDiagnostics = (kind: DiagramKind): boolean => DIAGRAM_CAPABILITIES[kind].kindDiagnostics;
export const supportsFormatSource = (kind: DiagramKind): boolean => DIAGRAM_CAPABILITIES[kind].formatSource;
/** Why "Format source" is unavailable for this kind, or undefined when it applies. */
export const formatSourceUnavailableReason = (kind: DiagramKind): string | undefined =>
  supportsFormatSource(kind)
    ? undefined
    : `Format source is not available for ${DIAGRAM_CAPABILITIES[kind].label} diagrams yet.`;
export const supportsSymbolRename = (kind: DiagramKind): boolean => DIAGRAM_CAPABILITIES[kind].symbolRename;

/** The kinds that have a capability, in display order. */
export function kindsWith(capability: DiagramCapability): DiagramKind[] {
  return DIAGRAM_KIND_ORDER.filter((kind) => DIAGRAM_CAPABILITIES[kind][capability]);
}

/** "A", "A and B", "A, B and C". */
export function joinWithAnd(items: readonly string[]): string {
  if (items.length < 2) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** The kinds that have a capability as a sentence fragment, such as "Sequence, Gantt and Class". */
export function describeKindsWith(
  capability: DiagramCapability,
  labelFor: (kind: DiagramKind) => string = (kind) => DIAGRAM_CAPABILITIES[kind].label,
): string {
  return joinWithAnd(kindsWith(capability).map(labelFor));
}
