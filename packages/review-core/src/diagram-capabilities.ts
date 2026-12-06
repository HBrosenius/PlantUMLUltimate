import type { DiagramKind } from "./diagram-kind";

/**
 * What the app does for each diagram kind, in one place. Lists of kinds ("which kinds have semantic review",
 * "which kinds the AI assistant can change") and the messages that name them are derived from this table, so
 * adding a kind or a capability is one edit here instead of a search for hand-written lists.
 *
 * Kept as plain object literals and functions, with no top-level `Set` or `Map`: this module is imported by code
 * on the first screen, and lazily loaded modules must stay tree-shakeable.
 */
export interface DiagramCapabilities {
  /** The name used in messages, as written in a sentence ("Use Case"). */
  label: string;
  /** `buildReviewGroups` names the changes for this kind (Version history, project review, AI proposals, the CLI). */
  semanticReview: boolean;
  /** "Ask AI to change the selection…" works for this kind. */
  aiEdit: boolean;
  /** The source editor offers Rename symbol and Find references. */
  symbolRename: boolean;
}

export type DiagramCapability = Exclude<keyof DiagramCapabilities, "label">;

/** In display order. A new `DiagramKind` fails to compile until it has a row. */
export const DIAGRAM_CAPABILITIES: Readonly<Record<DiagramKind, DiagramCapabilities>> = {
  sequence: { label: "Sequence", semanticReview: true, aiEdit: true, symbolRename: true },
  gantt: { label: "Gantt", semanticReview: true, aiEdit: true, symbolRename: true },
  c4: { label: "C4", semanticReview: true, aiEdit: true, symbolRename: true },
  state: { label: "State", semanticReview: true, aiEdit: true, symbolRename: true },
  mindmap: { label: "Mindmap", semanticReview: true, aiEdit: true, symbolRename: true },
  wbs: { label: "WBS", semanticReview: true, aiEdit: true, symbolRename: true },
  class: { label: "Class", semanticReview: true, aiEdit: true, symbolRename: true },
  usecase: { label: "Use Case", semanticReview: true, aiEdit: true, symbolRename: true },
  activity: { label: "Activity", semanticReview: true, aiEdit: true, symbolRename: true },
  component: { label: "Component", semanticReview: true, aiEdit: false, symbolRename: true },
};

/** Every kind, in the table's display order. */
export const DIAGRAM_KIND_ORDER: readonly DiagramKind[] = [
  "sequence",
  "gantt",
  "c4",
  "state",
  "mindmap",
  "wbs",
  "class",
  "usecase",
  "activity",
  "component",
];

export const hasSemanticReview = (kind: DiagramKind): boolean => DIAGRAM_CAPABILITIES[kind].semanticReview;
export const supportsAiEdit = (kind: DiagramKind): boolean => DIAGRAM_CAPABILITIES[kind].aiEdit;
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
