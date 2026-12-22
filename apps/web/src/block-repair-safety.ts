import { parseActivity } from "@plantuml-studio/diagram-activity";
import { CLASS_RELATIONSHIP_PATTERN } from "@plantuml-studio/diagram-class";
import { USECASE_RELATIONSHIP_PATTERN } from "@plantuml-studio/diagram-usecase";

/** Inline note text follows a single colon; member targets use :: instead. */
export function opensNoteBlock(text: string): boolean {
  if (!/^(?:note|hnote|rnote)\b/i.test(text)) return false;
  if (/^note\s+"[^"]*"\s+as\b/i.test(text)) return false;
  const header = text.replace(/"(?:\\.|[^"\\])*"/g, "").replace(/\bof\s+:[^:]+:/i, "of actor");
  return !/(^|[^:]):(?!:)/.test(header);
}

/**
 * The Activity arrows whose label runs over several lines: first line number to last. Taken from the parser, so
 * that the repair scanners skip exactly what it reads as a label. An unfinished label hides nothing.
 */
export function arrowLabelSpans(kind: string, source: string): Map<number, number> {
  const spans = new Map<number, number>();
  // The parser refuses longer sources.
  if (kind !== "activity" || source.length > 100_000) return spans;
  let line = 0;
  let next = source.indexOf("\n");
  const lineAt = (position: number) => {
    for (; next >= 0 && next < position; next = source.indexOf("\n", next + 1)) line++;
    return line;
  };
  for (const { sourceRange } of parseActivity(source).arrows) {
    const first = lineAt(sourceRange.from);
    const last = lineAt(sourceRange.to);
    if (last > first) spans.set(first, last);
  }
  return spans;
}

/** A relationship between classes, whose ends may be called `record` or `entity` and hold braces (`||--o{`). */
export const isClassRelation = (text: string) =>
  // The full pattern only where an arrow can stand: it backtracks on long runs of spaces.
  /^\s*\S+\s+(?:"[^"]*"\s+)?[^\s"]*[-.]/.test(text) && /[-.]/.test(CLASS_RELATIONSHIP_PATTERN.exec(text)?.[3] ?? "");

/** A line whose `{`, here or on the next line, opens a body the statement checks leave alone. */
export const declaresBody = (text: string) =>
  /^(?:skinparam|json|map|(?:abstract\s+|static\s+)?class|interface|enum|annotation|entity|object|struct|record|exception|protocol|dataclass|metaclass|stereotype)\b/i.test(
    text,
  ) && !isClassRelation(text);

/** Statements that could be outside a missing class or note closer. */
export function isOuterStatement(text: string): boolean {
  if (
    /^[+~#-]?(?:abstract\s+class|static\s+class|abstract|class|interface|enum|annotation|entity|record|dataclass|struct|protocol|exception|metaclass|stereotype|actor|usecase|component|package|namespace|rectangle|node|database|queue|cloud|artifact|file|folder|frame|object|json|together)\b/i.test(
      text,
    )
  )
    return true;
  if (
    /^(?:note|hnote|rnote|skinparam|hide|show|title|caption|header|footer|legend|newpage|!|@start(?:uml|gantt|wbs|mindmap))\b/i.test(
      text,
    )
  )
    return true;
  const classRelation = text.match(CLASS_RELATIONSHIP_PATTERN);
  const usecaseRelation = text.match(USECASE_RELATIONSHIP_PATTERN);
  return Boolean(
    (classRelation && /[-.]/.test(classRelation[3]!)) || (usecaseRelation && /[-.]/.test(usecaseRelation[2]!)),
  );
}

/** Withhold end-of-diagram brace insertion when subsequent code makes scope uncertain. */
export function hasAmbiguousBraceTail(source: string, from: number, to: number, block: "class" | "package"): boolean {
  const tail = source
    .slice(from, to)
    .replace(/^[ \t]*\/'[\s\S]*?(?:'\/|(?![\s\S]))/gm, (comment) => comment.replace(/[^\r\n]/g, " "));
  const lines = tail.split(/\r?\n/);
  const indent = lines[0]?.match(/^[ \t]*/)?.[0].length ?? 0;
  let note = false;
  let childClosed = false;
  for (const line of lines.slice(1)) {
    const text = line.trim();
    if (!text || text.startsWith("'")) continue;
    if (note) {
      if (/^end\s+note\b/i.test(text)) note = false;
      continue;
    }
    if (/^}\s*$/.test(text)) childClosed = true;
    if (
      block === "package" &&
      childClosed &&
      isOuterStatement(text) &&
      (line.match(/^[ \t]*/)?.[0].length ?? 0) <= indent
    )
      return true;
    if (/^}}+\s*$/.test(text)) return true;
    if (block === "class" && isOuterStatement(text)) return true;
    if (
      block === "package" &&
      /^(?:package|namespace|folder|frame|node|rectangle|together)\b/i.test(text) &&
      (line.match(/^[ \t]*/)?.[0].length ?? 0) <= indent
    )
      return true;
    if (opensNoteBlock(text)) note = true;
  }
  return note;
}
