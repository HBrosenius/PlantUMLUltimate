import type { MermaidLine, MermaidSource } from "./detect";
import type { FlowGraph, FlowNode, FlowSubgraph, LinkEnd, LinkStyle, Shape } from "./flowchart-model";
import { readLabel, safeComment } from "./flowchart-text";
import { Report } from "./types";

/** Single `-` and `.` only, between word characters, so that an arrow is never part of an id. */
const ID = /[\p{L}\p{M}\p{N}_]+(?:[-.](?![-.])[\p{L}\p{M}\p{N}_]+)*/uy;
const MAX_DEPTH = 50;
const MAX_NODES = 2000;
const MAX_EDGES = 4000;
/** A label or attribute block may span lines, but not the whole file. */
const MAX_SPAN = 4000;
const MAX_SPAN_LINES = 40;
const STYLES = "styles and colours were left out";

/** Opening bracket, the closers that end it and the shape; longer openers come first. */
const SHAPES: ReadonlyArray<readonly [string, readonly string[], Shape]> = [
  ["(((", [")))"], "doublecircle"],
  ["((", ["))"], "circle"],
  ["([", ["])"], "stadium"],
  ["[[", ["]]"], "subroutine"],
  ["[(", [")]"], "cylinder"],
  ["[/", ["/]", "\\]"], "other"],
  ["[\\", ["\\]", "/]"], "other"],
  ["{{", ["}}"], "other"],
  ["(-", ["-)"], "other"],
  ["{", ["}"], "diamond"],
  ["(", [")"], "round"],
  [">", ["]"], "other"],
  ["[", ["]"], "rect"],
];

const NAMED_SHAPES: ReadonlyArray<readonly [Shape, string]> = [
  ["rect", "rect proc process rectangle"],
  ["round", "rounded event"],
  ["stadium", "stadium terminal pill"],
  ["subroutine", "fr-rect subproc subprocess subroutine framed-rectangle"],
  ["cylinder", "cyl cylinder database db lin-cyl disk lined-cylinder datastore data-store"],
  ["circle", "circle circ sm-circ small-circle start fr-circ framed-circle stop"],
  ["doublecircle", "dbl-circ double-circle"],
  ["diamond", "diam diamond decision question"],
  ["document", "doc document docs documents st-doc stacked-document lin-doc lined-document tag-doc tagged-document"],
  ["queue", "das h-cyl horizontal-cylinder"],
  ["cloud", "cloud"],
];
const SHAPE_NAMES = new Map(NAMED_SHAPES.flatMap(([shape, names]) => names.split(" ").map((name) => [name, shape])));

interface Link {
  style: LinkStyle;
  head: LinkEnd;
  tail: LinkEnd;
  label: string;
  longer: boolean;
}

interface Ref {
  id: string;
  label?: string;
  shape?: Shape;
  styled: boolean;
  lost: string[];
}

const END_MARKS: Record<string, LinkEnd> = { ">": "arrow", "<": "arrow", o: "circle", x: "cross" };

export function parseFlowchart(source: MermaidSource, report: Report): FlowGraph {
  const lines: MermaidLine[] = [];
  for (const line of source.lines) {
    if (line.text.length > 2000) {
      report.dropped(line.number, line.text, "is longer than 2000 characters and was left out");
      lines.push({ number: line.number, text: "" });
    } else lines.push(line);
  }
  const text = lines.map((line) => line.text).join("\n");
  const starts: number[] = [];
  let offset = 0;
  for (const line of lines) {
    starts.push(offset);
    offset += line.text.length + 1;
  }
  /** Where each closing mark is, so that looking for one never walks the rest of the text. */
  const positions = (mark: string) => {
    const found: number[] = [];
    for (let at = text.indexOf(mark); at >= 0; at = text.indexOf(mark, at + 1)) found.push(at);
    return found;
  };
  const quotes = positions('"');
  const braces = positions("}");
  const directiveEnds = positions("}%%");

  const graph: FlowGraph = {
    nodes: new Map(),
    subgraphs: new Map(),
    edges: [],
    direction: "TB",
    directionLine: 0,
    tail: [],
  };
  const open: FlowSubgraph[] = [];
  const edgeIds = new Set<string>();
  let skippedBlocks = 0;
  let comments: string[] = [];
  let full = false;
  let at = 0;

  /** Index of the line that holds `position`. */
  const lineIndex = (position: number) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (starts[middle]! <= position) low = middle;
      else high = middle - 1;
    }
    return low;
  };
  const lineNumber = (position: number) => lines[lineIndex(position)]?.number ?? 1;
  const endOfLine = (position: number) => {
    const index = lineIndex(position);
    return starts[index]! + lines[index]!.text.length;
  };
  const skipSpaces = () => {
    while (text[at] === " " || text[at] === "\t") at++;
  };
  const atEnd = () => at >= text.length || text[at] === "\n" || text[at] === ";" || text.startsWith("%%", at);
  const take = (pattern: RegExp): string | undefined => {
    pattern.lastIndex = at;
    const found = pattern.exec(text)?.[0];
    if (found !== undefined) at += found.length;
    return found;
  };
  const takeComments = () => {
    const taken = comments;
    comments = [];
    return taken;
  };
  /** The first of `marks` at or after `from`, or -1 when there is none within a block's length. */
  const nextWithin = (marks: readonly number[], from: number): number => {
    let low = 0;
    let high = marks.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (marks[middle]! < from) low = middle + 1;
      else high = middle;
    }
    const found = marks[low];
    return found === undefined || found - from > MAX_SPAN ? -1 : found;
  };
  const lostFormatting = (lost: readonly string[], line: number) => {
    for (const reason of lost) report.grouping(reason, line);
  };

  /** A label and the closer after it, from just past an opening bracket. */
  const readBracket = (closers: readonly string[], opener: string): { raw: string } | undefined => {
    skipSpaces();
    if (text[at] === '"') {
      const end = nextWithin(quotes, at + 1);
      if (end < 0) return undefined;
      const raw = text.slice(at + 1, end);
      at = end + 1;
      skipSpaces();
      const closer = closers.find((item) => text.startsWith(item, at));
      if (!closer) return undefined;
      at += closer.length;
      return { raw };
    }
    const limit = endOfLine(at);
    const nests = opener === "(" || opener === "{" || opener === "[";
    let depth = 0;
    for (let from = at; from < limit; from++) {
      const closer = depth === 0 ? closers.find((item) => text.startsWith(item, from)) : undefined;
      if (closer) {
        const raw = text.slice(at, from);
        at = from + closer.length;
        return { raw };
      }
      if (nests && text[from] === opener) depth++;
      else if (nests && text[from] === closers[0]) depth--;
    }
    return undefined;
  };

  /** `{ key: value, … }` from its brace; values may be quoted and the block may span lines. */
  const readAttributes = (): Map<string, string> | undefined => {
    const begin = at + 1;
    let end = -1;
    let breaks = 0;
    let quoted = false;
    for (let from = begin; from < text.length && from - begin < MAX_SPAN && breaks < MAX_SPAN_LINES; from++) {
      const char = text[from];
      if (char === "\n") breaks++;
      else if (char === '"') quoted = !quoted;
      else if (char === "}" && !quoted) {
        end = from;
        break;
      }
    }
    if (end < 0) return undefined;
    const body = text.slice(begin, end);
    const values = new Map<string, string>();
    const pair = /([A-Za-z]+)[ \t\n]*:[ \t\n]*(?:"([^"]*)"|([^,\n"]*))/g;
    for (let found = pair.exec(body); found; found = pair.exec(body))
      values.set(found[1]!, (found[2] ?? found[3] ?? "").trim());
    at = end + 1;
    return values;
  };

  const readRef = (): Ref | undefined => {
    const id = take(ID);
    if (id === undefined) return undefined;
    const ref: Ref = { id, styled: false, lost: [] };
    const setLabel = (raw: string) => {
      const label = readLabel(raw);
      // A label that was only icons or blanks leaves the node showing its id.
      if (label.text) ref.label = label.text;
      ref.lost.push(...label.lost);
    };
    if (text.startsWith("@{", at)) {
      at++;
      const values = readAttributes();
      if (!values) return undefined;
      const shape = values.get("shape");
      if (shape !== undefined) ref.shape = SHAPE_NAMES.get(shape.toLowerCase()) ?? "other";
      const label = values.get("label");
      if (label !== undefined) setLabel(label);
      if (values.has("icon") || values.has("img")) ref.lost.push("icons and images were left out");
      if (values.has("view")) ref.lost.push("collapsed views are drawn expanded");
    } else {
      const found = SHAPES.find(([opener]) => text.startsWith(opener, at));
      if (found) {
        let [opener, closers, shape] = found;
        const from = at;
        at += opener.length;
        let bracket = readBracket(closers, opener);
        // `(-5)` is a round node, not an ellipse.
        if (!bracket && opener === "(-") {
          at = from + 1;
          [opener, closers, shape] = ["(", [")"], "round"];
          bracket = readBracket(closers, opener);
        }
        if (!bracket) return undefined;
        ref.shape = shape;
        setLabel(bracket.raw);
      }
    }
    if (text.startsWith(":::", at)) {
      at += 3;
      take(/[\w-]+/y);
      ref.styled = true;
    }
    return ref;
  };

  const readGroup = (): Ref[] | undefined => {
    const group: Ref[] = [];
    for (;;) {
      const ref = readRef();
      if (!ref) return undefined;
      group.push(ref);
      const before = at;
      skipSpaces();
      if (text[at] !== "&") {
        at = before;
        return group;
      }
      at++;
      skipSpaces();
    }
  };

  const run = (from: number, char: string) => {
    let end = from;
    while (text[end] === char) end++;
    return end - from;
  };
  /** The closing half of `-- text -->`, `== text ==>` or `-. text .->`, outside quotes and on the same line. */
  const findClose = (from: number, style: LinkStyle) => {
    const limit = endOfLine(from);
    let quoted = false;
    for (let position = from; position < limit; position++) {
      const char = text[position]!;
      if (char === '"') quoted = !quoted;
      if (quoted) continue;
      if (style === "dotted") {
        if (char !== ".") continue;
        const dots = run(position, ".");
        if (text[position + dots] === "-") {
          const mark = END_MARKS[text[position + dots + 1] ?? ""];
          const start = text[position - 1] === "-" ? position - 1 : position;
          return { start, end: position + dots + (mark ? 2 : 1), head: mark ?? "none", longer: dots > 1 };
        }
        position += dots - 1;
        continue;
      }
      const line = style === "thick" ? "=" : "-";
      if (char !== line) continue;
      const count = run(position, line);
      if (count >= 2) {
        const mark = END_MARKS[text[position + count] ?? ""];
        if (mark && text[position + count] !== "<")
          return { start: position, end: position + count + 1, head: mark, longer: count > 2 };
        if (count >= 3) return { start: position, end: position + count, head: "none" as const, longer: count > 3 };
      }
      position += count - 1;
    }
    return undefined;
  };

  /** A link with its text, from `at`; leaves `at` alone when there is none. */
  const readLink = (): Link | undefined => {
    const from = at;
    let position = at;
    let tail: LinkEnd = "none";
    const first = text[position]!;
    if ("<ox".includes(first) && (text[position + 1] === "-" || text[position + 1] === "=")) {
      tail = END_MARKS[first]!;
      position++;
    }
    const char = text[position];
    let style: LinkStyle;
    let head: LinkEnd = "none";
    let longer = false;
    let inline = 0;
    let end = position;
    const headAt = (index: number): LinkEnd | undefined => (text[index] === "<" ? undefined : END_MARKS[text[index]!]);
    if (char === "~") {
      const count = run(position, "~");
      if (count < 3) return undefined;
      style = "invisible";
      end = position + count;
    } else if (char === "-" && text[position + 1] === ".") {
      style = "dotted";
      const dots = run(position + 1, ".");
      const after = position + 1 + dots;
      if (text[after] === "-") {
        head = headAt(after + 1) ?? "none";
        end = after + (head === "none" ? 1 : 2);
        longer = dots > 1;
      } else if (dots === 1) inline = after;
      else return undefined;
    } else if (char === "-" || char === "=") {
      style = char === "=" ? "thick" : "solid";
      const count = run(position, char);
      if (count < 2) return undefined;
      const mark = headAt(position + count);
      if (mark) {
        head = mark;
        end = position + count + 1;
        longer = count > 2;
      } else if (count >= 3) {
        end = position + count;
        longer = count > 3;
      } else inline = position + count;
    } else return undefined;

    let label = "";
    if (inline) {
      const close = findClose(inline, style);
      if (!close) return undefined;
      label = text.slice(inline, close.start).trim();
      ({ end, head, longer } = close);
    }
    at = end;
    if (!inline) {
      skipSpaces();
      if (text[at] === "|") {
        const begin = ++at;
        let quoted = false;
        const limit = endOfLine(begin);
        while (at < limit && (quoted || text[at] !== "|")) {
          if (text[at] === '"') quoted = !quoted;
          at++;
        }
        if (text[at] !== "|") {
          at = from;
          return undefined;
        }
        label = text.slice(begin, at++).trim();
      } else at = end;
    }
    if (label.length > 1 && label.startsWith('"') && label.endsWith('"')) label = label.slice(1, -1);
    return { style, head, tail, label, longer };
  };

  const createNode = (id: string, line: number): FlowNode => {
    const node: FlowNode = {
      id,
      label: undefined,
      shape: "rect",
      line,
      subgraph: undefined,
      comments: [],
    };
    graph.nodes.set(id, node);
    return node;
  };

  /** A chain of node groups and links, the statement most lines are. */
  const readChain = (line: number): boolean => {
    const groups: Ref[][] = [];
    const links: Array<Link & { line: number }> = [];
    const ids: string[] = [];
    const first = readGroup();
    if (!first) return false;
    groups.push(first);
    for (;;) {
      skipSpaces();
      if (atEnd()) break;
      const before = at;
      const edgeId = take(ID);
      if (edgeId !== undefined && text[at] === "@") {
        at++;
        ids.push(edgeId);
      } else at = before;
      const linkLine = lineNumber(at);
      const link = readLink();
      if (!link) return false;
      skipSpaces();
      const group = readGroup();
      if (!group) return false;
      links.push({ ...link, line: linkLine });
      groups.push(group);
    }
    for (const id of ids) {
      edgeIds.add(id);
      report.grouping("edge ids (and anything attached to them) were left out", line);
    }
    let made = false;
    for (const ref of groups.flat()) {
      // `e1@{ animate: true }` is about an edge, not a node.
      if (edgeIds.has(ref.id) && ref.shape === undefined && ref.label === undefined && !graph.nodes.has(ref.id)) {
        if (groups.length === 1 && groups[0]!.length === 1) {
          report.grouping("edge ids (and anything attached to them) were left out", line);
          continue;
        }
      }
      let node = graph.nodes.get(ref.id);
      if (!node) {
        if (graph.nodes.size >= MAX_NODES) {
          full = true;
          continue;
        }
        node = createNode(ref.id, line);
        if (!made) node.comments.push(...takeComments());
        made = true;
      }
      // The first block that mentions a node holds it; a mention outside any block says nothing.
      node.subgraph ??= open.at(-1);
      if (ref.shape !== undefined) node.shape = ref.shape;
      if (ref.label !== undefined) node.label = ref.label;
      if (ref.styled) report.grouping(STYLES, line);
      lostFormatting(ref.lost, line);
    }
    for (const [index, link] of links.entries()) {
      const label = readLabel(link.label);
      lostFormatting(label.lost, link.line);
      if (link.longer) report.grouping("extra link length, which only spaces the layout, was ignored", link.line);
      for (const source of groups[index]!)
        for (const target of groups[index + 1]!) {
          if (graph.edges.length >= MAX_EDGES || !graph.nodes.has(source.id) || !graph.nodes.has(target.id)) {
            full = true;
            continue;
          }
          graph.edges.push({
            from: source.id,
            to: target.id,
            style: link.style,
            head: link.head,
            tail: link.tail,
            label: label.text,
            line: link.line,
            comments: takeComments(),
          });
        }
    }
    return true;
  };

  /** The `]` that closes the `[` at `from`, on the same line and outside quotes, or -1. */
  const closingBracket = (from: number, limit: number) => {
    let depth = 0;
    let quoted = false;
    for (let position = from; position < limit; position++) {
      const char = text[position];
      if (char === '"') quoted = !quoted;
      else if (quoted) continue;
      else if (char === "[") depth++;
      else if (char === "]" && --depth === 0) return position;
    }
    return -1;
  };

  /** Everything after `subgraph`, to the end of the statement; a `;` or `%%` in a bracketed title is part of it. */
  const readSubgraph = (line: number) => {
    const limit = endOfLine(at);
    let end = at;
    let quoted = false;
    let bracketed = false;
    while (end < limit && (quoted || (text[end] !== ";" && !text.startsWith("%%", end)))) {
      if (text[end] === '"') quoted = !quoted;
      else if (text[end] === "[" && !quoted && !bracketed) {
        // Only the first bracket opens the title, and it is searched once; unclosed, it is an ordinary character.
        bracketed = true;
        const close = closingBracket(end, limit);
        if (close >= 0) end = close;
      }
      end++;
    }
    const rest = text.slice(at, end).trim();
    at = end;
    if (open.length >= MAX_DEPTH) {
      skippedBlocks++;
      report.dropped(line, `subgraph ${rest}`, `is nested more than ${MAX_DEPTH} deep; its contents were kept`);
      return;
    }
    let id = rest;
    let title = rest;
    const bracket = rest.indexOf("[");
    if (bracket > 0 && rest.endsWith("]")) {
      id = rest.slice(0, bracket).trim();
      title = rest.slice(bracket + 1, -1).trim();
    }
    if (title.length > 1 && title.startsWith('"') && title.endsWith('"')) {
      title = title.slice(1, -1);
      if (bracket <= 0) id = title;
    }
    const label = readLabel(title);
    lostFormatting(label.lost, line);
    id ||= `subgraph_${graph.subgraphs.size + 1}`;
    let subgraph = graph.subgraphs.get(id);
    if (!subgraph) {
      subgraph = { id, title: label.text || id, parent: open.at(-1), line, comments: takeComments() };
      graph.subgraphs.set(id, subgraph);
    } else report.dropped(line, `subgraph ${rest}`, "repeats a subgraph id; its contents were added to the first one");
    open.push(subgraph);
  };

  /** Statements that are not nodes and links. Returns false when the line is something else. */
  const readKeyword = (line: number): boolean => {
    const start = at;
    const word = take(/(?:subgraph|end|direction|classDef|class|style|linkStyle|click|href|call|accTitle|accDescr)/y);
    if (word === undefined) return false;
    const next = text[at] ?? "\n";
    const boundary = /[\s;:{]/.test(next);
    const spaces = at;
    skipSpaces();
    // `end --> A` or `class & B` are nodes with these names.
    const linked = /^(?:--|==|-\.|~~~|<-|[ox]--|&|@)/.test(text.slice(at, at + 3));
    if (!boundary || linked) {
      at = start;
      return false;
    }
    const restOfLine = () => {
      at = endOfLine(at);
    };
    const statement = () => text.slice(start, endOfLine(start));
    switch (word) {
      case "end":
        if (!atEnd()) break;
        if (skippedBlocks) skippedBlocks--;
        else if (open.length) open.pop();
        else report.dropped(line, "end", "closes a subgraph that was never opened and was left out");
        return true;
      case "subgraph":
        readSubgraph(line);
        return true;
      case "direction": {
        const direction = take(/(?:TB|TD|BT|LR|RL)\b/y);
        if (direction === undefined) break;
        if (open.length) report.grouping("a direction inside a subgraph was ignored", line);
        else {
          graph.direction = direction === "TD" ? "TB" : (direction as FlowGraph["direction"]);
          graph.directionLine = line;
        }
        return true;
      }
      case "classDef":
      case "class":
      case "style":
      case "linkStyle":
        if (at === spaces || atEnd()) break;
        report.grouping(STYLES, line);
        restOfLine();
        return true;
      case "click":
      case "href":
      case "call":
        if (at === spaces || atEnd()) break;
        report.dropped(line, statement(), "is a link or click action and was left out");
        restOfLine();
        return true;
      default: {
        if (next !== ":" && text[at] !== ":" && text[at] !== "{") break;
        report.dropped(line, statement(), "is an accessibility description, which PlantUML has no equivalent for");
        // A block that is never closed takes only its own line, so nothing below it disappears unreported.
        const close = text[at] === "{" ? nextWithin(braces, at) : -1;
        if (close < 0) restOfLine();
        else at = close + 1;
        return true;
      }
    }
    at = start;
    return false;
  };

  if (source.frontMatterIgnored.length)
    report.note(`Front matter or directives left out: ${[...new Set(source.frontMatterIgnored)].join(", ")}.`);
  const direction = /^(?:flowchart|graph)(?:-elk)?\s+(\S+)$/.exec(source.header)?.[1];
  if (direction !== undefined) {
    const known = { TB: "TB", TD: "TB", LR: "LR", RL: "RL", BT: "BT", ">": "LR", "<": "RL", "^": "BT", v: "TB" }[
      direction
    ] as FlowGraph["direction"] | undefined;
    if (known) graph.direction = known;
    else report.note(`The direction "${direction}" in the header was not recognised.`);
  }

  while (at < text.length) {
    skipSpaces();
    if (text[at] === "\n" || text[at] === ";") {
      at++;
      continue;
    }
    if (at >= text.length) break;
    const line = lineNumber(at);
    if (text.startsWith("%%{", at)) {
      report.dropped(line, text.slice(at, endOfLine(at)), "is a Mermaid directive (configuration) and was left out");
      const close = nextWithin(directiveEnds, at);
      at = close < 0 ? endOfLine(at) : close + 3;
      continue;
    }
    if (text.startsWith("%%", at)) {
      const end = endOfLine(at);
      comments.push(`' ${safeComment(text.slice(at + 2, end).trim())}`);
      at = end;
      continue;
    }
    const start = at;
    if (readKeyword(line)) continue;
    if (readChain(line)) continue;
    const end = endOfLine(start);
    report.dropped(line, text.slice(start, end), "was not recognised and was left out");
    at = Math.max(end, start + 1);
  }
  graph.tail = comments;
  if (open.length) report.note("A subgraph was never closed with end; it was closed at the end of the diagram.");
  if (full)
    report.note(
      `The chart has more than ${MAX_NODES} nodes or ${MAX_EDGES} links; the ones past that limit were left out.`,
    );
  foldSubgraphReferences(graph, report);
  return graph;
}

/** A link to a subgraph id mentions no node: drop the node made for the mention. */
function foldSubgraphReferences(graph: FlowGraph, report: Report): void {
  for (const [id, subgraph] of graph.subgraphs) {
    const node = graph.nodes.get(id);
    if (!node) continue;
    if (node.label !== undefined && node.label !== subgraph.title)
      report.dropped(node.line, node.label, `is the text of "${id}", which is a subgraph; its title is shown instead`);
    graph.nodes.delete(id);
  }
}
