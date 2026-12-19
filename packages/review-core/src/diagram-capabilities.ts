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
  /** Source is a list of tasks or nodes with dates or links: the phone work list and the Plan commands apply. */
  workList: boolean;
  /** Parsed and edited as classes, members and relationships (Class and Component share one model). */
  classModel: boolean;
  /** Source is a tree of depth-marker lines (WBS and Mindmap). */
  treeMarkers: boolean;
  /** "Save as personal starter" accepts this kind. */
  personalStarter: boolean;
  /**
   * The editor runs this kind's own syntax diagnostics and quick fixes. Off for the generic PlantUML kind, where
   * only the rendering engine's errors are shown (the checks would guess at syntax they do not know).
   */
  kindDiagnostics: boolean;
  /** "Format source" can normalise this kind's source (everything but Activity today). */
  formatSource: boolean;
}

export type DiagramCapability = Exclude<keyof DiagramCapabilities, "label">;

/** A row where every capability defaults to what most kinds do (review and symbol rename on, the rest off). */
function row(label: string, overrides: Partial<Omit<DiagramCapabilities, "label">> = {}): DiagramCapabilities {
  return {
    label,
    semanticReview: true,
    aiEdit: false,
    symbolRename: true,
    workList: false,
    classModel: false,
    treeMarkers: false,
    personalStarter: false,
    kindDiagnostics: true,
    formatSource: true,
    ...overrides,
  };
}

/** In display order. A new `DiagramKind` fails to compile until it has a row. */
export const DIAGRAM_CAPABILITIES: Readonly<Record<DiagramKind, DiagramCapabilities>> = {
  sequence: row("Sequence", { aiEdit: true, personalStarter: true }),
  gantt: row("Gantt", { aiEdit: true, workList: true, personalStarter: true }),
  c4: row("C4", { aiEdit: true, personalStarter: true }),
  state: row("State", { aiEdit: true, personalStarter: true }),
  mindmap: row("Mindmap", { aiEdit: true, treeMarkers: true, personalStarter: true }),
  wbs: row("WBS", { aiEdit: true, workList: true, treeMarkers: true, personalStarter: true }),
  class: row("Class", { aiEdit: true, classModel: true, personalStarter: true }),
  usecase: row("Use Case", { aiEdit: true, personalStarter: true }),
  activity: row("Activity", { aiEdit: true, personalStarter: true, formatSource: false }),
  component: row("Component", { aiEdit: true, classModel: true, personalStarter: true }),
  // Any other PlantUML document (Timing, Object, Deployment, ER, JSON, YAML, Salt...): source editing, rendering,
  // engine diagnostics, export, history and line-level review only.
  plantuml: row("PlantUML", {
    semanticReview: false,
    symbolRename: false,
    kindDiagnostics: false,
    formatSource: false,
  }),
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
  "plantuml",
];

export const hasSemanticReview = (kind: DiagramKind): boolean => DIAGRAM_CAPABILITIES[kind].semanticReview;
export const supportsAiEdit = (kind: DiagramKind): boolean => DIAGRAM_CAPABILITIES[kind].aiEdit;
export const hasWorkList = (kind: DiagramKind): kind is "gantt" | "wbs" => DIAGRAM_CAPABILITIES[kind].workList;
export const usesClassModel = (kind: DiagramKind): kind is "class" | "component" =>
  DIAGRAM_CAPABILITIES[kind].classModel;
export const hasTreeMarkers = (kind: DiagramKind): kind is "wbs" | "mindmap" => DIAGRAM_CAPABILITIES[kind].treeMarkers;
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
