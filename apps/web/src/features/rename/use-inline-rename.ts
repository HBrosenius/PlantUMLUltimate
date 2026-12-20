import { useCallback, useState, type MutableRefObject } from "react";
import type { DiagramKind } from "../../model";
import { inlineLabelRenameRequest } from "../../inline-label-rename";
import type { SemanticRenameRequest } from "../../semantic-symbol-provider";

export interface InlineRenameState {
  request: SemanticRenameRequest;
  source: string;
  documentId: string;
  anchor: { left: number; bottom: number };
}

/** Offset in `source` of a 1-based line/column cursor position. */
export function cursorOffset(source: string, cursor: { line: number; column: number }): number {
  return (
    source
      .split("\n")
      .slice(0, cursor.line - 1)
      .reduce((offset, line) => offset + line.length + 1, 0) +
    cursor.column -
    1
  );
}

interface UseInlineRenameOptions {
  kind: DiagramKind;
  source: string;
  documentId: string;
  /** Blocks starting a rename: read-only documents, multi-selection, a busy editor. */
  blocked: boolean;
  symbolProvider: Parameters<typeof inlineLabelRenameRequest>[0];
  renameReturnFocus: MutableRefObject<HTMLElement | SVGElement | undefined>;
  /** C4 renames labels through its own editor. */
  startC4InlineRename(id: string, anchor: Element): boolean;
  notify(message: string): void;
}

/** Starting an inline label rename on a diagram element, and the state of the open rename box. */
export function useInlineRename({
  kind,
  source,
  documentId,
  blocked,
  symbolProvider,
  renameReturnFocus,
  startC4InlineRename,
  notify,
}: UseInlineRenameOptions) {
  const [inlineRename, setInlineRename] = useState<InlineRenameState>();
  const startInlineRename = useCallback(
    (id: string, anchor: Element) => {
      if (blocked || anchor.closest("[data-class-member-id]")) return false;
      if (kind === "c4") return startC4InlineRename(id, anchor);
      const request = inlineLabelRenameRequest(symbolProvider, kind, id);
      if (!request) {
        notify(
          "This label cannot be identified uniquely for inline editing. Rename its declaration in the source editor.",
        );
        return false;
      }
      const focusTarget = anchor.closest<HTMLElement | SVGElement>("[tabindex], button");
      if (focusTarget) renameReturnFocus.current = focusTarget;
      const bounds = anchor.getBoundingClientRect();
      setInlineRename({ request, source, documentId, anchor: { left: bounds.left, bottom: bounds.bottom } });
      return true;
    },
    [blocked, kind, startC4InlineRename, symbolProvider, renameReturnFocus, notify, source, documentId],
  );
  return { inlineRename, setInlineRename, startInlineRename };
}
