// Loads the baked Riverwood layout and terrain, and offers lookups the rest of
// the world uses: ground height, distance to the fog wall, nearest street.
//
// Layout coordinates are metres with x = east, y = north. In the 3D scene we use
// X = east, Z = -north, Y = up, so a layout point [x, y] sits at (x, h, -y).

import { roundabout } from './start.js';
import { RiverPath } from './riverpath.js';

const base = import.meta.env.BASE_URL;

/** Riverwood is gentle Piedmont country; we exaggerate it so walks have some up and down. */
export const TERRAIN = { exaggeration: 1.76, hills: 5.6 };

/** The terrain mesh uses every Nth height sample; heightAt follows the same triangles. */
export const SURFACE_STEP = 2;

/**
 * Smooth, deterministic rolling hills in the range 0..1, a few hundred metres
 * across, layered from two octaves of value noise.
 */
export function rollingHills(x, y) {
  return 0.65 * valueNoise(x / 260, y / 260) + 0.35 * valueNoise(x / 110 + 17.3, y / 110 - 4.1);
}

function hash2(i, j) {
  let h = Math.imul(i, 374761393) + Math.imul(j, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise(x, y) {
  const i = Math.floor(x), j = Math.floor(y);
  const fx = x - i, fy = y - j;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash2(i, j), b = hash2(i + 1, j), c = hash2(i, j + 1), d = hash2(i + 1, j + 1);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

export async function loadWorldData(onProgress = () => {}) {
  const layoutRes = await fetch(`${base}data/riverwood.json`);
  const layout = await layoutRes.json();
  onProgress(0.15);
  const heightRes = await fetch(`${base}data/${layout.terrain.file}`);
  const heights = new Uint16Array(await heightRes.arrayBuffer());
  onProgress(0.25);
  // Real trees (satellite canopy + winter lidar), if baked
  let trees = null;
  if (layout.trees) {
    const res = await fetch(`${base}data/${layout.trees.file}`);
    if (res.ok) trees = decodeTrees(await res.arrayBuffer());
  }
  onProgress(0.3);
  const world = new WorldData(layout, heights);
  world.trees = trees;
  return world;
}

/**
 * Unpack trees.bin: 6 bytes per tree (int16 x*4, int16 y*4, uint8 height*4,
 * uint8 evergreen*255). Returns { x, y, h, ever } typed arrays in layout metres.
 */
export function decodeTrees(buffer) {
  const v = new DataView(buffer);
  const n = Math.floor(buffer.byteLength / 6);
  const x = new Float32Array(n), y = new Float32Array(n), h = new Float32Array(n), ever = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = v.getInt16(i * 6, true) / 4;
    y[i] = v.getInt16(i * 6 + 2, true) / 4;
    h[i] = v.getUint8(i * 6 + 4) / 4;
    ever[i] = v.getUint8(i * 6 + 5) / 255;
  }
  return { x, y, h, ever, count: n };
}

export class WorldData {
  /**
   * @param {object} layout baked riverwood.json
   * @param {Uint16Array} heights baked heightfield (centimetres above the lowest point)
   * @param {{exaggeration?: number, hills?: number}} [opts] terrain drama: real relief is
   *   multiplied by `exaggeration`, then rolling hills of up to `hills` metres are added.
   */
  constructor(layout, heights, { exaggeration = TERRAIN.exaggeration, hills = TERRAIN.hills } = {}) {
    this.layout = layout;
    const t = layout.terrain;
    this.t = t;
    this.cols = t.cols;
    this.rows = t.rows;
    this.heights = new Float32Array(heights.length);
    // Store heights relative to the lowest point so the scene stays near y = 0.
    for (let j = 0; j < t.rows; j++)
      for (let i = 0; i < t.cols; i++) {
        const k = j * t.cols + i;
        const x = t.minX + i * t.step, y = t.minY + j * t.step;
        this.heights[k] = heights[k] * t.unit * exaggeration + hills * rollingHills(x, y);
      }
    this.minX = t.minX;
    this.minY = t.minY;
    this.maxX = t.minX + (t.cols - 1) * t.step;
    this.maxY = t.minY + (t.rows - 1) * t.step;
    this.boundary = layout.boundary;
    this.buildIndexes();
    this.river = layout.river?.pts?.length > 3 ? new RiverPath(layout.river) : null;
    if (this.river) this.carveRiver();
    this.frozen = this.flattenWater();
    this.plaza = this.levelPlaza();
  }

  /**
   * The island in the Athletic Club Boulevard roundabout is graded level for
   * the fountain plaza: flat out to two thirds of its radius, easing back into
   * the real slope by the kerb, with the pond's bed dug half a metre down.
   * Returns { c, island, pondR, level } or null.
   */
  levelPlaza() {
    const rb = roundabout(this);
    if (!rb) return null;
    const t = this.t, [cx, cy] = rb.c, island = rb.radius - 5, pondR = island * 0.56;
    let sum = 0, n = 0;
    for (let r = 0; r <= island; r += 2)
      for (let k = 0; k < 16; k++) { sum += this.rawHeight(cx + Math.cos((k / 16) * Math.PI * 2) * r, cy + Math.sin((k / 16) * Math.PI * 2) * r); n++; }
    const level = sum / n;
    const i0 = Math.max(0, Math.floor((cx - island - t.minX) / t.step)), i1 = Math.min(t.cols - 1, Math.ceil((cx + island - t.minX) / t.step));
    const j0 = Math.max(0, Math.floor((cy - island - t.minY) / t.step)), j1 = Math.min(t.rows - 1, Math.ceil((cy + island - t.minY) / t.step));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const d = Math.hypot(t.minX + i * t.step - cx, t.minY + j * t.step - cy);
        if (d > island) continue;
        const k = j * t.cols + i;
        const u = Math.min(1, Math.max(0, (d - island * 0.66) / (island * 0.34)));
        const w = u * u * (3 - 2 * u);
        const flat = d < pondR - 2 ? level - 0.5 : level;
        this.heights[k] = flat * (1 - w) + this.heights[k] * w;
      }
    return { c: rb.c, island, pondR, level };
  }

  /**
   * The Neuse runs too fast to freeze. Cut its channel into the ground: the
   * water surface sits just under the lower bank, the bed shelves away from
   * the edges, and the banks slope down to the water.
   */
  carveRiver() {
    const R = this.river, t = this.t;
    R.setLevels((x, y) => this.rawHeight(x, y));
    const poly = R.polygon(12);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const i0 = Math.max(0, Math.floor((x0 - t.minX) / t.step)), i1 = Math.min(t.cols - 1, Math.ceil((x1 - t.minX) / t.step));
    const j0 = Math.max(0, Math.floor((y0 - t.minY) / t.step)), j1 = Math.min(t.rows - 1, Math.ceil((y1 - t.minY) / t.step));
    const q = {};
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const r = R.query(t.minX + i * t.step, t.minY + j * t.step, q);
        if (!r || r.edge < -12) continue;
        const k = j * t.cols + i;
        const want = r.edge >= 0 ? r.level - 0.6 - 1.8 * Math.min(1, r.edge / 9) : r.level + 0.25 + -r.edge * 0.55;
        if (want < this.heights[k]) this.heights[k] = want;
      }
  }

  /** Is (x, y) in the river (deeper than `margin` metres in from the bank)? */
  inRiver(x, y, margin = 0) {
    const r = this.river?.query(x, y, this._rq || (this._rq = {}));
    return !!r && r.edge > margin;
  }

  // ---------- terrain ----------
  rawHeight(x, y) {
    const t = this.t;
    const fx = Math.min(Math.max((x - t.minX) / t.step, 0), t.cols - 1.001);
    const fy = Math.min(Math.max((y - t.minY) / t.step, 0), t.rows - 1.001);
    const i = Math.floor(fx), j = Math.floor(fy);
    const ax = fx - i, ay = fy - j;
    const h = this.heights, c = t.cols;
    const a = h[j * c + i], b = h[j * c + i + 1], d = h[(j + 1) * c + i], e = h[(j + 1) * c + i + 1];
    return (a * (1 - ax) + b * ax) * (1 - ay) + (d * (1 - ax) + e * ax) * ay;
  }

  /**
   * Ground height at layout point (x = east, y = north), on exactly the
   * triangles the terrain mesh draws, so posts, roads and feet meet the snow.
   */
  heightAt(x, y) {
    const t = this.t, S = SURFACE_STEP, step = t.step * S;
    const cols = Math.floor((t.cols - 1) / S), rows = Math.floor((t.rows - 1) / S);
    const fx = Math.min(Math.max((x - t.minX) / step, 0), cols - 1e-4);
    const fy = Math.min(Math.max((y - t.minY) / step, 0), rows - 1e-4);
    const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
    const h = this.heights, c = t.cols;
    const at = (ii, jj) => h[jj * S * c + ii * S];
    const a = at(i, j), b = at(i + 1, j), cc = at(i, j + 1), d = at(i + 1, j + 1);
    // Same split as the mesh: triangles (a, b, c) and (b, d, c).
    return u + v <= 1 ? a + u * (b - a) + v * (cc - a) : d + (1 - u) * (cc - d) + (1 - v) * (b - d);
  }

  /** Ground height at a scene position (X, Z). */
  groundAt(X, Z) {
    return this.heightAt(X, -Z);
  }

  /**
   * Ponds and pools freeze flat: every grid point inside one is set to the
   * lowest height found along its shore. Returns the frozen polygons with
   * their ice level, for the ice-fishing camps.
   */
  flattenWater() {
    const L = this.layout, t = this.t;
    const polys = [
      ...(L.water || []).filter((w) => w.pts.length >= 3).map((w) => ({ kind: 'pond', pts: w.pts })),
      ...(L.areas || []).filter((a) => a.k === 'swimming_pool' && a.pts.length >= 3).map((a) => ({ kind: 'pool', pts: a.pts })),
    ];
    for (const poly of polys) {
      let level = Infinity;
      const pts = poly.pts;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / t.step));
        for (let k = 0; k < n; k++) level = Math.min(level, this.rawHeight(a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n));
      }
      if (poly.kind === 'pool') level -= 0.4; // a sunken pool
      poly.level = level;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const i0 = Math.max(0, Math.floor((x0 - t.minX) / t.step)), i1 = Math.min(t.cols - 1, Math.ceil((x1 - t.minX) / t.step));
      const j0 = Math.max(0, Math.floor((y0 - t.minY) / t.step)), j1 = Math.min(t.rows - 1, Math.ceil((y1 - t.minY) / t.step));
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          if (pointInPoly(t.minX + i * t.step, t.minY + j * t.step, pts)) this.heights[j * t.cols + i] = level;
        }
    }
    return polys;
  }

  // ---------- boundary ----------
  insideBoundary(x, y) {
    const poly = this.boundary;
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  /** Signed distance to the fog wall: positive inside, negative outside. Also returns the closest point. */
  boundaryDistance(x, y, out = {}) {
    const poly = this.boundary;
    let best = Infinity, bx = 0, by = 0;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)));
      const px = a[0] + t * dx, py = a[1] + t * dy;
      const d = Math.hypot(x - px, y - py);
      if (d < best) { best = d; bx = px; by = py; }
    }
    out.d = this.insideBoundary(x, y) ? best : -best;
    out.x = bx; out.y = by;
    return out;
  }

  // ---------- streets ----------
  buildIndexes() {
    // Bucket named road segments on a 50 m grid for quick "where am I" lookups.
    this.cell = 50;
    this.roadGrid = new Map();
    for (const r of this.layout.roads) {
      if (!r.n) continue;
      for (let i = 0; i < r.pts.length - 1; i++) {
        const a = r.pts[i], b = r.pts[i + 1];
        const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / this.cell) + 1;
        for (let s = 0; s <= steps; s++) {
          const x = a[0] + ((b[0] - a[0]) * s) / steps, y = a[1] + ((b[1] - a[1]) * s) / steps;
          const key = `${Math.floor(x / this.cell)},${Math.floor(y / this.cell)}`;
          let list = this.roadGrid.get(key);
          if (!list) this.roadGrid.set(key, (list = new Set()));
          list.add({ r, i });
        }
      }
    }
  }

  nearestStreet(x, y, maxDist = 40) {
    const cx = Math.floor(x / this.cell), cy = Math.floor(y / this.cell);
    let best = null, bestD = maxDist;
    for (let gx = cx - 1; gx <= cx + 1; gx++)
      for (let gy = cy - 1; gy <= cy + 1; gy++) {
        const list = this.roadGrid.get(`${gx},${gy}`);
        if (!list) continue;
        for (const { r, i } of list) {
          const a = r.pts[i], b = r.pts[i + 1];
          const dx = b[0] - a[0], dy = b[1] - a[1];
          const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
          const d = Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
          const weight = r.t === 'footway' || r.t === 'cycleway' ? 8 : 0; // prefer real streets
          if (d + weight < bestD) { bestD = d + weight; best = r; }
        }
      }
    return best;
  }
}

// ---------- small shared helpers ----------
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function polyCentroid(pts) {
  let x = 0, y = 0;
  for (const p of pts) { x += p[0]; y += p[1]; }
  return [x / pts.length, y / pts.length];
}
