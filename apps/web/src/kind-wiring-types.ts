import type { DiagramOutlineEntry } from "./diagram-outline";
import type { SemanticSymbolOccurrence } from "./semantic-symbol-provider";
import type { StageSelection, StageSelectionInput } from "./stage/stage-selection";
import type { ActivityDocument } from "../../../packages/diagram-activity/src/model";
import type { ClassDocument } from "../../../packages/diagram-class/src/model";
import type { GanttDocument } from "../../../packages/diagram-gantt/src/model";
import type { DiagramParseResult } from "../../../packages/language-core/src/index";
import type { SequenceDocument, SequenceStructure } from "../../../packages/diagram-sequence/src/index";
import type { UseCaseDocument } from "../../../packages/diagram-usecase/src/model";
import type { WbsDocument } from "../../../packages/diagram-wbs/src/model";
import type { C4Editor, C4SelectionState } from "./features/c4/use-c4-editor";
import type { MindmapEditor } from "./features/mindmap/use-mindmap-editor";
import type { StateEditor, StateSelectionState } from "./features/state/use-state-editor";

/**
 * What the kind registry holds for the outline, the source editor's cursor, Stage selection and multi-select
 * (C1, PR 7). Every slot is plain functions and flags; a descriptor reads them from its `kind-wiring.ts`. The
 * per-kind controllers still own their state (see `use-kind-selections`): these slots only say what to do with it.
 */

/** The documents App derives for the active kind (the other kinds hold a shared empty document). */
export type KindDocuments = {
  parseResult: DiagramParseResult<GanttDocument>;
  sequenceDocument: SequenceDocument;
  useCaseDocument: UseCaseDocument;
  classDocument: ClassDocument;
  activityDocument: ActivityDocument;
  wbsDocument: WbsDocument;
};

// ---- Outline (row 37) --------------------------------------------------------------------------------------

export type OutlineEntryBuilder = (
  id: string,
  kind: string,
  typeLabel: string,
  label: string,
  range: { from: number; to: number },
  target: DiagramOutlineEntry["target"],
  group?: string,
) => DiagramOutlineEntry;

export type OutlineContext = KindDocuments & {
  source: string;
  sequenceStructures: readonly SequenceStructure[];
  /** Builds an entry with its source line. */
  entry: OutlineEntryBuilder;
  /** The label of a task, participant, element, entity or node by id (or the id itself). */
  named(id: string): string;
};

export type OutlineHierarchyNode = { label: string; parentId?: string | undefined };

export type KindOutline = {
  /** Entries beyond the semantic symbols (relationships, notes, dependencies, ...), in the order they are listed. */
  extras?: (context: OutlineContext) => DiagramOutlineEntry[];
  /** The containers an entry's group and depth come from: `[id, node]` pairs, later pairs replacing earlier ones. */
  hierarchy?: (context: OutlineContext) => Iterable<readonly [string, OutlineHierarchyNode]>;
};

// ---- Source editor cursor (row 36) -------------------------------------------------------------------------

export type EditorCursorContext = KindDocuments & {
  position: number;
  /** True when the report comes from a source edit that React has not parsed yet. */
  sourceChanged: boolean;
  symbolAt(position: number): SemanticSymbolOccurrence | undefined;
  /** Highlights the symbol (or clears the highlight) and remembers the cursor position it was read at. */
  trackSymbol(occurrence: SemanticSymbolOccurrence | undefined): void;
  setSourceHighlightedTaskId(id: string | undefined): void;
  setSourceHighlightedSequenceParticipantId(id: string | undefined): void;
  clearSequenceSelection(): void;
  selectSequenceParticipant(id: string | undefined, reveal?: boolean): void;
  selectSequenceMessage(id: string | undefined, reveal?: boolean): void;
  selectSequenceStructure(id: string | undefined, reveal?: boolean): void;
  selectUseCaseFromSource(highlightedId: string | undefined, fallbackObjectId?: string): void;
  selectClassFromSource(
    highlightedEntityId: string | undefined,
    highlightedMemberId: string | undefined,
    fallbackObjectId?: string,
  ): void;
  selectActivityFromSource(highlightedId: string | undefined, fallbackObjectId?: string): void;
  selectWbsFromSource(highlightedId: string | undefined, fallbackNodeId?: string): void;
  mindmap: Pick<MindmapEditor, "document" | "selectFromSource">;
  c4: Pick<C4Editor, "selectFromSource">;
  state: Pick<StateEditor, "selectFromSource">;
};

export type KindEditorWiring = {
  /** Selection and highlight effects of the editor cursor moving to `position`. */
  onCursor(context: EditorCursorContext): void;
};

// ---- Stage selection (rows 38 and 49) ---------------------------------------------------------------------

export type StageRestoreContext = KindDocuments & {
  symbolAt(position: number): SemanticSymbolOccurrence | undefined;
  selectTask(taskId: string): void;
  selectSequenceParticipant(id: string | undefined, reveal?: boolean): void;
  selectSequenceMessage(id: string | undefined, reveal?: boolean): void;
  selectSequenceStructure(id: string | undefined, reveal?: boolean): void;
  selectUseCaseFromSource(highlightedId: string | undefined, fallbackObjectId?: string): void;
  selectClassFromSource(
    highlightedEntityId: string | undefined,
    highlightedMemberId: string | undefined,
    fallbackObjectId?: string,
  ): void;
  selectActivityFromSource(highlightedId: string | undefined, fallbackObjectId?: string): void;
  selectWbsFromSource(highlightedId: string | undefined, fallbackNodeId?: string): void;
  c4Selection: Pick<C4SelectionState, "document" | "select">;
  stateSelection: Pick<StateSelectionState, "document" | "select">;
};

export type KindStageSelection = {
  /** Describes the selection in the dock's terms; omitted kinds use the generic item families. */
  describe?: (input: StageSelectionInput) => StageSelection | undefined;
  /** Selects the element at `position` again after a rename in the Source Lens dropped the selection. */
  restore?: (context: StageRestoreContext, position: number) => void;
};

// ---- Multi-select (row 40) --------------------------------------------------------------------------------

export type BulkRemovePlan = {
  /** Applies the deletion to `source`; `applied` selected items, `removed` including what went with them. */
  run(source: string, keys: string[]): { applied: number; removed: number; source: string };
  confirm(applied: number, removed: number): string;
  describe(applied: number): string;
  report(removed: number): string;
};

export type KindMultiSelect = {
  /** False when the kind has no multi-select (Gantt), so the hook leaves its events alone. */
  enabled: boolean;
  /** Shift-dragging a node places a branch before its target, so only a stationary Shift click toggles (WBS, mindmap). */
  shiftDragReorders: boolean;
  /** Enter toggles only with Ctrl or Cmd, because Shift+Enter adds a sibling (mindmap). */
  enterNeedsCtrl: boolean;
  /** A click on a node's box misses its label, so the nearest label with this attribute stands for it (mindmap). */
  nearestLabelAttribute?: string;
  /** Paste and duplicate target a node: the attribute that marks it and how to find the parent a duplicate goes under. */
  pasteNode?: { attribute: string; parentOf(source: string, id: string | undefined): string | undefined };
  /** Bulk delete; kinds without one ignore the Delete command. */
  remove?: BulkRemovePlan;
  /** Whether the box and side commands apply (mindmap). */
  branchStyle: boolean;
};

export type KindWiring = {
  /** The marker tree of a kind that uses the WBS selection (WBS itself and the Kanban board). */
  tree?: (source: string) => WbsDocument;
  outline: KindOutline;
  editor: KindEditorWiring;
  selection: KindStageSelection;
  multiSelect: KindMultiSelect;
};

/** Identity helper that type-checks one kind's wiring. */
export function kindWiring(wiring: KindWiring): KindWiring {
  return wiring;
}

/** The multi-select rules of a kind with the common behaviour (every flag off). */
export const COMMON_MULTI_SELECT: KindMultiSelect = {
  enabled: true,
  shiftDragReorders: false,
  enterNeedsCtrl: false,
  branchStyle: false,
};
