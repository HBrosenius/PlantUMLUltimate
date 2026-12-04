import type { CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import { parseSequence, sequenceDiagnostics } from "@plantuml-studio/diagram-sequence";

// The checks themselves live in @plantuml-studio/diagram-sequence so the CLI can run them; the editor needs them as is.
export { sequenceDiagnostics };

const KEYWORDS = [
  "participant",
  "actor",
  "boundary",
  "control",
  "entity",
  "database",
  "collections",
  "queue",
  "activate",
  "deactivate",
  "destroy",
  "return",
  "create",
  "create participant",
  "alt",
  "else",
  "opt",
  "loop",
  "par",
  "break",
  "critical",
  "group",
  "end",
  "ref over",
  "ref#LightBlue over",
  "note over",
  "note across",
  "note left",
  "note right",
  "hnote over",
  "rnote over",
  "note left of",
  "note right of",
  "autonumber",
  "autonumber stop",
  "autonumber resume",
  "autonumber inc",
  "autoactivate on",
  "autoactivate off",
  "hide footbox",
  "show footbox",
  "hide unlinked",
  "box",
  "end box",
  "newpage",
  "title",
  "header",
  "footer",
  "legend",
  "skinparam sequence",
  "teoz on",
  "...delay...",
  "== separator ==",
  "||20||",
];
const COLORS = [
  "AliceBlue",
  "Black",
  "Blue",
  "Crimson",
  "Gold",
  "Gray",
  "Green",
  "LightBlue",
  "Orange",
  "Pink",
  "Purple",
  "Red",
  "White",
  "Yellow",
];

export interface SequenceQuickFix {
  from: number;
  to: number;
  replacement: string;
  message: string;
}

export function sequenceCompletions(context: CompletionContext): CompletionResult | null {
  const line = context.state.doc.lineAt(context.pos);
  const before = context.state.sliceDoc(line.from, context.pos);
  const document = parseSequence(context.state.doc.toString());
  const names = [
    ...document.participants.map((participant) => ({
      label: participant.alias ?? participant.label,
      type: "variable",
      detail: participant.kind,
    })),
    ...document.creations.map((creation) => ({
      label: creation.participant,
      type: "variable",
      detail: `created ${creation.participantKind}`,
    })),
  ];
  const color = before.match(/#([A-Za-z]*)$/);
  if (color)
    return { from: context.pos - color[1]!.length, options: COLORS.map((label) => ({ label, type: "constant" })) };
  const target = before.match(/[^\s:]*[-.=\\/][^\s:]*\s+("?[\w.$: ]*)$/);
  if (target) {
    const typed = target[1] ?? "";
    return {
      from: context.pos - typed.length,
      options: names,
    };
  }
  const owner = before.match(
    /(?:activate|deactivate|destroy|create(?:\s+\w+)?|(?:note|hnote|rnote)\s+(?:left of|right of|over)|ref\s*#[\w]+\s+over|ref\s+over)\s+(?:[^,]*,\s*)?("?[\w.$: ]*)$/i,
  );
  if (owner) return { from: context.pos - owner[1]!.length, options: names };
  const word = context.matchBefore(/[\w ]*/);
  if (!context.explicit && (!word || word.from === word.to)) return null;
  return { from: word?.from ?? context.pos, options: KEYWORDS.map((label) => ({ label, type: "keyword" })) };
}

export function sequenceQuickFixes(source: string): SequenceQuickFix[] {
  const diagnostics = sequenceDiagnostics(source);
  const end = /^\s*@enduml\b/im.exec(source);
  return diagnostics
    .filter(
      (diagnostic) =>
        /^(?:Unexpected|Unclosed|Unknown Sequence keyword)\b/.test(diagnostic.message) ||
        diagnostic.message === "Sequence message arrow is missing an arrowhead",
    )
    .map((diagnostic) => {
      if (diagnostic.message === "Sequence message arrow is missing an arrowhead")
        return {
          from: diagnostic.from,
          to: diagnostic.to,
          replacement: `${source.slice(diagnostic.from, diagnostic.to)}>`,
          message: "Add a right-pointing arrowhead",
        };
      const correctedKeyword = diagnostic.message.match(
        /^Unknown Sequence keyword .*; did you mean "([a-z]+)"\?$/,
      )?.[1];
      if (correctedKeyword)
        return {
          from: diagnostic.from,
          to: diagnostic.to,
          replacement: correctedKeyword,
          message: `Replace with ${correctedKeyword}`,
        };
      if (diagnostic.message.startsWith("Unexpected"))
        return {
          from: diagnostic.from,
          to: Math.min(source.length, diagnostic.to + (source[diagnostic.to] === "\n" ? 1 : 0)),
          replacement: "",
          message: `Remove ${diagnostic.message.toLowerCase()}`,
        };
      const kind = diagnostic.message.match(/^Unclosed\s+(\S+)/)?.[1] ?? "fragment";
      const closer = kind === "box" ? "end box" : kind === "note" ? "end note" : kind === "ref" ? "end ref" : "end";
      const at = end?.index ?? source.length;
      return { from: at, to: at, replacement: `${closer}\n`, message: `Insert ${closer}` };
    });
}
