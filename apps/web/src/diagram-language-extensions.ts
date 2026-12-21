import { relatedDiagnosticFixes } from "./diagram-diagnostic-fixes";
import { autocompletion } from "@codemirror/autocomplete";
import type { Extension } from "@codemirror/state";
import { StreamLanguage, syntaxHighlighting } from "@codemirror/language";
import { linter, type Diagnostic } from "@codemirror/lint";
import { withIconIncludeCompletions } from "./icon-include-completion";
import type { DiagramKind } from "./model";
import { withManualErrorGuidance } from "./manual-error-guidance";
import { analyzeDiagram } from "./diagram-diagnostics";
import { kindUi } from "./diagram-kinds";

export function languageExtensions(
  kind: DiagramKind,
  onPreviewFixes?: (diagnostic: Diagnostic) => void,
  readAnalysis = analyzeDiagram,
): Extension {
  const { mode, highlights, completions } = kindUi(kind).analysis.language;
  return [
    StreamLanguage.define(mode),
    syntaxHighlighting(highlights),
    autocompletion({ override: [withIconIncludeCompletions(completions)] }),
    linter(
      (current) => {
        const source = current.state.doc.toString();
        const analysis = readAnalysis(kind, source);
        const fixes = analysis.quickFixes;
        const diagnostics = withManualErrorGuidance(kind, analysis.diagnostics, fixes);
        return onPreviewFixes
          ? diagnostics.map((diagnostic) => ({
              ...diagnostic,
              actions:
                !current.state.readOnly && relatedDiagnosticFixes(kind, source, diagnostic, fixes).length
                  ? [
                      {
                        name: "Preview fixes",
                        apply(view) {
                          if (!view.state.readOnly && view.state.doc.toString() === source) onPreviewFixes(diagnostic);
                        },
                      },
                    ]
                  : [],
            }))
          : diagnostics;
      },
      { delay: 120 },
    ),
  ];
}
