/** Graph facts the Activity writer needs. Nodes are 0..n-1; everything here is iterative and polynomial. */

/** Immediate dominators from `root` (Cooper, Harvey and Kennedy); -1 for nodes `root` does not reach. */
export function immediateDominators(successors: readonly number[][], root: number): number[] {
  const size = successors.length;
  const predecessors: number[][] = successors.map(() => []);
  successors.forEach((targets, from) => targets.forEach((to) => predecessors[to]!.push(from)));
  // Reverse postorder.
  const order: number[] = [];
  const seen = new Array<boolean>(size).fill(false);
  const stack: Array<[number, number]> = [[root, 0]];
  seen[root] = true;
  while (stack.length) {
    const top = stack[stack.length - 1]!;
    const next = successors[top[0]]![top[1]++];
    if (next === undefined) {
      order.push(top[0]);
      stack.pop();
    } else if (!seen[next]) {
      seen[next] = true;
      stack.push([next, 0]);
    }
  }
  order.reverse();
  const position = new Array<number>(size).fill(-1);
  order.forEach((node, index) => (position[node] = index));
  const idom = new Array<number>(size).fill(-1);
  idom[root] = root;
  const intersect = (a: number, b: number) => {
    while (a !== b) {
      while (position[a]! > position[b]!) a = idom[a]!;
      while (position[b]! > position[a]!) b = idom[b]!;
    }
    return a;
  };
  for (let changed = true; changed;) {
    changed = false;
    for (const node of order) {
      if (node === root) continue;
      let found = -1;
      for (const from of predecessors[node]!) {
        if (idom[from] === -1) continue;
        found = found === -1 ? from : intersect(from, found);
      }
      if (found !== -1 && idom[node] !== found) {
        idom[node] = found;
        changed = true;
      }
    }
  }
  return idom;
}

/** Whether `ancestor` is on the dominator chain of `node` (a node dominates itself). */
export function dominates(idom: readonly number[], ancestor: number, node: number): boolean {
  for (let at = node; ; at = idom[at]!) {
    if (at === ancestor) return true;
    if (at === -1 || idom[at] === at) return false;
  }
}

/** The closest node on both dominator chains. */
export function commonDominator(idom: readonly number[], a: number, b: number): number {
  for (let at = a; ; at = idom[at]!) if (dominates(idom, at, b)) return at;
}

export function isAcyclic(successors: readonly number[][]): boolean {
  const incoming = new Array<number>(successors.length).fill(0);
  for (const targets of successors) for (const to of targets) incoming[to]!++;
  const ready = incoming.flatMap((count, node) => (count ? [] : [node]));
  let done = 0;
  while (ready.length) {
    done++;
    for (const to of successors[ready.pop()!]!) if (--incoming[to]! === 0) ready.push(to);
  }
  return done === successors.length;
}
