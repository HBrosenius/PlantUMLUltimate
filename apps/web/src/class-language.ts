import { hasAmbiguousBraceTail } from "./block-repair-safety";
import type { CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import type { Diagnostic } from "@codemirror/lint";
import { CLASS_DECLARATION_PREFIX, classKindLabel, parseClassDiagram } from "@plantuml-studio/diagram-class";
import { PLANTUML_COLOR_NAMES } from "./gantt-language";
const KEYWORDS = [
  "class",
  "abstract class",
  "interface",
  "enum",
  "annotation",
  "entity",
  "struct",
  "record",
  "exception",
  "protocol",
  "dataclass",
  "metaclass",
  "stereotype",
  "static class",
  "component",
  "database",
  "queue",
  "cloud",
  "node",
  "artifact",
  "file",
  "folder",
  "rectangle",
  "package",
  "namespace",
  "note right of",
  "note left of",
  "hide empty members",
  "skinparam classAttributeIconSize 0",
  "left to right direction",
  "top to bottom direction",
];
export function classCompletions(c: CompletionContext): CompletionResult | null {
  const src = c.state.doc.toString(),
    d = parseClassDiagram(src),
    line = c.state.doc.lineAt(c.pos),
    before = c.state.sliceDoc(line.from, c.pos),
    color = before.match(/#([A-Za-z]*)$/);
  if (color)
    return {
      from: c.pos - color[1]!.length,
      options: PLANTUML_COLOR_NAMES.map((label) => ({ label, type: "constant" })),
    };
  // An arrow character before a space, with no `:` after it. One pattern for both would backtrack.
  if (/[-.*o|>{}]\s/.test(before.slice(before.lastIndexOf(":") + 1))) {
    const m = before.match(/([\w.$-]*)$/);
    return {
      from: c.pos - (m?.[1]?.length ?? 0),
      options: d.entities.map((x) => ({ label: x.alias ?? x.label, type: "class", detail: x.kind })),
    };
  }
  const typeWord = before.match(/[A-Za-z_$][\w.$-]*$/);
  const relationshipLine = /(?:<\|)?[o*]?[-.]+(?:left|right|up|down)?[-.]*[|>]?/i.test(before);
  const memberTypeContext = !relationshipLine && before.includes(":");
  const generic = before.indexOf("<", before.lastIndexOf(">") + 1);
  const classGenericContext =
    CLASS_DECLARATION_PREFIX.test(before) && generic >= 0 && !/[{}]/.test(before.slice(0, generic));
  if (memberTypeContext || classGenericContext) {
    const from = typeWord ? c.pos - typeWord[0].length : c.pos;
    return {
      from,
      options: d.entities.map((entity) => {
        const identity = entity.alias ?? entity.label;
        return {
          label: entity.label,
          ...(identity !== entity.label ? { apply: identity, filterText: `${entity.label} ${identity}` } : {}),
          type: "class",
          detail: entity.alias ? `${classKindLabel(entity.kind)} · alias ${entity.alias}` : classKindLabel(entity.kind),
        };
      }),
    };
  }
  const word = c.matchBefore(/[\w ]*/);
  if (!c.explicit && (!word || word.from === word.to)) return null;
  return {
    from: word?.from ?? c.pos,
    options: [
      ...KEYWORDS.map((label) => ({ label, type: "keyword" })),
      { label: "inheritance", type: "keyword", apply: "--|> " },
      { label: "implementation", type: "keyword", apply: "..|> " },
      { label: "composition", type: "keyword", apply: "*-- " },
      { label: "aggregation", type: "keyword", apply: "o-- " },
      { label: "dependency", type: "keyword", apply: "..> " },
    ],
  };
}
export const classDiagnostics = (s: string): Diagnostic[] =>
  parseClassDiagram(s).diagnostics.map((x) => ({
    from: x.range.from,
    to: x.range.to,
    severity: x.severity,
    message: x.message,
    source: "PlantUML Class",
  }));
export interface ClassQuickFix {
  label?: string;
  choiceGroup?: string;
  from: number;
  to: number;
  replacement: string;
  message: string;
}
export function classQuickFixes(source: string): ClassQuickFix[] {
  const document = parseClassDiagram(source);
  const end = /^\s*@enduml\b/im.exec(source);
  return document.diagnostics.flatMap((item) => {
    if (item.code === "unterminated-package" || item.code === "unterminated-class") {
      const newline = source.includes("\r\n") ? "\r\n" : "\n";
      const at = end?.index ?? source.length;
      const message = item.code === "unterminated-class" ? "Close class member block" : "Close package";
      if (hasAmbiguousBraceTail(source, item.range.from, at, item.code === "unterminated-class" ? "class" : "package"))
        return [];
      return [{ from: at, to: at, replacement: "}" + newline, message }];
    }
    if (item.code === "unexpected-package-end")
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
