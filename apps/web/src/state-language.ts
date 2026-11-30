import type { CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import type { Diagnostic } from "@codemirror/lint";
import { parseState } from "@plantuml-studio/diagram-state";
import { PLANTUML_COLOR_NAMES } from "./gantt-language";

const KEYWORDS = [
  "state",
  "state  as ",
  "state  <<choice>>",
  "state  <<fork>>",
  "state  <<join>>",
  "state  <<end>>",
  "note left of",
  "note right of",
  "note top of",
  "note bottom of",
  "left to right direction",
  "top to bottom direction",
  "hide empty description",
  "skinparam",
  "title",
  "caption",
  "legend",
  "scale",
];

// The shared boundary repairs already cover a missing @startuml and @enduml for every kind.
const SHARED_CODES = new Set(["missing-startuml", "missing-enduml"]);

export interface StateQuickFix {
  from: number;
  to: number;
  replacement: string;
  message: string;
}

export function stateCompletions(context: CompletionContext): CompletionResult | null {
  const source = context.state.doc.toString();
  const line = context.state.doc.lineAt(context.pos);
  const before = context.state.sliceDoc(line.from, context.pos);
  const color = before.match(/#([A-Za-z]*)$/);
  if (color)
    return {
      from: context.pos - color[1]!.length,
      options: PLANTUML_COLOR_NAMES.map((label) => ({ label, type: "constant" })),
    };
  const names = () =>
    parseState(source)
      .states.filter((node) => !node.synthetic && !node.implicit)
      .map((node) => ({
        label: node.alias ?? node.name,
        type: "variable",
        ...(node.label ? { detail: node.label } : {}),
      }));
  const noteTarget = before.match(/note\s+(?:left|right|top|bottom)\s+of\s+([^\s]*)$/i);
  if (noteTarget) return { from: context.pos - noteTarget[1]!.length, options: names() };
  // After an arrow: offer the declared states, plus the initial/final marker.
  const arrow = before.match(/>[ \t]*(\w*)$/);
  if (arrow && /[-.]>/.test(before))
    return {
      from: context.pos - arrow[1]!.length,
      options: [...names(), { label: "[*]", type: "keyword", detail: "Final state" }],
    };
  const word = context.matchBefore(/[\w ]*/);
  if (!context.explicit && (!word || word.from === word.to)) return null;
  return {
    from: word?.from ?? context.pos,
    options: [
      ...KEYWORDS.map((label) => ({ label, type: "keyword" })),
      { label: "[*] --> ", type: "keyword", detail: "Initial transition" },
      ...names(),
    ],
  };
}

export function stateDiagnostics(source: string): Diagnostic[] {
  return parseState(source)
    .diagnostics.filter((item) => !SHARED_CODES.has(item.code ?? ""))
    .map((item) => ({
      from: item.range.from,
      to: item.range.to,
      severity: item.severity,
      message: item.message,
      source: "PlantUML State",
    }));
}

export function stateQuickFixes(source: string): StateQuickFix[] {
  const document = parseState(source);
  const end = /^[ \t]*@enduml\b/im.exec(source);
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  return document.diagnostics.flatMap((item) => {
    if (item.code === "unterminated-state") {
      const at = end?.index ?? source.length;
      return [{ from: at, to: at, replacement: `}${newline}`, message: "Close composite state" }];
    }
    if (item.code === "unexpected-state-end")
      return [
        {
          from: item.range.from,
          to: Math.min(source.length, item.range.to + (source[item.range.to] === "\n" ? 1 : 0)),
          replacement: "",
          message: "Remove unexpected closing brace",
        },
      ];
    return [];
  });
}
