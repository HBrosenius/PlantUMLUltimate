import {
  snippetCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
import { C4_MACROS, c4Diagnostics, c4Macro, c4Problems, parseC4, type C4Macro } from "./c4-source";

// The checks themselves live in @plantuml-studio/diagram-c4 so the CLI can run them; the editor needs them as is.
export { c4Diagnostics };

/** `Container(${alias}, "${label}", "${techn}", "${descr}")` with the parameters as tab stops. */
export function c4Snippet(macro: C4Macro): string {
  const quoted = new Set(["label", "techn", "descr", "type", "tags", "link", "sprite"]);
  const optionalShown =
    macro.category === "relationship" ? ["techn"] : macro.category === "boundary" ? [] : ["techn", "descr", "type"];
  const shown = macro.params.filter((param) => !param.optional || optionalShown.includes(param.name));
  const args = shown.map((param, index) =>
    quoted.has(param.name) ? `"\${${index + 1}:${param.name}}"` : `\${${index + 1}:${param.name}}`,
  );
  return `${macro.name}(${args.join(", ")})${macro.block ? " {\n\t${}\n}" : ""}`;
}

export const c4Signature = (macro: C4Macro): string =>
  macro.params.map((param) => (param.optional ? `${param.name}?` : param.name)).join(", ");

export function c4Completions(context: CompletionContext): CompletionResult | null {
  const line = context.state.doc.lineAt(context.pos);
  const before = context.state.sliceDoc(line.from, context.pos);
  // Inside the arguments of a relationship: offer the declared aliases.
  const call = before.match(/^\s*([A-Za-z_]\w*)\s*\(([^)]*)$/);
  const macro = call ? c4Macro(call[1]!) : undefined;
  if (call && macro) {
    const position = (call[2]!.match(/,/g) ?? []).length;
    const param = macro.params[position]?.name;
    if (macro.category === "relationship" && (param === "from" || param === "to")) {
      const word = before.match(/[\w$]*$/)![0];
      return {
        from: context.pos - word.length,
        options: parseC4(context.state.doc.toString()).elements.map((element) => ({
          label: element.id,
          type: "variable",
          detail: element.label,
        })),
      };
    }
    return null;
  }
  const word = context.matchBefore(/[A-Za-z_]\w*/);
  if (!word && !context.explicit) return null;
  if (word && /^\s*[A-Za-z_]\w*\s*\(/.test(line.text.slice(word.from - line.from))) return null;
  const options: Completion[] = [
    ...C4_MACROS.filter((item) => item.category !== "layout").map((item) =>
      snippetCompletion(c4Snippet(item), {
        label: item.name,
        detail: c4Signature(item),
        info: item.detail,
        type: "function",
      }),
    ),
    ...C4_MACROS.filter((item) => item.category === "layout").map((item) => ({
      label: item.params.length ? item.name : `${item.name}()`,
      type: "keyword",
      detail: item.detail,
    })),
    ...["C4_Context", "C4_Container", "C4_Component", "C4_Dynamic", "C4_Deployment"].map((name) => ({
      label: `!include <C4/${name}>`,
      type: "keyword",
      detail: "C4 library",
    })),
    { label: "title", type: "keyword" },
    { label: "skinparam", type: "keyword" },
  ];
  return { from: word?.from ?? context.pos, options };
}

export interface C4QuickFix {
  label?: string;
  choiceGroup?: string;
  from: number;
  to: number;
  replacement: string;
  message: string;
}

export const c4QuickFixes = (source: string): C4QuickFix[] =>
  c4Problems(source).flatMap((problem) => (problem.fix ? [problem.fix] : []));
