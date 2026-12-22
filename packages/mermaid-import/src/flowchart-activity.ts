import { subgraphChain, type FlowEdge, type FlowGraph, type FlowNode, type FlowSubgraph } from "./flowchart-model";
import { commonDominator, dominates, immediateDominators, isAcyclic } from "./flowchart-structure";
import { safeArrowText, safeCondition, safeLinkCondition, safeText } from "./flowchart-text";
import type { Report } from "./types";

/** Past these sizes the search for structure is not attempted. */
const MAX_NODES = 300;
const MAX_EDGES = 600;
const MAX_DEPTH = 40;
const ARROWS = { dotted: "-[dotted]->", thick: "-[bold]->" } as const;

export type ActivityResult = { lines: string[] } | { reason: string };

/** Why the chart is not an Activity diagram; the text completes "because …". */
class NotStructured extends Error {}

/** One construct of the output, with the nodes it writes itself and the sequences nested in it. */
interface Item {
  head: string[];
  nodes: number[];
  blocks: Array<{ head: string[]; body: Item[] }>;
  tail: string[];
  /** Only an arrow label: the last link of a sequence, which has no next step of its own to stand before. */
  lastLink?: true;
}

const item = (head: string[], nodes: number[] = [], blocks: Item["blocks"] = [], tail: string[] = []): Item => ({
  head,
  nodes,
  blocks,
  tail,
});

interface Walk {
  items: Item[];
  /** The sequence ran into an end of the chart and did not come back. */
  ended: boolean;
}

const MARKER_SHAPES = new Set(["circle", "doublecircle", "stadium"]);

function marker(node: FlowNode, words: string): boolean {
  return MARKER_SHAPES.has(node.shape) && words.split(" ").includes((node.label ?? node.id).toLowerCase());
}

function checkLinks(graph: FlowGraph): void {
  const pairs = new Set<string>();
  for (const edge of graph.edges) {
    const at = `line ${edge.line}`;
    if (graph.subgraphs.has(edge.from) || graph.subgraphs.has(edge.to))
      throw new NotStructured(`a link starts or ends at a subgraph (${at})`);
    if (edge.style === "invisible") throw new NotStructured(`it has an invisible link (${at})`);
    if (edge.head === "none" && edge.tail === "none")
      throw new NotStructured(`it has a link without an arrowhead (${at})`);
    if (edge.head !== "arrow" || edge.tail !== "none")
      throw new NotStructured(`it has a two-way, circle or cross link (${at})`);
    const pair = JSON.stringify([edge.from, edge.to]);
    if (pairs.has(pair) && !edge.label) throw new NotStructured(`two links join the same pair of nodes (${at})`);
    pairs.add(pair);
  }
}

export function writeActivity(graph: FlowGraph, report: Report): ActivityResult {
  try {
    return { lines: build(graph, report) };
  } catch (failure) {
    if (failure instanceof NotStructured) return { reason: failure.message };
    throw failure;
  }
}

function build(graph: FlowGraph, report: Report): string[] {
  checkLinks(graph);
  const nodes = [...graph.nodes.values()];
  const size = nodes.length;
  if (size > MAX_NODES || graph.edges.length > MAX_EDGES)
    throw new NotStructured("it is too large to be checked for a structured form");
  const index = new Map(nodes.map((node, at) => [node.id, at]));
  const out: FlowEdge[][] = nodes.map(() => []);
  const incoming = new Array<number>(size).fill(0);
  for (const edge of graph.edges) {
    out[index.get(edge.from)!]!.push(edge);
    incoming[index.get(edge.to)!]!++;
  }
  const target = (edge: FlowEdge) => index.get(edge.to)!;
  const name = (at: number) => `"${safeText(nodes[at]!.label ?? nodes[at]!.id).slice(0, 40)}"`;

  const sources = nodes.flatMap((_, at) => (incoming[at] ? [] : [at]));
  if (sources.length !== 1)
    throw new NotStructured(sources.length ? "it has more than one starting step" : "it has no single starting step");
  const entry = sources[0]!;
  const exit = size;
  // The added exit node follows every step that has no link out.
  const successors = [...out.map((edges) => (edges.length ? edges.map(target) : [exit])), []];
  const reversed: number[][] = successors.map(() => []);
  successors.forEach((targets, from) => targets.forEach((to) => reversed[to]!.push(from)));
  const idom = immediateDominators(successors, entry);
  const post = immediateDominators(reversed, exit);
  if (idom.slice(0, size).includes(-1)) throw new NotStructured("some steps cannot be reached from the start");
  if (post.includes(-1)) throw new NotStructured("some steps are in a loop that never ends");

  /** Loop headers, with the nodes that link back to them. */
  const tails = new Map<number, number[]>();
  const forward = successors.map((targets, from) =>
    targets.filter((to) => {
      if (!dominates(idom, to, from)) return true;
      tails.set(to, [...(tails.get(to) ?? []), from]);
      return false;
    }),
  );
  if (!isAcyclic(forward)) throw new NotStructured("it has a loop that can be entered in more than one place");

  const loopOf = (header: number): Set<number> => {
    const loop = new Set([header]);
    const todo = [...tails.get(header)!];
    while (todo.length) {
      const at = todo.pop()!;
      if (loop.has(at)) continue;
      loop.add(at);
      todo.push(...reversed[at]!);
    }
    return loop;
  };
  /** A branch nothing else leads into and nothing leaves: it can only run to its own ends. */
  const closed = (head: number, from: number): boolean => {
    if (idom[head] !== from) return false;
    const region = new Set(nodes.flatMap((_, at) => (dominates(idom, head, at) ? [at] : [])));
    if (reversed[head]!.filter((at) => !region.has(at)).length !== 1) return false;
    return [...region].every((at) => successors[at]!.every((to) => to === exit || region.has(to)));
  };

  const visited = new Set<number>();
  const drawn = new Set<FlowEdge>();
  const plain = new Set<FlowNode>();
  /** Links whose label is in the output; every labelled link must end up here exactly once. */
  const labelled = new Set<FlowEdge>();
  const keep = (edge: FlowEdge): string => {
    if (labelled.has(edge)) throw new NotStructured(`a link label would be written twice (line ${edge.line})`);
    labelled.add(edge);
    return edge.label;
  };

  const take = (at: number) => {
    if (visited.has(at)) throw new NotStructured(`the paths through ${name(at)} do not nest cleanly`);
    visited.add(at);
    return nodes[at]!;
  };
  const comments = (at: number): string[] => [...nodes[at]!.comments, ...out[at]!.flatMap((edge) => edge.comments)];
  /** The arrow before the next step: a line style, and the link's label unless a condition already holds it. */
  const arrow = (edge: FlowEdge | undefined): string[] => {
    if (!edge) return [];
    const style = edge.style === "dotted" || edge.style === "thick" ? ARROWS[edge.style] : undefined;
    if (style) drawn.add(edge);
    // A label without the closing `;` takes the following lines with it.
    if (edge.label && !labelled.has(edge)) return [`${style ?? "->"} ${safeArrowText(keep(edge))};`];
    return style ? [style] : [];
  };
  const action = (at: number, via: FlowEdge | undefined): Item => {
    const node = nodes[at]!;
    if (node.shape !== "rect" && node.shape !== "round") plain.add(node);
    return item([...comments(at), ...arrow(via), `:${safeText(node.label ?? node.id)};`], [at]);
  };
  const condition = (at: number) => safeCondition(nodes[at]!.label ?? nodes[at]!.id);
  const branchLabel = (edge: FlowEdge) => (edge.label ? ` (${safeLinkCondition(keep(edge))})` : "");

  /** The items from `from` up to, and without, `stop`. */
  const walk = (
    from: number,
    stop: number,
    barriers: ReadonlySet<number>,
    depth: number,
    via?: FlowEdge,
    inOwnLoop = false,
  ): Walk => {
    if (depth > MAX_DEPTH) throw new NotStructured("its branches are nested too deeply");
    const items: Item[] = [];
    let at = from;
    let pending = via;
    let skipHeader = inOwnLoop;
    /** Sets of outer join points, for a nested sequence that must not run through one of them. */
    const inside = (...more: number[]) => new Set([...barriers, stop, ...more].filter((node) => node !== exit));
    for (;;) {
      if (at === stop) {
        // The link into the join, the loop's condition or back to its header still needs its label written.
        if (pending?.label && !labelled.has(pending)) items.push({ ...item(arrow(pending)), lastLink: true });
        return { items, ended: false };
      }
      if (at === exit) return { items, ended: true };
      if (barriers.has(at)) throw new NotStructured(`a path jumps out of its branch or loop at ${name(at)}`);
      if (tails.has(at) && !skipHeader) {
        at = loop(at, items, inside, depth, pending);
        pending = undefined;
        continue;
      }
      skipHeader = false;
      const node = take(at);
      const edges = out[at]!;
      const isStart = at === entry && edges.length > 0 && marker(node, "start");
      if (edges.length === 0) {
        if (marker(node, "end stop")) items.push(item([...comments(at), ...arrow(pending), "stop"], [at]));
        else items.push(action(at, pending), item(["stop"]));
        return { items, ended: true };
      }
      // Several labelled links from a plain step could mean a choice or parallel work, so neither is assumed.
      if (edges.length > 1 && node.shape !== "diamond" && edges.some((edge) => edge.label))
        throw new NotStructured(`${name(at)} has labelled links out but is not a decision shape`);
      if (edges.length === 1) {
        if (!isStart) items.push(action(at, pending));
        pending = edges[0];
        at = target(edges[0]!);
        continue;
      }
      if (node.shape !== "diamond") {
        const join = post[at]!;
        if (join === exit) throw new NotStructured(`the parallel branches from ${name(at)} do not rejoin`);
        if (!isStart) items.push(action(at, pending));
        const blocks = edges.map((edge, order) => {
          const branch = walk(target(edge), join, inside(), depth + 1, edge);
          if (branch.ended) throw new NotStructured(`a parallel branch from ${name(at)} ends without rejoining`);
          return { head: order ? ["fork again"] : [], body: branch.items };
        });
        items.push(item(["fork"], [], blocks, ["end fork"]));
        at = join;
        pending = undefined;
        continue;
      }
      // A decision: branches that only end stay inside it, and the others decide where it closes.
      const open = [...new Set(edges.map(target))].filter((head) => !closed(head, at));
      const join = open.length === 0 ? exit : open.reduce((a, b) => commonDominator(post, a, b));
      // Branch labels go in the condition lines, so they are taken before the branches are walked.
      const two = edges.length === 2;
      const labels = two
        ? edges.map(branchLabel)
        : edges.map((edge) => (edge.label ? safeLinkCondition(keep(edge)) : ""));
      const branches = edges.map((edge) => walk(target(edge), join, inside(), depth + 1, edge));
      const blocks = branches.map((branch, order) => ({
        head: two ? (order ? [`else${labels[order]}`] : []) : [`case (${labels[order]})`],
        body: branch.items,
      }));
      // PlantUML draws no label at the end of a branch when the other branch of an `if` stops. The join rules above
      // never make one (the branch beside a stopping one is the join itself, so it is empty); this holds them to it.
      const going = branches.filter((branch) => !branch.ended);
      if (two && going.length === 1 && going[0]!.items.at(-1)?.lastLink)
        throw new NotStructured(`PlantUML would not draw a label on a branch of ${name(at)}`);
      items.push(
        item(
          [
            ...comments(at),
            ...arrow(pending),
            two ? `if (${condition(at)}) then${labels[0]}` : `switch (${condition(at)})`,
          ],
          [at],
          blocks,
          [two ? "endif" : "endswitch"],
        ),
      );
      if (join === exit) return { items, ended: true };
      at = join;
      pending = undefined;
    }
  };

  /** Writes the loop headed by `header` and returns the step after it. */
  const loop = (
    header: number,
    items: Item[],
    inside: (...more: number[]) => Set<number>,
    depth: number,
    via: FlowEdge | undefined,
  ): number => {
    const members = loopOf(header);
    const edges = out[header]!;
    const staying = edges.filter((edge) => members.has(target(edge)));
    const leaving = edges.filter((edge) => !members.has(target(edge)));
    if (nodes[header]!.shape === "diamond" && edges.length === 2 && staying.length === 1) {
      const [body, after] = [staying[0]!, leaving[0]!];
      take(header);
      const is = body.label ? ` is${branchLabel(body)}` : "";
      const no = branchLabel(after);
      const walked = walk(target(body), header, inside(target(after)), depth + 1, body);
      if (walked.ended) throw new NotStructured(`the loop at ${name(header)} does not return to it`);
      items.push(
        item(
          [...comments(header), ...arrow(via), `while (${condition(header)})${is}`],
          [header],
          [{ head: [], body: walked.items }],
          [`endwhile${no}`],
        ),
      );
      return target(after);
    }
    const back = tails.get(header)!;
    const tail = back[0]!;
    const choices = out[tail] ?? [];
    const again = choices.find((edge) => target(edge) === header);
    const after = choices.find((edge) => !members.has(target(edge)));
    if (back.length !== 1 || nodes[tail]!.shape !== "diamond" || choices.length !== 2 || !again || !after)
      throw new NotStructured(`the loop through ${name(header)} is not a while or repeat loop`);
    const walked = walk(header, tail, inside(target(after)), depth + 1, undefined, true);
    if (walked.ended) throw new NotStructured(`the loop at ${name(header)} does not return to it`);
    take(tail);
    const is = again.label ? ` is${branchLabel(again)}` : "";
    const not = after.label ? ` not${branchLabel(after)}` : "";
    // One item, so that a partition cannot be opened between `repeat` and its condition.
    items.push(
      item(
        [...arrow(via), "repeat"],
        [tail],
        [{ head: [], body: walked.items }],
        [...comments(tail), `repeat while (${condition(tail)})${is}${not}`],
      ),
    );
    return target(after);
  };

  const main = walk(entry, exit, new Set(), 0);
  if (visited.size !== size) throw new NotStructured("some steps are left over once it is nested");
  const unwritten = graph.edges.find((edge) => edge.label && !labelled.has(edge));
  if (unwritten) throw new NotStructured(`the label of a link has no place in it (line ${unwritten.line})`);
  const start = item(["start"], marker(nodes[entry]!, "start") && out[entry]!.length ? [entry] : []);
  if (start.nodes.length) start.head.unshift(...comments(entry));
  const root = [start, ...main.items];
  addPartitions(root, graph, nodes);

  const lines: string[] = [];
  const render = (items: readonly Item[], indent: string) => {
    for (const part of items) {
      lines.push(...part.head.map((line) => indent + line));
      for (const block of part.blocks) {
        lines.push(...block.head.map((line) => indent + line));
        render(block.body, `${indent}  `);
      }
      lines.push(...part.tail.map((line) => indent + line));
    }
  };
  render(root, "");

  for (const node of plain)
    report.grouping("node shapes with no Activity equivalent were drawn as plain steps", node.line);
  for (const edge of graph.edges)
    if ((edge.style === "dotted" || edge.style === "thick") && !drawn.has(edge))
      report.grouping("dotted or thick links here are drawn as plain arrows", edge.line);
  if (graph.direction !== "TB")
    report.note(
      `Line ${graph.directionLine || 1}: Activity diagrams run top to bottom; ${graph.direction} was not kept.`,
    );
  return lines;
}

/** Wraps each subgraph's steps in a partition, or gives up when they are not one unbroken part of one sequence. */
function addPartitions(root: Item[], graph: FlowGraph, nodes: readonly FlowNode[]): void {
  const inside = (part: Item): number[] => [
    ...part.nodes,
    ...part.blocks.flatMap((block) => block.body.flatMap(inside)),
  ];
  const deepestFirst = [...graph.subgraphs.values()].sort((a, b) => subgraphChain(b).length - subgraphChain(a).length);
  const chains = nodes.map((node) => new Set<FlowSubgraph>(subgraphChain(node.subgraph)));
  for (const subgraph of deepestFirst) {
    const members = new Set(nodes.flatMap((_, at) => (chains[at]!.has(subgraph) ? [at] : [])));
    const broken = new NotStructured(`the steps of subgraph "${safeText(subgraph.title)}" are not one unbroken part`);
    if (!members.size) throw new NotStructured(`subgraph "${safeText(subgraph.title)}" has no steps of its own`);
    let sequence = root;
    for (;;) {
      const held = sequence.map(inside);
      const touched = held.flatMap((list, at) => (list.some((node) => members.has(node)) ? [at] : []));
      const first = touched[0]!;
      const last = touched.at(-1)!;
      const range = held.slice(first, last + 1);
      if (range.every((list) => list.every((node) => members.has(node)))) {
        if (range.reduce((sum, list) => sum + list.length, 0) !== members.size) throw broken;
        const wrapped = sequence.slice(first, last + 1);
        sequence.splice(
          first,
          wrapped.length,
          item(
            [...subgraph.comments, `partition "${safeText(subgraph.title)}" {`],
            [],
            [{ head: [], body: wrapped }],
            ["}"],
          ),
        );
        break;
      }
      if (first !== last) throw broken;
      const block = sequence[first]!.blocks.find((part) =>
        part.body.some((child) => inside(child).some((n) => members.has(n))),
      );
      if (!block || sequence[first]!.nodes.some((node) => members.has(node))) throw broken;
      sequence = block.body;
    }
  }
}
