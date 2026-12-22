/** The graph a Mermaid flowchart describes, as read by `flowchart-parser.ts` and written by the two writers. */
export type Shape =
  | "rect"
  | "round"
  | "stadium"
  | "subroutine"
  | "cylinder"
  | "circle"
  | "doublecircle"
  | "diamond"
  | "document"
  | "queue"
  | "cloud"
  | "other";

export interface FlowNode {
  id: string;
  /** Lines of the label, joined with `\n`; undefined until the chart gives one. */
  label: string | undefined;
  shape: Shape;
  line: number;
  subgraph: FlowSubgraph | undefined;
  comments: string[];
}

export interface FlowSubgraph {
  id: string;
  title: string;
  parent: FlowSubgraph | undefined;
  line: number;
  comments: string[];
}

export type LinkStyle = "solid" | "dotted" | "thick" | "invisible";
export type LinkEnd = "none" | "arrow" | "circle" | "cross";

export interface FlowEdge {
  /** A node id, or the id of a subgraph. */
  from: string;
  to: string;
  style: LinkStyle;
  head: LinkEnd;
  tail: LinkEnd;
  label: string;
  line: number;
  comments: string[];
}

export interface FlowGraph {
  nodes: Map<string, FlowNode>;
  subgraphs: Map<string, FlowSubgraph>;
  edges: FlowEdge[];
  direction: "TB" | "LR" | "RL" | "BT";
  directionLine: number;
  /** Comments after the last statement. */
  tail: string[];
}

export function subgraphChain(subgraph: FlowSubgraph | undefined): FlowSubgraph[] {
  const chain: FlowSubgraph[] = [];
  for (let at = subgraph; at; at = at.parent) chain.unshift(at);
  return chain;
}
