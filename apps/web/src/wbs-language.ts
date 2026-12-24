import type { CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import type { Diagnostic } from "@codemirror/lint";
import { replacementEdit } from "@plantuml-studio/diagram-tree";
import { dialectFor, parseWbs } from "@plantuml-studio/diagram-wbs";
import { isMarkedWbs } from "@plantuml-studio/review-core";
import { boardFromMarkedWbs } from "./render/board-look";
import { PLANTUML_COLOR_NAMES } from "./gantt-language";
import { removeSpaceFixes } from "./space-before-colon-fix";

const KEYWORDS = [
  "* Project",
  "** Work package",
  "*** Task",
  "-- Left branch",
  "++ Right branch",
  "title WBS",
  "skinparam",
  "<style>\n</style>",
];
export function wbsCompletions(context: CompletionContext): CompletionResult | null {
  const line = context.state.doc.lineAt(context.pos);
  const before = context.state.sliceDoc(line.from, context.pos);
  const color = before.match(/#([A-Za-z]*)$/);
  if (color)
    return {
      from: context.pos - color[1]!.length,
      options: PLANTUML_COLOR_NAMES.map((label) => ({ label, type: "constant" })),
    };
  const word = context.matchBefore(/[\w *+\-<>]*/);
  if (!context.explicit && (!word || word.from === word.to)) return null;
  return { from: word?.from ?? context.pos, options: KEYWORDS.map((label) => ({ label, type: "keyword" })) };
}
export const wbsDiagnostics = (source: string): Diagnostic[] => [
  ...parseWbs(source).diagnostics.map((item) => ({
    from: item.range.from,
    to: item.range.to,
    severity: item.severity,
    message: item.message,
    source: "PlantUML WBS",
  })),
  ...(isMarkedWbs(source) ? [markedBoardDiagnostic(source)] : []),
];

function markedBoardDiagnostic(source: string): Diagnostic {
  const { from } = turnIntoBoardFix(source);
  const end = source.indexOf("\n", from);
  return {
    from,
    to: end < 0 ? source.length : end,
    severity: "info",
    message: "This is a WBS diagram. A Kanban board starts with @startkanban and ends with @endkanban",
    source: "PlantUML WBS",
  };
}
export interface WbsQuickFix {
  from: number;
  to: number;
  replacement: string;
  message: string;
}
/** `expected` is "kanban" for a board, so one with no start line gets `@startkanban`. */
export function wbsQuickFixes(source: string, expected?: "kanban"): WbsQuickFix[] {
  const diagnostics = parseWbs(source, expected).diagnostics;
  const { start, end } = dialectFor(source, expected);
  const fixes: WbsQuickFix[] = [];
  if (diagnostics.some((item) => item.code === "missing-start"))
    fixes.push({ from: 0, to: 0, replacement: `${start}\n`, message: `Add ${start}` });
  const missing = diagnostics.find((item) => item.code === "missing-end");
  if (missing)
    // A range with text in it is an end line of the other kind.
    fixes.push(
      missing.range.to > missing.range.from
        ? { ...missing.range, replacement: end, message: `Use ${end}` }
        : {
            from: source.length,
            to: source.length,
            replacement: `${source.endsWith("\n") ? "" : "\n"}${end}`,
            message: `Add ${end}`,
          },
    );
  const unclosed = diagnostics.find((item) => item.code === "unclosed-text");
  if (unclosed) fixes.push(closeTextFix(source, unclosed.range.to));
  fixes.push(...removeSpaceFixes(source, diagnostics));
  if (!expected && isMarkedWbs(source)) fixes.push(turnIntoBoardFix(source));
  return fixes;
}

/** A `;` before the next column, card or end line, and before a label that ends the line it goes on. */
function closeTextFix(source: string, from: number): WbsQuickFix {
  const next = /\n[^\S\r\n]*(?:(?:\*{2,}|-{2,})(?:[^\S\r\n]|[:[_])|@end)/.exec(source.slice(from));
  const text = source.slice(0, next ? from + next.index : source.length).trimEnd();
  const label = text.endsWith(">>") ? text.lastIndexOf("<<") : -1;
  const at = label > from ? text.slice(0, label).trimEnd().length : text.length;
  return { from: at, to: at, replacement: ";", message: "Close the text with ;" };
}

/** One edit over the part that differs, so the lines around it are not rewritten. */
function turnIntoBoardFix(source: string): WbsQuickFix {
  const { range, text } = replacementEdit(source, boardFromMarkedWbs(source));
  return { ...range, replacement: text, message: "Turn into a Kanban board" };
}
