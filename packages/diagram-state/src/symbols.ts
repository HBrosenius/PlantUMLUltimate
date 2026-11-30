import type { TextRange } from "@plantuml-studio/language-core";
import type { StateDocument } from "./model";

export interface StateSymbolOccurrence {
  kind: "state";
  /** The state id (its name or alias). */
  key: string;
  value: string;
  range: TextRange;
  role: "declaration" | "reference";
  /** `name`: the identity token of a declaration, `alias`: the token after `as`, `label`: the quoted display text. */
  declaration?: "name" | "alias" | "label";
  site: "declaration" | "transition" | "note" | "description";
}

/** The ranges of the dotted segments of a token (`A.X` gives `A` and `X`), without a `[H]` suffix. */
function segmentRanges(source: string, range: TextRange): TextRange[] {
  let text = source.slice(range.from, range.to);
  const bracket = text.indexOf("[");
  if (bracket === 0) return [];
  if (bracket > 0) text = text.slice(0, bracket);
  const result: TextRange[] = [];
  let from = 0;
  for (const part of text.split(".")) {
    if (part) result.push({ from: range.from + from, to: range.from + from + part.length });
    from += part.length + 1;
  }
  return result;
}

export function collectStateSymbolOccurrences(source: string, document: StateDocument): StateSymbolOccurrence[] {
  const occurrences: StateSymbolOccurrence[] = [];
  const known = new Set(document.states.map((item) => item.id));
  const add = (
    range: TextRange | undefined,
    role: StateSymbolOccurrence["role"],
    site: StateSymbolOccurrence["site"],
    declaration?: StateSymbolOccurrence["declaration"],
    key?: string,
  ) => {
    if (!range) return;
    const value = source.slice(range.from, range.to);
    const id = key ?? value;
    if (!known.has(id)) return;
    occurrences.push({
      kind: "state",
      key: id,
      value,
      range,
      role,
      site,
      ...(declaration ? { declaration } : {}),
    });
  };

  const addAll = (ranges: TextRange[], role: StateSymbolOccurrence["role"], site: StateSymbolOccurrence["site"]) => {
    for (const range of ranges) add(range, role, site);
  };

  for (const state of document.states) {
    if (state.implicit || state.synthetic || !state.nameRange) continue;
    if (state.qualifier)
      addAll(
        segmentRanges(source, {
          from: state.nameRange.from - state.qualifier.length - 1,
          to: state.nameRange.from - 1,
        }),
        "reference",
        "declaration",
      );
    add(state.nameRange, "declaration", "declaration", state.alias ? "alias" : "name", state.id);
    if (state.labelRange)
      add(
        { from: state.labelRange.from + 1, to: state.labelRange.to - 1 },
        "declaration",
        "declaration",
        "label",
        state.id,
      );
  }
  // The state name that starts a standalone `X : text` line.
  for (const state of document.states) {
    for (const description of state.descriptions) {
      if (description.inline) continue;
      const lineText = source.slice(description.removeRange.from, description.removeRange.to);
      let end = 0;
      while (end < lineText.length && /^[\p{L}\p{N}_.]$/u.test(lineText[end]!)) end += 1;
      addAll(
        segmentRanges(source, { from: description.removeRange.from, to: description.removeRange.from + end }),
        "reference",
        "description",
      );
    }
  }
  for (const transition of document.transitions) {
    addAll(segmentRanges(source, transition.fromRange), "reference", "transition");
    addAll(segmentRanges(source, transition.toRange), "reference", "transition");
  }
  for (const note of document.notes) {
    const headerEnd = source.indexOf("\n", note.sourceRange.from);
    const to = headerEnd < 0 || headerEnd > note.sourceRange.to ? note.sourceRange.to : headerEnd;
    const header = source.slice(note.sourceRange.from, to);
    const match = /^note\s+(?:left|right|top|bottom)\s+of\s+([^\s#:]+)/i.exec(header);
    if (!match?.[1]) continue;
    const from = note.sourceRange.from + match[0].length - match[1].length;
    addAll(segmentRanges(source, { from, to: from + match[1].length }), "reference", "note");
  }
  return occurrences.sort((left, right) => left.range.from - right.range.from);
}
