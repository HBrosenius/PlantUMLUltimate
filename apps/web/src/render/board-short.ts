/**
 * A board that draws only the title of each card: the first line of its text, its label and a mark when there is more.
 * The text left out, and the sub-items, are read and edited in the side panel. Only what is drawn is shortened; the
 * source, copying and saving never are. Two views of the same cut have to agree, because the picture is matched to the
 * board by the words in it: `shortenLines` gives the engine its lines, `shortenBoard` the board those lines draw.
 * Every node keeps its id from the full source, so selecting and dragging still name the right card.
 */
import { parseKanban, type KanbanBoard } from "@plantuml-studio/diagram-kanban";

/** What follows a title that has more behind it. */
export const MORE = "…";

/** The first line of a node whose text has several lines: its marker, colour and `:`, and then the first line. */
const MULTI_LINE = /^(\s*(?:\*+|\++|-+)_?(?:\([A-Za-z_][\w-]*\))?(?:\[#[\w-]+\])?_?)\s*:(.*)$/;

/** The cards that are cut, and the title each one is drawn with. */
function titles(board: KanbanBoard): Map<string, string> {
  const nodes = new Map(board.tree.nodes.map((node) => [node.id, node]));
  const cut = new Map<string, string>();
  for (const column of board.columns)
    for (const card of column.cards) {
      const lines = card.text.split("\n");
      // A card that is only a label has no title to show. A node in Markdown form can't be rewritten line by line.
      if (!card.text || nodes.get(card.id)?.markdown || (lines.length < 2 && !card.subItems.length)) continue;
      cut.set(card.id, `${lines[0]!.trimEnd()} ${MORE}`);
    }
  return cut;
}

/** The board as it is drawn: the cut cards with their title only and no sub-items. */
export function shortenBoard(board: KanbanBoard, titlesOnly: boolean): KanbanBoard {
  const cut = titlesOnly ? titles(board) : new Map<string, string>();
  if (!cut.size) return board;
  const dropped = new Set<string>();
  for (const column of board.columns)
    for (const card of column.cards) if (cut.has(card.id)) for (const sub of card.subItems) dropped.add(sub.id);
  return {
    ...board,
    columns: board.columns.map((column) => ({
      ...column,
      cards: column.cards.map((card) => (cut.has(card.id) ? { ...card, text: cut.get(card.id)!, subItems: [] } : card)),
    })),
    tree: {
      ...board.tree,
      nodes: board.tree.nodes
        .filter((node) => !dropped.has(node.id))
        .map((node) => (cut.has(node.id) ? { ...node, label: cut.get(node.id)! } : node)),
    },
  };
}

/** The engine's lines for the same cut, and for each of them the index of the line it came from. */
export function shortenLines(lines: readonly string[]): { lines: string[]; from: number[] } | undefined {
  const text = lines.join("\n");
  let board: KanbanBoard;
  try {
    board = parseKanban(text);
  } catch {
    return undefined;
  }
  const cut = titles(board);
  if (!cut.size) return undefined;
  const starts: number[] = [];
  let at = 0;
  for (const line of lines) {
    starts.push(at);
    at += line.length + 1;
  }
  const lineOf = (offset: number) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (starts[middle]! <= offset) low = middle;
      else high = middle - 1;
    }
    return low;
  };
  const result: string[] = [];
  const from: number[] = [];
  let next = 0;
  // In the order of the source, which a column on the left side is not drawn in.
  const cards = board.columns
    .flatMap((column) => column.cards)
    .filter((card) => cut.has(card.id))
    .sort((a, b) => a.sourceRange.from - b.sourceRange.from);
  for (const card of cards) {
    const first = lineOf(card.sourceRange.from);
    const end = card.subtreeRange.to;
    const last = lineOf(end > card.subtreeRange.from && text[end - 1] === "\n" ? end - 1 : end);
    if (first < next) continue;
    for (let index = next; index < first; index += 1) {
      result.push(lines[index]!);
      from.push(index);
    }
    // The title is written as a node of one line: the `:` that opens a text of several lines is dropped.
    const label = card.label ? ` <<${card.label}>>` : "";
    const opened = MULTI_LINE.exec(lines[first]!);
    result.push(
      card.text.includes("\n")
        ? opened
          ? `${opened[1]} ${opened[2]!.trim()} ${MORE}${label}`
          : `${lines[first]!.trimEnd()} ${MORE}`
        : /\s*<<[^<>]*>>\s*$/.test(lines[first]!)
          ? lines[first]!.replace(/\s*(<<[^<>]*>>)\s*$/, ` ${MORE} $1`)
          : `${lines[first]!.trimEnd()} ${MORE}`,
    );
    from.push(first);
    next = last + 1;
  }
  for (let index = next; index < lines.length; index += 1) {
    result.push(lines[index]!);
    from.push(index);
  }
  return { lines: result, from };
}

/**
 * Said with an error of the engine when a board is too large and still shows everything, so the person knows what
 * to try. Undefined when the error is not about size or the cards are already short.
 */
export function sizeHint(error: string, source: string, titlesOnly: boolean): string | undefined {
  if (titlesOnly || !/@startkanban/i.test(source)) return undefined;
  if (!/too (?:large|big)|exceed|4096|dimension|limit|size/i.test(error)) return undefined;
  return "This board is too large to draw. Show card titles only (More ▸ Show card titles only) to make it smaller.";
}
