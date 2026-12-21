// Pure geometry for the Neuse River: where its banks are, how far a point is
// from the water, and the level of the water along it. Shared by the terrain
// carving, the water mesh, the boats and the tests. Layout metres, x = east,
// y = north; the river flows from the first point to the last (north to south).

export class RiverPath {
  /**
   * @param {{pts: number[][]}} river baked centreline [x, y, width to left bank, width to right bank];
   *   "left" is the left hand looking downstream (the east bank here).
   */
  constructor(river) {
    const src = river.pts;
    this.name = river.n || 'the river';
    const n = src.length;
    this.x = new Float32Array(n); this.y = new Float32Array(n);
    this.l = new Float32Array(n); this.r = new Float32Array(n);
    this.tx = new Float32Array(n); this.ty = new Float32Array(n);
    this.s = new Float32Array(n); // distance along, metres
    this.level = new Float32Array(n); // water surface (scene height); set by setLevels
    for (let i = 0; i < n; i++) { [this.x[i], this.y[i], this.l[i], this.r[i]] = src[i]; }
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      const dx = this.x[b] - this.x[a], dy = this.y[b] - this.y[a], L = Math.hypot(dx, dy) || 1;
      this.tx[i] = dx / L; this.ty[i] = dy / L;
      if (i) this.s[i] = this.s[i - 1] + Math.hypot(this.x[i] - this.x[i - 1], this.y[i] - this.y[i - 1]);
    }
    this.n = n;
    this.length = this.s[n - 1];
    this.buildIndex();
  }

  /** Left (east) normal at sample i. */
  nx(i) { return -this.ty[i]; }
  ny(i) { return this.tx[i]; }

  /** Bank outline: the left bank downstream, then the right bank back up. `extra` widens it. */
  polygon(extra = 0, step = 1) {
    const left = [], right = [];
    for (let i = 0; i < this.n; i += step) {
      const nx = this.nx(i), ny = this.ny(i);
      left.push([this.x[i] + nx * (this.l[i] + extra), this.y[i] + ny * (this.l[i] + extra)]);
      right.push([this.x[i] - nx * (this.r[i] + extra), this.y[i] - ny * (this.r[i] + extra)]);
    }
    return left.concat(right.reverse());
  }

  buildIndex() {
    this.cell = 25;
    this.grid = new Map();
    for (let i = 0; i < this.n - 1; i++) {
      const pad = Math.max(this.l[i], this.r[i]) + 45;
      const x0 = Math.min(this.x[i], this.x[i + 1]) - pad, x1 = Math.max(this.x[i], this.x[i + 1]) + pad;
      const y0 = Math.min(this.y[i], this.y[i + 1]) - pad, y1 = Math.max(this.y[i], this.y[i + 1]) + pad;
      for (let gx = Math.floor(x0 / this.cell); gx <= Math.floor(x1 / this.cell); gx++)
        for (let gy = Math.floor(y0 / this.cell); gy <= Math.floor(y1 / this.cell); gy++) {
          const k = gx * 65536 + gy;
          let list = this.grid.get(k);
          if (!list) this.grid.set(k, (list = []));
          list.push(i);
        }
    }
  }

  /**
   * Where (x, y) is relative to the river, or null when it is well away from it.
   * `lat` is metres left (east) of the centreline, `edge` is metres inside the
   * water from the nearer bank (negative on land), `s` is distance along.
   */
  query(x, y, out = {}) {
    const list = this.grid.get(Math.floor(x / this.cell) * 65536 + Math.floor(y / this.cell));
    if (!list) return null;
    let best = Infinity, bi = -1, bf = 0, blat = 0;
    for (const i of list) {
      const ax = this.x[i], ay = this.y[i], dx = this.x[i + 1] - ax, dy = this.y[i + 1] - ay;
      const L2 = dx * dx + dy * dy || 1;
      const f = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
      const px = ax + dx * f, py = ay + dy * f;
      const d = Math.hypot(x - px, y - py);
      if (d < best) { best = d; bi = i; bf = f; blat = (dx * (y - ay) - dy * (x - ax)) / Math.sqrt(L2); }
    }
    if (bi < 0) return null;
    // Off either end of the mapped stretch counts as away from the river.
    if ((bi === 0 && bf === 0) || (bi === this.n - 2 && bf === 1)) return null;
    const half = blat >= 0 ? this.l[bi] + (this.l[bi + 1] - this.l[bi]) * bf : this.r[bi] + (this.r[bi + 1] - this.r[bi]) * bf;
    out.i = bi; out.f = bf;
    out.s = this.s[bi] + (this.s[bi + 1] - this.s[bi]) * bf;
    out.lat = blat;
    out.half = half;
    out.edge = half - Math.abs(blat);
    out.level = this.level[bi] + (this.level[bi + 1] - this.level[bi]) * bf;
    return out;
  }

  /** Point, direction, widths and water level at distance s along the river. */
  at(s, out = {}) {
    s = Math.max(0, Math.min(this.length, s));
    let lo = 0, hi = this.n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.s[m] <= s) lo = m; else hi = m; }
    const f = (s - this.s[lo]) / ((this.s[hi] - this.s[lo]) || 1);
    const mix = (arr) => arr[lo] + (arr[hi] - arr[lo]) * f;
    out.x = mix(this.x); out.y = mix(this.y);
    let tx = mix(this.tx), ty = mix(this.ty);
    const L = Math.hypot(tx, ty) || 1; tx /= L; ty /= L;
    out.tx = tx; out.ty = ty; out.nx = -ty; out.ny = tx;
    out.l = mix(this.l); out.r = mix(this.r);
    out.level = mix(this.level);
    return out;
  }

  /**
   * Set the water surface from the ground: just under the lower bank at each
   * point, never rising downstream, eased so the surface has no steps.
   * @param {(x:number, y:number) => number} ground height at a layout point
   */
  setLevels(ground) {
    const raw = new Float32Array(this.n);
    for (let i = 0; i < this.n; i++) {
      const nx = this.nx(i), ny = this.ny(i);
      const hl = ground(this.x[i] + nx * (this.l[i] + 2), this.y[i] + ny * (this.l[i] + 2));
      const hr = ground(this.x[i] - nx * (this.r[i] + 2), this.y[i] - ny * (this.r[i] + 2));
      raw[i] = Math.min(hl, hr) - 0.7;
    }
    for (let i = 1; i < this.n; i++) raw[i] = Math.min(raw[i], raw[i - 1]);
    // Ease out the steps, then make sure it still never runs uphill.
    for (let pass = 0; pass < 4; pass++) {
      const v = raw.slice();
      for (let i = 0; i < this.n; i++) {
        let sum = 0, c = 0;
        for (let j = Math.max(0, i - 6); j <= Math.min(this.n - 1, i + 6); j++) { sum += v[j]; c++; }
        raw[i] = Math.min(sum / c, v[i] + 0.15);
      }
    }
    for (let i = 1; i < this.n; i++) raw[i] = Math.min(raw[i], raw[i - 1]);
    this.level.set(raw);
  }
}
