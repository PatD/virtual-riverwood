import { mulberry32 } from './rand.js';

// Painting the cobbles, pixel by pixel. Only numbers go in and out, so it can
// run on a spare processor core (see painter.js).

/**
 * Pack stones the way a mason would by hand: the big flat ones go down first
 * wherever they fit, then middling stones fill the gaps, then small chips and
 * pebbles wedge into what is left. No rows, no grid, every stone its own size
 * and shape. Positions wrap so the texture tiles. Exported for tests.
 * @param {object} o
 * @param {number} o.size canvas size in px
 * @param {number} o.rMax largest stone radius in px
 * @param {number} o.rMin smallest chip radius in px
 * @param {number} o.gap joint width in px
 * @param {number} [o.skip] chance a spot is left as bare earth (loose paths)
 * @param {() => number} o.rand seeded random
 */
export function packStones({ size, rMax, rMin, gap, skip = 0, rand }) {
  const stones = [];
  const cell = rMax * 2 + gap;
  const n = Math.max(1, Math.floor(size / cell));
  const grid = Array.from({ length: n * n }, () => []);
  const wrap = (d) => d - size * Math.round(d / size);
  const fits = (x, y, rad) => {
    const ci = Math.floor((x / size) * n), cj = Math.floor((y / size) * n);
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        const list = grid[((cj + dj + n) % n) * n + ((ci + di + n) % n)];
        for (const s of list) {
          const dx = wrap(s.x - x), dy = wrap(s.y - y);
          const need = s.r + rad + gap;
          if (dx * dx + dy * dy < need * need) return false;
        }
      }
    return true;
  };
  // Sizes step down from boulders to chips; small ones get many more tries.
  const steps = 7;
  for (let k = 0; k < steps; k++) {
    const t = k / (steps - 1);
    const hi = rMax * Math.pow(rMin / rMax, t * 0.92), lo = hi * 0.72;
    const tries = Math.round(((size * size) / (hi * hi)) * 1.6);
    for (let i = 0; i < tries; i++) {
      const rad = lo + rand() * (hi - lo);
      const x = rand() * size, y = rand() * size;
      if (!fits(x, y, rad)) continue;
      if (skip && rand() < skip * (1 - t * 0.6)) {
        // Reserve the spot as bare earth so it doesn't get filled with chips.
        const hole = { x, y, r: rad, hole: true };
        grid[Math.floor((y / size) * n) * n + Math.floor((x / size) * n)].push(hole);
        continue;
      }
      const s = { x, y, r: rad };
      stones.push(s);
      grid[Math.floor((y / size) * n) * n + Math.floor((x / size) * n)].push(s);
    }
  }
  return stones;
}

// Tileable value noise (period in lattice cells), smooth-stepped. For a period
// used over and over, noise.at(p) gives the same values from remembered lattice
// points (x and y from 0 to p + 65), several times faster.
export function makeNoise(seed) {
  const hash = (i, j, p) => {
    i = ((i % p) + p) % p; j = ((j % p) + p) % p;
    let h = (i * 374761393 + j * 668265263 + seed * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const noise = (x, y, p) => {
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = hash(i, j, p), b = hash(i + 1, j, p), c = hash(i, j + 1, p), d = hash(i + 1, j + 1, p);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  noise.at = (p) => {
    const w = Math.ceil(p) + 68, T = new Float64Array(w * w);
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) T[j * w + i] = hash(i, j, p);
    return (x, y) => {
      const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, k = j * w + i;
      const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
      const a = T[k], b = T[k + 1], c = T[k + w], d = T[k + w + 1];
      return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    };
  };
  return noise;
}

/**
 * Paint tileable hand-laid cobbles. Stones are packed biggest-first, then
 * each one is grown out to meet its neighbours (a weighted Voronoi fit), the
 * way a mason turns and wedges odd-sized rocks until they lock together.
 * Corners are rounded, joints vary in width, and every stone gets its own rock
 * colour and its own amount of dirt: some scrubbed clean by boots and weather,
 * others caked in mud, moss or soot, with broad unswept patches and snow in
 * the joints. Returns colour and bump pixels (RGBA), and the washes of grime and
 * snow still to be brushed over the colour (see brush in cobbles.js).
 */
export function stonePixels({ size = 1024, rMax = 46, rMin = 6, gap = 2.5, loose = false, seed = 5 }) {
  const r = mulberry32(seed);
  const noise = makeNoise(seed);
  const wrapD = (d) => d - size * Math.round(d / size);

  // Broad grime patches: stones under one are muddier, outside may be clean.
  const patches = Array.from({ length: loose ? 10 : 14 }, () => ({ x: r() * size, y: r() * size, rad: 80 + r() * 200, k: 0.3 + r() * 0.5 }));
  const grimeAt = (x, y) => {
    let v = 0;
    for (const p of patches) {
      const dx = wrapD(p.x - x), dy = wrapD(p.y - y);
      if (dx * dx + dy * dy > p.rad * p.rad * 1.0001) continue; // most pixels are far from most patches
      const d = Math.hypot(dx, dy) / p.rad;
      if (d < 1) v = Math.max(v, p.k * (1 - d * d));
    }
    return v;
  };

  // Seeds: hand-packed stones (tight, gap 0) plus bare-earth holes on paths
  const packed = packStones({ size, rMax, rMin, gap: 0, skip: loose ? 0.28 : 0, rand: r });
  const ROCK = [
    [152, 150, 146], [126, 124, 122], [170, 162, 150], [108, 104, 100],
    [142, 134, 122], [182, 180, 176], [120, 116, 128], [154, 140, 124], [96, 94, 92],
  ];
  const seeds = packed.map((s) => {
    const base = ROCK[Math.floor(r() * ROCK.length)];
    const vary = (r() - 0.5) * 36;
    const roll = r();
    const grime = Math.max(0, Math.min(1, grimeAt(s.x, s.y) * 0.8 + (roll < 0.35 ? -1 : roll < 0.8 ? 0.1 + r() * 0.25 : 0.45 + r() * 0.4)));
    const clean = grime <= 0.05;
    const moss = !clean && r() < 0.12;
    const soot = !clean && !moss && r() < 0.07;
    return {
      x: s.x, y: s.y, r: s.r, w: s.r * s.r,
      c: base.map((v) => v + vary + (clean ? 16 : 0)),
      grime: clean ? 0 : grime, moss, soot,
      frost: r() < (clean ? 0.55 : 0.2),
      peak: 0.55 + 0.45 * (s.r / rMax) - (r() < 0.12 ? 0.25 : 0),
      tx: (r() - 0.5) * 0.8, ty: (r() - 0.5) * 0.8, // tilt of the dome
      grain: 2 + r() * 6, // speckle scale
      phase: r() * 64,
    };
  });
  // Bare-earth holes from loose packing become earth cells
  if (loose) {
    const holes = packStones({ size, rMax: rMax * 0.8, rMin: rMax * 0.3, gap: 0, rand: mulberry32(seed + 7) })
      .filter(() => r() < 0.12);
    for (const h of holes) seeds.push({ x: h.x, y: h.y, r: h.r, w: h.r * h.r, hole: true });
  }

  // Neighbour lists: any stone close enough to share an edge
  const cellN = Math.max(1, Math.floor(size / (rMax * 2.6)));
  const grid = Array.from({ length: cellN * cellN }, () => []);
  const cellOf = (v) => Math.min(cellN - 1, Math.floor((v / size) * cellN));
  seeds.forEach((s, i) => grid[cellOf(s.y) * cellN + cellOf(s.x)].push(i));
  const reachN = Math.ceil(cellN * (rMax * 2.6) / size) ;
  for (const [i, s] of seeds.entries()) {
    s.nb = [];
    const ci = cellOf(s.x), cj = cellOf(s.y);
    const seen = new Set();
    for (let dj = -reachN; dj <= reachN; dj++)
      for (let di = -reachN; di <= reachN; di++) {
        const key = ((cj + dj + cellN) % cellN) * cellN + ((ci + di + cellN) % cellN);
        if (seen.has(key)) continue;
        seen.add(key);
        for (const k of grid[key]) {
          if (k === i) continue;
          const o = seeds[k];
          const dx = wrapD(o.x - s.x), dy = wrapD(o.y - s.y);
          const sep = Math.hypot(dx, dy);
          if (sep < s.r + o.r + rMax * 0.7) s.nb.push({ dx, dy, w: o.w, sep: sep || 1 });
        }
      }
  }

  const D = new Uint8ClampedArray(size * size * 4), B = new Uint8ClampedArray(size * size * 4);
  const owned = new Uint8Array(size * size);
  // Default everything to earth first
  for (let o = 0; o < D.length; o += 4) { D[o] = 80; D[o + 1] = 70; D[o + 2] = 60; D[o + 3] = 255; B[o] = B[o + 1] = B[o + 2] = 20; B[o + 3] = 255; }
  const n9 = noise.at(size / 9), n40 = noise.at(size / 40), n3 = noise.at(size / 3), n22 = noise.at(size / 22), n18 = noise.at(size / 18), n7 = noise.at(size / 7), n6 = noise.at(size / 6), n14 = noise.at(size / 14);
  const round = gap * 3; // corner rounding
  for (const s of seeds) {
    const R = Math.ceil(s.r + rMax * 0.6);
    const x0 = Math.floor(s.x), y0 = Math.floor(s.y);
    for (let py = -R; py <= R; py++)
      for (let px = -R; px <= R; px++) {
        const x = (((x0 + px) % size) + size) % size, y = (((y0 + py) % size) + size) % size;
        const pix = y * size + x;
        if (owned[pix]) continue;
        const bx = x0 + px - s.x, by = y0 + py - s.y;
        const bp = bx * bx + by * by - s.w;
        // Own this pixel only if no neighbour is nearer; meanwhile soft-min
        // the distances to the shared edges for rounded corners.
        let e1 = 1e9, e2 = 1e9, mine = true;
        for (const nb of s.nb) {
          const ox = bx - nb.dx, oy = by - nb.dy;
          const e = (ox * ox + oy * oy - nb.w - bp) / (2 * nb.sep);
          if (e < 0) { mine = false; break; }
          if (e < e1) { e2 = e1; e1 = e; } else if (e < e2) e2 = e;
        }
        if (!mine) continue;
        owned[pix] = 1;
        // Smooth min of the two nearest edges rounds the corners
        const hk = Math.max(round - Math.abs(e1 - e2), 0) / round;
        const edge = Math.min(e1, e2, round * 8) - hk * hk * round * 0.25;
        paint(s, x, y, bx, by, edge, pix * 4);
      }
  }

  function paint(s, x, y, bx, by, edge, o) {
      // Ragged rock outline and joints that widen and narrow
      edge += (n9(x / 9, y / 9) - 0.5) * gap * 1.6;
      const joint = gap * (0.6 + n40(x / 40 + 3, y / 40) * 1.1);
      // Joint fill: earth, grit, packed snow
      const nE = n3(x / 3, y / 3);
      const mud = grimeAt(x, y);
      const snowy = mud < 0.4 && n22(x / 22 + 11, y / 22) > 0.7;
      let jr = 78 + nE * 34, jg = 68 + nE * 30, jb = 58 + nE * 26;
      jr -= mud * 26; jg -= mud * 24; jb -= mud * 20;
      if (snowy) { jr = 226 + nE * 20; jg = 232 + nE * 18; jb = 238 + nE * 14; }
      if (s.hole || edge < joint) {
        const t = s.hole ? 0 : Math.max(0, Math.min(1, (edge - joint + 1.5) / 1.5));
        D[o] = jr; D[o + 1] = jg; D[o + 2] = jb;
        B[o] = B[o + 1] = B[o + 2] = (snowy ? 70 : 20) + t * 40;
        return;
      }
      const inner = edge - joint; // px inside the stone
      const rr = s.r;
      // Dome: rises fast from the edge, flatter on top, tilted
      const lx = bx / rr, ly = by / rr;
      const dome = Math.min(1, inner / (rr * 0.45));
      const h = s.peak * Math.sqrt(dome) * (1 + (lx * s.tx + ly * s.ty) * 0.3);
      B[o] = B[o + 1] = B[o + 2] = Math.max(0, Math.min(255, 60 + h * 195));
      // Rock colour, speckle and a light top-left sheen
      const sp = noise(x / s.grain + s.phase, y / s.grain, size / s.grain) - 0.5;
      const big = n18(x / 18 + s.phase, y / 18) - 0.5;
      let cr = s.c[0] + sp * 30 + big * 26, cg = s.c[1] + sp * 30 + big * 24, cb = s.c[2] + sp * 28 + big * 22;
      const sheen = Math.max(0, 1 - Math.hypot(lx + 0.25, ly + 0.3) * 1.5) * dome;
      cr += sheen * 26; cg += sheen * 26; cb += sheen * 28;
      // Darker rim where it dips into the joint
      const rim = 1 - Math.min(1, inner / 3.5);
      cr -= rim * 34; cg -= rim * 34; cb -= rim * 32;
      // Dirt: creeps in from the edges, blotchy, heavier under patches
      if (s.grime > 0) {
        const blot = n7(x / 7 + s.phase, y / 7 + 5);
        const creep = 1 - Math.min(1, inner / (rr * 0.6));
        const d = Math.min(1, s.grime * (0.35 + creep * 0.7) + (blot > 0.7 - s.grime * 0.3 ? s.grime * 0.6 : 0));
        cr += (84 - cr) * d * 0.7; cg += (66 - cg) * d * 0.7; cb += (48 - cb) * d * 0.7;
      }
      if (s.moss) {
        const m = Math.max(0, n6(x / 6 + s.phase, y / 6) * 1.6 - 0.6) * (1 - dome * 0.6);
        cr += (70 - cr) * m; cg += (92 - cg) * m; cb += (48 - cb) * m;
      }
      if (s.soot) { cr *= 0.55; cg *= 0.55; cb *= 0.56; }
      if (s.frost) {
        const fn = n14(x / 14 + s.phase, y / 14 + 9);
        const f = Math.max(0, Math.min(1, (fn - 0.45) / 0.3)) * dome * 0.55;
        cr += (238 - cr) * f; cg += (242 - cg) * f; cb += (248 - cb) * f;
      }
      D[o] = cr; D[o + 1] = cg; D[o + 2] = cb;
  }

  // Unswept grime washed over the dirty patches, and drifted snow in hollows
  const washes = [];
  for (const p of patches) if (r() < 0.7) washes.push({ x: p.x, y: p.y, rad: p.rad * 0.9, rgb: '70,54,40', a: 0.08 + p.k * 0.12 });
  for (let i = 0; i < 12; i++) washes.push({ x: r() * size, y: r() * size, rad: 30 + r() * 80, rgb: '238,243,248', a: 0.12 + r() * 0.2 });
  return { size, col: D, bump: B, washes };
}
