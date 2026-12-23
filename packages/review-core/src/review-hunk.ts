import type { TextRange } from "@plantuml-studio/language-core";
import type { SourceHunk } from "./kind-review";
import type { VersionDiffLine } from "./version-diff";

/**
 * What the Use Case and Activity reviews share: a change that knows which lines it touches, the scan of a source
 * for comments and preprocessor blocks, and the description of one contiguous source change (a hunk of the line
 * diff) from the changes that touch it. Nothing here runs at import time, so review modules stay out of the main
 * chunk.
 */

export type ChangeVerb = "added" | "removed" | "changed" | "renamed" | "moved";

export interface LineChange<Target> {
  verb: ChangeVerb;
  noun: string;
  title: string;
  detail: string;
  /** 0-based lines, in the left and in the right source. */
  leftLines: Set<number>;
  rightLines: Set<number>;
  /** The change sits inside an `!if`, a procedure or a loop. */
  scoped: boolean;
  /** A rename with no stable alias or label behind it (see `pairInPlace`); the group is "probable". */
  probable?: boolean;
  leftTargets: Target[];
  rightTargets: Target[];
}

export interface LineReviewModel<Target> {
  changes: LineChange<Target>[];
  leftRecognized: Set<number>;
  rightRecognized: Set<number>;
  /** Lines inside block comments. */
  leftComments: Set<number>;
  rightComments: Set<number>;
  leftLines: string[];
  rightLines: string[];
  /** How many hunks of a change that spans several have been described so far. */
  parts: Map<LineChange<Target>, number>;
}

export interface HunkDescription<Target> {
  title: string;
  detail: string;
  confidence: "confirmed" | "probable" | "unclassified";
  rename?: true;
  leftTargets: Target[];
  rightTargets: Target[];
}

/** Larger documents get the line review: the matching is quadratic in the worst case. */
export const MAX_ITEMS = 4000;
const MAX_LISTED = 8;
/** More than this share of a source inside `!if` or procedures is left to the line review. */
const MAX_PROTECTED_SHARE = 0.5;
const PROTECTED_OPENERS = ["!if", "!while", "!foreach", "!procedure", "!function", "!unquoted"];

/**
 * The rename policy for a bare name change (docs/semantic-review.md): an item on one side with no match and an item on
 * the other that is the same in every other respect (`samePlace`: kind, parent and whatever else the caller compares),
 * with the same number of matched items before it, is the same item renamed in place. Both sides must be the only
 * candidate for the other. The caller reports it as a "probable" rename, since no alias or label confirms it.
 */
export function pairInPlace<T extends { id: string }>(
  leftAll: readonly T[],
  rightAll: readonly T[],
  isMatchedLeft: (id: string) => boolean,
  isMatchedRight: (id: string) => boolean,
  samePlace: (before: T, after: T) => boolean,
): Array<[T, T]> {
  const freeLeft = leftAll.filter((item) => !isMatchedLeft(item.id));
  const freeRight = rightAll.filter((item) => !isMatchedRight(item.id));
  const matchedBefore = (all: readonly T[], item: T, isMatched: (id: string) => boolean) => {
    let count = 0;
    for (const other of all) {
      if (other === item) break;
      if (isMatched(other.id)) count += 1;
    }
    return count;
  };
  const fits = (before: T, after: T) =>
    samePlace(before, after) &&
    matchedBefore(leftAll, before, isMatchedLeft) === matchedBefore(rightAll, after, isMatchedRight);
  const pairs: Array<[T, T]> = [];
  for (const before of freeLeft) {
    const candidates = freeRight.filter((after) => fits(before, after));
    if (candidates.length !== 1) continue;
    const after = candidates[0]!;
    if (freeLeft.filter((other) => fits(other, after)).length !== 1) continue;
    pairs.push([before, after]);
  }
  return pairs;
}

export const code = (value: string) => `\`${value}\``;
export const quote = (value: string) => `"${value}"`;
export const plural = (count: number, noun: string) =>
  `${count} ${noun}${count === 1 ? "" : noun.endsWith("s") ? "" : "s"}`;
export const capital = (text: string) => `${text[0]!.toUpperCase()}${text.slice(1)}`;
export const collapse = (text: string) => text.split(/\s+/).filter(Boolean).join(" ");

export function describeValue(name: string, before: string | undefined, after: string | undefined): string | undefined {
  if (before === after) return undefined;
  if (before === undefined) return `${name} set to ${quote(after!)}`;
  if (after === undefined) return `${name} removed (was ${quote(before)})`;
  return `${name} ${quote(before)} → ${quote(after)}`;
}

function lineStarts(source: string): number[] {
  const starts = [0];
  for (let index = 0; index < source.length; index += 1) if (source[index] === "\n") starts.push(index + 1);
  return starts;
}

/** The 0-based line that holds an offset. */
function lineAt(starts: readonly number[], offset: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (starts[middle]! <= offset) low = middle;
    else high = middle - 1;
  }
  return low;
}

export interface ScannedSource {
  lines: string[];
  starts: number[];
  comments: Set<number>;
  /** Lines inside `!if`, `!while`, procedures and functions. */
  scoped: Set<number>;
  recognized: Set<number>;
}

/** Undefined when the source includes other files or is mostly preprocessor code. */
export function scanSource(source: string): ScannedSource | undefined {
  const lines = source.split("\n");
  const comments = new Set<number>();
  const scoped = new Set<number>();
  let inComment = false;
  let depth = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const text = lines[index]!.trim();
    const lower = text.toLowerCase();
    if (lower.startsWith("!include") || lower.startsWith("!import")) return undefined;
    if (inComment) {
      comments.add(index);
      if (text.includes("'/")) inComment = false;
      continue;
    }
    if (text.startsWith("/'")) {
      comments.add(index);
      if (!text.slice(2).includes("'/")) inComment = true;
      continue;
    }
    if (lower.startsWith("!end")) {
      scoped.add(index);
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (PROTECTED_OPENERS.some((opener) => lower.startsWith(opener))) {
      scoped.add(index);
      depth += 1;
      continue;
    }
    if (depth > 0) scoped.add(index);
  }
  if (scoped.size > lines.length * MAX_PROTECTED_SHARE) return undefined;
  const recognized = new Set<number>();
  lines.forEach((text, index) => {
    const lower = text.trim().toLowerCase();
    if (lower.startsWith("@startuml") || lower.startsWith("@enduml")) recognized.add(index);
  });
  return { lines, starts: lineStarts(source), comments, scoped, recognized };
}

/** The 0-based lines a source range covers. */
export function rangeLineSet(side: Pick<ScannedSource, "starts">, range: TextRange): Set<number> {
  const lines = new Set<number>();
  const last = lineAt(side.starts, Math.max(range.from, range.to - 1));
  for (let line = lineAt(side.starts, range.from); line <= last; line += 1) lines.add(line);
  return lines;
}

export const lineOf = (side: Pick<ScannedSource, "starts">, offset: number) => lineAt(side.starts, offset);

export const isScoped = (side: Pick<ScannedSource, "scoped">, lines: Iterable<number>) =>
  [...lines].some((line) => side.scoped.has(line));

/**
 * A change owns only the lines that differ between the sources: its other lines (an unchanged body, say) never
 * decide whether a hunk holds the whole change.
 */
export function finishModel<Target>(
  changes: readonly LineChange<Target>[],
  left: ScannedSource,
  right: ScannedSource,
  diff: readonly VersionDiffLine[],
): LineReviewModel<Target> {
  const changedLeft = new Set<number>();
  const changedRight = new Set<number>();
  for (const line of diff) {
    if (line.kind === "removed" && line.leftNumber) changedLeft.add(line.leftNumber - 1);
    if (line.kind === "added" && line.rightNumber) changedRight.add(line.rightNumber - 1);
  }
  const owned = changes
    .map((change) => ({
      ...change,
      leftLines: new Set([...change.leftLines].filter((line) => changedLeft.has(line))),
      rightLines: new Set([...change.rightLines].filter((line) => changedRight.has(line))),
    }))
    .filter((change) => change.leftLines.size + change.rightLines.size > 0);
  return {
    changes: owned,
    leftRecognized: left.recognized,
    rightRecognized: right.recognized,
    leftComments: left.comments,
    rightComments: right.comments,
    leftLines: left.lines,
    rightLines: right.lines,
    parts: new Map(),
  };
}

export function summarize(changes: readonly LineChange<unknown>[], itemNoun: string): string {
  const verbWord: Record<ChangeVerb, string> = {
    added: "add",
    removed: "remove",
    changed: "change",
    renamed: "rename",
    moved: "move",
  };
  const byVerb = new Map<ChangeVerb, Map<string, number>>();
  for (const item of changes) {
    const nouns = byVerb.get(item.verb) ?? new Map<string, number>();
    nouns.set(item.noun, (nouns.get(item.noun) ?? 0) + 1);
    byVerb.set(item.verb, nouns);
  }
  if (byVerb.size > 2) return `Change ${plural(changes.length, itemNoun)}`;
  const sentence = [...byVerb].map(
    ([verb, nouns]) =>
      `${verbWord[verb]} ${
        nouns.size > 2
          ? plural(
              [...nouns.values()].reduce((sum, count) => sum + count, 0),
              itemNoun,
            )
          : [...nouns].map(([noun, count]) => plural(count, noun)).join(" and ")
      }`,
  );
  return capital(sentence.join(", "));
}

export interface HunkWording {
  /** "use case item": what a mixed summary counts. */
  itemNoun: string;
  /** "actors, use cases, relationships, packages or notes": what the review understands. */
  understood: string;
  /** "use case": the meaning-free edit descriptions. */
  diagram: string;
  /** "Reorder or reformat use case declarations". */
  reorder: string;
}

/** The title, detail, confidence and targets for one contiguous source change. */
export function describeLineHunk<Target>(
  model: LineReviewModel<Target>,
  wording: HunkWording,
  startLeft: number,
  deleteCount: number,
  startRight: number,
  addCount: number,
  more: readonly SourceHunk[] = [],
): HunkDescription<Target> {
  const range = (start: number, count: number) => Array.from({ length: count }, (_, offset) => start + offset);
  const removed = [
    ...range(startLeft, deleteCount),
    ...more.flatMap((hunk) => range(hunk.startLeft, hunk.deleteCount)),
  ];
  const added = [
    ...range(startRight, addCount),
    ...more.flatMap((hunk) => range(hunk.startRight, hunk.replacement.length)),
  ];
  const changedLeft = new Set(removed);
  const changedRight = new Set(added);
  const inLeft = (line: number) => changedLeft.has(line);
  const inRight = (line: number) => changedRight.has(line);
  const touching = model.changes.filter(
    (change) => [...change.leftLines].some(inLeft) || [...change.rightLines].some(inRight),
  );
  const quiet = (lines: string[], comments: Set<number>) => (line: number) => {
    const text = (lines[line] ?? "").trim();
    return !text || text.startsWith("'") || comments.has(line);
  };
  const leftQuiet = quiet(model.leftLines, model.leftComments);
  const rightQuiet = quiet(model.rightLines, model.rightComments);
  const unrecognized = [
    ...removed.filter((line) => !model.leftRecognized.has(line) && !leftQuiet(line)),
    ...added.filter((line) => !model.rightRecognized.has(line) && !rightQuiet(line)),
  ];
  if (unrecognized.length)
    return {
      title: "Unclassified source change",
      detail: `This change includes lines that are not ${wording.understood} the review understands. Review every changed line in Source.`,
      confidence: "unclassified",
      leftTargets: [],
      rightTargets: [],
    };
  if (!touching.length) {
    const onlyBlankOrComment = removed.every(leftQuiet) && added.every(rightQuiet);
    if (onlyBlankOrComment)
      return {
        title: "Edit comments or blank lines",
        detail: `No ${wording.diagram} element changes meaning.`,
        confidence: "confirmed",
        leftTargets: [],
        rightTargets: [],
      };
    return {
      title: wording.reorder,
      detail:
        "The declarations keep their meaning; they are moved or rewritten. Where the other side of a move is in another change, apply them together.",
      confidence: removed.length && added.length ? "confirmed" : "probable",
      leftTargets: [],
      rightTargets: [],
    };
  }
  const whole = (change: LineChange<Target>) =>
    [...change.leftLines].every(inLeft) && [...change.rightLines].every(inRight);
  const split = touching.some((change) => !whole(change));
  const scoped = touching.some((change) => change.scoped);
  const listed = touching.slice(0, MAX_LISTED).map((change) => change.title);
  const extra = touching.length > MAX_LISTED ? `; and ${touching.length - MAX_LISTED} more` : "";
  const notes = [
    ...(split
      ? ["This change also touches other source regions, so partial acceptance is disabled; apply them together."]
      : []),
    ...(scoped
      ? ["Part of it sits inside an !if, a procedure or a loop, so whether it is drawn depends on the preprocessor."]
      : []),
  ];
  const part = touching.length === 1 && split ? (model.parts.get(touching[0]!) ?? 0) + 1 : 0;
  if (part) model.parts.set(touching[0]!, part);
  return {
    title:
      touching.length === 1
        ? `${touching[0]!.title}${part ? ` (part ${part})` : ""}`
        : summarize(touching, wording.itemNoun),
    detail: [touching.length === 1 ? touching[0]!.detail : `${listed.join("; ")}${extra}.`, ...notes].join(" "),
    confidence: split || scoped || touching.some((change) => change.probable) ? "probable" : "confirmed",
    ...(touching.length === 1 && !split && !scoped && touching[0]!.probable ? { rename: true as const } : {}),
    leftTargets: touching.flatMap((change) => change.leftTargets),
    rightTargets: touching.flatMap((change) => change.rightTargets),
  };
}
