import { parseActivity } from "@plantuml-studio/diagram-activity";
import { c4DiagnosticCode, c4Diagnostics } from "@plantuml-studio/diagram-c4";
import { parseClassDiagram } from "@plantuml-studio/diagram-class";
import { parseGantt } from "@plantuml-studio/diagram-gantt";
import { parseKanban } from "@plantuml-studio/diagram-kanban";
import { parseMindmap } from "@plantuml-studio/diagram-mindmap";
import { sequenceDiagnosticCode, sequenceDiagnostics } from "@plantuml-studio/diagram-sequence";
import { parseState } from "@plantuml-studio/diagram-state";
import { parseUseCase } from "@plantuml-studio/diagram-usecase";
import { parseWbs } from "@plantuml-studio/diagram-wbs";
import type { LanguageDiagnostic } from "@plantuml-studio/language-core";
import { ProjectFormatError, parseProjectManifestJson } from "@plantuml-studio/project-model";
import { detectDiagramKind, type DiagramKind } from "@plantuml-studio/review-core";
import { isSafeRelativePath } from "./source";
import type { CheckedDiagram, Finding, Severity } from "./model";
import { applyRules, type RuleSet } from "./rules";

/** A diagnostic reduced to what a finding needs: where it starts, how serious it is, and what it says. */
interface SyntaxDiagnostic {
  from: number;
  severity: LanguageDiagnostic["severity"];
  code: string;
  message: string;
}

const fromParser = (diagnostics: readonly LanguageDiagnostic[]): SyntaxDiagnostic[] =>
  diagnostics.map((item) => ({
    from: item.range.from,
    severity: item.severity,
    code: item.code,
    message: item.message,
  }));

/**
 * Syntax diagnostics for one diagram. Most kinds report them from their parser; Sequence and C4 have checks over the
 * source text, the same functions the editor lints with.
 */
function syntaxDiagnostics(kind: DiagramKind | undefined, source: string): SyntaxDiagnostic[] | undefined {
  switch (kind) {
    case "sequence":
      return sequenceDiagnostics(source).map((item) => ({
        from: item.from,
        severity: item.severity,
        code: sequenceDiagnosticCode(item.message),
        message: item.message,
      }));
    case "c4":
      return c4Diagnostics(source).map((item) => ({
        from: item.from,
        severity: item.severity,
        code: c4DiagnosticCode(item.message),
        message: item.message,
      }));
    case "gantt":
      return fromParser(parseGantt(source).diagnostics);
    case "class":
    case "component":
      return fromParser(parseClassDiagram(source).diagnostics);
    case "state":
      return fromParser(parseState(source).diagnostics);
    case "usecase":
      return fromParser(parseUseCase(source).diagnostics);
    case "activity":
      return fromParser(parseActivity(source).diagnostics);
    case "mindmap":
      return fromParser(parseMindmap(source).diagnostics);
    case "wbs":
      return fromParser(parseWbs(source).diagnostics);
    case "kanban":
      return fromParser(parseKanban(source).diagnostics);
    default:
      return undefined;
  }
}

function severityOf(value: LanguageDiagnostic["severity"]): Severity {
  return value === "info" ? "note" : value;
}

/** Offsets of the start of each line, for turning a diagnostic's character offset into a line and column. */
function lineStarts(source: string): number[] {
  const starts = [0];
  for (let index = 0; index < source.length; index += 1) if (source.charCodeAt(index) === 10) starts.push(index + 1);
  return starts;
}

function position(starts: readonly number[], offset: number): { line: number; column: number } {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (starts[middle]! <= offset) low = middle;
    else high = middle - 1;
  }
  return { line: low + 1, column: offset - starts[low]! + 1 };
}

/** Unmatched `@start…`/`@end…` lines. Gantt and State parsers already report a missing terminator themselves. */
function boundaryFindings(file: string, source: string): Finding[] {
  const findings: Finding[] = [];
  let openLine: number | undefined;
  const lines = source.split("\n");
  lines.forEach((raw, index) => {
    const text = raw.trimStart().toLowerCase();
    if (text.startsWith("@start")) {
      if (openLine !== undefined) {
        findings.push({
          file,
          line: openLine,
          column: 1,
          severity: "error",
          code: "missing-end",
          message: "This @start line has no matching @end line",
        });
      }
      openLine = index + 1;
    } else if (text.startsWith("@end")) {
      if (openLine === undefined) {
        findings.push({
          file,
          line: index + 1,
          column: 1,
          severity: "error",
          code: "unmatched-end",
          message: "This @end line has no matching @start line",
        });
      }
      openLine = undefined;
    }
  });
  if (openLine !== undefined) {
    findings.push({
      file,
      line: openLine,
      column: 1,
      severity: "error",
      code: "missing-end",
      message: "This @start line has no matching @end line",
    });
  }
  return findings;
}

const INCLUDE_DIRECTIVES = ["!includeurl", "!include_many", "!include_once", "!includesub", "!include"];

/** `!include` of a URL. The CLI never fetches it; rendering it would make the renderer reach the network. */
function includeFindings(file: string, source: string): Finding[] {
  const findings: Finding[] = [];
  source.split("\n").forEach((raw, index) => {
    const text = raw.trim().toLowerCase();
    const directive = INCLUDE_DIRECTIVES.find((name) => text.startsWith(name));
    if (!directive) return;
    const target = text.slice(directive.length).trim();
    if (directive === "!includeurl" || target.startsWith("http://") || target.startsWith("https://")) {
      findings.push({
        file,
        line: index + 1,
        column: 1,
        severity: "warning",
        code: "remote-include",
        message: "Remote include: plantuml-studio never fetches it, and the app's renderer blocks it",
      });
    }
  });
  return findings;
}

export interface SourceCheck {
  diagram: CheckedDiagram;
  findings: Finding[];
}

/** Every check that needs only the text of one file. */
export function checkSource(file: string, source: string, rules?: RuleSet): SourceCheck {
  const kind = detectDiagramKind(source);
  const findings: Finding[] = [];
  let syntax: CheckedDiagram["syntax"] = "not-available";
  try {
    const diagnostics = syntaxDiagnostics(kind, source);
    if (diagnostics) {
      syntax = "checked";
      const starts = lineStarts(source);
      for (const diagnostic of diagnostics) {
        const { line, column } = position(starts, diagnostic.from);
        findings.push({
          file,
          line,
          column,
          severity: severityOf(diagnostic.severity),
          code: diagnostic.code,
          message: diagnostic.message,
        });
      }
    }
  } catch (error) {
    findings.push({
      file,
      severity: "warning",
      code: "check-failed",
      message: `The ${kind ?? "diagram"} parser failed: ${error instanceof Error ? error.message : "unknown error"}`,
    });
  }
  // An include fragment (`.iuml`) is written to be `!include`d, so a missing or extra @start/@end is by design.
  if (kind !== "gantt" && kind !== "state" && !file.toLowerCase().endsWith(".iuml")) {
    findings.push(...boundaryFindings(file, source));
  }
  findings.push(...includeFindings(file, source));
  if (rules) findings.push(...applyRules(file, kind, source, rules));
  return { diagram: { path: file, kind: kind ?? null, syntax }, findings };
}

export interface ManifestFinding extends Finding {
  /** Repository-relative path of the missing document, for `project-document-missing`. */
  document?: string;
}

/**
 * A project manifest (`project.pumlproject`): it must parse, and every document it lists must exist in the
 * checked tree. Links between documents are validated by the parser; a link whose document is gone is broken.
 */
export async function checkManifest(
  file: string,
  text: string,
  exists: (path: string) => Promise<boolean>,
): Promise<ManifestFinding[]> {
  let manifest;
  try {
    manifest = parseProjectManifestJson(text);
  } catch (error) {
    const message = error instanceof ProjectFormatError ? error.message : "The manifest could not be read";
    return [{ file, severity: "error", code: "project-manifest-invalid", message }];
  }
  const directory = file.includes("/") ? file.slice(0, file.lastIndexOf("/") + 1) : "";
  const findings: ManifestFinding[] = [];
  for (const document of manifest.documents) {
    const path = `${directory}${document.path}`;
    if (!isSafeRelativePath(path) || (await exists(path))) continue;
    const elementIds = new Set(
      manifest.elements.filter((element) => element.documentId === document.id).map((element) => element.id),
    );
    const links = manifest.links.filter((link) => elementIds.has(link.from) || elementIds.has(link.to)).length;
    const affected =
      links === 0 ? "" : ` (${links} link${links === 1 ? "" : "s"} point${links === 1 ? "s" : ""} at it)`;
    findings.push({
      file,
      severity: "error",
      code: "project-document-missing",
      message: `Project document "${document.path}" does not exist${affected}`,
      document: path,
    });
  }
  return findings;
}
