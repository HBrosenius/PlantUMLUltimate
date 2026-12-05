import { c4IncludeLine, c4Macro } from "./model";
import { hasUnknownInclude } from "./includes";
import { includesC4Library, parseC4 } from "./parser";
import { procedureDeclaredAliases } from "./procedures";

/** Where a missing include goes: right after `@startuml`. */
function includeInsertion(source: string): { from: number; newline: string } | undefined {
  const start = /^[ \t]*@startuml\b[^\n]*/im.exec(source);
  if (!start) return undefined;
  return { from: start.index + start[0].length, newline: source.includes("\r\n") ? "\r\n" : "\n" };
}

export interface C4Problem {
  from: number;
  to: number;
  severity: "error" | "warning";
  message: string;
  fix?: { from: number; to: number; replacement: string; message: string };
}

const WHITESPACE = /\s/;

/**
 * Whether a line has a "{" followed only by whitespace and then the end of the line or a "'" comment. This is
 * /\{\s*(?:'.*)?$/ without the backtracking: each "{" is followed by one scan over whitespace, which stops at the
 * next character that is not whitespace, so the total work is linear.
 */
export function opensBlock(text: string): boolean {
  const lastTerminator = Math.max(
    text.lastIndexOf("\n"),
    text.lastIndexOf("\r"),
    text.lastIndexOf("\u2028"),
    text.lastIndexOf("\u2029"),
  );
  for (let at = text.indexOf("{"); at >= 0; at = text.indexOf("{", at + 1)) {
    let next = at + 1;
    while (next < text.length && WHITESPACE.test(text[next]!)) next++;
    if (next === text.length) return true;
    // "." does not match a line terminator, so the comment must not contain one.
    if (text[next] === "'" && next > lastTerminator) return true;
  }
  return false;
}

export function c4Problems(source: string): C4Problem[] {
  const problems: C4Problem[] = [];
  const document = parseC4(source);
  // Icon libraries and blocked includes define no C4 macros or aliases; only a file or diagram of unknown content might.
  const hasOtherInclude = hasUnknownInclude(source);
  // A macro call with no include to define it, unless some other include might.
  const first = document.elements[0] ?? document.relationships[0];
  if (first && !includesC4Library(source) && !hasOtherInclude) {
    const macro = c4Macro("macro" in first ? first.macro : "Rel");
    const insertion = includeInsertion(source);
    const library = macro?.library ?? "C4_Container";
    problems.push({
      from: first.range.from,
      to: first.range.to,
      severity: "error",
      message: `${"macro" in first ? first.macro : "Rel"} is a C4 macro, but the diagram doesn't include the C4 library. Add ${c4IncludeLine(library)}.`,
      ...(insertion
        ? {
            fix: {
              from: insertion.from,
              to: insertion.from,
              replacement: `${insertion.newline}${c4IncludeLine(library)}`,
              message: `Add ${c4IncludeLine(library)}`,
            },
          }
        : {}),
    });
  }
  // Blocks: boundaries and deployment nodes end with }.
  let offset = 0;
  const open: Array<{ from: number; to: number }> = [];
  let comment = false;
  for (const raw of source.split("\n")) {
    const from = offset;
    offset += raw.length + 1;
    const line = raw.replace(/\r$/, "");
    const text = line.trim();
    if (comment) {
      if (text.includes("'/")) comment = false;
      continue;
    }
    if (text.startsWith("/'")) {
      comment = !text.includes("'/", 2);
      continue;
    }
    if (!text || text.startsWith("'") || /^@/.test(text)) continue;
    if (/^\}\s*(?:'.*)?$/.test(text)) {
      if (open.pop()) continue;
      problems.push({
        from,
        to: from + line.length,
        severity: "error",
        message: "This } has no matching boundary or node.",
        fix: {
          from,
          to: Math.min(source.length, from + raw.length + 1),
          replacement: "",
          message: "Remove the extra }",
        },
      });
      continue;
    }
    if (opensBlock(text)) open.push({ from, to: from + line.length });
  }
  const end = /^[ \t]*@enduml\b/im.exec(source);
  for (const block of open)
    problems.push({
      from: block.from,
      to: block.to,
      severity: "error",
      message: "This boundary or node is never closed. Add a } after its contents.",
      fix: {
        from: end?.index ?? source.length,
        to: end?.index ?? source.length,
        replacement: `}${source.includes("\r\n") ? "\r\n" : "\n"}`,
        message: "Close the boundary",
      },
    });
  // Relationships between aliases that nothing declares (only when no other include could declare them).
  if (!hasOtherInclude) {
    // Procedures and functions that wrap element macros declare the aliases passed to them.
    const declared = procedureDeclaredAliases(source);
    for (const element of document.elements) declared.add(element.id);
    for (const relationship of document.relationships)
      for (const alias of [relationship.from, relationship.to])
        if (alias && /^[A-Za-z_]\w*$/.test(alias) && !declared.has(alias))
          problems.push({
            from: relationship.range.from,
            to: relationship.range.to,
            severity: "warning",
            message: `${alias} isn't declared in this diagram. Declare it with Person, System, Container or Component first.`,
          });
  }
  return problems;
}

/** A C4 problem as the editor and the CLI show it. Structurally a CodeMirror diagnostic, without the dependency. */
export interface C4Diagnostic {
  from: number;
  to: number;
  severity: "error" | "warning";
  message: string;
  source: string;
}

/**
 * A stable code for a C4 diagnostic, for tools that report codes (the CLI). Derived from the message, so the
 * diagnostics the editor shows stay exactly as they are.
 */
export function c4DiagnosticCode(message: string): string {
  if (message.includes("doesn't include the C4 library")) return "c4-missing-include";
  if (message.startsWith("This } has no matching")) return "c4-unmatched-brace";
  if (message.includes("is never closed")) return "c4-unclosed-block";
  if (message.includes("isn't declared in this diagram")) return "c4-undeclared-alias";
  return "c4-syntax";
}

export const c4Diagnostics = (source: string): C4Diagnostic[] =>
  c4Problems(source).map(({ from, to, severity, message }) => ({ from, to, severity, message, source: "PlantUML C4" }));
