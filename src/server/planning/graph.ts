/**
 * Small, pure graph helpers for plan dependencies. Keys are task keys (or virtual
 * node ids); an edge `a → b` means a must finish before b starts.
 */

export type Edges = Map<string, Set<string>>;

export function addEdge(edges: Edges, from: string, to: string): void {
  let s = edges.get(from);
  if (!s) edges.set(from, (s = new Set()));
  s.add(to);
}

/**
 * Every elementary cycle reachable is not needed; one representative cycle per
 * strongly connected component is enough to explain the problem. Returns each as a
 * closed path, e.g. ["T1", "T2", "T3", "T1"].
 */
export function findCycles(nodes: readonly string[], edges: Edges): string[][] {
  let index = 0;
  const idx = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const components: string[][] = [];

  // Iterative Tarjan, so a long chain can't overflow the call stack.
  for (const root of nodes) {
    if (idx.has(root)) continue;
    const work: Array<{ node: string; it: Iterator<string> }> = [];
    const visit = (n: string) => {
      idx.set(n, index);
      low.set(n, index);
      index++;
      stack.push(n);
      onStack.add(n);
      work.push({ node: n, it: (edges.get(n) ?? new Set<string>()).values() });
    };
    visit(root);
    while (work.length) {
      const top = work[work.length - 1];
      const next = top.it.next();
      if (!next.done) {
        const m = next.value;
        if (!idx.has(m)) visit(m);
        else if (onStack.has(m)) low.set(top.node, Math.min(low.get(top.node)!, idx.get(m)!));
        continue;
      }
      work.pop();
      if (work.length) {
        const parent = work[work.length - 1].node;
        low.set(parent, Math.min(low.get(parent)!, low.get(top.node)!));
      }
      if (low.get(top.node) === idx.get(top.node)) {
        const comp: string[] = [];
        let m: string;
        do {
          m = stack.pop()!;
          onStack.delete(m);
          comp.push(m);
        } while (m !== top.node);
        const selfLoop = comp.length === 1 && (edges.get(comp[0])?.has(comp[0]) ?? false);
        if (comp.length > 1 || selfLoop) components.push(comp);
      }
    }
  }
  return components.map((comp) => cycleWithin(new Set(comp), edges, comp.sort()[0]));
}

/** A concrete cycle through `start` using only nodes of one component. */
function cycleWithin(comp: Set<string>, edges: Edges, start: string): string[] {
  const prev = new Map<string, string>();
  const queue = [start];
  const seen = new Set([start]);
  while (queue.length) {
    const n = queue.shift()!;
    for (const m of [...(edges.get(n) ?? [])].sort()) {
      if (!comp.has(m)) continue;
      if (m === start) {
        const path = [start];
        for (let c: string | undefined = n; c !== undefined && c !== start; c = prev.get(c)) path.splice(1, 0, c);
        path.push(start);
        return path;
      }
      if (!seen.has(m)) {
        seen.add(m);
        prev.set(m, n);
        queue.push(m);
      }
    }
  }
  return [start, start];
}

/** Kahn's algorithm. Returns null when there is a cycle. Ties keep the input order. */
export function topoSort(nodes: readonly string[], edges: Edges): string[] | null {
  const indeg = new Map(nodes.map((n) => [n, 0]));
  for (const [, tos] of edges) for (const t of tos) if (indeg.has(t)) indeg.set(t, indeg.get(t)! + 1);
  const order: string[] = [];
  const ready = nodes.filter((n) => indeg.get(n) === 0);
  while (ready.length) {
    const n = ready.shift()!;
    order.push(n);
    for (const m of edges.get(n) ?? []) {
      if (!indeg.has(m)) continue;
      indeg.set(m, indeg.get(m)! - 1);
      if (indeg.get(m) === 0) ready.push(m);
    }
  }
  return order.length === nodes.length ? order : null;
}

/** All nodes reachable from `from` (not including it unless on a cycle). */
export function reachable(from: string, edges: Edges): Set<string> {
  const out = new Set<string>();
  const stack = [...(edges.get(from) ?? [])];
  while (stack.length) {
    const n = stack.pop()!;
    if (out.has(n)) continue;
    out.add(n);
    for (const m of edges.get(n) ?? []) stack.push(m);
  }
  return out;
}

export function reverse(edges: Edges): Edges {
  const r: Edges = new Map();
  for (const [from, tos] of edges) for (const to of tos) addEdge(r, to, from);
  return r;
}
