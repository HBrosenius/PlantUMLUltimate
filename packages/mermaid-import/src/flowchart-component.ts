import { startsLikeStatement } from "./class-members";
import type { FlowEdge, FlowGraph, FlowNode, FlowSubgraph } from "./flowchart-model";
import { safeText } from "./flowchart-text";
import type { Report } from "./types";

const PLAIN_NAME = /^[\p{L}_][\p{L}\p{N}_]*$/u;
/** Words besides those of `startsLikeStatement` that must not begin a relationship line. */
const RESERVED = new Set("participant actor boundary control entity collections usecase as of".split(" "));
/** Keywords that make the app read the document as a Component diagram. */
const SIGNALS = new Set(["component", "cloud", "file"]);
const KINDS: Partial<Record<FlowNode["shape"], string>> = {
  cylinder: "database",
  queue: "queue",
  cloud: "cloud",
  document: "file",
};
/** Shapes a component draws as they are, or with a keyword of their own. */
const KEPT = new Set<FlowNode["shape"]>(["rect", "cylinder", "queue", "cloud", "document"]);

function arrowFor(edge: FlowEdge, report: Report): string {
  if (edge.style === "invisible") return "-[hidden]-";
  if (edge.head === "circle" || edge.tail === "circle")
    report.grouping("circle ends are not drawn; the link is shown with a plain end", edge.line);
  const end = (mark: FlowEdge["head"], arrow: string) => (mark === "arrow" ? arrow : mark === "cross" ? "x" : "");
  const body = edge.style === "dotted" ? ".." : edge.style === "thick" ? "-[bold]-" : "--";
  const tail = end(edge.tail, "<");
  const head = end(edge.head, ">");
  return `${tail}${body}${head}`;
}

export function writeComponent(graph: FlowGraph, report: Report): string[] {
  const items: Array<FlowNode | FlowSubgraph> = [...graph.nodes.values(), ...graph.subgraphs.values()];
  const isNode = (entry: FlowNode | FlowSubgraph): entry is FlowNode => "shape" in entry;
  const shown = new Map(
    items.map((entry) => [entry, safeText(isNode(entry) ? (entry.label ?? entry.id) : entry.title) || "?"]),
  );
  // The app looks a link's end up among the labels as well as the aliases, ignoring case.
  const labelled = new Map<string, number>();
  for (const label of shown.values()) labelled.set(label.toLowerCase(), (labelled.get(label.toLowerCase()) ?? 0) + 1);
  const used = new Set<string>();
  const nextSuffix = new Map<string, number>();
  const aliases = new Map<FlowNode | FlowSubgraph, string>();
  const reserved = (alias: string) => startsLikeStatement(alias) || RESERVED.has(alias.toLowerCase());
  const allocate = (entry: FlowNode | FlowSubgraph) => {
    let base = entry.id;
    if (!PLAIN_NAME.test(base)) {
      base = base.replace(/[^\p{L}\p{N}_]+/gu, "_").replace(/^_+|_+$/g, "") || "N";
      if (/^\p{N}/u.test(base)) base = `N_${base}`;
    }
    if (reserved(base)) base = `N_${base}`;
    const own = shown.get(entry)!.toLowerCase();
    const free = (alias: string) => {
      const key = alias.toLowerCase();
      return !used.has(key) && (labelled.get(key) ?? 0) === (key === own ? 1 : 0);
    };
    let alias = base;
    let suffix = nextSuffix.get(base.toLowerCase()) ?? 2;
    while (!free(alias)) alias = `${base}_${suffix++}`;
    nextSuffix.set(base.toLowerCase(), suffix);
    used.add(alias.toLowerCase());
    aliases.set(entry, alias);
  };
  for (const entry of items) if (PLAIN_NAME.test(entry.id) && !reserved(entry.id)) allocate(entry);
  for (const entry of items) if (!aliases.has(entry)) allocate(entry);

  const children = new Map<FlowSubgraph | undefined, Array<FlowNode | FlowSubgraph>>();
  for (const entry of [...items].sort((a, b) => a.line - b.line)) {
    const parent = isNode(entry) ? entry.subgraph : entry.parent;
    const list = children.get(parent);
    if (list) list.push(entry);
    else children.set(parent, [entry]);
  }

  const kinds = new Map<FlowNode, string>();
  for (const node of graph.nodes.values()) kinds.set(node, KINDS[node.shape] ?? "component");
  // With only databases and queues the app would read a Sequence diagram.
  const signalled =
    [...kinds.values()].some((kind) => SIGNALS.has(kind)) ||
    [...graph.subgraphs.values()].some((subgraph) => !children.has(subgraph));
  const first = graph.nodes.values().next().value;
  const forced = !signalled ? first : undefined;

  const out: string[] = [];
  const write = (parent: FlowSubgraph | undefined, indent: string) => {
    for (const entry of children.get(parent) ?? []) {
      const alias = aliases.get(entry)!;
      const label = shown.get(entry)!;
      out.push(...entry.comments.map((line) => indent + line));
      if (!isNode(entry)) {
        if (children.has(entry)) {
          out.push(`${indent}package "${label}" as ${alias} {`);
          write(entry, `${indent}  `);
          out.push(`${indent}}`);
        } else {
          report.grouping("an empty subgraph is drawn as a component", entry.line);
          out.push(`${indent}component "${label}" as ${alias}`);
        }
        continue;
      }
      let kind = kinds.get(entry)!;
      let stereotype = "";
      if (entry.shape === "diamond") {
        stereotype = " <<decision>>";
        report.grouping("decision nodes are drawn as components marked «decision»", entry.line);
      } else if (!KEPT.has(entry.shape)) report.grouping("other node shapes are drawn as components", entry.line);
      if (entry === forced) {
        stereotype ||= ` <<${kind}>>`;
        report.grouping(`a ${kinds.get(entry)!} is drawn as a component marked «${kinds.get(entry)!}»`, entry.line);
        kind = "component";
      }
      out.push(`${indent}${kind} "${label}" as ${alias}${stereotype}`);
    }
  };
  write(undefined, "");

  const aliasOf = (id: string) => aliases.get(graph.subgraphs.get(id) ?? graph.nodes.get(id)!)!;
  for (const edge of graph.edges) {
    const label = edge.label ? ` : ${safeText(edge.label)}` : "";
    out.push(...edge.comments);
    out.push(`${aliasOf(edge.from)} ${arrowFor(edge, report)} ${aliasOf(edge.to)}${label}`);
  }

  if (graph.direction === "LR" || graph.direction === "RL") out.unshift("left to right direction");
  if (graph.direction === "RL" || graph.direction === "BT")
    report.note(
      `Line ${graph.directionLine || 1}: ${graph.direction} is drawn ${graph.direction === "RL" ? "left to right" : "top to bottom"}; the reverse direction was not kept.`,
    );
  return out;
}
