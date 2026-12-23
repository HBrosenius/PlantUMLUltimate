import type { WbsNode } from "@plantuml-studio/diagram-wbs";
import type { ReviewHunk } from "./kind-review";
import { rangeLineSet, type ScannedSource } from "./review-hunk";
import type { VersionDiffLine } from "./version-diff";

/**
 * Which changes of a board cannot be applied without each other. Any set of ticked groups gives a text made of the
 * unchanged lines, the new lines of ticked groups and the old lines of the others. Groups are tied whenever some
 * such text would hang a card, sub-item or text line under another item than both boards do, or cut an item apart.
 * No module-level Set or Map, so that the module stays in the lazy review chunk.
 */

/** A line of a column, card or sub-item. `key` is the same for an item and the one it was matched with. */
export interface NodeLine {
  key: string;
  parent: string | undefined;
  depth: number;
  /** The line with the marker. The others continue a `:...;` text. */
  start: boolean;
  multiline: boolean;
}

export function nodeLines(
  side: ScannedSource,
  nodes: Iterable<WbsNode>,
  keyOf: (id: string) => string,
): Map<number, NodeLine> {
  const found = new Map<number, NodeLine>();
  for (const node of nodes) {
    const lines = [...rangeLineSet(side, node.sourceRange)];
    for (const [at, line] of lines.entries())
      found.set(line, {
        key: keyOf(node.id),
        parent: node.parentId === undefined ? undefined : keyOf(node.parentId),
        depth: node.depth,
        start: at === 0,
        multiline: lines.length > 1,
      });
  }
  return found;
}

export interface BoardLines {
  left: Map<number, NodeLine>;
  right: Map<number, NodeLine>;
  leftComments: ReadonlySet<number>;
  rightComments: ReadonlySet<number>;
}

interface Entry {
  left: NodeLine | undefined;
  right: NodeLine | undefined;
  /** The group that changes the line; an unchanged line has none. */
  group: number | undefined;
  removed: boolean;
}

/** More groups than this around one line are tied without trying every choice of them. */
const MAX_VARIABLES = 8;

/**
 * Ties groups (by their number in the line diff) with `union` until every choice of the tied groups is sound.
 * `find` names the set a group is in.
 */
export function tieDependencies(
  diff: readonly VersionDiffLine[],
  hunks: readonly ReviewHunk[],
  board: BoardLines,
  find: (group: number) => number,
  union: (groups: readonly number[]) => void,
): void {
  let group = -1;
  const entries = diff.map((line, at): Entry => {
    if (line.kind !== "equal" && (at === 0 || diff[at - 1]!.kind === "equal")) group += 1;
    return {
      left: line.kind === "added" ? undefined : board.left.get(line.leftNumber! - 1),
      right: line.kind === "removed" ? undefined : board.right.get(line.rightNumber! - 1),
      group: line.kind === "equal" ? undefined : group,
      removed: line.kind === "removed",
    };
  });
  tieBlocks(diff, entries, board, union);
  const everything = hunks.map((_, index) => index);
  for (let again = hunks.length > 1; again;) {
    again = false;
    entries.forEach((entry, at) => {
      const tie = conflictAt(entries, at, find);
      if (!tie) return;
      const merge = new Set(tie.map(find)).size > 1 ? tie : everything;
      if (new Set(merge.map(find)).size < 2) return;
      union(merge);
      again = true;
    });
  }
}

/** A text over several lines, and a comment over several lines, must come or go whole. */
function tieBlocks(
  diff: readonly VersionDiffLine[],
  entries: readonly Entry[],
  board: BoardLines,
  union: (groups: readonly number[]) => void,
): void {
  const blocks = new Map<string, number[]>();
  const join = (name: string, group: number | undefined) => {
    if (group === undefined) return;
    const found = blocks.get(name);
    if (found) found.push(group);
    else blocks.set(name, [group]);
  };
  // Comment runs are numbered per side; a line outside comments ends the run.
  const runs = { left: 0, right: 0 };
  diff.forEach((line, at) => {
    const entry = entries[at]!;
    for (const side of ["left", "right"] as const) {
      const number = side === "left" ? line.leftNumber : line.rightNumber;
      if (number === undefined) continue;
      if ((side === "left" ? board.leftComments : board.rightComments).has(number - 1))
        join(`${side} comment ${runs[side]}`, entry.group);
      else runs[side] += 1;
      const node = entry[side];
      if (!node) continue;
      const other = entry[side === "left" ? "right" : "left"];
      // An unchanged first line belongs to an item on each side: both items' changed lines go together.
      if (node.multiline) join(node.key, entry.group);
      if (node.multiline && other && entry.group === undefined && other.key !== node.key)
        for (const rest of entries)
          if (rest.group !== undefined && (rest.left?.key === other.key || rest.right?.key === other.key))
            join(node.key, rest.group);
    }
  });
  for (const groups of blocks.values()) union(groups);
}

/** The groups to tie because the line can land under the wrong item, or none. */
function conflictAt(entries: readonly Entry[], at: number, find: (group: number) => number): number[] | undefined {
  const entry = entries[at]!;
  const node = entry.removed ? entry.left : entry.right;
  if (!node) return undefined;
  const changed = entry.group !== undefined;
  // An unchanged line that is an item on one board only (commented out, say) has no place to check.
  if (!changed && !entry.left) return undefined;
  const limit = node.start ? node.depth : Infinity;
  const candidates: Array<{ key: string | undefined; variable?: number; added: boolean }> = [];
  const groups = changed ? [entry.group!] : [];
  for (let back = at - 1; back >= 0; back -= 1) {
    const other = entries[back]!;
    const found = other.removed ? other.left : (other.right ?? other.left);
    if (!found?.start || found.depth >= limit) continue;
    if (other.group === undefined) {
      const same = other.left && other.right && other.left.key === other.right.key;
      candidates.push({ key: same ? found.key : undefined, added: false });
      break;
    }
    groups.push(other.group);
    candidates.push({ key: found.key, variable: find(other.group), added: !other.removed });
  }
  const variables = [...new Set(groups.map(find))];
  if (variables.length > MAX_VARIABLES) return groups;
  const own = changed ? find(entry.group!) : undefined;
  // A continuation line belongs to its own item; a first line to the item above it.
  const wanted = (side: NodeLine) => (node.start ? side.parent : side.key);
  for (let choice = 0; choice < 1 << variables.length; choice += 1) {
    const ticked = (variable: number) => Boolean(choice & (1 << variables.indexOf(variable)));
    if (own !== undefined && ticked(own) === entry.removed) continue;
    let expected: string | undefined;
    if (changed) expected = wanted(node);
    else if (wanted(entry.left!) === wanted(entry.right!)) expected = wanted(node);
    else if (variables.length === 1) expected = wanted(ticked(variables[0]!) ? entry.right! : entry.left!);
    else return groups;
    const first = candidates.find((item) => item.variable === undefined || ticked(item.variable) === item.added);
    if ((first?.key ?? undefined) !== expected) return groups;
  }
  return undefined;
}
