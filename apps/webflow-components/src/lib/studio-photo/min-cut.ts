/**
 * Boykov-Kolmogorov max-flow on an 8-connected pixel graph.
 *
 * Neighbour slots are ordered so that slot `7 - k` is the way back along slot
 * `k`; that is what lets the arcs live in flat arrays with no edge objects.
 */
export interface PixelGraph {
  /** Neighbour node per slot, or -1. Length `nodes * 8`. */
  neighbours: Int32Array;
  /** Capacity from the node along each slot. Length `nodes * 8`. */
  capacity: Float32Array;
  /** Source capacity minus sink capacity. */
  terminal: Float32Array;
}

const NONE = -1;
const TERMINAL = -2;
const ORPHAN = -3;
const SOURCE = 1;
const SINK = 2;

/** Returns 1 for nodes left on the source side of the minimum cut. */
export function minCut({
  neighbours,
  capacity: cap,
  terminal,
}: PixelGraph): Uint8Array {
  const n = terminal.length;
  const parent = new Int32Array(n).fill(NONE);
  const tree = new Uint8Array(n);
  const stamp = new Int32Array(n);
  const depth = new Int32Array(n);
  const queued = new Uint8Array(n);
  let active: number[] = [];
  let head = 0;
  let time = 0;
  const orphans: number[] = [];

  const activate = (i: number): void => {
    if (queued[i]) return;
    queued[i] = 1;
    active.push(i);
  };
  const orphan = (i: number): void => {
    parent[i] = ORPHAN;
    orphans.push(i);
  };
  /** Can flow still pass between `i` and its neighbour in slot `k`, in tree `t`'s direction? */
  const open = (i: number, k: number, t: number): boolean =>
    t === SOURCE
      ? cap[i * 8 + k] > 0
      : cap[neighbours[i * 8 + k] * 8 + 7 - k] > 0;

  for (let i = 0; i < n; i++) {
    if (terminal[i] === 0) continue;
    tree[i] = terminal[i] > 0 ? SOURCE : SINK;
    parent[i] = TERMINAL;
    depth[i] = 1;
    activate(i);
  }

  const augment = (s: number, slot: number): void => {
    const t = neighbours[s * 8 + slot];
    let flow = cap[s * 8 + slot];
    let i = s;
    while (parent[i] !== TERMINAL) {
      const k = parent[i];
      const p = neighbours[i * 8 + k];
      flow = Math.min(flow, cap[p * 8 + 7 - k]);
      i = p;
    }
    flow = Math.min(flow, terminal[i]);
    for (i = t; parent[i] !== TERMINAL; i = neighbours[i * 8 + parent[i]]) {
      flow = Math.min(flow, cap[i * 8 + parent[i]]);
    }
    flow = Math.min(flow, -terminal[i]);

    cap[s * 8 + slot] -= flow;
    cap[t * 8 + 7 - slot] += flow;
    i = s;
    while (parent[i] !== TERMINAL) {
      const k = parent[i];
      const p = neighbours[i * 8 + k];
      cap[i * 8 + k] += flow;
      cap[p * 8 + 7 - k] -= flow;
      if (cap[p * 8 + 7 - k] <= 1e-6) {
        cap[p * 8 + 7 - k] = 0;
        orphan(i);
      }
      i = p;
    }
    terminal[i] -= flow;
    if (terminal[i] <= 1e-6) {
      terminal[i] = 0;
      orphan(i);
    }
    i = t;
    while (parent[i] !== TERMINAL) {
      const k = parent[i];
      const p = neighbours[i * 8 + k];
      cap[p * 8 + 7 - k] += flow;
      cap[i * 8 + k] -= flow;
      if (cap[i * 8 + k] <= 1e-6) {
        cap[i * 8 + k] = 0;
        orphan(i);
      }
      i = p;
    }
    terminal[i] += flow;
    if (terminal[i] >= -1e-6) {
      terminal[i] = 0;
      orphan(i);
    }
    if (cap[s * 8 + slot] <= 1e-6) cap[s * 8 + slot] = 0;
  };

  /** Distance to a terminal through live parents, or Infinity. */
  const rootDistance = (start: number): number => {
    let d = 0;
    let j = start;
    for (;;) {
      if (stamp[j] === time) {
        d += depth[j];
        break;
      }
      const p = parent[j];
      d++;
      if (p === TERMINAL) {
        stamp[j] = time;
        depth[j] = 1;
        break;
      }
      if (p === ORPHAN || p === NONE) return Infinity;
      j = neighbours[j * 8 + p];
    }
    let left = d;
    for (j = start; stamp[j] !== time; j = neighbours[j * 8 + parent[j]]) {
      stamp[j] = time;
      depth[j] = left--;
    }
    return d;
  };

  const adopt = (i: number): void => {
    const t = tree[i];
    let best = NONE;
    let bestDistance = Infinity;
    for (let k = 0; k < 8; k++) {
      const j = neighbours[i * 8 + k];
      // Flow reaches a source node from its parent, and leaves a sink node to it.
      if (j < 0 || tree[j] !== t || !open(j, 7 - k, t)) continue;
      const d = rootDistance(j);
      if (d < bestDistance) {
        bestDistance = d;
        best = k;
      }
    }
    if (best !== NONE) {
      parent[i] = best;
      stamp[i] = time;
      depth[i] = bestDistance + 1;
      return;
    }
    for (let k = 0; k < 8; k++) {
      const j = neighbours[i * 8 + k];
      if (j < 0 || tree[j] !== t) continue;
      if (open(j, 7 - k, t)) activate(j);
      if (parent[j] === 7 - k) orphan(j);
    }
    parent[i] = NONE;
    tree[i] = 0;
  };

  while (head < active.length) {
    const i = active[head];
    if (head > 65536) {
      active = active.slice(head);
      head = 0;
    }
    if (!tree[i]) {
      queued[i] = 0;
      head++;
      continue;
    }
    const t = tree[i];
    let from = NONE;
    let slot = 0;
    for (let k = 0; k < 8; k++) {
      const j = neighbours[i * 8 + k];
      if (j < 0 || !open(i, k, t)) continue;
      if (!tree[j]) {
        tree[j] = t;
        parent[j] = 7 - k;
        stamp[j] = stamp[i];
        depth[j] = depth[i] + 1;
        activate(j);
      } else if (tree[j] !== t) {
        from = t === SOURCE ? i : j;
        slot = t === SOURCE ? k : 7 - k;
        break;
      } else if (
        stamp[j] <= stamp[i] &&
        depth[j] > depth[i] &&
        parent[j] >= 0
      ) {
        parent[j] = 7 - k;
        stamp[j] = stamp[i];
        depth[j] = depth[i] + 1;
      }
    }
    time++;
    if (from === NONE) {
      queued[i] = 0;
      head++;
      continue;
    }
    augment(from, slot);
    while (orphans.length) adopt(orphans.pop() as number);
  }

  return Uint8Array.from(tree, (t) => (t === SOURCE ? 1 : 0));
}
