import type { TextRange } from "@plantuml-studio/language-core";
import {
  c4Macro,
  type C4CallSite,
  type C4Document,
  type C4Element,
  type C4Macro,
  type C4Relationship,
  type C4Scope,
} from "./model";
import { parseC4 } from "./parser";

/** Shared plumbing of the C4 source edits: the edit context, refusals, argument text and where new lines go. */

export type C4EditResult = { ok: true; source: string; selection: TextRange } | { ok: false; message: string };

const MAX_SOURCE_LENGTH = 100_000;

// -- Plumbing ---------------------------------------------------------------------------------------

export class Refusal extends Error {}

export interface Edit {
  from: number;
  to: number;
  text: string;
}

export interface Ctx {
  source: string;
  doc: C4Document;
  eol: string;
}

export function context(source: string): Ctx {
  if (source.length > MAX_SOURCE_LENGTH) throw new RangeError("C4 source exceeds the 100,000 character limit");
  return { source, doc: parseC4(source), eol: source.includes("\r\n") ? "\r\n" : "\n" };
}

export function attempt(body: () => C4EditResult): C4EditResult {
  try {
    return body();
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, message: error.message };
    throw error;
  }
}

export function applyEdits(source: string, edits: readonly Edit[]): string {
  const ordered = [...edits].sort((a, b) => a.from - b.from || a.to - b.to);
  for (let index = 1; index < ordered.length; index += 1)
    if (ordered[index - 1]!.to > ordered[index]!.from) throw new Error("C4 edits overlap");
  return ordered.reduceRight(
    (current, edit) => `${current.slice(0, edit.from)}${edit.text}${current.slice(edit.to)}`,
    source,
  );
}

export const statementRange = (site: C4CallSite): TextRange => ({ from: site.nameRange.from, to: site.range.to });

export function finish(
  ctx: Ctx,
  edits: readonly Edit[],
  locate: (document: C4Document) => TextRange | undefined,
): C4EditResult {
  const source = edits.length ? applyEdits(ctx.source, edits) : ctx.source;
  const selection = locate(edits.length ? parseC4(source) : ctx.doc) ?? { from: 0, to: 0 };
  return { ok: true, source, selection };
}

export const locateElement = (alias: string) => (document: C4Document) => {
  const element = document.elements.find((item) => item.id === alias);
  return element ? statementRange(element) : undefined;
};

export const SCOPE_TEXT: Record<C4Scope, string> = {
  if: "an !if block",
  procedure: "a !procedure",
  function: "a !function",
  loop: "a loop",
};

export function editable(site: C4CallSite, what = "it") {
  if (site.scope)
    throw new Refusal(
      `Line ${site.line} is inside ${SCOPE_TEXT[site.scope]}, so ${what} can't be edited here. Change the source instead.`,
    );
}

export function declared(ctx: Ctx, alias: string): C4Element {
  const matches = ctx.doc.elements.filter((item) => item.id === alias);
  if (!matches.length)
    throw new Refusal(`“${alias}” isn't declared in this source. If it comes from an included file, edit it there.`);
  if (matches.length > 1) throw new Refusal(`“${alias}” is declared more than once, so it can't be edited here.`);
  return matches[0]!;
}

export function macroOf(site: C4CallSite): C4Macro {
  return c4Macro(site.macro)!;
}

export function relationshipAt(ctx: Ctx, index: number): C4Relationship {
  const relationship = ctx.doc.relationships[index];
  if (!relationship) throw new Refusal(`There is no relationship number ${index + 1} in this source.`);
  if (relationship.macro === "RelIndex")
    throw new Refusal("Numbered relationships (RelIndex) can't be edited here. Change the source instead.");
  editable(relationship, "this relationship");
  return relationship;
}

/** A boundary or node that can take contents: its `{` is on its line, and it is closed. */
export function container(ctx: Ctx, alias: string): C4Element & { closeRange: TextRange } {
  const element = declared(ctx, alias);
  editable(element);
  if (!macroOf(element).block) throw new Refusal(`“${alias}” is not a boundary or deployment node.`);
  if (!element.blockOpen)
    throw new Refusal(`“${alias}” doesn't open its block with { on its own line, so nothing can be added to it.`);
  if (!element.closeRange) throw new Refusal(`“${alias}” is never closed with }. Close it first.`);
  return element as C4Element & { closeRange: TextRange };
}

/** An element or boundary that a relationship can connect. */
export function endpoint(ctx: Ctx, alias: string, role: string): string {
  const value = alias.trim();
  const matches = ctx.doc.elements.filter((item) => item.id === value);
  if (!matches.length)
    throw new Refusal(`The ${role} “${value}” isn't declared in this source. Add it first, or edit the source.`);
  if (matches.some((item) => item.category === "boundary" || item.category === "node"))
    throw new Refusal(`The ${role} “${value}” is a boundary or node. Connect the elements inside it instead.`);
  return value;
}

export const descendants = (document: C4Document, alias: string): Set<string> => {
  const result = new Set([alias]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const element of document.elements)
      if (element.parent && result.has(element.parent) && !result.has(element.id)) {
        result.add(element.id);
        grew = true;
      }
  }
  return result;
};

// -- Text -------------------------------------------------------------------------------------------

export const FIELD: Record<string, string> = {
  alias: "The alias",
  label: "The label",
  techn: "The technology",
  type: "The type",
  descr: "The description",
  sprite: "The sprite",
  tags: "The tags",
  link: "The link",
  from: "The source",
  to: "The target",
};
export const BARE_PARAMETERS = new Set(["alias", "from", "to"]);
export const NAMED_PARAMETERS = new Set(["sprite", "tags", "link"]);
export const BARE_VALUE = /^[\w.$-]+$/;

/**
 * The text of a quoted C4 argument. The C4 library cannot draw a label with an escaped quote (`\"`): the whole
 * picture turns into an error (spike C0), so a double quote is refused. A line break is written as `\n`.
 */
export function quotedText(value: string, field: string): string {
  if (value.includes('"'))
    throw new Refusal(
      `${field} can't contain a double quote ("). The C4 library can't draw it; use a single quote (') instead.`,
    );
  const text = value.replace(/\r\n|\r|\n/g, "\\n");
  if (text.endsWith("\\")) throw new Refusal(`${field} can't end with a backslash.`);
  return text;
}

export function formatValue(parameter: string, value: string): string {
  return BARE_PARAMETERS.has(parameter) ? value : `"${quotedText(value, FIELD[parameter] ?? "The value")}"`;
}

/** Parameters before the first sprite, tags or link are written by position, the rest by name. */
export function positionalLimit(macro: C4Macro): number {
  const index = macro.params.findIndex((item) => NAMED_PARAMETERS.has(item.name));
  return index < 0 ? macro.params.length : index;
}

export function callArguments(macro: C4Macro, fields: Record<string, string | undefined>): string[] {
  const limit = positionalLimit(macro);
  const provided = (name: string) => fields[name] !== undefined && fields[name] !== "";
  let last = -1;
  macro.params.forEach((item, index) => {
    if (index < limit && (provided(item.name) || !item.optional)) last = index;
  });
  const result: string[] = [];
  for (let index = 0; index <= last; index += 1) {
    const name = macro.params[index]!.name;
    result.push(provided(name) ? formatValue(name, fields[name]!) : '""');
  }
  macro.params.forEach((item, index) => {
    if (index >= limit && provided(item.name))
      result.push(`$${item.name}=${formatValue(item.name, fields[item.name]!)}`);
  });
  return result;
}

export function statement(macro: C4Macro, fields: Record<string, string | undefined>, indent: string): string {
  return `${indent}${macro.name}(${callArguments(macro, fields).join(", ")})${macro.block ? " {" : ""}`;
}

export const trimmed = (value: string | undefined) => (value === undefined ? undefined : value.trim());

// -- Where lines go ---------------------------------------------------------------------------------

export function nextLineStart(source: string, end: number): number {
  let index = end;
  if (source[index] === "\r") index += 1;
  if (source[index] === "\n") index += 1;
  return index;
}

export function previousLineStart(source: string, lineStart: number): number | undefined {
  if (lineStart <= 0) return undefined;
  const newline = lineStart - 1;
  return newline > 0 ? source.lastIndexOf("\n", newline - 1) + 1 : 0;
}

export const lineRange = (ctx: Ctx, site: { range: TextRange }): TextRange => ({
  from: site.range.from,
  to: nextLineStart(ctx.source, site.range.to),
});

export const indentOf = (ctx: Ctx, site: C4CallSite) => ctx.source.slice(site.range.from, site.nameRange.from);

/** The indentation step of the source: tabs, or the spaces a boundary's contents are indented by. */
export function indentUnit(ctx: Ctx): string {
  for (const element of ctx.doc.elements) {
    const parent = element.parent ? ctx.doc.elements.find((item) => item.id === element.parent) : undefined;
    if (!parent) continue;
    const inner = indentOf(ctx, element);
    const outer = indentOf(ctx, parent);
    if (inner.length > outer.length && inner.startsWith(outer)) return inner.slice(outer.length);
  }
  const indented = ctx.source.split("\n").find((line) => /^[ \t]+\S/.test(line));
  if (indented?.startsWith("\t")) return "\t";
  return indented ? /^ +/.exec(indented)![0] : "  ";
}

export function contentIndent(ctx: Ctx, parent: C4Element): string {
  const child = ctx.doc.elements.find((item) => item.parent === parent.id);
  return child ? indentOf(ctx, child) : `${indentOf(ctx, parent)}${indentUnit(ctx)}`;
}

/** The start of the `@enduml` line, or the end of the source. */
export function endOffset(ctx: Ctx): number {
  const match = /^[ \t]*@enduml\b/im.exec(ctx.source);
  return match ? match.index : ctx.source.length;
}

/** Before the closing lines: `@enduml`, and a `SHOW_LEGEND()` that has to stay last. */
export function endAnchor(ctx: Ctx): number {
  let probe = endOffset(ctx);
  let result = probe;
  for (;;) {
    const start = previousLineStart(ctx.source, probe);
    if (start === undefined) return result;
    const text = ctx.source.slice(start, probe).trim();
    if (/^SHOW_LEGEND\s*\(\s*\)/i.test(text)) result = start;
    else if (text) return result;
    probe = start;
  }
}

/** After the last top-level declaration; else before the first relationship; else at the end. */
export function declarationAnchor(ctx: Ctx): number {
  const top = ctx.doc.elements.filter((item) => item.depth === 0 && !item.scope);
  let end = -1;
  for (const item of top) end = Math.max(end, item.closeRange?.to ?? item.range.to);
  if (end >= 0) return nextLineStart(ctx.source, end);
  const relationship = ctx.doc.relationships.find((item) => item.depth === 0 && !item.scope);
  return relationship ? relationship.range.from : endAnchor(ctx);
}

/** After the last top-level relationship; else with the closing lines. */
export function relationshipAnchor(ctx: Ctx): number {
  const top = ctx.doc.relationships.filter((item) => item.depth === 0 && !item.scope);
  const last = top.at(-1);
  return last ? nextLineStart(ctx.source, last.range.to) : endAnchor(ctx);
}

export function insertLines(ctx: Ctx, at: number, lines: readonly string[]): Edit {
  const { source, eol } = ctx;
  const lead = at === source.length && at > 0 && source[at - 1] !== "\n";
  return { from: at, to: at, text: lead ? `${eol}${lines.join(eol)}` : lines.map((line) => `${line}${eol}`).join("") };
}

/** Where a new element or boundary goes, and how far it is indented. */
export function placement(ctx: Ctx, parent: string | undefined): { at: number; indent: string } {
  if (parent === undefined || parent === "") return { at: declarationAnchor(ctx), indent: "" };
  const owner = container(ctx, parent);
  return { at: owner.closeRange.from, indent: contentIndent(ctx, owner) };
}
