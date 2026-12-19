import { useLiveCursor, type SourceCursor } from "./cursor-store";

/** The status-bar line and column; the only component that re-renders when the cursor moves. */
export function CursorPosition({ documentId, sessionCursor }: { documentId: string; sessionCursor: SourceCursor }) {
  const cursor = useLiveCursor(documentId, sessionCursor);
  return (
    <span className="source-cursor" role="group" aria-label="Source cursor position">
      Ln {cursor.line}, Col {cursor.column}
    </span>
  );
}
