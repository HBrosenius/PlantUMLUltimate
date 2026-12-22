/**
 * Test helper only: walks emitted Activity text back into a graph, independently of how the writer made it. Nodes are
 * named by their text; `start` and `stop` are the names of the two markers.
 */
export interface WalkedEdge {
  from: string;
  to: string;
  label: string;
  style: string;
}

interface Open {
  kind: "if" | "switch" | "fork" | "while" | "repeat";
  condition: string;
  /** Ends of the finished branches, or of the flow before a fork. */
  collected: End[];
  before: End[];
  head?: string;
  cases: number;
}

interface End {
  from: string;
  label: string;
  /** The line style of the arrow written for this end; absent for a solid one. */
  style?: string;
}

export function walkActivity(source: string): WalkedEdge[] {
  const edges: WalkedEdge[] = [];
  const stack: Open[] = [];
  let frontier: End[] = [];
  const fail = (line: string): never => {
    throw new Error(`cannot walk: ${line}`);
  };
  // A literal backslash is written as a code, so every `\n` left is a line break.
  const unescape = (text: string) =>
    text
      .replace(/\\n/g, "\n")
      .replace(/<U\+([0-9A-F]{4})>/g, (_, code: string) => String.fromCharCode(parseInt(code, 16)));
  const connect = (to: string) => {
    for (const end of frontier)
      edges.push({ from: end.from, to, label: unescape(end.label), style: end.style ?? "solid" });
  };
  const node = (name: string) => {
    connect(name);
    for (const open of stack) if (open.kind === "repeat") open.head ??= name;
    frontier = [{ from: name, label: "" }];
  };
  const top = () => stack.at(-1) ?? fail("nothing open");

  for (const raw of source.split("\n")) {
    const line = raw.trim();
    let match: RegExpExecArray | null;
    if (!line || /^(?:@|'|title |partition |\}$)/.test(line)) continue;
    if (line === "start") frontier = [{ from: "start", label: "" }];
    else if (line === "stop") {
      node("stop");
      frontier = [];
    } else if ((match = /^(?:->|-\[(\w+)\]->)(?: (.*);)?$/.exec(line))) {
      const [, style, label] = match;
      // An arrow label belongs to one link: never to several ends at once, nor on top of a condition's label.
      if (label !== undefined && (frontier.length !== 1 || frontier[0]!.label)) fail(`misplaced label: ${line}`);
      frontier = frontier.map((end) => ({ ...end, ...(style ? { style } : {}), ...(label ? { label } : {}) }));
    } else if ((match = /^:(.*);$/.exec(line))) node(unescape(match[1]!));
    else if ((match = /^if \(([^()]*)\) then(?: \(([^()]*)\))?$/.exec(line))) {
      const condition = unescape(match[1]!);
      node(condition);
      stack.push({ kind: "if", condition, collected: [], before: [], cases: 0 });
      frontier = [{ from: condition, label: match[2] ?? "" }];
    } else if ((match = /^else(?: \(([^()]*)\))?$/.exec(line))) {
      top().collected.push(...frontier);
      frontier = [{ from: top().condition, label: match[1] ?? "" }];
    } else if ((match = /^switch \(([^()]*)\)$/.exec(line))) {
      const condition = unescape(match[1]!);
      node(condition);
      stack.push({ kind: "switch", condition, collected: [], before: [], cases: 0 });
      frontier = [];
    } else if ((match = /^case \(([^()]*)\)$/.exec(line))) {
      top().collected.push(...(top().cases++ ? frontier : []));
      frontier = [{ from: top().condition, label: match[1]! }];
    } else if (line === "endif" || line === "endswitch") {
      const open = stack.pop() ?? fail(line);
      frontier = [...open.collected, ...frontier];
    } else if ((match = /^while \(([^()]*)\)(?: is \(([^()]*)\))?$/.exec(line))) {
      const condition = unescape(match[1]!);
      node(condition);
      stack.push({ kind: "while", condition, collected: [], before: [], cases: 0 });
      frontier = [{ from: condition, label: match[2] ?? "" }];
    } else if ((match = /^endwhile(?: \(([^()]*)\))?$/.exec(line))) {
      const open = stack.pop() ?? fail(line);
      connect(open.condition);
      frontier = [{ from: open.condition, label: match[1] ?? "" }];
    } else if (line === "repeat") {
      stack.push({ kind: "repeat", condition: "", collected: [], before: [...frontier], cases: 0 });
    } else if ((match = /^repeat while \(([^()]*)\)(?: is \(([^()]*)\))?(?: not \(([^()]*)\))?$/.exec(line))) {
      const condition = unescape(match[1]!);
      node(condition);
      const open = stack.pop() ?? fail(line);
      edges.push({ from: condition, to: open.head!, label: unescape(match[2] ?? ""), style: "solid" });
      frontier = [{ from: condition, label: match[3] ?? "" }];
    } else if (line === "fork") {
      stack.push({ kind: "fork", condition: "", collected: [], before: [...frontier], cases: 0 });
    } else if (line === "fork again") {
      top().collected.push(...frontier);
      frontier = [...top().before];
    } else if (line === "end fork") {
      const open = stack.pop() ?? fail(line);
      frontier = [...open.collected, ...frontier];
    } else fail(line);
  }
  if (stack.length) fail("unclosed block");
  return edges;
}
