// A walkable graph built from the real street and footpath network, with A*
// routing. Villagers use it to go between homes, the market and the commons.

export class RoadGraph {
  constructor(roads) {
    this.nodes = []; // {x, y, edges: [{to, len}]}
    const ids = new Map();
    const key = (p) => `${Math.round(p[0] * 2)},${Math.round(p[1] * 2)}`;
    const nodeFor = (p) => {
      const k = key(p);
      let id = ids.get(k);
      if (id === undefined) { id = this.nodes.length; ids.set(k, id); this.nodes.push({ x: p[0], y: p[1], edges: [] }); }
      return id;
    };
    for (const r of roads) {
      if (!['residential', 'secondary', 'tertiary', 'service', 'unclassified', 'footway', 'cycleway', 'path'].includes(r.t)) continue;
      for (let i = 0; i < r.pts.length - 1; i++) {
        const a = nodeFor(r.pts[i]), b = nodeFor(r.pts[i + 1]);
        if (a === b) continue;
        const A = this.nodes[a], B = this.nodes[b];
        const len = Math.hypot(A.x - B.x, A.y - B.y);
        A.edges.push({ to: b, len });
        B.edges.push({ to: a, len });
      }
    }
    // Grid for nearest-node queries
    this.cell = 40;
    this.grid = new Map();
    this.nodes.forEach((n, i) => {
      const k = `${Math.floor(n.x / this.cell)},${Math.floor(n.y / this.cell)}`;
      if (!this.grid.has(k)) this.grid.set(k, []);
      this.grid.get(k).push(i);
    });
    this.labelComponents();
  }

  labelComponents() {
    this.comp = new Int32Array(this.nodes.length).fill(-1);
    let c = 0;
    const sizes = [];
    for (let s = 0; s < this.nodes.length; s++) {
      if (this.comp[s] >= 0) continue;
      const stack = [s];
      this.comp[s] = c;
      let size = 0;
      while (stack.length) {
        const n = stack.pop();
        size++;
        for (const e of this.nodes[n].edges) if (this.comp[e.to] < 0) { this.comp[e.to] = c; stack.push(e.to); }
      }
      sizes.push(size);
      c++;
    }
    this.mainComp = sizes.indexOf(Math.max(...sizes));
  }

  nearest(x, y, mainOnly = true) {
    const gx = Math.floor(x / this.cell), gy = Math.floor(y / this.cell);
    let best = -1, bestD = Infinity;
    for (let r = 0; r <= 4 && best < 0; r++)
      for (let i = gx - r; i <= gx + r; i++)
        for (let j = gy - r; j <= gy + r; j++) {
          for (const id of this.grid.get(`${i},${j}`) || []) {
            if (mainOnly && this.comp[id] !== this.mainComp) continue;
            const n = this.nodes[id], d = (n.x - x) ** 2 + (n.y - y) ** 2;
            if (d < bestD) { bestD = d; best = id; }
          }
        }
    return best;
  }

  /**
   * A* from node a to node b; returns array of [x, y] or null.
   * @param {{allow?: (id: number) => boolean, notFirst?: number}} [o] `allow` limits which
   *   nodes may be used; `notFirst` is a node not to set off toward (no turning on the spot)
   */
  route(a, b, maxIter = 20000, { allow = null, notFirst = -1 } = {}) {
    if (a < 0 || b < 0) return null;
    const N = this.nodes;
    const g = new Map([[a, 0]]);
    const came = new Map();
    const open = [[Math.hypot(N[a].x - N[b].x, N[a].y - N[b].y), a]];
    const closed = new Set();
    let iter = 0;
    while (open.length && iter++ < maxIter) {
      // Small binary-heap-free pop: open lists stay short on this graph.
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i;
      const [, cur] = open[bi];
      open[bi] = open[open.length - 1];
      open.pop();
      if (cur === b) {
        const path = [[N[b].x, N[b].y]];
        let c = b;
        while (came.has(c)) { c = came.get(c); path.push([N[c].x, N[c].y]); }
        return path.reverse();
      }
      if (closed.has(cur)) continue;
      closed.add(cur);
      for (const e of N[cur].edges) {
        if (closed.has(e.to) || (cur === a && e.to === notFirst) || (allow && !allow(e.to))) continue;
        const ng = g.get(cur) + e.len;
        if (ng < (g.get(e.to) ?? Infinity)) {
          g.set(e.to, ng);
          came.set(e.to, cur);
          open.push([ng + Math.hypot(N[e.to].x - N[b].x, N[e.to].y - N[b].y), e.to]);
        }
      }
    }
    return null;
  }
}
