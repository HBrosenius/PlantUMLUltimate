import type { CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import type { HighlightStyle, StreamParser } from "@codemirror/language";
import type { Diagnostic } from "@codemirror/lint";
import type { parseGantt } from "@plantuml-studio/diagram-gantt";
import type { AiRangeContext, AiSourceRange } from "./ai-ranges";
import type { DiagramQuickFix } from "./diagram-diagnostics";
import type { BulkOccurrence, DiagramBulkItem, DiagramClipboard, Range } from "./diagram-bulk-shared";
import type { ProviderContext, SemanticSymbolOccurrence } from "./semantic-symbol-provider";

/**
 * What the kind registry holds for the analysis functions (C1, PR 8): diagnostics and quick fixes, the editor
 * language, the symbol provider, the AI edit ranges, the bulk operations and the source formatter. Every slot is
 * plain functions and flags that import only what the old per-kind switches already imported eagerly, so nothing
 * here moves a parser into a lazy chunk or out of the main one.
 */

/** The result every bulk edit reports: the new source, how many items were edited and how many were skipped. */
export type BulkChange = { source: string; applied: number; skipped: number };

/** The editor language of a kind: the stream tokenizer, its highlight style and its completion source. */
export type KindLanguage = {
  mode: StreamParser<any>;
  highlights: HighlightStyle;
  completions: (context: CompletionContext) => CompletionResult | null;
};

export type KindDiagnostics = {
  /** The kind's own diagnostics (the shared repairs and statement checks run on top of them). */
  diagnostics(source: string, parse: typeof parseGantt): Diagnostic[];
  quickFixes(source: string, parse: typeof parseGantt): DiagramQuickFix[];
};

export type KindAiRange = {
  /** The range of the current selection. */
  selected(context: AiRangeContext): AiSourceRange | undefined;
  /** The range of one symbol by key. */
  symbol(key: string, context: AiRangeContext): AiSourceRange | undefined;
};

/** What a kind adds to a copy beyond the selected statements: implicit elements, and the edges and notes between them. */
export type BulkCopyPlan = {
  /** Elements that are declared only by use. They are written out as declarations instead of copied as lines. */
  implicit: ReadonlyArray<{ id: string; text: string }>;
  /** Extends the copied ranges with what lies between the copied declarations. */
  related(ranges: Range[], includes: (range: Range) => boolean): Range[];
};

export type KindBulk = {
  /** The catalog of semantic hit targets; ranges come from the same parsers as the editors. */
  items(source: string): DiagramBulkItem[];
  /** The symbols a paste renames when a copied name is already taken. */
  occurrences(source: string): BulkOccurrence[];
  /** Edits the `$tags` of the selected items (C4). Kinds without it skip every item. */
  changeTags?(source: string, keys: readonly string[], value: string): BulkChange;
  /** Rewrites a colour or stereotype change as the kind's own node edits (mindmap), instead of line edits. */
  restyle?(
    source: string,
    selected: readonly DiagramBulkItem[],
    requested: number,
    mode: "color" | "stereotype",
    value: string,
    color: string,
  ): BulkChange;
  /** Writes implicit elements out as declarations first (use case). Returns the same source when none apply. */
  materialize?(
    source: string,
    selected: readonly DiagramBulkItem[],
    mode: "color" | "stereotype",
    value: string,
    color: string,
  ): string;
  /** The source after changing one item's stereotype through the kind's node edit (WBS, activity). */
  stereotype?(source: string, item: DiagramBulkItem, value: string): string;
  /** Throws when the selection cannot be copied (mindmap Markdown nodes). */
  copyGuard?(selected: readonly DiagramBulkItem[]): void;
  /** Copies the selection as the kind's own clipboard text (C4, state). */
  copyWhole?(source: string, selected: readonly DiagramBulkItem[]): DiagramClipboard;
  copyPlan?(source: string, selected: readonly DiagramBulkItem[]): BulkCopyPlan;
  /** Throws when the target cannot take a paste (mindmap Markdown nodes). */
  pasteGuard?(source: string): void;
  /** Tree kinds re-indent a paste under the target node, or add roots when `rootsAllowed` and nothing is targeted. */
  pasteTree?: {
    parse(source: string): {
      nodes: ReadonlyArray<{ id: string; depth: number; subtreeRange: Range }>;
      roots: ReadonlyArray<{ id: string; depth: number; subtreeRange: Range }>;
    };
    rootsAllowed: boolean;
  };
};

/** What the formatter reads from a kind as plain flags (tiny, so they sit in the registry). */
export type KindFormatFlags = {
  /** `alt`, `loop`, `box` ... open an indented block closed by `end` (sequence). */
  controlBlocks: boolean;
  /** `class X {`-style declaration blocks are formatted. Off for Gantt, the tree kinds and sequence. */
  braceBlocks: boolean;
  /** Braces inside other statements are tolerated (Gantt). Everywhere else they stop the formatter. */
  looseBraces: boolean;
  /** The generic declaration, member and relationship statements apply. Off for Gantt and the tree kinds. */
  declarations: boolean;
};

/** The kind's own line rules. They are regexes, so they ship with the Format source dialog and not the main chunk. */
export type KindFormatHooks = {
  /**
   * The kind's own single-line statements: `keep` leaves the line byte for byte, `indent` changes only its
   * indentation, undefined means it is not one of them.
   */
  statement?(text: string): "keep" | "indent" | undefined;
  /** Normalizes a line after its indentation is fixed (Gantt task spacing). */
  tidy?(line: string): string;
};

/**
 * How the source formatter reads a kind. The formatter keeps its envelope, comment, block and quote handling; the
 * flags and hooks say which block syntax and single-line statements the kind owns.
 */
export type KindFormat = KindFormatFlags & KindFormatHooks;

/** A kind whose formatter is not available: the subject of "<subject> formatting is not supported yet". */
export type KindFormatUnavailable = { unavailable: string };

/** The flags, plus a loader for the hooks when the kind has any (an `import()` of its `kind-format.ts`). */
export type KindFormatSlot = KindFormatUnavailable | (KindFormatFlags & { hooks?: () => Promise<KindFormatHooks> });

export type KindAnalysis = {
  language: KindLanguage;
  /** The kind has no diagnostics of its own (the generic kind). */
  diagnostics: KindDiagnostics | "none";
  symbols: ((context: ProviderContext) => SemanticSymbolOccurrence[]) | "none";
  aiRange: KindAiRange | "none";
  bulk: KindBulk | "none";
  format: KindFormatSlot;
};

/** Identity helper that type-checks one kind's analysis slots. */
export function kindAnalysis(analysis: KindAnalysis): KindAnalysis {
  return analysis;
}
