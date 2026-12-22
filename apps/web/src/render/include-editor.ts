import { forceLinting, linter, type Action, type Diagnostic } from "@codemirror/lint";
import { StateEffect } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { includeActions, type ActiveIncludes, type IncludeActions } from "./include-state";

/** Something the linters read that the document does not hold has changed. */
const lintInputsChanged = StateEffect.define<null>();

/** The include linter. Its `needsRefresh` applies to every linter of the editor, so read-only is covered too. */
export const includeLinter = (includes: { readonly current: ActiveIncludes | undefined }) =>
  linter((view) => includeEditorDiagnostics(view.state.doc, includes.current, includeActions()), {
    delay: 0,
    needsRefresh: (update) =>
      update.startState.readOnly !== update.state.readOnly ||
      update.transactions.some((tr) => tr.effects.some((effect) => effect.is(lintInputsChanged))),
  });

/** Lints now. `forceLinting` alone only runs a lint that is still waiting, so one is scheduled first. */
export function refreshLinting(view: EditorView | null): void {
  if (!view) return;
  view.dispatch({ effects: lintInputsChanged.of(null) });
  forceLinting(view);
}

interface LineSource {
  readonly lines: number;
  line(number: number): { from: number; to: number; text: string };
}

/** CodeMirror diagnostics for the open diagram's includes: missing, blocked, outside the repository, loops. */
export function includeEditorDiagnostics(
  doc: LineSource,
  state: ActiveIncludes | undefined,
  actions: IncludeActions | undefined,
): Diagnostic[] {
  const result: Diagnostic[] = missingBangDiagnostics(doc);
  if (!state) return result;
  const seen = new Set<string>();
  for (const item of state.diagnostics) {
    if (item.mainLine < 1 || item.mainLine > doc.lines) continue;
    const key = `${item.mainLine}:${item.kind}:${item.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const line = doc.line(item.mainLine);
    const diagnosticActions: Action[] = [];
    const name = item.missingDocument;
    if (item.kind === "missing" && name && actions?.canAddDiagram)
      diagnosticActions.push({
        name: "Add as a new diagram",
        apply: () => actions.addDiagram(name),
      });
    result.push({
      from: line.from,
      to: line.to,
      severity: item.kind === "blocked" || item.kind === "simplified" ? "warning" : "error",
      source: "includes",
      message: item.message,
      actions: diagnosticActions,
    });
  }
  return result;
}

/**
 * `include <C4/C4_Container>` without its `!`: PlantUML reads it as a diagram line, and the error then lands on
 * a later line. Only a target that looks like an include (`<...>`, a quoted name or a PlantUML file) counts.
 */
const BANGLESS_INCLUDE =
  /^(\s*)(include(?:_once|_many|url|sub)?)\s+(?:<[^<>\n]+>|"[^"\n]+"|[^\s"<>]+\.(?:puml|iuml|plantuml|pu|wsd))\s*$/i;

/** The include keyword a line is missing its `!` for, or undefined. */
export function missingBangInclude(text: string): string | undefined {
  return BANGLESS_INCLUDE.exec(text)?.[2];
}

const MAX_SCANNED_LINES = 20_000;

function missingBangDiagnostics(doc: LineSource): Diagnostic[] {
  const result: Diagnostic[] = [];
  for (let number = 1; number <= Math.min(doc.lines, MAX_SCANNED_LINES); number++) {
    const line = doc.line(number);
    const match = BANGLESS_INCLUDE.exec(line.text);
    if (!match) continue;
    const keyword = match[2]!;
    const at = line.from + match[1]!.length;
    result.push({
      from: line.from,
      to: line.to,
      severity: "warning",
      source: "includes",
      message: `Did you mean !${keyword}? Without the !, PlantUML reads this as a diagram line and doesn't include anything.`,
      actions: [
        {
          name: `Change to !${keyword}`,
          apply: (view) => view.dispatch({ changes: { from: at, insert: "!" } }),
        },
      ],
    });
  }
  return result;
}

const INCLUDE_LINE = /^\s*!\s*include\w*\s+(.+?)\s*$/i;

/** The include on a line of the open diagram, and what it came from, for Ctrl/Cmd-click. */
export function includeAtLine(
  state: ActiveIncludes | undefined,
  lineNumber: number,
  lineText: string,
): { target: string; origin: string; label: string; status: string } | undefined {
  if (!INCLUDE_LINE.test(lineText)) return undefined;
  const entry = state?.includes.find((item) => item.mainLine === lineNumber && !item.nested);
  return entry ? { target: entry.target, origin: entry.origin, label: entry.label, status: entry.status } : undefined;
}
