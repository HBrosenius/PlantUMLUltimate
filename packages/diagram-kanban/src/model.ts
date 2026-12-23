import type { WbsDocument } from "@plantuml-studio/diagram-wbs";
import type { LanguageDiagnostic, TextRange } from "@plantuml-studio/language-core";

/** Every `id` is the id of the WBS node in `tree`, so edits can use the WBS tree operations. */
export interface KanbanItem {
  id: string;
  /** The whole node line or lines. */
  sourceRange: TextRange;
  /** The node with everything below it. */
  subtreeRange: TextRange;
}

export interface KanbanSubItem extends KanbanItem {
  text: string;
  /** 1 for a direct sub-item of the card, 2 for one below that. */
  level: number;
}

export interface KanbanCard extends KanbanItem {
  /** May hold several lines. */
  text: string;
  /** The stereotype, such as `blocked`, `high` or `done`. It colours the card and is not drawn. */
  label?: string;
  color?: string;
  subItems: KanbanSubItem[];
}

export interface KanbanColumn extends KanbanItem {
  /** The text without the limit. */
  name: string;
  /** From a trailing "(max N)". */
  limit?: number;
  label?: string;
  color?: string;
  cards: KanbanCard[];
}

export interface KanbanBoard {
  title: string;
  columns: KanbanColumn[];
  /** The WBS diagnostics of the source and the board's own. None of them blocks anything. */
  diagnostics: LanguageDiagnostic[];
  tree: WbsDocument;
}
