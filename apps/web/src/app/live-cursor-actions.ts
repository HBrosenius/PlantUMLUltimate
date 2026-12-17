import { useCallback } from "react";
import { cursorOffset } from "../features/rename/use-inline-rename";
import { offsetOfLineColumn } from "../icon-picker";
import type { SemanticSymbolOccurrence, SemanticSymbolProvider } from "../semantic-symbol-provider";
import { resolveCursor, type SourceCursor } from "./cursor-store";

/** The offset of the live cursor of `documentId`, read when called; `sessionCursor` is the saved one. */
export function liveCursorOffset(source: string, documentId: string, sessionCursor: SourceCursor): number {
  const { line, column } = resolveCursor(documentId, sessionCursor);
  return offsetOfLineColumn(source, line, column);
}

/**
 * Where "Rename symbol at cursor" applies, or undefined. The live cursor is not App state, so this is read when the
 * command palette renders or the command runs instead of on every cursor move.
 */
export function useRenameTarget(
  workspace: { source: string; cursor: SourceCursor },
  documentId: string,
  readOnly: boolean,
  symbolAt: (position: number) => SemanticSymbolOccurrence | undefined,
  symbolProvider: Pick<SemanticSymbolProvider, "renameRequest">,
) {
  const { source, cursor } = workspace;
  return useCallback(() => {
    const position = cursorOffset(source, resolveCursor(documentId, cursor));
    const occurrence = symbolAt(position);
    return !readOnly && occurrence && symbolProvider.renameRequest(occurrence) ? position : undefined;
  }, [cursor, documentId, readOnly, source, symbolAt, symbolProvider]);
}
