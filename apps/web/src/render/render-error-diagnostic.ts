import type { Diagnostic } from "@codemirror/lint";
import { syntaxErrorLocation } from "./syntax-error";

/** Marks a diagnostic that came from the renderer, so the Issues panel can reveal it without a repair lookup. */
export const RENDER_ERROR_SOURCE = "render";

/**
 * The engine can reject a line that the visual editor's own parser accepts. Turn its "Syntax Error? … line N"
 * report into a diagnostic on that line, unless the app's own diagnostics or preserved lines already cover it.
 */
export function renderErrorDiagnostic(
  error: string | undefined,
  source: string,
  covered: ReadonlyArray<{ from: number; to: number }>,
): Diagnostic | undefined {
  const location = syntaxErrorLocation(error);
  if (!location || location.file) return undefined;
  const lines = source.split("\n");
  if (location.line < 1 || location.line > lines.length) return undefined;
  let from = 0;
  for (let index = 0; index < location.line - 1; index++) from += (lines[index]?.length ?? 0) + 1;
  const to = from + (lines[location.line - 1]?.replace(/\r$/, "").length ?? 0);
  if (covered.some((range) => range.from <= to && range.to >= from)) return undefined;
  return {
    from,
    to,
    severity: "error",
    source: RENDER_ERROR_SOURCE,
    message: "PlantUML reports a syntax error on this line.",
  };
}
