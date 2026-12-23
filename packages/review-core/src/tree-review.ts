import { parseMindmap } from "@plantuml-studio/diagram-mindmap";
import type { TreeControl, TreeControls, TreeNode, TreeRelationship } from "@plantuml-studio/diagram-tree";
import { parseWbs } from "@plantuml-studio/diagram-wbs";
import type { TextRange } from "@plantuml-studio/language-core";

/**
 * Semantic review of two marker-tree sources (Mindmap and WBS share one tree model). Nodes are matched top-down:
 * the roots first, then the children of every matched pair, by label (the n-th "Build" under a parent matches the
 * n-th "Build" under the matched parent). Children left over under one parent are a rename when their subtree has
 * the same shape (same children and styling) and only the label differs. A subtree that vanished from one parent
 * and appears under another with identical content is a move. Sibling order is never part of a node's identity;
 * matched siblings that changed relative order are reported as a reorder. Everything else is added or removed with
 * its whole subtree. Every difference becomes a `TreeChange` that knows which lines it touches, and
 * `describeTreeHunk` describes one contiguous source change (a hunk of the line diff) from the changes that touch
 * it. Sources that cannot be compared this way get the line review.
 */

export type TreeReviewTarget = { kind: "tree-node"; id: string; label: string; alias?: string };

export interface TreeHunkDescription {
  title: string;
  detail: string;
  confidence: "confirmed" | "probable" | "unclassified";
  rename?: true;
  leftTargets: TreeReviewTarget[];
  rightTargets: TreeReviewTarget[];
}

type TreeVerb = "added" | "removed" | "renamed" | "edited" | "restyled" | "moved" | "reordered" | "changed";

interface TreeChange {
  verb: TreeVerb;
  noun: string;
  title: string;
  detail: string;
  /** 0-based lines, in the left and in the right source. */
  leftLines: Set<number>;
  rightLines: Set<number>;
  /** The change sits inside an `!if`, a procedure or a loop. */
  scoped: boolean;
  /** A rename with no stable alias or id behind it; the group is "probable". */
  probable?: boolean;
  leftTargets: TreeReviewTarget[];
  rightTargets: TreeReviewTarget[];
}

export interface TreeReviewModel {
  changes: TreeChange[];
  leftRecognized: Set<number>;
  rightRecognized: Set<number>;
  leftLines: string[];
  rightLines: string[];
  /** How many hunks of a change that spans several have been described so far. */
  parts: Map<TreeChange, number>;
}

/** The part of a parsed mindmap or WBS this review reads. */
export interface TreeReviewDocument {
  nodes: Array<TreeNode & { alias?: string }>;
  relationships?: TreeRelationship[];
  /** WBS keeps title, caption and the like in `controls`; a mindmap exposes them (and the direction) directly. */
  controls?: TreeControls;
  direction?: { value: string; range: TextRange };
  title?: TreeControl;
  caption?: TreeControl;
  header?: TreeControl;
  footer?: TreeControl;
  legend?: TreeControl;
  sideSwitches?: TreeControls["sideSwitches"];
}

export interface DiagramSetting {
  name: string;
  value: string;
  ranges: TextRange[];
}

/** Title, caption, header, footer, legend, direction and `left side` / `right side` lines of a parsed tree. */
export function settingsOf(document: TreeReviewDocument): DiagramSetting[] {
  const controls = document.controls;
  const result: DiagramSetting[] = [];
  const furniture = (name: string, control: TreeControl | undefined) => {
    if (control)
      result.push({
        name,
        value: control.placement ? `${control.placement} ${control.text}` : control.text,
        ranges: [control.range],
      });
  };
  furniture("title", document.title ?? controls?.title);
  furniture("caption", document.caption ?? controls?.caption);
  furniture("header", document.header ?? controls?.header);
  furniture("footer", document.footer ?? controls?.footer);
  furniture("legend", document.legend ?? controls?.legend);
  const direction = document.direction ?? controls?.direction;
  if (direction) result.push({ name: "direction", value: direction.value, ranges: [direction.range] });
  const switches = document.sideSwitches ?? controls?.sideSwitches ?? [];
  if (switches.length)
    result.push({
      name: "side switches",
      value: switches.map((item) => item.side).join(", "),
      ranges: switches.map((item) => item.range),
    });
  return result;
}

type TreeNodeWithAlias = TreeReviewDocument["nodes"][number];

/** Larger documents get the line review: the matching below is quadratic in the worst case. */
const MAX_ITEMS = 4000;
const MAX_LISTED = 8;
/** More than this share of the lines inside `!if` or procedures is left to the line review. */
const MAX_SCOPED_SHARE = 0.5;

const OPENERS = new Set(["!if", "!ifdef", "!ifndef", "!while", "!procedure", "!function", "!unquoted", "!foreach"]);
const CLOSERS = new Set(["!endif", "!endwhile", "!endprocedure", "!endfunction", "!endfor"]);

const quote = (value: string) => `"${value.replaceAll("\n", " / ")}"`;
const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;
const capital = (text: string) => `${text[0]!.toUpperCase()}${text.slice(1)}`;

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

interface Side {
  document: TreeReviewDocument;
  lines: string[];
  starts: number[];
  recognized: Set<number>;
  /** Lines inside `!if`, `!while`, procedures and functions. */
  scopedLines: Set<number>;
  children: Map<string | undefined, TreeNodeWithAlias[]>;
  byId: Map<string, TreeNodeWithAlias>;
  shapeCache: Map<string, string>;
  fullCache: Map<string, string>;
}

function openSide(source: string, parse: (source: string) => TreeReviewDocument): Side | undefined {
  let document: TreeReviewDocument;
  try {
    document = parse(source);
  } catch {
    return undefined;
  }
  if (document.nodes.length === 0) return undefined;
  if (document.nodes.length + (document.relationships?.length ?? 0) > MAX_ITEMS) return undefined;
  const starts = lineStarts(source);
  const lines = source.split("\n");
  const recognized = new Set<number>();
  const mark = (range: TextRange) => {
    const last = lineAt(starts, Math.max(range.from, range.to - 1));
    for (let line = lineAt(starts, range.from); line <= last; line += 1) recognized.add(line);
  };
  const scopedLines = new Set<number>();
  let depth = 0;
  lines.forEach((text, index) => {
    const word = text.trim().split(/\s/, 1)[0]!.toLowerCase();
    if (word.startsWith("@start") || word.startsWith("@end")) recognized.add(index);
    if (OPENERS.has(word)) depth += 1;
    if (depth > 0) scopedLines.add(index);
    if (CLOSERS.has(word) && depth > 0) depth -= 1;
  });
  if (scopedLines.size > lines.length * MAX_SCOPED_SHARE) return undefined;
  const children = new Map<string | undefined, TreeNodeWithAlias[]>();
  const byId = new Map<string, TreeNodeWithAlias>();
  for (const node of document.nodes) {
    byId.set(node.id, node);
    mark(node.sourceRange);
    const siblings = children.get(node.parentId) ?? [];
    siblings.push(node);
    children.set(node.parentId, siblings);
  }
  for (const item of document.relationships ?? []) mark(item.sourceRange);
  for (const setting of settingsOf(document)) setting.ranges.forEach(mark);
  return {
    document,
    lines,
    starts,
    recognized,
    scopedLines,
    children,
    byId,
    shapeCache: new Map(),
    fullCache: new Map(),
  };
}

const kidsOf = (side: Side, node: TreeNodeWithAlias | undefined) => side.children.get(node?.id) ?? [];

/** Everything about a node that is not its place in the tree and not its label. */
function styleKey(node: TreeNodeWithAlias): string {
  return JSON.stringify([
    node.color ?? null,
    node.textColor ?? null,
    node.stereotype ?? null,
    node.link ?? null,
    node.icon ?? null,
    node.boxless ?? false,
    node.alias ?? null,
  ]);
}

/** The children's full signatures sorted, so sibling order does not matter. */
function childKey(side: Side, node: TreeNodeWithAlias): string {
  return kidsOf(side, node)
    .map((child) => fullKey(side, child))
    .sort()
    .join(",");
}

/** A subtree without its own label: same styling and the same descendants. */
function shapeKey(side: Side, node: TreeNodeWithAlias): string {
  const cached = side.shapeCache.get(node.id);
  if (cached !== undefined) return cached;
  const key = `${styleKey(node)}[${childKey(side, node)}]`;
  side.shapeCache.set(node.id, key);
  return key;
}

/** A whole subtree: label, styling and descendants. */
function fullKey(side: Side, node: TreeNodeWithAlias): string {
  const cached = side.fullCache.get(node.id);
  if (cached !== undefined) return cached;
  const key = JSON.stringify([node.label, shapeKey(side, node)]);
  side.fullCache.set(node.id, key);
  return key;
}

function subtreeSize(side: Side, node: TreeNodeWithAlias): number {
  let count = 1;
  for (const child of kidsOf(side, node)) count += subtreeSize(side, child);
  return count;
}

interface Pair {
  left: TreeNodeWithAlias;
  right: TreeNodeWithAlias;
  /** Matched under another parent (the whole subtree moved), as opposed to matched in place. */
  moved: boolean;
  /** The pair of the parents, when the nodes were matched under matched parents. */
  parent?: Pair;
}

interface Matching {
  pairs: Pair[];
  /** Subtree roots (nodes whose parent is matched or absent) left without a partner. */
  removed: TreeNodeWithAlias[];
  added: TreeNodeWithAlias[];
  /** Pairs of children of one matched parent, by right-hand order, for the reorder check. */
  groups: Array<{ parent?: Pair; pairs: Pair[] }>;
}

function matchTrees(left: Side, right: Side): Matching {
  const pairs: Pair[] = [];
  const removed: TreeNodeWithAlias[] = [];
  const added: TreeNodeWithAlias[] = [];
  const groups: Matching["groups"] = [];

  const matchChildren = (parent: Pair | undefined) => {
    const lefts = kidsOf(left, parent?.left);
    const rights = kidsOf(right, parent?.right);
    const group: Pair[] = [];
    const usedRight = new Set<TreeNodeWithAlias>();
    const byLabel = new Map<string, TreeNodeWithAlias[]>();
    for (const node of rights) byLabel.set(node.label, [...(byLabel.get(node.label) ?? []), node]);
    const leftOver: TreeNodeWithAlias[] = [];
    for (const node of lefts) {
      const candidate = byLabel.get(node.label)?.shift();
      if (candidate) {
        usedRight.add(candidate);
        group.push({ left: node, right: candidate, moved: false, ...(parent ? { parent } : {}) });
      } else leftOver.push(node);
    }
    const rightOver = rights.filter((node) => !usedRight.has(node));
    // A leftover with the same shape on the other side is a rename. Failing that, a leftover that keeps at least half
    // of the smaller child set of a leftover on the other side is the same node, renamed and edited below.
    const unmatched: TreeNodeWithAlias[] = [];
    for (const node of leftOver) {
      const index = rightOver.findIndex((candidate) => shapeKey(right, candidate) === shapeKey(left, node));
      if (index >= 0) {
        group.push({ left: node, right: rightOver[index]!, moved: false, ...(parent ? { parent } : {}) });
        rightOver.splice(index, 1);
      } else unmatched.push(node);
    }
    for (const node of unmatched) {
      const labels = new Set(kidsOf(left, node).map((child) => child.label));
      let best = -1;
      let bestShared = 0;
      rightOver.forEach((candidate, index) => {
        const theirs = kidsOf(right, candidate);
        const shared = theirs.filter((child) => labels.has(child.label)).length;
        const smaller = Math.min(labels.size, new Set(theirs.map((child) => child.label)).size);
        if (smaller > 0 && shared * 2 >= smaller && shared > bestShared) {
          best = index;
          bestShared = shared;
        }
      });
      if (best >= 0) {
        group.push({ left: node, right: rightOver[best]!, moved: false, ...(parent ? { parent } : {}) });
        rightOver.splice(best, 1);
      } else removed.push(node);
    }
    added.push(...rightOver);
    group.sort((a, b) => lefts.indexOf(a.left) - lefts.indexOf(b.left));
    groups.push({ ...(parent ? { parent } : {}), pairs: group });
    for (const pair of group) {
      pairs.push(pair);
      matchChildren(pair);
    }
  };
  matchChildren(undefined);

  // A subtree removed here and added there with identical content moved.
  const movedFrom = new Set<TreeNodeWithAlias>();
  const stillAdded: TreeNodeWithAlias[] = [];
  const pool = new Map<string, TreeNodeWithAlias[]>();
  for (const node of removed) pool.set(fullKey(left, node), [...(pool.get(fullKey(left, node)) ?? []), node]);
  for (const node of added) {
    const source = pool.get(fullKey(right, node))?.shift();
    if (!source) {
      stillAdded.push(node);
      continue;
    }
    movedFrom.add(source);
    pairs.push({ left: source, right: node, moved: true });
  }
  return { pairs, removed: removed.filter((node) => !movedFrom.has(node)), added: stillAdded, groups };
}

function sideText(side: TreeNode["side"]): string {
  return side === "root" ? "the top level" : `the ${side} side`;
}

const describeValue = (name: string, before: string | undefined, after: string | undefined): string | undefined => {
  if (before === after) return undefined;
  if (before === undefined) return `${name} set to ${quote(after!)}`;
  if (after === undefined) return `${name} removed (was ${quote(before)})`;
  return `${name} ${quote(before)} → ${quote(after)}`;
};

/** The longest run of increasing numbers; used to find the siblings that stayed in order. */
function longestIncreasing(values: readonly number[]): Set<number> {
  const best: number[] = values.map(() => 1);
  const previous: number[] = values.map(() => -1);
  let end = -1;
  for (let index = 0; index < values.length; index += 1) {
    for (let before = 0; before < index; before += 1) {
      if (values[before]! < values[index]! && best[before]! + 1 > best[index]!) {
        best[index] = best[before]! + 1;
        previous[index] = before;
      }
    }
    if (end < 0 || best[index]! > best[end]!) end = index;
  }
  const kept = new Set<number>();
  for (let index = end; index >= 0; index = previous[index]!) kept.add(index);
  return kept;
}

/** Drops the lines both ranges share at their start and end (a multiline node edited in one of its lines). */
function trimCommonLines(left: Side, right: Side, leftLines: Set<number>, rightLines: Set<number>) {
  const a = [...leftLines];
  const b = [...rightLines];
  let head = 0;
  while (head < a.length - 1 && head < b.length - 1 && left.lines[a[head]!] === right.lines[b[head]!]) head += 1;
  let tail = 0;
  while (
    tail < a.length - head - 1 &&
    tail < b.length - head - 1 &&
    left.lines[a[a.length - 1 - tail]!] === right.lines[b[b.length - 1 - tail]!]
  )
    tail += 1;
  a.slice(0, head)
    .concat(a.slice(a.length - tail))
    .forEach((line) => leftLines.delete(line));
  b.slice(0, head)
    .concat(b.slice(b.length - tail))
    .forEach((line) => rightLines.delete(line));
}

export function buildTreeReview(
  leftSource: string,
  rightSource: string,
  parse: (source: string) => TreeReviewDocument,
): TreeReviewModel | undefined {
  const left = openSide(leftSource, parse);
  const right = openSide(rightSource, parse);
  if (!left || !right) return undefined;
  const changes: TreeChange[] = [];

  const linesOf = (side: Side, range: TextRange) => {
    const lines = new Set<number>();
    const last = lineAt(side.starts, Math.max(range.from, range.to - 1));
    for (let line = lineAt(side.starts, range.from); line <= last; line += 1) lines.add(line);
    return lines;
  };
  const subtreeLines = (side: Side, node: TreeNode) => linesOf(side, node.subtreeRange);
  const target = (node: TreeNodeWithAlias): TreeReviewTarget => ({
    kind: "tree-node",
    id: node.id,
    label: node.label,
    ...(node.alias ? { alias: node.alias } : {}),
  });
  const scopedAt = (side: Side, lines: Set<number>) => [...lines].some((line) => side.scopedLines.has(line));
  const parentOf = (side: Side, node: TreeNodeWithAlias) => (node.parentId ? side.byId.get(node.parentId) : undefined);
  const placeText = (side: Side, node: TreeNodeWithAlias) => {
    const parent = parentOf(side, node);
    return parent ? `under ${quote(parent.label)}` : "as a top-level node";
  };

  const matching = matchTrees(left, right);

  for (const node of matching.removed) {
    const size = subtreeSize(left, node);
    const lines = subtreeLines(left, node);
    changes.push({
      verb: "removed",
      noun: "node",
      title:
        size > 1
          ? `Remove ${quote(node.label)} and its ${plural(size - 1, "descendant")}`
          : `Remove ${quote(node.label)}`,
      detail: `The node ${quote(node.label)} ${placeText(left, node)} is removed${size > 1 ? ` together with ${plural(size - 1, "descendant")}` : ""}.`,
      leftLines: lines,
      rightLines: new Set(),
      scoped: scopedAt(left, lines),
      leftTargets: [target(node)],
      rightTargets: [],
    });
  }
  for (const node of matching.added) {
    const size = subtreeSize(right, node);
    const lines = subtreeLines(right, node);
    changes.push({
      verb: "added",
      noun: "node",
      title: size > 1 ? `Add ${quote(node.label)} with ${plural(size - 1, "descendant")}` : `Add ${quote(node.label)}`,
      detail: `A node ${quote(node.label)} is added ${placeText(right, node)}${size > 1 ? ` together with ${plural(size - 1, "descendant")}` : ""}.`,
      leftLines: new Set(),
      rightLines: lines,
      scoped: scopedAt(right, lines),
      leftTargets: [],
      rightTargets: [target(node)],
    });
  }

  for (const pair of matching.pairs) {
    const a = pair.left;
    const b = pair.right;
    const fields: string[] = [];
    const kinds = new Set<"rename" | "text" | "style" | "side" | "marker" | "move">();
    // Moved subtrees are identical, so only their place differs.
    if (pair.moved) {
      kinds.add("move");
      fields.push(`moved from ${placeText(left, a)} to ${placeText(right, b)}`);
    } else if (
      a.side !== b.side &&
      a.side !== "root" &&
      b.side !== "root" &&
      (!pair.parent || pair.parent.left.side === pair.parent.right.side)
    ) {
      kinds.add("side");
      fields.push(`moved to ${sideText(b.side)}`);
    }
    if (a.label !== b.label) {
      const multiline = a.label.includes("\n") || b.label.includes("\n");
      kinds.add(multiline ? "text" : "rename");
      fields.push(
        multiline ? `text ${quote(a.label)} → ${quote(b.label)}` : `label ${quote(a.label)} → ${quote(b.label)}`,
      );
    }
    const style = [
      describeValue("colour", a.color, b.color),
      describeValue("text colour", a.textColor, b.textColor),
      describeValue("stereotype", a.stereotype, b.stereotype),
      describeValue("link", a.link, b.link),
      describeValue("icon", a.icon, b.icon),
      describeValue("alias", a.alias, b.alias),
      (a.boxless ?? false) !== (b.boxless ?? false)
        ? b.boxless
          ? "drawn without a box"
          : "drawn with a box"
        : undefined,
    ].filter((item): item is string => item !== undefined);
    if (style.length) {
      kinds.add("style");
      fields.push(...style);
    }
    if (
      !kinds.size &&
      (a.markdown !== b.markdown || (a.marker !== b.marker && a.depth === b.depth && a.side === b.side))
    ) {
      kinds.add("marker");
      fields.push(`marker ${quote(a.marker)} → ${quote(b.marker)}`);
    }
    if (!kinds.size) continue;
    const verb: TreeVerb =
      kinds.size > 1
        ? "changed"
        : kinds.has("move") || kinds.has("side")
          ? "moved"
          : kinds.has("rename")
            ? "renamed"
            : kinds.has("text")
              ? "edited"
              : kinds.has("style")
                ? "restyled"
                : "changed";
    const only = kinds.size === 1 ? [...kinds][0] : undefined;
    // A bare label change is a probable rename; a stable alias confirms it.
    const probable = only === "rename" && !(a.alias && a.alias === b.alias);
    const title =
      only === "rename"
        ? `${probable ? "Possible rename:" : "Rename"} ${quote(a.label)} ${probable ? "→" : "to"} ${quote(b.label)}`
        : only === "text"
          ? `Edit the text of ${quote(b.label)}`
          : only === "style"
            ? `Restyle ${quote(b.label)}`
            : only === "move"
              ? `Move ${quote(b.label)} ${placeText(right, b)}`
              : only === "side"
                ? `Move ${quote(b.label)} to ${sideText(b.side)}`
                : only === "marker"
                  ? `Rewrite the marker of ${quote(b.label)}`
                  : `Change ${quote(b.label)}`;
    // A moved subtree moves as a whole; a renamed or restyled node only touches its own lines, and of a multiline
    // node only the lines that differ.
    const leftLines = pair.moved ? subtreeLines(left, a) : linesOf(left, a.sourceRange);
    const rightLines = pair.moved ? subtreeLines(right, b) : linesOf(right, b.sourceRange);
    if (!pair.moved) trimCommonLines(left, right, leftLines, rightLines);
    changes.push({
      verb,
      noun: "node",
      title,
      detail:
        only === "rename"
          ? `The node ${quote(a.label)} is renamed to ${quote(b.label)}; its place and styling stay the same.`
          : `The node ${quote(b.label)}: ${fields.join("; ")}.`,
      leftLines,
      rightLines,
      scoped: scopedAt(left, leftLines) || scopedAt(right, rightLines),
      ...(probable ? { probable: true } : {}),
      leftTargets: [target(a)],
      rightTargets: [target(b)],
    });
  }

  // Siblings that stayed under their parent but changed their relative order.
  for (const group of matching.groups) {
    if (group.pairs.length < 2) continue;
    const order = group.pairs.map((pair) => kidsOf(right, group.parent?.right).indexOf(pair.right));
    const kept = longestIncreasing(order);
    group.pairs.forEach((pair, index) => {
      if (kept.has(index)) return;
      const lines = [subtreeLines(left, pair.left), subtreeLines(right, pair.right)] as const;
      changes.push({
        verb: "reordered",
        noun: "node",
        title: `Reorder ${quote(pair.right.label)} ${group.parent ? `under ${quote(group.parent.right.label)}` : "at the top level"}`,
        detail: `The node ${quote(pair.right.label)} keeps its parent but moves to another position among its siblings.`,
        leftLines: lines[0],
        rightLines: lines[1],
        scoped: scopedAt(left, lines[0]) || scopedAt(right, lines[1]),
        leftTargets: [target(pair.left)],
        rightTargets: [target(pair.right)],
      });
    });
  }

  // Relationships (WBS arrows) are matched by their ends and arrow.
  const arrowKey = (item: TreeRelationship) => `${item.from}\u0000${item.arrow}\u0000${item.to}`;
  const beforeArrows = new Map((left.document.relationships ?? []).map((item) => [arrowKey(item), item] as const));
  const afterArrows = new Map((right.document.relationships ?? []).map((item) => [arrowKey(item), item] as const));
  for (const [key, item] of beforeArrows) {
    const other = afterArrows.get(key);
    const lines = linesOf(left, item.sourceRange);
    if (!other)
      changes.push({
        verb: "removed",
        noun: "relationship",
        title: `Remove relationship ${item.from} ${item.arrow} ${item.to}`,
        detail: `The relationship ${item.from} ${item.arrow} ${item.to} is removed.`,
        leftLines: lines,
        rightLines: new Set(),
        scoped: scopedAt(left, lines),
        leftTargets: [],
        rightTargets: [],
      });
    else if (item.color !== other.color) {
      const rightLines = linesOf(right, other.sourceRange);
      changes.push({
        verb: "changed",
        noun: "relationship",
        title: `Change relationship ${item.from} ${item.arrow} ${item.to}`,
        detail: `The relationship ${item.from} ${item.arrow} ${item.to}: ${describeValue("colour", item.color, other.color)}.`,
        leftLines: lines,
        rightLines,
        scoped: scopedAt(left, lines) || scopedAt(right, rightLines),
        leftTargets: [],
        rightTargets: [],
      });
    }
  }
  for (const [key, item] of afterArrows) {
    if (beforeArrows.has(key)) continue;
    const lines = linesOf(right, item.sourceRange);
    changes.push({
      verb: "added",
      noun: "relationship",
      title: `Add relationship ${item.from} ${item.arrow} ${item.to}`,
      detail: `A relationship ${item.from} ${item.arrow} ${item.to} is added.`,
      leftLines: new Set(),
      rightLines: lines,
      scoped: scopedAt(right, lines),
      leftTargets: [],
      rightTargets: [],
    });
  }

  // Title, caption, header, footer, legend, direction and side switches.
  const beforeSettings = settingsOf(left.document);
  const afterSettings = settingsOf(right.document);
  const settingLines = (side: Side, setting: DiagramSetting | undefined) => {
    const lines = new Set<number>();
    for (const range of setting?.ranges ?? []) for (const line of linesOf(side, range)) lines.add(line);
    return lines;
  };
  const names = [...beforeSettings, ...afterSettings].map((item) => item.name);
  for (const name of names.filter((item, index) => names.indexOf(item) === index)) {
    const a = beforeSettings.find((item) => item.name === name);
    const b = afterSettings.find((item) => item.name === name);
    if (a?.value === b?.value) continue;
    const leftLines = settingLines(left, a);
    const rightLines = settingLines(right, b);
    changes.push({
      verb: !a ? "added" : !b ? "removed" : "changed",
      noun: "setting",
      title: !a
        ? `Set ${name} ${quote(b!.value)}`
        : !b
          ? `Remove ${name} ${quote(a.value)}`
          : `Change ${name} ${quote(a.value)} → ${quote(b.value)}`,
      detail: !a
        ? `The ${name} is set to ${quote(b!.value)}.`
        : !b
          ? `The ${name} ${quote(a.value)} is removed.`
          : `The ${name} changes from ${quote(a.value)} to ${quote(b.value)}.`,
      leftLines,
      rightLines,
      scoped: scopedAt(left, leftLines) || scopedAt(right, rightLines),
      leftTargets: [],
      rightTargets: [],
    });
  }

  return {
    changes,
    leftRecognized: left.recognized,
    rightRecognized: right.recognized,
    leftLines: left.lines,
    rightLines: right.lines,
    parts: new Map(),
  };
}

/** The tree review of two mindmap sources. */
export const buildMindmapReview = (leftSource: string, rightSource: string) =>
  buildTreeReview(leftSource, rightSource, parseMindmap);

/** The tree review of two WBS sources. */
export const buildWbsReview = (leftSource: string, rightSource: string) =>
  buildTreeReview(leftSource, rightSource, parseWbs);

const isBlankOrComment = (line: string) => !line.trim() || line.trim().startsWith("'");

function summarize(changes: readonly TreeChange[]): string {
  const verbWord: Record<TreeVerb, string> = {
    added: "add",
    removed: "remove",
    renamed: "rename",
    edited: "edit the text of",
    restyled: "restyle",
    moved: "move",
    reordered: "reorder",
    changed: "change",
  };
  const byVerb = new Map<TreeVerb, Map<string, number>>();
  for (const item of changes) {
    const nouns = byVerb.get(item.verb) ?? new Map<string, number>();
    nouns.set(item.noun, (nouns.get(item.noun) ?? 0) + 1);
    byVerb.set(item.verb, nouns);
  }
  if (byVerb.size > 3) return `Change ${plural(changes.length, "tree item")}`;
  return capital(
    [...byVerb]
      .map(
        ([verb, nouns]) => `${verbWord[verb]} ${[...nouns].map(([noun, count]) => plural(count, noun)).join(" and ")}`,
      )
      .join(", "),
  );
}

/** The title, detail, confidence and targets for one contiguous source change. */
export function describeTreeHunk(
  model: TreeReviewModel,
  startLeft: number,
  deleteCount: number,
  startRight: number,
  addCount: number,
): TreeHunkDescription {
  const inLeft = (line: number) => line >= startLeft && line < startLeft + deleteCount;
  const inRight = (line: number) => line >= startRight && line < startRight + addCount;
  const touching = model.changes.filter(
    (change) => [...change.leftLines].some(inLeft) || [...change.rightLines].some(inRight),
  );
  const range = (start: number, count: number) => Array.from({ length: count }, (_, offset) => start + offset);
  const unrecognized = [
    ...range(startLeft, deleteCount).filter(
      (line) => !model.leftRecognized.has(line) && !isBlankOrComment(model.leftLines[line] ?? ""),
    ),
    ...range(startRight, addCount).filter(
      (line) => !model.rightRecognized.has(line) && !isBlankOrComment(model.rightLines[line] ?? ""),
    ),
  ];
  if (unrecognized.length)
    return {
      title: "Unclassified source change",
      detail:
        "This change includes lines that are not nodes or relationships the review understands (styles, directions, titles or preprocessor lines). Review every changed line in Source.",
      confidence: "unclassified",
      leftTargets: [],
      rightTargets: [],
    };
  if (!touching.length) {
    const onlyBlankOrComment =
      range(startLeft, deleteCount).every((line) => isBlankOrComment(model.leftLines[line] ?? "")) &&
      range(startRight, addCount).every((line) => isBlankOrComment(model.rightLines[line] ?? ""));
    if (onlyBlankOrComment)
      return {
        title: "Edit comments or blank lines",
        detail: "No node or relationship changes meaning.",
        confidence: "confirmed",
        leftTargets: [],
        rightTargets: [],
      };
    return {
      title: "Reorder or reformat node lines",
      detail:
        "The nodes keep their meaning; their lines are moved or rewritten (for example indentation or spacing). Where the other side of a move is in another change, apply them together.",
      confidence: deleteCount > 0 && addCount > 0 ? "confirmed" : "probable",
      leftTargets: [],
      rightTargets: [],
    };
  }
  const whole = (change: TreeChange) => [...change.leftLines].every(inLeft) && [...change.rightLines].every(inRight);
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
    title: touching.length === 1 ? `${touching[0]!.title}${part ? ` (part ${part})` : ""}` : summarize(touching),
    detail: [touching.length === 1 ? touching[0]!.detail : `${listed.join("; ")}${extra}.`, ...notes].join(" "),
    confidence: split || scoped || touching.some((change) => change.probable) ? "probable" : "confirmed",
    ...(touching.length === 1 && !split && !scoped && touching[0]!.probable ? { rename: true as const } : {}),
    leftTargets: touching.flatMap((change) => change.leftTargets),
    rightTargets: touching.flatMap((change) => change.rightTargets),
  };
}
