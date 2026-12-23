import { parseGantt } from "@plantuml-studio/diagram-gantt";
import { parseSequence } from "@plantuml-studio/diagram-sequence";
import { parseC4 } from "@plantuml-studio/diagram-c4";
import { parseState } from "@plantuml-studio/diagram-state";
import { parseClassDiagram } from "@plantuml-studio/diagram-class";
import { parseUseCase } from "@plantuml-studio/diagram-usecase";
import { parseActivity } from "@plantuml-studio/diagram-activity";
import { parseMindmap } from "@plantuml-studio/diagram-mindmap";
import { parseWbs } from "@plantuml-studio/diagram-wbs";
import { parseKanban } from "@plantuml-studio/diagram-kanban";
import { analyzeDiagram } from "../../diagram-diagnostics";
import { resolveThreeWayMerge, threeWayMerge } from "../../external-file-merge";
import type { DiagramKind } from "../../model";
import {
  applyReviewGroups,
  breakdownStartKind,
  buildReviewGroups,
  hunksOf,
  type ReviewGroup,
} from "@plantuml-studio/review-core";
import { boardNotices, boardProblem, onlySelectedChanged, startProblem } from "./kanban-checks";
import {
  SELECTION_END_MARKER,
  SELECTION_START_MARKER,
  utf8Length,
  MAX_AI_SOURCE_BYTES,
  type AiSelection,
} from "./prompt";
import { measureScope } from "./selection-scope";

/** More than this share of the lines outside the selection changing needs the user's confirmation. */
export const REWRITE_SHARE_LIMIT = 0.3;

export interface ProposalCheckInput {
  kind: DiagramKind;
  /** The document as it was when the request was sent. */
  original: string;
  /** The document now. Differs from `original` when the user edited while the request ran. */
  current: string;
  /** The model's revised document, made from `original`. */
  proposal: string;
  selection?: AiSelection | undefined;
}

export type ProposalFailure = "empty" | "unchanged" | "invalid" | "errors" | "stale";

export type ProposalCheckResult =
  | {
      ok: true;
      /** The proposal to review against `current`: rebased onto the user's newer edits when needed. */
      source: string;
      rebased: boolean;
      /** Warnings that the proposal adds (shown, not blocking). */
      warnings: string[];
      /** Other things to look at before applying, such as cards the proposal takes off a board. */
      notices?: string[] | undefined;
      /** Set when the proposal rewrites much more than the selection; the user must confirm first. */
      rewrite?: { share: number; changedLines: number };
    }
  | {
      ok: false;
      reason: ProposalFailure;
      message: string;
      /** Plain diagnostics, fed back to the model on the one automatic retry. */
      problems: string[];
    };

const fail = (reason: ProposalFailure, message: string, problems: string[] = [message]): ProposalCheckResult => ({
  ok: false,
  reason,
  message,
  problems,
});

function diagnosticsOf(kind: DiagramKind, source: string, severity: "error" | "warning"): string[] {
  return analyzeDiagram(kind, source)
    .diagnostics.filter((diagnostic) => diagnostic.severity === severity)
    .map((diagnostic) => diagnostic.message);
}

/** Messages in `after` that `before` did not already have, counting duplicates. */
function newMessages(before: readonly string[], after: readonly string[]): string[] {
  const remaining = [...before];
  return after.filter((message) => {
    const index = remaining.indexOf(message);
    if (index === -1) return true;
    remaining.splice(index, 1);
    return false;
  });
}

/** A state or alias name the State editor accepts: letters, digits and underscores, not starting with a digit. */
const STATE_NAME = /^[\p{L}_][\p{L}\p{N}_]*$/u;

const sourceTexts = (source: string, ranges: readonly { from: number; to: number }[]) =>
  ranges.map((range) => source.slice(range.from, range.to));

const includeLines = (source: string) =>
  source.split(/\r?\n/).filter((line) => line.trimStart().toLowerCase().startsWith("!include"));

/**
 * What a State proposal must keep beyond parsing: braces closed, new states named the way the editor can write
 * them, and the preprocessor-controlled regions (`!if`, procedures, loops) and `!include` lines untouched.
 * `before` is the document the proposal was made from.
 */
function stateProblem(before: string, after: string): string | undefined {
  const next = parseState(after);
  const previous = parseState(before);
  if (
    next.states.length + next.transitions.length === 0 &&
    previous.states.length + previous.transitions.length > 0 &&
    !next.hasInclude
  )
    return "The proposal has no states or transitions left.";
  const isUnclosed = (state: { composite: boolean; openRange?: unknown; closeRange?: unknown }) =>
    state.composite && Boolean(state.openRange) && !state.closeRange;
  const unclosed = next.states.find(isUnclosed);
  if (unclosed && next.states.filter(isUnclosed).length > previous.states.filter(isUnclosed).length)
    return `The composite state ${unclosed.name} is never closed with a } line.`;
  const known = new Set(previous.states.map((state) => state.id));
  const badName = next.states.find(
    (state) => !state.synthetic && !known.has(state.id) && !STATE_NAME.test(state.alias ?? state.id),
  );
  if (badName)
    return `The state name "${badName.alias ?? badName.id}" is not allowed: use letters, digits and underscores, and do not start with a digit.`;
  // A line with an arrow that the parser cannot read as a transition (a bad name, a broken arrow) would be
  // silently ignored by PlantUML or drawn differently than intended.
  const knownLines = new Set(previous.unknown.map((item) => item.text.trim()));
  const lost = next.unknown.find(
    (item) => (item.text.includes("->") || item.text.includes("<-")) && !knownLines.has(item.text.trim()),
  );
  if (lost)
    return `The line "${lost.text.trim()}" is not a transition the editor can read: check the state names and the arrow.`;
  const protectedBefore = sourceTexts(before, previous.protectedRanges);
  const protectedAfter = sourceTexts(after, next.protectedRanges);
  if (protectedBefore.length !== protectedAfter.length || protectedBefore.some((t, i) => t !== protectedAfter[i]))
    return "The proposal changed an !if, !procedure or loop block, which must stay as written.";
  const includesBefore = includeLines(before);
  const includesAfter = includeLines(after);
  if (includesBefore.length !== includesAfter.length || includesBefore.some((t, i) => t !== includesAfter[i]))
    return "The proposal changed an !include line, which must stay as written.";
  return undefined;
}

const PREPROCESSOR_OPEN = new Set([
  "!if",
  "!ifdef",
  "!ifndef",
  "!procedure",
  "!function",
  "!while",
  "!foreach",
  "!definelong",
]);
const PREPROCESSOR_CLOSE = new Set([
  "!endif",
  "!endprocedure",
  "!endfunction",
  "!endwhile",
  "!endfor",
  "!endforeach",
  "!enddefinelong",
]);

/** The word that starts a preprocessor line (`!if` in `!if %true()`), lower-cased, or undefined. */
function directiveOf(line: string): string | undefined {
  const trimmed = line.trim();
  if (!trimmed.startsWith("!")) return undefined;
  const word = trimmed.split(/[\s(]/, 1)[0]!.toLowerCase();
  if (word !== "!unquoted") return word;
  // `!unquoted procedure` and `!unquoted function` open a block like their plain forms.
  const next = trimmed.split(/\s+/, 2)[1]?.split("(", 1)[0]?.toLowerCase();
  return next ? `!${next}` : word;
}

/** The text of every outermost `!if`, procedure, function or loop block, from its opening line to its closing one. */
function preprocessorBlocks(source: string): string[] {
  const blocks: string[] = [];
  let depth = 0;
  let current: string[] = [];
  for (const line of source.split("\n")) {
    const directive = directiveOf(line);
    if (directive && PREPROCESSOR_OPEN.has(directive)) depth += 1;
    if (depth > 0) current.push(line.trimEnd());
    if (directive && PREPROCESSOR_CLOSE.has(directive) && depth > 0) {
      depth -= 1;
      if (depth === 0) {
        blocks.push(current.join("\n"));
        current = [];
      }
    }
  }
  if (depth > 0) blocks.push(current.join("\n"));
  return blocks;
}

/** Parser errors that mean the proposal broke the tree: a depth jump, a missing label, mixed or unclosed forms. */
const MINDMAP_STRUCTURE_CODES: ReadonlySet<string> = new Set([
  "missing-parent",
  "empty-node",
  "mixed-marker",
  "markdown-mixed",
  "markdown-list-nesting",
  "bad-indentation",
  "unclosed-block",
  "side-mismatch",
  "multiline-marker",
  "style-star-rule",
]);

/** The WBS parser shares the tree engine but has no Markdown form, side keyword or list forms. */
const WBS_STRUCTURE_CODES: ReadonlySet<string> = new Set([
  "missing-parent",
  "empty-node",
  "mixed-marker",
  "unclosed-block",
]);

/** The part of a Mindmap or WBS document the shared tree check reads. */
interface TreeCheckDocument {
  nodes: Array<{ sourceRange: { from: number; to: number }; alias?: string }>;
  roots: unknown[];
  /** Absent for kinds without arrows (Mindmap). */
  relationships?: Array<{ from: string; to: string }>;
  diagnostics: Array<{ code?: string; message: string }>;
}

interface TreeCheckKind {
  /** Lower-case name used in messages: "mindmap" or "WBS". */
  name: string;
  parse: (source: string) => TreeCheckDocument;
  structureCodes: ReadonlySet<string>;
}

const countStructureCodes = (document: TreeCheckDocument, codes: ReadonlySet<string>) => {
  const counts = new Map<string, number>();
  for (const item of document.diagnostics)
    if (item.code && codes.has(item.code)) counts.set(item.code, (counts.get(item.code) ?? 0) + 1);
  return counts;
};

const OPENS_MULTILINE = /^\s*[*+-]+_?\s*(?:\([^)\n]*\)\s*)?(?:\[#[\w-]+\]\s*)?_?\s*:/;
const CLOSES_MULTILINE = /;\s*(?:<<[^<>]*>>\s*)?(?:#[\w-]+\s*)?$/;

/**
 * Multi-line `:...;` nodes whose closing `;` is missing swallow every line up to the end of the diagram: the
 * `@end...` line included, except on a board, where the parser stops before it.
 */
const unclosedMultilineNodes = (document: TreeCheckDocument, source: string) =>
  document.nodes.filter((node) => {
    const text = source.slice(node.sourceRange.from, node.sourceRange.to);
    return OPENS_MULTILINE.test(text) && !CLOSES_MULTILINE.test(text.split("\n").at(-1)!.trim());
  });

/** Arrow relationships (`a -> b`) that name an alias no node declares, as `from -> to` keys. */
const danglingRelationships = (document: TreeCheckDocument) => {
  const aliases = new Set(document.nodes.flatMap((node) => (node.alias ? [node.alias] : [])));
  return (document.relationships ?? [])
    .filter((item) => !aliases.has(item.from) || !aliases.has(item.to))
    .map((item) => `${item.from} -> ${item.to}`);
};

/**
 * What a Mindmap or WBS proposal must keep beyond parsing: a single root, no skipped levels, multi-line nodes
 * closed, arrows pointing at aliases that exist, and the preprocessor-controlled regions (`!if`, procedures, loops)
 * and `!include` lines untouched. `before` is the document the proposal was made from. Both kinds are reviewed
 * per node by the tree review in review-core.
 */
function treeProblem(kind: TreeCheckKind, before: string, after: string): string | undefined {
  const next = kind.parse(after);
  const previous = kind.parse(before);
  if (next.nodes.length === 0 && previous.nodes.length > 0 && includeLines(after).length === 0)
    return `The proposal has no ${kind.name} nodes left.`;
  if (next.roots.length > Math.max(1, previous.roots.length))
    return `The proposal has more than one root node: a ${kind.name} has exactly one root, and every other node belongs under it.`;
  const previousCounts = countStructureCodes(previous, kind.structureCodes);
  for (const [code, count] of countStructureCodes(next, kind.structureCodes)) {
    if (count <= (previousCounts.get(code) ?? 0)) continue;
    const message = next.diagnostics.find((item) => item.code === code)!.message;
    return code === "missing-parent"
      ? `${message}: a node is at most one level deeper than the node before it.`
      : `${message}.`;
  }
  if (unclosedMultilineNodes(next, after).length > unclosedMultilineNodes(previous, before).length)
    return "A multi-line node is never closed with a ; at the end of its last line.";
  const knownDangling = new Set(danglingRelationships(previous));
  const dangling = danglingRelationships(next).find((key) => !knownDangling.has(key));
  if (dangling)
    return `The arrow ${dangling} points at an alias that no node declares: keep the alias on its node, or remove the arrow.`;
  const blocksBefore = preprocessorBlocks(before);
  const blocksAfter = preprocessorBlocks(after);
  if (blocksBefore.length !== blocksAfter.length || blocksBefore.some((text, index) => text !== blocksAfter[index]))
    return "The proposal changed an !if, !procedure or loop block, which must stay as written.";
  const includesBefore = includeLines(before);
  const includesAfter = includeLines(after);
  if (includesBefore.length !== includesAfter.length || includesBefore.some((t, i) => t !== includesAfter[i]))
    return "The proposal changed an !include line, which must stay as written.";
  return undefined;
}

/** Parser errors that mean a Class proposal broke the structure: an unclosed body, package or note, or a clash. */
const CLASS_STRUCTURE_CODES: readonly string[] = [
  "unterminated-class",
  "unterminated-package",
  "unterminated-note",
  "unterminated-group",
  "unexpected-package-end",
  "duplicate-alias",
];

const classErrorCounts = (document: ReturnType<typeof parseClassDiagram>) => {
  const counts = new Map<string, number>();
  for (const item of document.diagnostics)
    if (item.severity === "error" && item.code && CLASS_STRUCTURE_CODES.includes(item.code))
      counts.set(item.code, (counts.get(item.code) ?? 0) + 1);
  return counts;
};

/** What a Class and a Component proposal call their objects and the lines between them. */
const CLASS_WORDS = { entity: "class", entities: "classes", relation: "relationship" };
const COMPONENT_WORDS = { entity: "component", entities: "components", relation: "connection" };

/**
 * What a Class or Component proposal must keep beyond parsing (the class parser reads both): bodies, packages,
 * containers and notes closed, no new alias clash, no class or component dropped while a relationship, connection
 * or note still points at it (PlantUML would draw an empty one there), and the preprocessor-controlled regions and
 * `!include` lines untouched. `before` is the document the proposal was made from.
 */
function classProblem(before: string, after: string, words = CLASS_WORDS): string | undefined {
  const next = parseClassDiagram(after);
  const previous = parseClassDiagram(before);
  const size = (document: typeof next) => document.entities.length + document.relationships.length;
  if (size(next) === 0 && size(previous) > 0 && includeLines(after).length === 0)
    return `The proposal has no ${words.entities} or ${words.relation}s left.`;
  const previousCounts = classErrorCounts(previous);
  for (const [code, count] of classErrorCounts(next)) {
    if (count <= (previousCounts.get(code) ?? 0)) continue;
    const message = next.diagnostics.find((item) => item.severity === "error" && item.code === code)!.message;
    return `${message}.`;
  }
  const declared = new Set(next.entities.map((entity) => entity.id));
  const dropped = previous.entities.filter((entity) => !declared.has(entity.id));
  for (const entity of dropped) {
    const relation = next.relationships.find((item) => item.from === entity.id || item.to === entity.id);
    if (relation)
      return `The ${words.entity} ${entity.label} was removed but a ${words.relation} still uses it: remove the ${words.relation} too, or keep the ${words.entity}.`;
    if (next.notes.some((note) => note.targetId === entity.id))
      return `The ${words.entity} ${entity.label} was removed but a note still points at it: remove the note too, or keep the ${words.entity}.`;
  }
  const blocksBefore = preprocessorBlocks(before);
  const blocksAfter = preprocessorBlocks(after);
  if (blocksBefore.length !== blocksAfter.length || blocksBefore.some((text, index) => text !== blocksAfter[index]))
    return "The proposal changed an !if, !procedure or loop block, which must stay as written.";
  const includesBefore = includeLines(before);
  const includesAfter = includeLines(after);
  if (includesBefore.length !== includesAfter.length || includesBefore.some((t, i) => t !== includesAfter[i]))
    return "The proposal changed an !include line, which must stay as written.";
  return undefined;
}

/** Error counts by code for the structural codes of a parser's diagnostics. */
function structureErrorCounts(
  diagnostics: readonly { severity: string; code?: string | undefined }[],
  codes: readonly string[],
) {
  const counts = new Map<string, number>();
  for (const item of diagnostics)
    if (item.severity === "error" && item.code && codes.includes(item.code))
      counts.set(item.code, (counts.get(item.code) ?? 0) + 1);
  return counts;
}

/** The first structural error code that occurs more often after the change than before, as its parser message. */
function newStructureError(
  before: readonly { severity: string; code?: string | undefined; message: string }[],
  after: readonly { severity: string; code?: string | undefined; message: string }[],
  codes: readonly string[],
): string | undefined {
  const previousCounts = structureErrorCounts(before, codes);
  for (const [code, count] of structureErrorCounts(after, codes)) {
    if (count <= (previousCounts.get(code) ?? 0)) continue;
    return `${after.find((item) => item.severity === "error" && item.code === code)!.message}.`;
  }
  return undefined;
}

/** A changed `!if`, procedure or loop block, or a changed `!include` line. */
function preprocessorProblem(before: string, after: string): string | undefined {
  const blocksBefore = preprocessorBlocks(before);
  const blocksAfter = preprocessorBlocks(after);
  if (blocksBefore.length !== blocksAfter.length || blocksBefore.some((text, index) => text !== blocksAfter[index]))
    return "The proposal changed an !if, !procedure or loop block, which must stay as written.";
  const includesBefore = includeLines(before);
  const includesAfter = includeLines(after);
  if (includesBefore.length !== includesAfter.length || includesBefore.some((t, i) => t !== includesAfter[i]))
    return "The proposal changed an !include line, which must stay as written.";
  return undefined;
}

/** Parser errors that mean a Use Case proposal broke the structure: an unclosed package, rectangle or note, or a clash. */
const USECASE_STRUCTURE_CODES: readonly string[] = [
  "unterminated-package",
  "unterminated-note",
  "unexpected-package-end",
  "duplicate-alias",
];

/**
 * What a Use Case proposal must keep beyond parsing: packages, rectangles and notes closed, no new alias clash,
 * no actor or use case dropped while a relationship or note still uses it, and the preprocessor-controlled
 * regions and `!include` lines untouched. `before` is the document the proposal was made from.
 */
function usecaseProblem(before: string, after: string): string | undefined {
  const next = parseUseCase(after);
  const previous = parseUseCase(before);
  const size = (document: typeof next) => document.elements.length + document.relationships.length;
  if (size(next) === 0 && size(previous) > 0 && includeLines(after).length === 0)
    return "The proposal has no actors, use cases or relationships left.";
  const structure = newStructureError(previous.diagnostics, next.diagnostics, USECASE_STRUCTURE_CODES);
  if (structure) return structure;
  const declared = new Set(next.elements.map((element) => element.id));
  for (const element of previous.elements) {
    if (declared.has(element.id)) continue;
    if (next.relationships.some((item) => item.from === element.id || item.to === element.id))
      return `The element ${element.label} was removed but a relationship still uses it: remove the relationship too, or keep the element.`;
    if (next.notes.some((note) => note.targetIds.includes(element.id)))
      return `The element ${element.label} was removed but a note still points at it: remove the note too, or keep the element.`;
  }
  return preprocessorProblem(before, after);
}

/** Parser errors that mean an Activity proposal broke the structure: an unclosed partition, note or flow block. */
const ACTIVITY_STRUCTURE_CODES: readonly string[] = [
  "unterminated-partition",
  "unterminated-control",
  "unterminated-note",
  "unexpected-partition-end",
  "mismatched-control",
];

/**
 * What an Activity proposal must keep beyond parsing: partitions, notes and flow blocks (if, switch, while,
 * repeat, fork, split) closed and matched, and the preprocessor-controlled regions and `!include` lines untouched.
 * `before` is the document the proposal was made from.
 */
function activityProblem(before: string, after: string): string | undefined {
  const next = parseActivity(after);
  const previous = parseActivity(before);
  const size = (document: typeof next) => document.nodes.length + document.controls.length + document.partitions.length;
  if (size(next) === 0 && size(previous) > 0 && includeLines(after).length === 0)
    return "The proposal has no activities left.";
  return (
    newStructureError(previous.diagnostics, next.diagnostics, ACTIVITY_STRUCTURE_CODES) ??
    preprocessorProblem(before, after)
  );
}

const MINDMAP_CHECK: TreeCheckKind = { name: "mindmap", parse: parseMindmap, structureCodes: MINDMAP_STRUCTURE_CODES };
const WBS_CHECK: TreeCheckKind = { name: "WBS", parse: parseWbs, structureCodes: WBS_STRUCTURE_CODES };
/** A board is a WBS, checked as one and then as a board. */
const BOARD_CHECK: TreeCheckKind = {
  name: "board",
  parse: (source) => parseKanban(source).tree,
  structureCodes: WBS_STRUCTURE_CODES,
};

/** Checks of a kind that compare content, beside the line-based ones every kind gets. */
interface ContentCheck {
  problem(before: string, after: string): string | undefined;
  notices(before: string, after: string): string[];
  /** True when nothing but the selected items differs, also if their lines moved. */
  onlySelected(before: string, after: string, selection: AiSelection): boolean;
}

const CONTENT_CHECKS: Partial<Record<DiagramKind, ContentCheck>> = {
  kanban: {
    problem: (before, after) =>
      startProblem(after) ?? treeProblem(BOARD_CHECK, before, after) ?? boardProblem(before, after),
    notices: boardNotices,
    onlySelected: onlySelectedChanged,
  },
};

/**
 * Parses with the kind's parser. Returns a plain problem, or undefined when the source parses. `against` is the
 * document the source was made from, for the checks that compare with it.
 */
export function parseProblem(kind: DiagramKind, source: string, against?: string): string | undefined {
  if (source.includes(SELECTION_START_MARKER) || source.includes(SELECTION_END_MARKER))
    return "The proposal still contains selection marker lines.";
  if (!/^\s*@start\w+/i.test(source) || !/@end\w+\s*$/i.test(source))
    return "The proposal is missing its @start... / @end... lines.";
  try {
    const content = CONTENT_CHECKS[kind]?.problem(against ?? source, source);
    if (content) return content;
    if (kind === "sequence") parseSequence(source);
    else if (kind === "gantt") parseGantt(source);
    else if (kind === "c4") {
      const document = parseC4(source);
      if (document.elements.length === 0 && document.relationships.length === 0)
        return "The proposal has no C4 elements or relationships left.";
    } else if (kind === "state") {
      const problem = stateProblem(against ?? source, source);
      if (problem) return problem;
    } else if (kind === "class" || kind === "component") {
      const problem = classProblem(against ?? source, source, kind === "component" ? COMPONENT_WORDS : CLASS_WORDS);
      if (problem) return problem;
    } else if (kind === "usecase") {
      const problem = usecaseProblem(against ?? source, source);
      if (problem) return problem;
    } else if (kind === "activity") {
      const problem = activityProblem(against ?? source, source);
      if (problem) return problem;
    } else if (kind === "mindmap" || kind === "wbs") {
      // A linked WBS keeps its kind whatever its start line says, so only a new `@startkanban` counts.
      if (breakdownStartKind(source) === "kanban" && breakdownStartKind(against ?? source) !== "kanban")
        return "The proposal turned the diagram into a Kanban board: keep the @start... and @end... lines of the document.";
      const problem = treeProblem(kind === "wbs" ? WBS_CHECK : MINDMAP_CHECK, against ?? source, source);
      if (problem) return problem;
    }
  } catch {
    return "The proposal could not be parsed.";
  }
  return undefined;
}

/**
 * Everything a proposal must pass before it reaches review. Pure and synchronous; the render check runs
 * separately because it needs the renderer frame.
 */
export function checkProposal(input: ProposalCheckInput): ProposalCheckResult {
  const { kind, original, current, proposal } = input;
  if (!proposal.trim()) return fail("empty", "The assistant did not return a diagram.");
  if (utf8Length(proposal) > MAX_AI_SOURCE_BYTES * 2)
    return fail("invalid", "The proposal is much larger than the document. It was discarded.");
  const parseIssue = parseProblem(kind, proposal, original);
  if (parseIssue) return fail("invalid", parseIssue);
  if (proposal === original) return fail("unchanged", "The assistant did not change anything.");

  const addedErrors = newMessages(diagnosticsOf(kind, original, "error"), diagnosticsOf(kind, proposal, "error"));
  if (addedErrors.length)
    return fail(
      "errors",
      `The proposal adds ${addedErrors.length} error${addedErrors.length === 1 ? "" : "s"}: ${addedErrors[0]}`,
      addedErrors,
    );

  let source = proposal;
  let rebased = false;
  if (current !== original) {
    const merge = threeWayMerge(original, current, proposal);
    if (merge.conflicts.length)
      return fail(
        "stale",
        "The document changed while the assistant was working and the change overlaps your edits. The proposal was discarded; ask again.",
      );
    source = resolveThreeWayMerge(merge, []);
    rebased = true;
    const mergedParse = parseProblem(kind, source, current);
    if (mergedParse) return fail("invalid", mergedParse);
    const mergedErrors = newMessages(diagnosticsOf(kind, current, "error"), diagnosticsOf(kind, source, "error"));
    if (mergedErrors.length)
      return fail("stale", "The proposal no longer fits your newer edits and was discarded; ask again.", mergedErrors);
    if (source === current) return fail("unchanged", "Your newer edits already contain this change.");
  }

  const warnings = newMessages(diagnosticsOf(kind, original, "warning"), diagnosticsOf(kind, source, "warning"));
  const scope = measureScope(original, proposal, input.selection);
  const content = CONTENT_CHECKS[kind];
  const notices = content?.notices(current, source) ?? [];
  const contained = input.selection && content?.onlySelected(original, proposal, input.selection);
  const touched = scope.removedOutside.length + scope.addedOutside.length;
  return {
    ok: true,
    source,
    rebased,
    warnings,
    ...(notices.length ? { notices } : {}),
    ...(!contained && scope.touchedShare > REWRITE_SHARE_LIMIT
      ? { rewrite: { share: scope.touchedShare, changedLines: touched } }
      : {}),
  };
}

/** Review groups for a checked proposal, with the groups that reach outside the selection. */
export function reviewProposal(
  kind: DiagramKind,
  current: string,
  proposal: string,
  selection: AiSelection | undefined,
): { groups: ReviewGroup[]; outsideGroupIds: Set<string>; initiallySelected: Set<string> } {
  const groups = buildReviewGroups(current, proposal, kind);
  const outsideGroupIds = groupsOutsideSelection(groups, selection);
  const content = CONTENT_CHECKS[kind];
  if (content && selection)
    for (const group of groups) {
      if (
        outsideGroupIds.has(group.id) &&
        content.onlySelected(current, applyReviewGroups(current, [group], new Set([group.id])), selection)
      )
        outsideGroupIds.delete(group.id);
    }
  const initiallySelected = new Set(
    groups
      .filter((group) => group.confidence === "confirmed" && !outsideGroupIds.has(group.id))
      .map((group) => group.id),
  );
  return { groups, outsideGroupIds, initiallySelected };
}

/**
 * Groups whose lines in the reviewed document fall outside the selection. A group that only inserts is inside
 * when the insertion point is within or directly next to the selection. `selection` refers to `current`.
 */
export function groupsOutsideSelection(
  groups: readonly ReviewGroup[],
  selection: AiSelection | undefined,
): Set<string> {
  const outside = new Set<string>();
  if (!selection) return outside;
  const first = selection.startLine - 1;
  const last = selection.endLine - 1;
  for (const group of groups) {
    const inside = hunksOf(group).every(({ startLeft: start, deleteCount }) =>
      deleteCount === 0 ? start >= first && start <= last + 1 : start >= first && start + deleteCount - 1 <= last,
    );
    if (!inside) outside.add(group.id);
  }
  return outside;
}
