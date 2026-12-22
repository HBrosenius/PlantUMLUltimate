import { parseActivity, type ActivityDocument } from "@plantuml-studio/diagram-activity";
import type { TextRange } from "@plantuml-studio/language-core";
import {
  MAX_ITEMS,
  capital,
  code,
  collapse,
  describeLineHunk,
  describeValue,
  finishModel,
  isScoped,
  plural,
  rangeLineSet,
  scanSource,
  type HunkDescription,
  type LineChange,
  type LineReviewModel,
  type ScannedSource,
} from "./review-hunk";
import type { VersionDiffLine } from "./version-diff";

/**
 * Semantic review of two Activity sources. An activity diagram is a flow, so there are no names to match by: the
 * sources are flattened into steps (actions, decisions and their branches, forks, loops, partitions, swimlanes, notes
 * and arrows), the steps are aligned with a longest common subsequence, and what lies between two aligned steps is a
 * change: a step on one side only is added or removed (an `if` takes its `else` and `endif` with it), a step that
 * replaces a step of the same kind is edited. `describeActivityHunk` describes one contiguous source change (a hunk of
 * the line diff) from the changes that touch it. Sources that cannot be compared this way get the line review.
 */

export type ActivityReviewTarget = { kind: "activity-node"; label: string; alias?: string };

export type ActivityHunkDescription = HunkDescription<ActivityReviewTarget>;
export type ActivityReviewModel = LineReviewModel<ActivityReviewTarget>;
type Change = LineChange<ActivityReviewTarget>;

/** Parser errors that mean the source is not a well-formed activity diagram, so it gets the line review. */
// Top-level `new Set(...)` counts as a side effect for the bundler and would pull this module into the main chunk.
const FATAL_CODES = [
  "unterminated-note",
  "unterminated-partition",
  "unexpected-partition-end",
  "unterminated-control",
  "mismatched-control",
];
/** The product of both sides' step counts above which the alignment is left to the line review. */
const MAX_ALIGNMENT = 4_000_000;

type StepKind =
  | "action"
  | "start"
  | "stop"
  | "end"
  | "detach"
  | "kill"
  | "if"
  | "elseif"
  | "else"
  | "endif"
  | "switch"
  | "case"
  | "endswitch"
  | "fork"
  | "fork-again"
  | "end-fork"
  | "split"
  | "split-again"
  | "end-split"
  | "repeat"
  | "repeat-while"
  | "while"
  | "endwhile"
  | "break"
  | "partition"
  | "partition-end"
  | "lane"
  | "note"
  | "arrow";

/** The kind of block a step opens, continues or closes. */
const OPENERS: Partial<Record<StepKind, StepKind>> = {
  if: "if",
  switch: "switch",
  fork: "fork",
  split: "split",
  repeat: "repeat",
  while: "while",
  partition: "partition",
};
const CONTINUERS: Partial<Record<StepKind, StepKind>> = {
  elseif: "if",
  else: "if",
  case: "switch",
  "fork-again": "fork",
  "split-again": "split",
};
const CLOSERS: Partial<Record<StepKind, StepKind>> = {
  endif: "if",
  endswitch: "switch",
  "end-fork": "fork",
  "end-split": "split",
  "repeat-while": "repeat",
  endwhile: "while",
  "partition-end": "partition",
};

interface Step {
  kind: StepKind;
  /** Steps with the same key are the same step. */
  key: string;
  range: TextRange;
  /** The text a person knows the step by: an action's label, a decision's condition. */
  text: string;
  /** Second piece of text: the label of a branch or of a condition. */
  label: string;
  /** The `not (...)` label of a repeat loop. */
  exit?: string;
  color?: string;
  stereotype?: string;
  /** Where it sits: "decision `x`", "partition `P`". */
  place?: string;
  /** Index of the step that opens the block this step continues or closes. */
  opener?: number;
}

interface Side extends ScannedSource {
  steps: Step[];
}

const SWIMLANE_COLOR_END = "|";

/** `|Lane|` and `|#color|Lane|`, read without a pattern: the lane is the text after the last bar. */
function laneOf(text: string): { name: string; inner: string } | undefined {
  const trimmed = text.trim();
  if (trimmed.length < 3 || !trimmed.startsWith("|") || !trimmed.endsWith("|")) return undefined;
  const inner = trimmed.slice(1, -1);
  const name = collapse(inner.slice(inner.lastIndexOf(SWIMLANE_COLOR_END) + 1));
  return name ? { name, inner } : undefined;
}

function stepsOf(document: ActivityDocument): Step[] {
  const raw: Array<Omit<Step, "place" | "opener">> = [];
  for (const node of document.nodes) {
    const text = node.kind === "action" ? collapse(node.label) : node.kind;
    raw.push({
      kind: node.kind,
      key: `${node.kind}|${text}`,
      range: node.sourceRange,
      text,
      label: "",
      ...(node.color ? { color: node.color } : {}),
      ...(node.stereotype ? { stereotype: node.stereotype } : {}),
    });
  }
  for (const control of document.controls) {
    const text = collapse(control.condition ?? "");
    const label = collapse(control.label ?? "");
    raw.push({
      kind: control.kind,
      key: `${control.kind}|${text}|${label}|${collapse(control.exitLabel ?? "")}`,
      range: control.sourceRange,
      text,
      label,
      ...(control.exitLabel ? { exit: collapse(control.exitLabel) } : {}),
    });
  }
  for (const item of document.partitions) {
    raw.push({
      kind: "partition",
      key: `partition|${item.label}`,
      range: item.openRange,
      text: item.label,
      label: "",
      ...(item.color ? { color: item.color } : {}),
    });
    raw.push({ kind: "partition-end", key: "partition-end", range: item.closeRange, text: "", label: "" });
  }
  for (const note of document.notes)
    raw.push({
      kind: "note",
      key: `note|${note.placement}|${collapse(note.text)}`,
      range: note.sourceRange,
      text: collapse(note.text),
      label: note.placement,
      ...(note.color ? { color: note.color } : {}),
    });
  for (const arrow of document.arrows)
    raw.push({
      kind: "arrow",
      key: `arrow|${arrow.label ?? ""}|${arrow.color ?? ""}|${arrow.lineStyle ?? ""}`,
      range: arrow.sourceRange,
      text: collapse(arrow.label ?? ""),
      label: [arrow.color, arrow.lineStyle].filter(Boolean).join(" "),
    });
  for (const item of document.unknown) {
    const lane = laneOf(item.text);
    if (lane)
      raw.push({ kind: "lane", key: `lane|${lane.inner}`, range: item.range, text: lane.name, label: lane.inner });
  }
  raw.sort((a, b) => a.range.from - b.range.from);

  const steps: Step[] = [];
  // `place` is where a step inside the block sits (the branch it is in); `base` names the block itself.
  const stack: Array<{ index: number; kind: StepKind; place: string; base: string }> = [];
  let lane: string | undefined;
  for (const item of raw) {
    const index = steps.length;
    const step: Step = { ...item };
    const top = stack[stack.length - 1];
    const continues = CONTINUERS[item.kind];
    const closes = CLOSERS[item.kind];
    let place = top?.place ?? (lane ? `swimlane ${code(lane)}` : undefined);
    if (continues && top?.kind === continues) {
      step.opener = top.index;
      place = top.base;
      if (item.kind === "else") top.place = `the else branch of ${top.base}`;
      if (item.kind === "elseif") top.place = `branch ${code(item.text)} of ${top.base}`;
      if (item.kind === "case") top.place = `case ${code(item.label)} of ${top.base}`;
      if (item.kind === "fork-again" || item.kind === "split-again") top.place = `another branch of ${top.base}`;
    } else if (closes && top?.kind === closes) {
      step.opener = top.index;
      stack.pop();
      place = stack[stack.length - 1]?.place ?? (lane ? `swimlane ${code(lane)}` : undefined);
    }
    if (place) step.place = place;
    const opens = OPENERS[item.kind];
    if (opens) {
      const base =
        opens === "if"
          ? `decision ${code(item.text)}`
          : opens === "while"
            ? `loop ${code(item.text)}`
            : opens === "partition"
              ? `partition ${code(item.text)}`
              : opens === "switch"
                ? `switch ${code(item.text)}`
                : opens === "repeat"
                  ? "a repeat loop"
                  : opens === "fork"
                    ? "a fork"
                    : "a split";
      stack.push({ index, kind: opens, place: base, base });
    }
    if (item.kind === "lane") lane = item.text;
    steps.push(step);
  }
  return steps;
}

function openSide(source: string): Side | undefined {
  let document: ActivityDocument;
  try {
    document = parseActivity(source);
  } catch {
    return undefined;
  }
  if (document.diagnostics.some((item) => item.severity === "error" && FATAL_CODES.includes(item.code ?? "")))
    return undefined;
  const scanned = scanSource(source);
  if (!scanned) return undefined;
  const steps = stepsOf(document);
  if (steps.length === 0 || steps.length + document.notes.length > MAX_ITEMS) return undefined;
  if (!steps.some((step) => step.kind !== "lane" && step.kind !== "note" && step.kind !== "arrow")) return undefined;
  for (const step of steps) for (const line of rangeLineSet(scanned, step.range)) scanned.recognized.add(line);
  return { ...scanned, steps };
}

/** Left index to right index for the steps both sources share, in order; -1 for steps on one side only. */
function align(
  left: readonly Step[],
  right: readonly Step[],
): { leftToRight: number[]; rightToLeft: number[] } | undefined {
  const leftToRight = left.map(() => -1);
  const rightToLeft = right.map(() => -1);
  let start = 0;
  while (start < left.length && start < right.length && left[start]!.key === right[start]!.key) {
    leftToRight[start] = start;
    rightToLeft[start] = start;
    start += 1;
  }
  let endLeft = left.length;
  let endRight = right.length;
  while (endLeft > start && endRight > start && left[endLeft - 1]!.key === right[endRight - 1]!.key) {
    endLeft -= 1;
    endRight -= 1;
    leftToRight[endLeft] = endRight;
    rightToLeft[endRight] = endLeft;
  }
  const rows = endLeft - start;
  const columns = endRight - start;
  if (rows === 0 || columns === 0) return { leftToRight, rightToLeft };
  if (rows * columns > MAX_ALIGNMENT) return undefined;
  const width = columns + 1;
  const table = new Int32Array((rows + 1) * width);
  for (let row = rows - 1; row >= 0; row -= 1)
    for (let column = columns - 1; column >= 0; column -= 1)
      table[row * width + column] =
        left[start + row]!.key === right[start + column]!.key
          ? table[(row + 1) * width + column + 1]! + 1
          : Math.max(table[(row + 1) * width + column]!, table[row * width + column + 1]!);
  let row = 0;
  let column = 0;
  while (row < rows && column < columns) {
    if (left[start + row]!.key === right[start + column]!.key) {
      leftToRight[start + row] = start + column;
      rightToLeft[start + column] = start + row;
      row += 1;
      column += 1;
    } else if (table[(row + 1) * width + column]! >= table[row * width + column + 1]!) row += 1;
    else column += 1;
  }
  return { leftToRight, rightToLeft };
}

const targetOf = (step: Step): ActivityReviewTarget[] => {
  if (step.kind === "action" || step.kind === "partition" || step.kind === "lane")
    return step.text ? [{ kind: "activity-node", label: step.text }] : [];
  if (step.kind === "if" || step.kind === "while" || step.kind === "elseif")
    return step.text ? [{ kind: "activity-node", label: step.text }] : [];
  return [];
};

const NOUN: Partial<Record<StepKind, string>> = {
  action: "action",
  start: "start",
  stop: "stop",
  end: "end",
  detach: "detach",
  kill: "kill",
  if: "decision",
  elseif: "branch",
  else: "branch",
  endif: "end of decision",
  switch: "switch",
  case: "case",
  endswitch: "end of switch",
  fork: "fork",
  "fork-again": "parallel branch",
  "end-fork": "end of fork",
  split: "split",
  "split-again": "split branch",
  "end-split": "end of split",
  repeat: "repeat loop",
  "repeat-while": "loop condition",
  while: "loop",
  endwhile: "end of loop",
  break: "break",
  partition: "partition",
  "partition-end": "end of partition",
  lane: "swimlane",
  note: "note",
  arrow: "arrow",
};
const noun = (step: Step) => NOUN[step.kind] ?? step.kind;

/** The words that name a step in a title: `Pay`, `else (no)`, `elseif (x)`. */
function nameOf(step: Step): string {
  switch (step.kind) {
    case "action":
    case "if":
    case "while":
    case "switch":
    case "partition":
    case "lane":
      return code(step.text);
    case "elseif":
      return code(`elseif (${step.text})`);
    case "else":
      return code(step.label ? `else (${step.label})` : "else");
    case "case":
      return code(`case (${step.label})`);
    case "repeat-while":
      return code(`repeat while (${step.text})`);
    case "note":
      return code(step.text);
    case "arrow":
      return step.text ? code(step.text) : "";
    default:
      return "";
  }
}

/** A short phrase for a block opener when it is the thing added or removed. */
function blockTitle(step: Step, closer: Step | undefined): string {
  switch (step.kind) {
    case "if":
      return `decision ${code(step.text)}`;
    case "while":
      return `loop ${code(step.text)}`;
    case "repeat":
      return closer?.text ? `repeat loop ${code(closer.text)}` : "repeat loop";
    case "switch":
      return `switch ${code(step.text)}`;
    case "fork":
      return "fork (parallel branches)";
    case "split":
      return "split";
    case "partition":
      return `partition ${code(step.text)}`;
    default:
      return `${noun(step)} ${nameOf(step)}`.trim();
  }
}

export function buildActivityReview(
  leftSource: string,
  rightSource: string,
  diff: readonly VersionDiffLine[],
): ActivityReviewModel | undefined {
  const left = openSide(leftSource);
  const right = openSide(rightSource);
  if (!left || !right) return undefined;
  const alignment = align(left.steps, right.steps);
  if (!alignment) return undefined;
  const { leftToRight, rightToLeft } = alignment;
  const changes: Change[] = [];
  const push = (change: Omit<Change, "scoped">) =>
    changes.push({
      ...change,
      scoped: isScoped(left, change.leftLines) || isScoped(right, change.rightLines),
    });
  const linesOf = (side: Side, steps: readonly Step[]) => {
    const lines = new Set<number>();
    for (const step of steps) for (const line of rangeLineSet(side, step.range)) lines.add(line);
    return lines;
  };
  const where = (step: Step) => (step.place ? ` in ${step.place}` : "");

  // Steps on one side only, paired by kind inside each gap between aligned steps.
  const consumedLeft = new Set<number>();
  const consumedRight = new Set<number>();
  const pairs: Array<[number, number]> = [];
  let leftCursor = 0;
  let rightCursor = 0;
  const gap = (leftEnd: number, rightEnd: number) => {
    const freeLeft: number[] = [];
    const freeRight: number[] = [];
    for (let index = leftCursor; index < leftEnd; index += 1) freeLeft.push(index);
    for (let index = rightCursor; index < rightEnd; index += 1) freeRight.push(index);
    for (const before of freeLeft) {
      const match = freeRight.findIndex((after) => right.steps[after]!.kind === left.steps[before]!.kind);
      if (match < 0) continue;
      pairs.push([before, freeRight[match]!]);
      freeRight.splice(match, 1);
    }
  };
  for (let index = 0; index < left.steps.length; index += 1) {
    const matched = leftToRight[index]!;
    if (matched < 0) continue;
    gap(index, matched);
    leftCursor = index + 1;
    rightCursor = matched + 1;
  }
  gap(left.steps.length, right.steps.length);
  for (const [before, after] of pairs) {
    consumedLeft.add(before);
    consumedRight.add(after);
  }

  // A step on one side only takes the continuations and the end of the block it opens along with it.
  const owned = (side: Side, consumed: Set<number>, mapped: number[], index: number) => {
    const folded: number[] = [];
    side.steps.forEach((step, other) => {
      if (step.opener === index && !consumed.has(other) && mapped[other]! < 0) folded.push(other);
    });
    return folded;
  };
  const oneSided = (side: Side, free: Set<number>, verb: "added" | "removed") => {
    const done = new Set<number>();
    const mapped = side === left ? leftToRight : rightToLeft;
    side.steps.forEach((step, index) => {
      if (mapped[index]! >= 0 || free.has(index) || done.has(index)) return;
      const folded = OPENERS[step.kind] ? owned(side, free, mapped, index) : [];
      for (const item of folded) done.add(item);
      // A continuation or end whose block opener is itself added or removed is described with that opener.
      if (step.opener !== undefined && mapped[step.opener]! < 0 && !free.has(step.opener)) return;
      const closer = folded.map((item) => side.steps[item]!).find((item) => CLOSERS[item.kind]);
      const branches = folded.filter((item) => CONTINUERS[side.steps[item]!.kind]).length;
      const lines = linesOf(side, [step, ...folded.map((item) => side.steps[item]!)]);
      const name = OPENERS[step.kind] ? blockTitle(step, closer) : `${noun(step)} ${nameOf(step)}`.trim();
      const add = verb === "added";
      const detailTail = branches > 0 ? `, with ${plural(branches, "more branch")}` : "";
      push({
        verb,
        noun: noun(step),
        title: `${add ? "Add" : "Remove"} ${name}${where(step)}`,
        detail: `${capital(name)} is ${add ? "added" : "removed"}${where(step)}${detailTail}.`,
        leftLines: add ? new Set() : lines,
        rightLines: add ? lines : new Set(),
        leftTargets: add ? [] : targetOf(step),
        rightTargets: add ? targetOf(step) : [],
      });
    });
  };
  oneSided(left, consumedLeft, "removed");
  oneSided(right, consumedRight, "added");

  for (const [beforeIndex, afterIndex] of pairs) {
    const before = left.steps[beforeIndex]!;
    const after = right.steps[afterIndex]!;
    const leftLines = rangeLineSet(left, before.range);
    const rightLines = rangeLineSet(right, after.range);
    const base = { leftLines, rightLines, leftTargets: targetOf(before), rightTargets: targetOf(after) };
    switch (after.kind) {
      case "action":
        push({
          verb: "changed",
          noun: "action",
          title: `Change action ${code(before.text)} to ${code(after.text)}`,
          detail: `${describeValue("text", before.text, after.text)}.`,
          ...base,
        });
        break;
      case "if":
      case "elseif":
      case "while":
      case "switch":
      case "repeat-while": {
        const what =
          after.kind === "if" || after.kind === "elseif" ? "decision" : after.kind === "switch" ? "switch" : "loop";
        const fields = [
          describeValue("condition", before.text, after.text),
          describeValue("label", before.label || undefined, after.label || undefined),
          describeValue("exit label", before.exit, after.exit),
        ].filter((text): text is string => text !== undefined);
        push({
          verb: "changed",
          noun: noun(after),
          title:
            before.text !== after.text
              ? `Change condition of ${what} ${code(before.text)} to ${code(after.text)}`
              : `Change ${before.label === after.label ? "exit label" : "label"} of ${what} ${code(after.text)}`,
          detail: `${fields.join("; ")}.`,
          ...base,
        });
        break;
      }
      case "else":
      case "case":
        push({
          verb: "changed",
          noun: noun(after),
          title: `Change label of ${noun(after)} ${code(before.label)} to ${code(after.label)}`,
          detail: `${describeValue("label", before.label || undefined, after.label || undefined)}.`,
          ...base,
        });
        break;
      case "partition":
      case "lane":
        push({
          verb: "renamed",
          noun: noun(after),
          title: `Possible rename of ${noun(after)} ${code(before.text)} → ${code(after.text)}`,
          detail: `${capital(noun(after))} ${code(before.text)} is now called ${code(after.text)}. The position and kind match, but no alias or label confirms identity.`,
          probable: true,
          ...base,
        });
        break;
      case "note":
        push({
          verb: "changed",
          noun: "note",
          title: `Edit note${where(after)}`,
          detail: `${[
            describeValue("text", before.text, after.text),
            describeValue("placement", before.label, after.label),
          ]
            .filter((text): text is string => text !== undefined)
            .join("; ")}.`,
          ...base,
        });
        break;
      case "arrow":
        push({
          verb: "changed",
          noun: "arrow",
          title: "Change arrow",
          detail: `${[
            describeValue("label", before.text || undefined, after.text || undefined),
            describeValue("style", before.label || undefined, after.label || undefined),
          ]
            .filter((text): text is string => text !== undefined)
            .join("; ")}.`,
          ...base,
        });
        break;
      default:
        push({
          verb: "changed",
          noun: noun(after),
          title: `Change ${noun(after)}`,
          detail: `${noun(after)} changes.`,
          ...base,
        });
    }
  }

  // Aligned steps still differ in colour or stereotype, which the alignment key leaves out.
  left.steps.forEach((before, index) => {
    const matched = leftToRight[index]!;
    if (matched < 0) return;
    const after = right.steps[matched]!;
    const fields = [
      describeValue("colour", before.color, after.color),
      describeValue("stereotype", before.stereotype, after.stereotype),
    ].filter((text): text is string => text !== undefined);
    if (fields.length === 0) return;
    push({
      verb: "changed",
      noun: noun(after),
      title: `Change ${noun(after)} ${nameOf(after)}: ${[
        before.color !== after.color ? "colour" : "",
        before.stereotype !== after.stereotype ? "stereotype" : "",
      ]
        .filter(Boolean)
        .join(", ")}`.trim(),
      detail: `${fields.join("; ")}.`,
      leftLines: rangeLineSet(left, before.range),
      rightLines: rangeLineSet(right, after.range),
      leftTargets: targetOf(before),
      rightTargets: targetOf(after),
    });
  });
  return finishModel(changes, left, right, diff);
}

/** The title, detail, confidence and targets for one contiguous source change. */
export function describeActivityHunk(
  model: ActivityReviewModel,
  startLeft: number,
  deleteCount: number,
  startRight: number,
  addCount: number,
): ActivityHunkDescription {
  return describeLineHunk(
    model,
    {
      itemNoun: "activity step",
      understood: "actions, decisions, forks, loops, partitions, swimlanes or notes",
      diagram: "activity",
      reorder: "Reorder or reformat activity steps",
    },
    startLeft,
    deleteCount,
    startRight,
    addCount,
  );
}
