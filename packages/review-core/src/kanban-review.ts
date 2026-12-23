import { parseKanban, visualColumns, type KanbanBoard, type KanbanColumn } from "@plantuml-studio/diagram-kanban";
import type { WbsNode } from "@plantuml-studio/diagram-wbs";
import type { TextRange } from "@plantuml-studio/language-core";
import {
  inOrder,
  matchCards,
  matchColumns,
  matchSubItems,
  slotsOf,
  type CardSlot,
  type ColumnSlot,
  type SubSlot,
} from "./kanban-match";
import type { ReviewHunk } from "./kind-review";
import { nodeLines, type BoardLines } from "./kanban-depends";
import { drawnName, plainLine, shortened, shortName } from "./kanban-names";
import {
  describeLineHunk,
  finishModel,
  isScoped,
  MAX_ITEMS,
  plural,
  quote,
  rangeLineSet,
  scanSource,
  type ChangeVerb,
  type LineChange,
  type LineReviewModel,
  type ScannedSource,
} from "./review-hunk";
import { settingsOf, type TreeReviewTarget } from "./tree-review";
import type { VersionDiffLine } from "./version-diff";
import { breakdownStartKind } from "./diagram-kind";

/**
 * Semantic review of two Kanban boards, in board words: cards, columns, limits, sub-items. A board's lines are WBS
 * lines, so what cannot be read as a board is left to the WBS review. One side may be `@startwbs`: the diagram was
 * turned into a board, or back.
 */

export interface KanbanReviewModel extends LineReviewModel<TreeReviewTarget> {
  /**
   * Lines of one item that the line diff removes in one place and adds in another, whether or not the item itself
   * changed. Groups that hold the two ends must be applied together.
   */
  ties: Array<{ leftLines: Set<number>; rightLines: Set<number> }>;
  /** Where every column, card and sub-item line of both boards belongs. */
  board: BoardLines;
}

interface Side extends ScannedSource {
  board: KanbanBoard;
  nodes: Map<string, WbsNode>;
  root: WbsNode;
}

function openSide(source: string): Side | undefined {
  const scanned = scanSource(source);
  if (!scanned) return undefined;
  let board: KanbanBoard;
  try {
    board = parseKanban(source);
  } catch {
    return undefined;
  }
  const { nodes, roots, diagnostics } = board.tree;
  if (roots.length !== 1 || nodes[0]?.depth !== 1 || nodes.length > MAX_ITEMS) return undefined;
  const broken = ["missing-end", "missing-parent", "unclosed-text"];
  if (diagnostics.some((item) => broken.includes(item.code!))) return undefined;
  scanned.lines.forEach((line, index) => {
    const word = line.trim().toLowerCase();
    if (["@startwbs", "@endwbs", "@startkanban", "@endkanban"].some((tag) => word.startsWith(tag)))
      scanned.recognized.add(index);
  });
  const ranges = [...nodes.map((node) => node.sourceRange), ...settingsOf(board.tree).flatMap((item) => item.ranges)];
  for (const range of ranges) for (const line of rangeLineSet(scanned, range)) scanned.recognized.add(line);
  return { ...scanned, board, root: roots[0]!, nodes: new Map(nodes.map((node) => [node.id, node])) };
}

/**
 * The board look as "Copy with board look" writes it into a WBS: its line numbers, or none. Known by what only the
 * look has together, as the text itself belongs to the renderer.
 */
function boardLookLines(side: Side): number[] {
  const first = side.lines.findIndex((line) => line.trim() === "<style>");
  const last = side.lines.findIndex((line, index) => index > first && line.trim() === "</style>");
  if (first < 0 || last < 0) return [];
  const body = side.lines.slice(first, last).map((line) => line.trim());
  const signs = ["wbsDiagram {", "MaximumWidth 170", ".blocked {", ".high {", ".done {"];
  if (!signs.every((sign) => body.includes(sign))) return [];
  return Array.from({ length: last - first + 1 }, (_, offset) => first + offset);
}

const isMarked = (root: WbsNode) =>
  /kanban/i.test(`${root.stereotype ?? ""} ${/^<<.*>>$/.test(root.label) ? root.label : ""}`);
const target = (id: string, text: string): TreeReviewTarget => ({ kind: "tree-node", id, label: drawnName(text) });
const named = (text: string, noun = "card") => (shortName(text) ? quote(shortName(text)) : `without a text (${noun})`);
const cardName = (slot: CardSlot) =>
  shortName(slot.card.text)
    ? quote(shortName(slot.card.text))
    : slot.card.label
      ? `labelled ${slot.card.label}`
      : "without a text";
const columnName = (column: KanbanColumn) => shortName(column.name) || "a column without a name";

/** "a", "a and b" or "a, b and c". */
const joined = (parts: readonly string[]) =>
  parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)!}` : parts[0]!;

function labelWords(before: string | undefined, after: string | undefined): string | undefined {
  if (before === after) return undefined;
  if (!after) return `no longer marked as ${before!}`;
  return before ? `marked as ${after} instead of ${before}` : `marked as ${after}`;
}

/** `#pink` is said as "pink"; a hex value keeps its `#`. */
const colourName = (value: string | undefined) =>
  value === undefined || /^#[0-9a-f]{3,8}$/i.test(value) ? value : value.replace(/^#/, "");

function colourWords(from: string | undefined, to: string | undefined): string | undefined {
  const before = colourName(from);
  const after = colourName(to);
  if (before === after) return undefined;
  if (!after) return `colour removed (was ${before!})`;
  return before ? `colour changed from ${before} to ${after}` : `coloured ${after}`;
}

/** Link, icon, text colour, alias and box, which have no board words of their own. */
function otherWords(before: WbsNode, after: WbsNode): string | undefined {
  const changed = [
    before.link !== after.link && "link",
    before.icon !== after.icon && "icon",
    before.textColor !== after.textColor && "text colour",
    before.alias !== after.alias && "alias",
    Boolean(before.boxless) !== Boolean(after.boxless) && "box",
  ].filter((item): item is string => Boolean(item));
  return changed.length ? `${joined(changed)} changed` : undefined;
}

/** The first line that differs, before and after. */
function textDifference(before: string, after: string): string {
  const a = before.split("\n");
  const b = after.split("\n");
  let at = 0;
  while (at < a.length && at < b.length && a[at] === b[at]) at += 1;
  const show = (line: string | undefined) =>
    line === undefined ? "no line" : quote(shortened(plainLine(line)) || line.trim());
  return `${show(a[at])} → ${show(b[at])}`;
}

export function buildKanbanReview(
  leftSource: string,
  rightSource: string,
  diff: readonly VersionDiffLine[],
): KanbanReviewModel | undefined {
  const left = openSide(leftSource);
  const right = openSide(rightSource);
  if (!left || !right) return undefined;
  const from = breakdownStartKind(leftSource);
  const to = breakdownStartKind(rightSource);
  const converted = from && to && from !== to ? to : undefined;
  const changedLeft = new Set<number>();
  const changedRight = new Set<number>();
  for (const line of diff) {
    if (line.kind === "removed") changedLeft.add(line.leftNumber! - 1);
    else if (line.kind === "added") changedRight.add(line.rightNumber! - 1);
    else {
      // An unchanged line inside a joined group never makes that group unclassified.
      left.recognized.add(line.leftNumber! - 1);
      right.recognized.add(line.rightNumber! - 1);
    }
  }
  const changes: LineChange<TreeReviewTarget>[] = [];
  const wholeBoard = (): [TextRange[], TextRange[]] => [[left.root.subtreeRange], [right.root.subtreeRange]];

  /**
   * Records a change. `ranges` are the item's own lines. The line diff can leave them alone (it moved a column
   * line instead, or took another of two equal lines), so then the lines of `around` are used, nearest first, and
   * at last the whole board.
   */
  const add = (change: {
    verb: ChangeVerb;
    noun: string;
    title: string;
    detail?: string;
    ranges: [TextRange[], TextRange[]];
    around?: Array<[TextRange[], TextRange[]]>;
    targets: [TreeReviewTarget[], TreeReviewTarget[]];
    probable?: boolean;
  }) => {
    const lines = (side: Side, ranges: readonly TextRange[]) =>
      new Set(ranges.flatMap((range) => [...rangeLineSet(side, range)]));
    let leftLines = lines(left, change.ranges[0]);
    let rightLines = lines(right, change.ranges[1]);
    const untouched = () =>
      ![...leftLines].some((line) => changedLeft.has(line)) && ![...rightLines].some((line) => changedRight.has(line));
    for (const [a, b] of [...(change.around ?? []), wholeBoard()]) {
      if (!untouched()) break;
      leftLines = lines(left, a);
      rightLines = lines(right, b);
    }
    changes.push({
      verb: change.verb,
      noun: change.noun,
      title: change.title,
      detail: change.detail ?? `${change.title}.`,
      leftLines,
      rightLines,
      scoped: isScoped(left, leftLines) || isScoped(right, rightLines),
      ...(change.probable ? { probable: true } : {}),
      leftTargets: change.targets[0],
      rightTargets: change.targets[1],
    });
  };

  const before = slotsOf(visualColumns(left.board));
  const after = slotsOf(visualColumns(right.board));
  matchColumns(before.columns, after.columns);
  matchCards(before.columns, before.cards, after.cards);
  const untouchedLeft = (range: TextRange) => ![...rangeLineSet(left, range)].some((line) => changedLeft.has(line));

  // The board itself: the title line and the settings around the columns.
  const boardTargets: [TreeReviewTarget[], TreeReviewTarget[]] = [
    [target(left.root.id, left.board.title)],
    [target(right.root.id, right.board.title)],
  ];
  const rootRanges: [TextRange[], TextRange[]] = [[left.root.sourceRange], [right.root.sourceRange]];
  if (converted) {
    // The start and end lines, the title line when its mark goes or comes, and the board look on the WBS side.
    const lines = (side: Side) => {
      const own = side.lines.flatMap((line, index) =>
        /^\s*@(?:start|end)(?:wbs|kanban)\b/i.test(line) ? [index] : [],
      );
      const root = isMarked(side.root) ? rangeLineSet(side, side.root.sourceRange) : [];
      return new Set([...own, ...root, ...boardLookLines(side)]);
    };
    const leftLines = lines(left);
    const rightLines = lines(right);
    for (const line of boardLookLines(left)) left.recognized.add(line);
    for (const line of boardLookLines(right)) right.recognized.add(line);
    const title = converted === "kanban" ? CONVERTED : "Converted to a WBS";
    changes.push({
      verb: "changed",
      noun: "diagram",
      title,
      detail:
        converted === "kanban"
          ? `${title}: the diagram now starts with @startkanban and is drawn as a board.`
          : `${title}: the diagram now starts with @startwbs and is drawn as a tree.`,
      leftLines,
      rightLines,
      scoped: false,
      leftTargets: boardTargets[0],
      rightTargets: boardTargets[1],
    });
  }
  const titleChanged = left.board.title !== right.board.title;
  const rootStyle = [colourWords(left.root.color, right.root.color), otherWords(left.root, right.root)].filter(
    (item): item is string => item !== undefined,
  );
  if (titleChanged || rootStyle.length) {
    const before = left.board.title;
    const after = right.board.title;
    const words = [
      ...(titleChanged
        ? [
            !before
              ? `Board title ${named(after, "board")} added`
              : !after
                ? `Board title ${named(before, "board")} removed`
                : `Board title changed: ${named(before, "board")} → ${named(after, "board")}`,
          ]
        : []),
      ...(rootStyle.length ? [`Board title line: ${joined(rootStyle)}`] : []),
    ];
    add({
      verb: "changed",
      noun: "board",
      title: words.join("; "),
      ranges: rootRanges,
      targets: boardTargets,
    });
  }
  const oldSettings = settingsOf(left.board.tree);
  const newSettings = settingsOf(right.board.tree);
  const settingNames = [...oldSettings, ...newSettings].map((item) => item.name);
  for (const name of settingNames.filter((item, index) => settingNames.indexOf(item) === index)) {
    const a = oldSettings.find((item) => item.name === name);
    const b = newSettings.find((item) => item.name === name);
    if (a?.value === b?.value) continue;
    add({
      verb: !a ? "added" : !b ? "removed" : "changed",
      noun: "setting",
      title: !a
        ? `Set ${name} ${quote(b!.value)}`
        : !b
          ? `Remove ${name} ${quote(a.value)}`
          : `Change ${name} ${quote(a.value)} → ${quote(b.value)}`,
      ranges: [a?.ranges ?? [], b?.ranges ?? []],
      targets: [[], []],
    });
  }

  // Columns.
  const columnTarget = (side: Side, column: KanbanColumn) => target(column.id, side.nodes.get(column.id)!.label);
  const stayed = before.columns.filter((item) => item.pair);
  const keptColumns = inOrder(
    stayed.map((item) => item.pair!.index),
    stayed.map((item) => untouchedLeft(item.column.sourceRange)),
  );
  const movedColumns = new Set(stayed.filter((_, index) => !keptColumns.has(index)));
  const withCards = (column: KanbanColumn) =>
    column.cards.length ? ` with ${plural(column.cards.length, "card")}` : "";
  for (const item of before.columns) {
    if (item.pair) continue;
    add({
      verb: "removed",
      noun: "column",
      title: `Column ${quote(columnName(item.column))} removed${withCards(item.column)}`,
      ranges: [[item.column.subtreeRange], []],
      targets: [[columnTarget(left, item.column)], []],
    });
  }
  for (const item of after.columns) {
    const old: ColumnSlot | undefined = item.pair;
    const column = item.column;
    if (!old) {
      add({
        verb: "added",
        noun: "column",
        title: `Column ${quote(columnName(column))} added${withCards(column)}`,
        ranges: [[], [column.subtreeRange]],
        targets: [[], [columnTarget(right, column)]],
      });
      continue;
    }
    const was = old.column;
    const moved = movedColumns.has(old);
    const renamed = was.name !== column.name;
    const limit =
      was.limit === column.limit
        ? undefined
        : was.limit === undefined
          ? `limit ${column.limit!} added`
          : column.limit === undefined
            ? `limit ${was.limit} removed`
            : `limit changed from ${was.limit} to ${column.limit}`;
    const fields = [
      ...(renamed ? [`renamed to ${quote(columnName(column))}`] : []),
      ...(moved ? ["moved"] : []),
      ...[
        labelWords(was.label, column.label),
        colourWords(was.color, column.color),
        otherWords(left.nodes.get(was.id)!, right.nodes.get(column.id)!),
      ].filter((word): word is string => word !== undefined),
    ];
    if (!fields.length && !limit) continue;
    const name = quote(columnName(was));
    const next = after.columns[item.index + 1];
    const title = fields.length
      ? `Column ${name} ${joined([...fields, ...(limit ? [limit] : [])])}`
      : `Column ${name}: ${limit!}`;
    add({
      verb: moved ? "moved" : renamed ? "renamed" : "changed",
      noun: "column",
      title,
      detail: moved
        ? `${title}. It is now ${next ? `before ${quote(columnName(next.column))}` : "the last column"}.`
        : `${title}.`,
      ranges: moved ? [[was.subtreeRange], [column.subtreeRange]] : [[was.sourceRange], [column.sourceRange]],
      targets: [[columnTarget(left, was)], [columnTarget(right, column)]],
      probable: Boolean(item.guessed),
    });
  }

  // Cards. Within a column, only the cards that changed their order against the others have moved.
  const reordered = new Set<CardSlot>();
  const stayers = new Map<ColumnSlot, CardSlot[]>();
  for (const card of before.cards) {
    if (card.pair && card.home.pair === card.pair.home)
      stayers.set(card.home, [...(stayers.get(card.home) ?? []), card]);
  }
  for (const cards of stayers.values()) {
    const kept = inOrder(
      cards.map((card) => card.pair!.index),
      cards.map((card) => untouchedLeft(card.card.sourceRange)),
    );
    cards.forEach((card, index) => {
      if (!kept.has(index)) reordered.add(card);
    });
  }
  for (const card of before.cards) {
    if (card.pair || !card.home.pair) continue;
    add({
      verb: "removed",
      noun: "card",
      title: `Card ${cardName(card)} removed from ${columnName(card.home.column)}`,
      ranges: [[card.card.subtreeRange], []],
      around: [[[card.home.column.subtreeRange], [card.home.pair.column.subtreeRange]]],
      targets: [[target(card.card.id, card.card.text)], []],
    });
  }
  for (const card of after.cards) {
    const old: CardSlot | undefined = card.pair;
    if (!old) {
      if (card.home.pair)
        add({
          verb: "added",
          noun: "card",
          title: `Card ${cardName(card)} added to ${columnName(card.home.column)}`,
          ranges: [[], [card.card.subtreeRange]],
          around: [[[card.home.pair.column.subtreeRange], [card.home.column.subtreeRange]]],
          targets: [[], [target(card.card.id, card.card.text)]],
        });
      continue;
    }
    const was = old.card;
    const now = card.card;
    const across = old.home.pair !== card.home;
    const within = reordered.has(old);
    const renamed = shortName(was.text) !== shortName(now.text);
    const fields = [
      ...(across ? [`moved from ${columnName(old.home.column)} to ${columnName(card.home.column)}`] : []),
      ...(within ? [`moved within ${columnName(card.home.column)}`] : []),
      ...(renamed ? [`changed to ${named(now.text)}`] : []),
      ...[
        labelWords(was.label, now.label),
        colourWords(was.color, now.color),
        otherWords(left.nodes.get(was.id)!, right.nodes.get(now.id)!),
      ].filter((word): word is string => word !== undefined),
    ];
    const textOnly = !renamed && was.text !== now.text;
    if (!fields.length && !textOnly) continue;
    const moved = across || within;
    const all = [...fields, ...(textOnly ? ["text changed"] : [])];
    const title =
      !fields.length && textOnly ? `Card ${cardName(old)}: text changed` : `Card ${cardName(old)} ${joined(all)}`;
    const next = after.cards.find((other) => other.home === card.home && other.index === card.index + 1);
    const notes = [
      ...(was.text !== now.text ? [`Text: ${textDifference(was.text, now.text)}.`] : []),
      ...(moved ? [next ? `It is now above ${cardName(next)}.` : "It is now the last card."] : []),
      ...(card.guessed ? ["The text differs, so this is taken to be the same card."] : []),
    ];
    // Both columns on both sides: the diff may show the move as one column line moving past the card.
    const header = (slot: ColumnSlot | undefined) => (slot ? [slot.column.sourceRange] : []);
    const headers: [TextRange[], TextRange[]] = [
      [...header(old.home), ...header(card.home.pair)],
      [...header(card.home), ...header(old.home.pair)],
    ];
    const columns: [TextRange[], TextRange[]] = [[old.home.column.subtreeRange], [card.home.column.subtreeRange]];
    add({
      verb: moved ? "moved" : "changed",
      noun: "card",
      title,
      detail: [`${title}.`, ...notes].join(" "),
      ranges: moved ? [[was.subtreeRange], [now.subtreeRange]] : [[was.sourceRange], [now.sourceRange]],
      around: across ? [headers, columns] : [columns],
      targets: [[target(was.id, was.text)], [target(now.id, now.text)]],
      probable: Boolean(card.guessed),
    });
  }

  // Sub-items of cards that are on both sides.
  const subs = matchSubItems(before.cards);
  const subTarget = (slot: SubSlot) => target(slot.item.id, slot.item.text);
  const subName = (slot: SubSlot) => named(slot.item.text, "sub-item");
  const staying = new Map<CardSlot, SubSlot[]>();
  for (const slot of subs.left) {
    if (slot.pair && slot.card.pair === slot.pair.card)
      staying.set(slot.card, [...(staying.get(slot.card) ?? []), slot]);
  }
  const shuffled = new Set<SubSlot>();
  for (const items of staying.values()) {
    const kept = inOrder(
      items.map((slot) => slot.pair!.index),
      items.map((slot) => untouchedLeft(slot.item.sourceRange)),
    );
    items.forEach((slot, index) => {
      if (!kept.has(index)) shuffled.add(slot);
    });
  }
  for (const slot of subs.left) {
    if (slot.pair) continue;
    add({
      verb: "removed",
      noun: "sub-item",
      title: `Sub-item ${subName(slot)} removed from card ${cardName(slot.card)}`,
      ranges: [[slot.item.sourceRange], []],
      targets: [[subTarget(slot)], []],
    });
  }
  for (const slot of subs.right) {
    const old: SubSlot | undefined = slot.pair;
    if (!old) {
      add({
        verb: "added",
        noun: "sub-item",
        title: `Sub-item ${subName(slot)} added to card ${cardName(slot.card)}`,
        ranges: [[], [slot.item.sourceRange]],
        targets: [[], [subTarget(slot)]],
      });
      continue;
    }
    const across = old.card.pair !== slot.card;
    const changed = old.item.text !== slot.item.text;
    const fields = [
      ...(across ? [`moved from card ${cardName(old.card)} to card ${cardName(slot.card)}`] : []),
      ...(changed ? [`changed to ${subName(slot)}`] : []),
      ...(shuffled.has(old) ? ["moved"] : []),
      ...(old.item.level !== slot.item.level ? ["changed level"] : []),
    ];
    if (!fields.length) continue;
    const where = across ? "" : ` of card ${cardName(slot.card)}`;
    add({
      verb: across || shuffled.has(old) ? "moved" : "changed",
      noun: "sub-item",
      title: `Sub-item ${subName(old)}${where} ${joined(fields)}`,
      ranges: [[old.item.sourceRange], [slot.item.sourceRange]],
      around: [[[old.card.card.subtreeRange], [slot.card.card.subtreeRange]]],
      targets: [[subTarget(old)], [subTarget(slot)]],
      probable: Boolean(slot.guessed),
    });
  }

  const pairs: Array<[TextRange, TextRange]> = [
    ...before.columns.flatMap((item): Array<[TextRange, TextRange]> =>
      item.pair ? [[item.column.sourceRange, item.pair.column.sourceRange]] : [],
    ),
    ...before.cards.flatMap((item): Array<[TextRange, TextRange]> =>
      item.pair ? [[item.card.sourceRange, item.pair.card.sourceRange]] : [],
    ),
    ...subs.left.flatMap((item): Array<[TextRange, TextRange]> =>
      item.pair ? [[item.item.sourceRange, item.pair.item.sourceRange]] : [],
    ),
  ];
  const lineMatch = new Map(
    pairs.flatMap(([a, b]) => {
      const theirs = [...rangeLineSet(right, b)];
      return [...rangeLineSet(left, a)].flatMap((line, at): Array<[number, number]> =>
        theirs[at] === undefined ? [] : [[line, theirs[at]!]],
      );
    }),
  );
  // One key for an item and the item it was matched with.
  const keys = new Map(
    [
      [left.root, right.root],
      ...before.columns.flatMap((item) => (item.pair ? [[item.column, item.pair.column]] : [])),
      ...before.cards.flatMap((item) => (item.pair ? [[item.card, item.pair.card]] : [])),
      ...subs.left.flatMap((item) => (item.pair ? [[item.item, item.pair.item]] : [])),
    ].map(([a, b]): [string, string] => [b!.id, a!.id]),
  );
  return {
    ...finishModel(changes, left, right, diff),
    ties: tiesOf(lineMatch, diff),
    board: {
      left: nodeLines(left, left.board.tree.nodes, (id) => id),
      right: nodeLines(right, right.board.tree.nodes, (id) => keys.get(id) ?? `new ${id}`),
      leftComments: left.comments,
      rightComments: right.comments,
    },
  };
}

/**
 * Follows every removed line of a matched item to where its partner was added. Among equal lines the diff may keep
 * the line of another item, and then the partner is that item's: the chain goes on until it reaches an added line.
 */
function tiesOf(lineMatch: ReadonlyMap<number, number>, diff: readonly VersionDiffLine[]): KanbanReviewModel["ties"] {
  const keptAs = new Map<number, number>();
  const removed: number[] = [];
  const added = new Set<number>();
  for (const line of diff) {
    if (line.kind === "removed") removed.push(line.leftNumber! - 1);
    else if (line.kind === "added") added.add(line.rightNumber! - 1);
    else keptAs.set(line.rightNumber! - 1, line.leftNumber! - 1);
  }
  return removed.flatMap((start) => {
    let line = lineMatch.get(start);
    const seen = new Set<number>();
    while (line !== undefined && keptAs.has(line) && !seen.has(line)) {
      seen.add(line);
      line = lineMatch.get(keptAs.get(line)!);
    }
    return line !== undefined && added.has(line) ? [{ leftLines: new Set([start]), rightLines: new Set([line]) }] : [];
  });
}

const CONVERTED = "Converted to a Kanban board";

export function describeKanbanHunk(model: KanbanReviewModel, hunk: ReviewHunk) {
  const described = describeLineHunk(
    model,
    {
      itemNoun: "board item",
      understood: "columns, cards, sub-items or settings",
      diagram: "board",
      reorder: "Reorder or reformat board lines",
    },
    hunk.startLeft,
    hunk.deleteCount,
    hunk.startRight,
    hunk.replacement.length,
    hunk.more,
  );
  // The conversion comes first in the model, so it also leads the detail of a change that holds more.
  const mixed = described.detail.startsWith(`${CONVERTED}:`) || described.detail.startsWith(`${CONVERTED};`);
  return mixed && !described.title.startsWith(CONVERTED)
    ? { ...described, title: `${CONVERTED}, with other changes` }
    : described;
}
