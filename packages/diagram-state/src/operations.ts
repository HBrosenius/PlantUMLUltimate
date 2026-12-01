import type { TextRange } from "@plantuml-studio/language-core";
import type { StateDocument, StateNode, StateNote, StateTransition } from "./model";
import { EDITABLE_STATE_KINDS, parseState, STATE_NAME_PATTERN, tokenizeStateArrow } from "./parser";
import { collectStateSymbolOccurrences } from "./symbols";

export type StateDirection = "left" | "right" | "up" | "down";
export type StateLineStyle = "dashed" | "dotted" | "bold" | "hidden";
export type StatePlainKind = "state" | "choice" | "fork" | "join" | "end";
/** Pseudo-states on the border of a composite: `state X <<entryPoint>>` and `<<exitPoint>>`. */
export type StatePortKind = "entryPoint" | "exitPoint";

export interface StateInput {
  name: string;
  label?: string;
  kind?: StatePlainKind | StatePortKind;
  /** A stereotype other than the one that `kind` stands for. */
  stereotype?: string;
  /** One `Name : line` statement per line. */
  description?: string;
}

/** `undefined` leaves a field as written, `null` removes it. */
export interface StateUpdateInput {
  label?: string | null;
  kind?: StatePlainKind;
  stereotype?: string | null;
}

export interface StateTransitionInput {
  /** A state id, or `[*]` for the initial state of the scope. */
  from: string;
  /** A state id, or `[*]` for the final state of the scope. */
  to: string;
  label?: string;
  direction?: StateDirection;
  color?: string;
  lineStyle?: StateLineStyle;
}

export interface StateTransitionUpdate {
  from?: string;
  to?: string;
  label?: string | null;
  direction?: StateDirection | null;
  color?: string | null;
  lineStyle?: StateLineStyle | null;
}

export interface StateNoteInput {
  targetId: string;
  placement: "left" | "right" | "top" | "bottom";
  text: string;
  color?: string;
}

export interface StateSettingsInput {
  direction?: "left-to-right" | "top-to-bottom" | null;
  hideEmptyDescription?: boolean;
  title?: string | null;
}

interface Edit extends TextRange {
  text: string;
}

const MAX_SOURCE_LENGTH = 100_000;
const KIND_STEREOTYPES: Record<StatePlainKind | StatePortKind, string | undefined> = {
  state: undefined,
  entryPoint: "entryPoint",
  exitPoint: "exitPoint",
  choice: "choice",
  fork: "fork",
  join: "join",
  end: "end",
};
const COLOR_PATTERN = /^#[\p{L}\p{N}]+$/u;

// --- text helpers ---------------------------------------------------------------------------------------------

const eolOf = (source: string) => (source.includes("\r\n") ? "\r\n" : "\n");
const lineStart = (source: string, position: number) => source.lastIndexOf("\n", position - 1) + 1;
function lineEnd(source: string, position: number): number {
  const index = source.indexOf("\n", position);
  return index < 0 ? source.length : index + 1;
}
const indentAt = (source: string, position: number) => /^[ \t]*/.exec(source.slice(lineStart(source, position)))![0];
/** The whole lines a range touches, including the line break. */
const lineSpan = (source: string, range: TextRange): TextRange => ({
  from: lineStart(source, range.from),
  to: lineEnd(source, Math.max(range.to - 1, range.from)),
});

function assertSize(source: string) {
  if (source.length > MAX_SOURCE_LENGTH) throw new RangeError("State source exceeds the 100,000 character limit");
}

function assertName(name: string) {
  if (!STATE_NAME_PATTERN.test(name))
    throw new Error(
      `"${name}" is not a valid state name. Use letters, digits and underscores, starting with a letter.`,
    );
}

function assertLabel(label: string) {
  if (label.includes('"')) throw new Error("A label cannot contain a double quote.");
  if (/[\r\n]/.test(label)) throw new Error("A label cannot contain a line break; write \\n for one.");
}

function assertLine(text: string, what: string) {
  if (/[\r\n]/.test(text)) throw new Error(`${what} cannot contain a line break; write \\n for one.`);
}

function assertColor(color: string) {
  if (!COLOR_PATTERN.test(color)) throw new Error(`"${color}" is not a colour such as #red or #DD00AA.`);
}

function overlapsProtected(document: StateDocument, edit: TextRange): boolean {
  return document.protectedRanges.some((range) =>
    edit.from === edit.to
      ? edit.from > range.from && edit.from < range.to
      : edit.from < range.to && edit.to > range.from,
  );
}

/** Applies non-overlapping edits, refusing any that touch a preprocessor-controlled region. */
function applyEdits(source: string, document: StateDocument, edits: Edit[]): string {
  assertSize(source);
  for (const edit of edits)
    if (overlapsProtected(document, edit))
      throw new Error(
        "That part of the source is inside an !if, !procedure or similar block, so it can't be edited here.",
      );
  // Later positions first; at one position a removal before an insertion, and the later of two insertions first.
  return edits
    .map((edit, order) => ({ edit, order }))
    .sort((a, b) => b.edit.from - a.edit.from || b.edit.to - a.edit.to || b.order - a.order)
    .reduce((current, { edit }) => `${current.slice(0, edit.from)}${edit.text}${current.slice(edit.to)}`, source);
}

function requireState(document: StateDocument, state: StateNode): StateNode {
  const found = document.states.find((item) => item.id === state.id);
  if (!found) throw new Error(`Unknown state ${state.id}.`);
  return found;
}

const reference = (state: StateNode) => state.id;

/**
 * The line start where lines belonging to a scope are appended: before the closing brace, or before `@enduml`. With
 * a region index in a composite that has separators, it is the line start of the separator that ends that region.
 */
function scopeInsertion(
  source: string,
  document: StateDocument,
  parentId?: string,
  regionIndex?: number,
): { at: number; indent: string } {
  if (!parentId) {
    if (regionIndex !== undefined && regionIndex !== 0) throw new Error("The top level has no regions.");
    const match = /^[ \t]*@enduml\b/im.exec(source);
    return { at: match ? match.index : source.length, indent: "" };
  }
  const parent = document.states.find((item) => item.id === parentId);
  if (!parent?.composite) throw new Error(`${parentId} is not a composite state.`);
  if (!parent.openRange || !parent.closeRange)
    throw new Error(`${parentId} has no braces in the source, so nothing can be added to it here.`);
  const at = lineStart(source, parent.closeRange.from);
  if (at <= lineStart(source, parent.openRange.from))
    throw new Error(`${parentId} is written on one line; open it over several lines first.`);
  const indent = `${indentAt(source, parent.openRange.from)}  `;
  if (regionIndex !== undefined) {
    const separators = document.regions.filter((item) => item.parentId === parentId);
    if (!Number.isInteger(regionIndex) || regionIndex < 0 || regionIndex > separators.length)
      throw new Error(`${parentId} has no region ${regionIndex + 1}.`);
    const next = separators.find((item) => item.index === regionIndex + 1);
    if (next) return { at: lineStart(source, next.range.from), indent };
  }
  return { at, indent };
}

function insertLines(source: string, at: number, indent: string, lines: string[]): Edit {
  const eol = eolOf(source);
  const body = lines.map((line) => `${indent}${line}${eol}`).join("");
  return { from: at, to: at, text: at === source.length && at > 0 && !source.endsWith("\n") ? `${eol}${body}` : body };
}

function ancestors(document: StateDocument, id: string): string[] {
  const chain: string[] = [];
  const seen = new Set<string>();
  let current = document.states.find((item) => item.id === id)?.parentId;
  while (current && !seen.has(current)) {
    chain.push(current);
    seen.add(current);
    current = document.states.find((item) => item.id === current)?.parentId;
  }
  return chain;
}

/** The deepest composite containing both ends (the top level when none does). */
function commonScope(document: StateDocument, a: string, b: string): string | undefined {
  const other = new Set(ancestors(document, b));
  return ancestors(document, a).find((id) => other.has(id));
}

/**
 * Adds a declaration for a state that only appears in transitions, notes or descriptions, just before the first
 * line that uses it (so it stays in the scope where it was first used). Returns the reparsed document.
 */
function declareImplicit(
  source: string,
  document: StateDocument,
  state: StateNode,
): { source: string; document: StateDocument; state: StateNode } {
  if (!state.implicit) return { source, document, state };
  if (state.synthetic) throw new Error("[*] and history pseudo-states have no declaration to edit.");
  if (document.hasInclude)
    throw new Error(`${state.id} may be declared in an included file, so it can't be declared here.`);
  const at = lineStart(source, state.sourceRange.from);
  const edit = insertLines(source, at, indentAt(source, state.sourceRange.from), [`state ${state.id}`]);
  const next = applyEdits(source, document, [edit]);
  const parsed = parseState(next);
  const declared = parsed.states.find((item) => item.id === state.id && !item.implicit);
  if (!declared) throw new Error(`Could not declare ${state.id}.`);
  return { source: next, document: parsed, state: declared };
}

function descendants(document: StateDocument, id: string): StateNode[] {
  return document.states.filter((item) => ancestors(document, item.id).includes(id));
}

// --- states ---------------------------------------------------------------------------------------------------

function declarationText(input: StateInput): string {
  assertName(input.name);
  const label = input.label?.trim();
  if (label) assertLabel(label);
  const kind = input.kind ?? "state";
  const stereotype = KIND_STEREOTYPES[kind] ?? input.stereotype?.trim();
  if (stereotype && !/^[\p{L}\p{N}_*]+$/u.test(stereotype))
    throw new Error(`"${stereotype}" is not a valid stereotype.`);
  const head = label && label !== input.name ? `"${label}" as ${input.name}` : input.name;
  return `state ${head}${stereotype ? ` <<${stereotype}>>` : ""}`;
}

export function insertState(
  source: string,
  document: StateDocument,
  input: StateInput,
  parentId?: string,
  regionIndex?: number,
): string {
  if ((input.kind === "entryPoint" || input.kind === "exitPoint") && !parentId)
    throw new Error("An entry or exit point sits on the border of a composite state.");
  const statement = declarationText(input);
  const existing = document.states.find((item) => item.id === input.name);
  if (existing && !existing.implicit) throw new Error(`A state named ${input.name} already exists.`);
  const { at, indent } = scopeInsertion(source, document, parentId, regionIndex);
  const lines = [statement];
  for (const line of (input.description ?? "").split(/\r?\n/))
    if (line.trim()) lines.push(`${input.name} : ${line.trim()}`);
  return applyEdits(source, document, [insertLines(source, at, indent, lines)]);
}

/** Changes the label, kind or stereotype of a declaration; colours, style and everything else stay as written. */
export function updateState(
  source: string,
  document: StateDocument,
  state: StateNode,
  input: StateUpdateInput,
): string {
  const current = requireState(document, state);
  if (current.synthetic || (!EDITABLE_STATE_KINDS.includes(current.kind) && input.kind !== undefined))
    throw new Error(`${current.name} is read-only here; change it in the source.`);
  if (current.implicit) {
    const declared = declareImplicit(source, document, current);
    return updateState(declared.source, declared.document, declared.state, input);
  }
  if (!current.nameRange || !current.declarationRange) return source;
  if (current.qualifier && input.label !== undefined)
    throw new Error(`${current.name} is declared with a dotted name; change its label in the source.`);
  const edits: Edit[] = [];
  const name = current.nameRange;

  if (input.label !== undefined) {
    const label = input.label?.trim() ?? "";
    if (label) assertLabel(label);
    if (label && label !== current.name) {
      if (current.labelRange) edits.push({ ...current.labelRange, text: `"${label}"` });
      else if (current.quoted) {
        assertName(current.name);
        edits.push({ from: name.from - 1, to: name.to + 1, text: `"${label}" as ${current.name}` });
      } else edits.push({ from: name.from, to: name.from, text: `"${label}" as ` });
    } else if (current.labelRange) {
      edits.push(
        current.labelRange.from < name.from
          ? { from: current.labelRange.from, to: name.from, text: "" }
          : { from: name.to, to: current.labelRange.to, text: "" },
      );
    }
  }

  const wanted =
    input.kind !== undefined
      ? input.kind === "state"
        ? (input.stereotype ?? undefined)
        : KIND_STEREOTYPES[input.kind]
      : input.stereotype;
  // Asking for a plain state keeps a custom stereotype that is not a kind marker.
  const keptKindStereotype =
    (input.kind === undefined && input.stereotype === undefined) ||
    (input.kind === "state" && input.stereotype === undefined && current.kind === "state");
  if (!keptKindStereotype) {
    const text = wanted === undefined || wanted === null ? "" : wanted.trim();
    if (text && !/^[\p{L}\p{N}_*]+$/u.test(text)) throw new Error(`"${text}" is not a valid stereotype.`);
    if (current.stereotypeRange) {
      const before = source.slice(0, current.stereotypeRange.from);
      const gap = before.length - before.trimEnd().length;
      edits.push(
        text
          ? { ...current.stereotypeRange, text: `<<${text}>>` }
          : { from: current.stereotypeRange.from - gap, to: current.stereotypeRange.to, text: "" },
      );
    } else if (text) {
      const at = Math.max(name.to + (current.quoted ? 1 : 0), current.labelRange?.to ?? 0);
      edits.push({ from: at, to: at, text: ` <<${text}>>` });
    }
  }
  return edits.length ? applyEdits(source, document, edits) : source;
}

/**
 * Sets all description lines of a state. The first existing line is rewritten in place, further new lines follow
 * it, and the other existing description lines are removed.
 */
export function setStateDescription(source: string, document: StateDocument, state: StateNode, text: string): string {
  const current = requireState(document, state);
  if (current.synthetic) throw new Error("[*] and history pseudo-states have no description.");
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (current.implicit) {
    if (!lines.length && !current.descriptions.length) return source;
    const declared = declareImplicit(source, document, current);
    return setStateDescription(declared.source, declared.document, declared.state, text);
  }
  const existing = [...current.descriptions].sort((a, b) => a.range.from - b.range.from);
  const edits: Edit[] = [];
  const removal = (item: (typeof existing)[number]): Edit =>
    item.inline ? { ...item.removeRange, text: "" } : { ...lineSpan(source, item.removeRange), text: "" };
  if (!lines.length) {
    for (const item of existing) edits.push(removal(item));
    return edits.length ? applyEdits(source, document, edits) : source;
  }
  const first = existing[0];
  if (first) {
    if (existing.length === lines.length) {
      // Same number of lines: rewrite each in place.
      existing.forEach((item, index) => {
        if (item.text !== lines[index]) edits.push({ ...item.range, text: lines[index]! });
      });
      return edits.length ? applyEdits(source, document, edits) : source;
    }
    if (first.text !== lines[0]) edits.push({ ...first.range, text: lines[0]! });
    for (const item of existing.slice(1)) edits.push(removal(item));
    if (lines.length > 1) {
      const anchor = lineSpan(source, first.inline ? current.declarationRange! : first.removeRange);
      edits.push(
        insertLines(
          source,
          anchor.to,
          indentAt(source, current.declarationRange!.from),
          lines.slice(1).map((line) => `${reference(current)} : ${line}`),
        ),
      );
    }
    return applyEdits(source, document, edits);
  }
  const anchor = lineSpan(
    source,
    current.composite && current.closeRange ? current.closeRange : current.declarationRange!,
  );
  return applyEdits(source, document, [
    insertLines(
      source,
      anchor.to,
      indentAt(source, current.declarationRange!.from),
      lines.map((line) => `${reference(current)} : ${line}`),
    ),
  ]);
}

export interface StateDeleteOptions {
  /** Also remove the transitions that start or end at the state (and, for a composite, at its children). */
  withTransitions?: boolean;
  /** Also remove the children of a composite state. */
  withContents?: boolean;
}

function mergeRanges(ranges: TextRange[]): TextRange[] {
  const sorted = [...ranges].sort((a, b) => a.from - b.from || b.to - a.to);
  const merged: TextRange[] = [];
  for (const range of sorted) {
    const last = merged.at(-1);
    if (last && range.from <= last.to) last.to = Math.max(last.to, range.to);
    else merged.push({ ...range });
  }
  return merged;
}

export function deleteState(
  source: string,
  document: StateDocument,
  state: StateNode,
  options: StateDeleteOptions = {},
): string {
  const current = requireState(document, state);
  if (current.synthetic) throw new Error("Delete [*] by deleting its transitions.");
  const children = descendants(document, current.id);
  if (children.length && !options.withContents)
    throw new Error(`${current.name} contains other states. Delete its contents too, or move them out first.`);
  const doomed = new Set([current.id, ...children.map((item) => item.id)]);
  const touching = document.transitions.filter((item) => doomed.has(item.from) || doomed.has(item.to));
  const inside = (range: TextRange) =>
    Boolean(
      current.composite &&
      current.closeRange &&
      range.from >= current.sourceRange.from &&
      range.to <= current.sourceRange.to,
    );
  if (touching.some((item) => !inside(item.sourceRange)) && !options.withTransitions)
    throw new Error(`${current.name} has transitions. Delete them too, or remove them first.`);
  // A composite's source range already covers its whole block, children included.
  const ranges: TextRange[] = [];
  for (const item of [current, ...children]) {
    if (!item.implicit) ranges.push(item.sourceRange);
    for (const description of item.descriptions)
      ranges.push(description.inline ? item.sourceRange : description.removeRange);
  }
  for (const item of touching) ranges.push(item.sourceRange);
  for (const note of document.notes) if (doomed.has(note.targetId)) ranges.push(note.sourceRange);
  const spans = mergeRanges(ranges.map((range) => lineSpan(source, range)));
  return applyEdits(
    source,
    document,
    spans.map((span) => ({ ...span, text: "" })),
  );
}

/** Turns a plain state into a composite: `state A` becomes `state A {` … `}`; a description moves below it. */
export function makeComposite(source: string, document: StateDocument, state: StateNode): string {
  const current = requireState(document, state);
  if (current.composite) return source;
  if (current.kind !== "state" || current.synthetic) throw new Error(`${current.name} cannot hold other states.`);
  if (current.implicit) {
    const declared = declareImplicit(source, document, current);
    return makeComposite(declared.source, declared.document, declared.state);
  }
  const declaration = current.declarationRange!;
  const indent = indentAt(source, declaration.from);
  const inline = current.descriptions.find((item) => item.inline);
  const edits: Edit[] = [];
  const closing = [`}`];
  if (inline) {
    edits.push({ ...inline.removeRange, text: " {" });
    closing.push(`${reference(current)} : ${inline.text}`);
  } else edits.push({ from: declaration.to, to: declaration.to, text: " {" });
  edits.push(insertLines(source, lineEnd(source, declaration.from), indent, closing));
  return applyEdits(source, document, edits);
}

const regionCount = (document: StateDocument, parentId: string | undefined) =>
  parentId ? document.regions.filter((item) => item.parentId === parentId).length : 0;

/** Whether a transition end is the `[*]` marker of a scope. */
const isStartOrEnd = (document: StateDocument, id: string) =>
  document.states.some(
    (item) => item.id === id && item.synthetic && (item.kind === "initial" || item.kind === "final"),
  );

/**
 * Moves the declaration of a state (with its body, for a composite) into another composite, into a region of one,
 * or to the top level. Simple names are global, so transitions, notes and descriptions stay where they are; the
 * one exception is a `[*]` marker, which belongs to the region it is written in, so a state connected to one can't
 * leave that region. Without a region index a composite with regions takes the state in its last region.
 */
export function moveStateToScope(
  source: string,
  document: StateDocument,
  state: StateNode,
  parentId?: string,
  regionIndex?: number,
): string {
  const current = requireState(document, state);
  if (current.synthetic) throw new Error("[*] and history pseudo-states stay in their scope.");
  if (current.qualifier) throw new Error(`${current.name} is declared with a dotted name; move it in the source.`);
  if (current.duplicates?.length)
    throw new Error(`${current.name} is declared more than once, so it can't be moved. Remove the duplicates first.`);
  if (parentId && (parentId === current.id || ancestors(document, parentId).includes(current.id)))
    throw new Error(`${current.name} cannot be moved into itself.`);
  const targetRegions = regionCount(document, parentId);
  const target = regionIndex ?? targetRegions;
  const here = current.regionIndex ?? 0;
  if (current.parentId === parentId && (regionIndex === undefined || target === here)) return source;
  if (regionIndex !== undefined && regionIndex > targetRegions)
    throw new Error(`${parentId ?? "The top level"} has no region ${regionIndex + 1}.`);
  const leavesRegion = regionCount(document, current.parentId) > 0 || targetRegions > 0;
  if (
    leavesRegion &&
    document.transitions.some(
      (item) =>
        (item.from === current.id && isStartOrEnd(document, item.to)) ||
        (item.to === current.id && isStartOrEnd(document, item.from)),
    )
  )
    throw new Error(
      `${current.name} is connected to the [*] marker of its region, so it can't change region. Remove that transition first.`,
    );
  if (current.implicit) {
    const declared = declareImplicit(source, document, current);
    return moveStateToScope(declared.source, declared.document, declared.state, parentId, regionIndex);
  }
  const { at, indent } = scopeInsertion(source, document, parentId, regionIndex);
  const block = lineSpan(
    source,
    current.openRange && current.closeRange
      ? { from: current.sourceRange.from, to: current.closeRange.to }
      : current.declarationRange!,
  );
  const oldIndent = indentAt(source, block.from);
  const lines = source
    .slice(block.from, block.to)
    .split(/\r?\n/)
    .filter((line, index, all) => index < all.length - 1 || line !== "");
  const moved = lines.map((line) => {
    const lead = /^[ \t]*/.exec(line)![0];
    const keep = lead.startsWith(oldIndent) ? lead.slice(oldIndent.length) : "";
    return `${indent}${keep}${line.slice(lead.length)}`;
  });
  return applyEdits(source, document, [{ ...block, text: "" }, insertLines(source, at, "", moved)]);
}

// --- regions --------------------------------------------------------------------------------------------------

export type StateRegionSeparator = "--" | "||";

function requireComposite(document: StateDocument, composite: StateNode): StateNode {
  const found = requireState(document, composite);
  if (!found.composite || found.synthetic) throw new Error(`${found.name} is not a composite state.`);
  return found;
}

/** Appends a separator line, which starts a new empty region at the end of the composite. */
export function addRegion(
  source: string,
  document: StateDocument,
  composite: StateNode,
  separator: StateRegionSeparator = "--",
): string {
  const found = requireComposite(document, composite);
  if (separator !== "--" && separator !== "||") throw new Error("A region separator is -- or ||.");
  const { at, indent } = scopeInsertion(source, document, found.id);
  return applyEdits(source, document, [insertLines(source, at, indent, [separator])]);
}

/** Whether the lines of a region hold anything but blanks and comments. */
function regionHasContent(source: string, document: StateDocument, composite: StateNode, index: number): boolean {
  const separators = document.regions.filter((item) => item.parentId === composite.id);
  const from = index === 0 ? composite.openRange!.to : separators.find((item) => item.index === index)!.range.to;
  const to = separators.find((item) => item.index === index + 1)?.range.from ?? composite.closeRange!.from;
  return source
    .slice(from, to)
    .split(/\r?\n/)
    .some((line) => {
      const text = line.trim();
      return text !== "" && !text.startsWith("'");
    });
}

/**
 * Removes the separator that starts region `index` (the first region is 0, and removing it removes the separator
 * after it). A region with states, transitions or notes in it is refused unless `mergeContents` says that they
 * should join the neighbouring region.
 */
export function removeRegion(
  source: string,
  document: StateDocument,
  composite: StateNode,
  index: number,
  options: { mergeContents?: boolean } = {},
): string {
  const found = requireComposite(document, composite);
  const separators = document.regions.filter((item) => item.parentId === found.id);
  if (!separators.length) throw new Error(`${found.name} has no regions.`);
  if (!Number.isInteger(index) || index < 0 || index > separators.length)
    throw new Error(`${found.name} has no region ${index + 1}.`);
  if (regionHasContent(source, document, found, index) && !options.mergeContents)
    throw new Error(
      `Region ${index + 1} of ${found.name} still has content. Move or delete it first, or merge it into the neighbouring region.`,
    );
  const separator = separators.find((item) => item.index === Math.max(index, 1))!;
  return applyEdits(source, document, [{ ...lineSpan(source, separator.range), text: "" }]);
}

/** The region of the child of `scopeId` that holds `id` (or `id` itself), when the scope has regions. */
function regionWithin(document: StateDocument, scopeId: string | undefined, id: string): number | undefined {
  if (!scopeId || !regionCount(document, scopeId)) return undefined;
  let node = document.states.find((item) => item.id === id);
  const seen = new Set<string>();
  while (node && node.parentId !== scopeId && !seen.has(node.id)) {
    seen.add(node.id);
    node = document.states.find((item) => item.id === node!.parentId);
  }
  return node?.regionIndex;
}

// --- arrows and transitions -----------------------------------------------------------------------------------

export interface StateArrowChange {
  direction?: StateDirection | null;
  color?: string | null;
  lineStyle?: StateLineStyle | null;
}

/**
 * Rewrites only the direction word and the `[…]` style group of an arrow token. The dashes, heads and length of
 * the arrow stay as written; an arrow with a single dash and nothing to attach to is refused.
 */
export function rewriteStateArrow(arrow: string, change: StateArrowChange): string {
  if (change.color) assertColor(change.color);
  const tokens = tokenizeStateArrow(arrow).map((token) => ({ ...token }));
  const firstDash = tokens.findIndex((token) => token.type === "dash");
  if (firstDash < 0) return arrow;
  const insertAfterFirstDash = (token: { type: "word" | "bracket"; text: string }) => {
    const dash = tokens[firstDash]!;
    if (dash.text.length >= 2) {
      tokens.splice(firstDash, 1, { type: "dash", text: dash.text[0]! }, token, {
        type: "dash",
        text: dash.text.slice(1),
      });
      return;
    }
    if (tokens[firstDash + 1]?.type === "bracket" || tokens[firstDash + 1]?.type === "word") {
      tokens.splice(firstDash + 1, 0, token);
      return;
    }
    throw new Error(
      "A one-dash arrow can't take a direction or style without changing its length. Use a two-dash arrow.",
    );
  };

  if (change.direction !== undefined) {
    const index = tokens.findIndex((token) => token.type === "word");
    if (change.direction === null) {
      if (index >= 0) tokens.splice(index, 1);
    } else if (index >= 0) tokens[index]!.text = change.direction;
    else insertAfterFirstDash({ type: "word", text: change.direction });
  }

  if (change.color !== undefined || change.lineStyle !== undefined) {
    const index = tokens.findIndex((token) => token.type === "bracket");
    const items =
      index >= 0
        ? tokens[index]!.text.slice(1, -1)
            .split(",")
            .map((item) => item.trim())
            .filter(Boolean)
        : [];
    let next = items;
    if (change.color !== undefined) next = next.filter((item) => !item.startsWith("#"));
    if (change.lineStyle !== undefined)
      next = next.filter((item) => !["dashed", "dotted", "bold", "hidden"].includes(item.toLowerCase()));
    if (change.color) next = [change.color, ...next];
    if (change.lineStyle) next = [...next, change.lineStyle];
    const text = next.length ? `[${next.join(",")}]` : "";
    if (index >= 0) {
      if (text) tokens[index]!.text = text;
      else tokens.splice(index, 1);
    } else if (text) {
      const word = tokens.findIndex((token) => token.type === "word");
      if (word >= 0) tokens.splice(word + 1, 0, { type: "bracket", text });
      else insertAfterFirstDash({ type: "bracket", text });
    }
  }
  return tokens.map((token) => token.text).join("");
}

function endpointText(document: StateDocument, id: string): string {
  if (id === "[*]") return id;
  const state = document.states.find((item) => item.id === id);
  if (!state) throw new Error(`Unknown state ${id}.`);
  if (state.synthetic) throw new Error("Connect to a named state, or use [*].");
  return reference(state);
}

function transitionScope(document: StateDocument, from: string, to: string): string | undefined {
  if (from === "[*]" && to === "[*]") throw new Error("[*] cannot be on both sides of a transition.");
  if (from === "[*]") return document.states.find((item) => item.id === to)?.parentId;
  if (to === "[*]") return document.states.find((item) => item.id === from)?.parentId;
  return commonScope(document, from, to);
}

/**
 * Writes `A --> B : label` in the deepest scope that contains both ends. A composite with regions takes the line in
 * `regionIndex`; without one, a `[*]` transition goes into the region of its state (the marker belongs to the
 * region it is written in) and any other line into the last region.
 */
export function insertTransition(
  source: string,
  document: StateDocument,
  input: StateTransitionInput,
  regionIndex?: number,
): string {
  const from = endpointText(document, input.from);
  const to = endpointText(document, input.to);
  const label = input.label?.trim();
  if (label) assertLine(label, "A label");
  const arrow = rewriteStateArrow("-->", {
    ...(input.direction ? { direction: input.direction } : {}),
    ...(input.color ? { color: input.color } : {}),
    ...(input.lineStyle ? { lineStyle: input.lineStyle } : {}),
  });
  const scope = transitionScope(document, input.from, input.to);
  const marker = input.from === "[*]" ? input.to : input.to === "[*]" ? input.from : undefined;
  const { at, indent } = scopeInsertion(
    source,
    document,
    scope,
    regionIndex ?? (marker ? regionWithin(document, scope, marker) : undefined),
  );
  return applyEdits(source, document, [
    insertLines(source, at, indent, [`${from} ${arrow} ${to}${label ? ` : ${label}` : ""}`]),
  ]);
}

export interface StateHistoryInput {
  /** The state the transition starts at. */
  from: string;
  /** The composite whose history is entered. */
  compositeId: string;
  /** `[H*]`, the deep history, instead of `[H]`. */
  deep?: boolean;
  label?: string;
  direction?: StateDirection;
  color?: string;
  lineStyle?: StateLineStyle;
}

/**
 * Writes a transition into the history of a composite: `X --> Comp[H]` next to the two, or `X --> [H]` inside the
 * composite when X is part of it. The history marker needs no declaration of its own.
 */
export function insertHistoryTransition(
  source: string,
  document: StateDocument,
  input: StateHistoryInput,
  regionIndex?: number,
): string {
  const composite = requireComposite(document, { id: input.compositeId } as StateNode);
  const from = document.states.find((item) => item.id === input.from);
  if (!from || from.synthetic) throw new Error("Start the transition at a named state.");
  const label = input.label?.trim();
  if (label) assertLine(label, "A label");
  const arrow = rewriteStateArrow("-->", {
    ...(input.direction ? { direction: input.direction } : {}),
    ...(input.color ? { color: input.color } : {}),
    ...(input.lineStyle ? { lineStyle: input.lineStyle } : {}),
  });
  const marker = input.deep ? "[H*]" : "[H]";
  const inside = ancestors(document, from.id).includes(composite.id);
  const scope = inside ? composite.id : commonScope(document, from.id, composite.id);
  const target = inside ? marker : `${reference(composite)}${marker}`;
  const { at, indent } = scopeInsertion(source, document, scope, regionIndex ?? regionWithin(document, scope, from.id));
  return applyEdits(source, document, [
    insertLines(source, at, indent, [`${reference(from)} ${arrow} ${target}${label ? ` : ${label}` : ""}`]),
  ]);
}

function requireTransition(document: StateDocument, transition: StateTransition): StateTransition {
  const found = document.transitions.find((item) => item.id === transition.id);
  if (!found) throw new Error("Unknown transition.");
  return found;
}

/** Changes the ends, label, direction, colour or line style; the rest of the line stays as written. */
export function updateTransition(
  source: string,
  document: StateDocument,
  transition: StateTransition,
  input: StateTransitionUpdate,
): string {
  const current = requireTransition(document, transition);
  const edits: Edit[] = [];
  if (input.from !== undefined && input.from !== current.from)
    edits.push({ ...current.fromRange, text: endpointText(document, input.from) });
  if (input.to !== undefined && input.to !== current.to)
    edits.push({ ...current.toRange, text: endpointText(document, input.to) });
  const arrowChange: StateArrowChange = {
    ...(input.direction !== undefined ? { direction: input.direction } : {}),
    ...(input.color !== undefined ? { color: input.color } : {}),
    ...(input.lineStyle !== undefined ? { lineStyle: input.lineStyle } : {}),
  };
  if (Object.keys(arrowChange).length) {
    const arrow = rewriteStateArrow(current.arrow, arrowChange);
    if (arrow !== current.arrow) edits.push({ ...current.arrowRange, text: arrow });
  }
  if (input.label !== undefined) {
    const label = input.label?.trim() ?? "";
    if (label) assertLine(label, "A label");
    if (current.labelRange) {
      if (label) edits.push({ ...current.labelRange, text: label });
      else {
        // Remove ` : label` together with its separator.
        const before = source.slice(0, current.labelRange.from);
        const colon = before.lastIndexOf(":");
        const gap = source.slice(0, colon).length - source.slice(0, colon).trimEnd().length;
        edits.push({ from: colon - gap, to: current.labelRange.to, text: "" });
      }
    } else if (label) edits.push({ from: current.sourceRange.to, to: current.sourceRange.to, text: ` : ${label}` });
  }
  return edits.length ? applyEdits(source, document, edits) : source;
}

/** Swaps the two endpoints, so `A --> B` becomes `B --> A`; the arrow is kept as written. */
export function reverseTransition(source: string, document: StateDocument, transition: StateTransition): string {
  const current = requireTransition(document, transition);
  const fromText = source.slice(current.fromRange.from, current.fromRange.to);
  const toText = source.slice(current.toRange.from, current.toRange.to);
  if (fromText === "[*]" && toText === "[*]") throw new Error("[*] cannot be on both sides of a transition.");
  return applyEdits(source, document, [
    { ...current.fromRange, text: toText },
    { ...current.toRange, text: fromText },
  ]);
}

export function deleteTransition(source: string, document: StateDocument, transition: StateTransition): string {
  const current = requireTransition(document, transition);
  return applyEdits(source, document, [{ ...lineSpan(source, current.sourceRange), text: "" }]);
}

// --- notes ----------------------------------------------------------------------------------------------------

function noteLines(document: StateDocument, input: StateNoteInput): string[] {
  const text = input.text.trim();
  if (!text) throw new Error("A note needs text.");
  if (input.color) assertColor(input.color);
  const target = endpointText(document, input.targetId);
  const header = `note ${input.placement} of ${target}${input.color ? ` ${input.color}` : ""}`;
  const body = text.split(/\r?\n/).map((line) => line.trim());
  if (body.some((line) => /^end\s*note$/i.test(line))) throw new Error("A note cannot contain a line saying end note.");
  return body.length === 1 ? [`${header} : ${body[0]}`] : [header, ...body.map((line) => `  ${line}`), "end note"];
}

export function insertNote(
  source: string,
  document: StateDocument,
  input: StateNoteInput,
  regionIndex?: number,
): string {
  const target = document.states.find((item) => item.id === input.targetId);
  const { at, indent } = scopeInsertion(source, document, target?.parentId, regionIndex ?? target?.regionIndex);
  return applyEdits(source, document, [insertLines(source, at, indent, noteLines(document, input))]);
}

export function updateNote(
  source: string,
  document: StateDocument,
  note: StateNote,
  input: Partial<StateNoteInput>,
): string {
  const current = document.notes.find((item) => item.id === note.id);
  if (!current) throw new Error("Unknown note.");
  const indent = indentAt(source, current.sourceRange.from);
  const lines = noteLines(document, {
    targetId: input.targetId ?? current.targetId,
    placement: input.placement ?? current.placement,
    text: input.text ?? current.text,
    ...((input.color ?? current.color) ? { color: (input.color ?? current.color)! } : {}),
  });
  const eol = eolOf(source);
  const text = lines.map((line, index) => (index === 0 ? line : `${indent}${line}`)).join(eol);
  return text === source.slice(current.sourceRange.from, current.sourceRange.to)
    ? source
    : applyEdits(source, document, [{ ...current.sourceRange, text }]);
}

export function deleteNote(source: string, document: StateDocument, note: StateNote): string {
  const current = document.notes.find((item) => item.id === note.id);
  if (!current) throw new Error("Unknown note.");
  return applyEdits(source, document, [{ ...lineSpan(source, current.sourceRange), text: "" }]);
}

// --- settings -------------------------------------------------------------------------------------------------

export function setStateSettings(source: string, document: StateDocument, input: StateSettingsInput): string {
  const edits: Edit[] = [];
  const added: string[] = [];
  const { settings } = document;
  const remove = (range: TextRange) => edits.push({ ...lineSpan(source, range), text: "" });
  const eol = eolOf(source);

  if (input.direction !== undefined) {
    const text = input.direction === "left-to-right" ? "left to right direction" : "top to bottom direction";
    if (input.direction === null) {
      if (settings.directionRange) remove(settings.directionRange);
    } else if (settings.directionRange) edits.push({ ...settings.directionRange, text });
    else added.push(text);
  }
  if (input.hideEmptyDescription !== undefined) {
    if (!input.hideEmptyDescription) {
      if (settings.hideEmptyDescriptionRange) remove(settings.hideEmptyDescriptionRange);
    } else if (!settings.hideEmptyDescriptionRange) added.push("hide empty description");
  }
  if (input.title !== undefined) {
    const title = input.title?.trim() ?? "";
    const text = !title
      ? ""
      : /[\r\n]/.test(title)
        ? ["title", ...title.split(/\r?\n/), "end title"].join(eol)
        : `title ${title}`;
    if (!title) {
      if (settings.titleRange) remove(settings.titleRange);
    } else if (settings.titleRange) edits.push({ ...settings.titleRange, text });
    else added.push(text);
  }
  if (added.length) {
    const start = /^[ \t]*@startuml\b.*$/im.exec(source);
    const at = start ? lineEnd(source, start.index) : 0;
    const body = added.map((line) => `${line}${eol}`).join("");
    edits.push({
      from: at,
      to: at,
      text: start && at === source.length && !source.endsWith("\n") ? `${eol}${body}` : body,
    });
  }
  return edits.length ? applyEdits(source, document, edits) : source;
}

// --- rename ---------------------------------------------------------------------------------------------------

/** Renames a state everywhere: its declaration name or alias, transition ends, note targets and description lines. */
export function renameState(source: string, document: StateDocument, state: StateNode, newName: string): string {
  const current = requireState(document, state);
  if (current.synthetic) throw new Error("[*] and history pseudo-states can't be renamed.");
  if (newName === current.id) return source;
  assertName(newName);
  if (document.states.some((item) => item.id === newName)) throw new Error(`A state named ${newName} already exists.`);
  if (current.duplicates?.length)
    throw new Error(`${current.name} is declared more than once, so it can't be renamed. Remove the duplicates first.`);
  const edits = collectStateSymbolOccurrences(source, document)
    .filter((item) => item.key === current.id && item.declaration !== "label")
    .map((item) => ({ ...item.range, text: newName }));
  return edits.length ? applyEdits(source, document, edits) : source;
}
