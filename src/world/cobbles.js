import * as THREE from 'three';
import { mulberry32 } from './rand.js';

// Cobbled streets and stone walkways. Every real street becomes a ribbon of
// hand-laid stones over the snow, with frost in the joints and a soft snowy
// fringe where it meets the drifts. Garden paths from each door to the street
// and the footpaths get a looser stone path pressed into dark earth.

export const STREET_WIDTH = { secondary: 8, primary: 9, tertiary: 7.2, residential: 5.6, unclassified: 4.8, service: 3.6 };
export const PATH_WIDTH = { footway: 1.7, cycleway: 1.9, path: 1.4 };
const FRINGE = 0.35; // metres of feathered edge each side
export const LIFT = 0.07; // metres above the snow, to stay clear of it
const SAMPLE = 2; // metres between cross-sections
export const WOBBLE = 0.03; // hand-laid drift, as a share of the street's width

/**
 * Lay a ribbon along a polyline. Returns flat arrays ready for a BufferGeometry:
 * each cross-section has four vertices (outer fringe, edge, edge, outer fringe),
 * with alpha 0 at the fringe and 1 across the stones.
 * @param {number[][]} pts layout polyline [[x, y], ...]
 * @param {number} width stone width in metres
 * @param {(x:number, y:number) => number} heightAt ground height in layout coords
 */
export function ribbon(pts, width, heightAt, { tile = 2.5, sample = SAMPLE, wobble = 0, seed = 1 } = {}) {
  // Resample evenly so the ribbon follows the terrain closely.
  const res = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(L / sample));
    for (let k = 0; k < n; k++) res.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  res.push(pts[pts.length - 1]);
  const pos = [], uv = [], alpha = [], idx = [];
  if (res.length < 2) return { pos, uv, alpha, idx };
  const half = width / 2, base = [-half - FRINGE, -half, half, half + FRINGE], alphas = [0, 1, 1, 0];
  // Hand-laid streets never run quite true: the line drifts a little from
  // side to side (by `wobble` x 1.5 widths, at most `wobble` x 8 m) over a
  // few tens of metres, and each edge wanders on its own by 1.2 x `wobble` x width.
  // It eases out at both ends so junctions still meet.
  let total = 0;
  for (let i = 1; i < res.length; i++) total += Math.hypot(res[i][0] - res[i - 1][0], res[i][1] - res[i - 1][1]);
  const drift = wobbleCurve(seed, 23, 41), edgeL = wobbleCurve(seed + 7, 7, 15), edgeR = wobbleCurve(seed + 13, 7, 15);
  let dist = 0;
  for (let i = 0; i < res.length; i++) {
    const p = res[i], prev = res[Math.max(0, i - 1)], next = res[Math.min(res.length - 1, i + 1)];
    let dx = next[0] - prev[0], dy = next[1] - prev[1];
    const L = Math.hypot(dx, dy) || 1;
    dx /= L; dy /= L;
    if (i > 0) dist += Math.hypot(p[0] - res[i - 1][0], p[1] - res[i - 1][1]);
    let offs = base;
    if (wobble) {
      const e = Math.min(1, dist / 10, (total - dist) / 10), ease = e * e * (3 - 2 * e);
      const c = drift(dist) * wobble * Math.min(8, width * 1.5) * ease;
      const l = edgeL(dist) * wobble * 1.2 * width * ease, r = edgeR(dist) * wobble * 1.2 * width * ease;
      offs = [base[0] + c + l, base[1] + c + l, base[2] + c + r, base[3] + c + r];
    }
    for (let k = 0; k < 4; k++) {
      // Normal to the left of travel is (-dy, dx).
      const x = p[0] - dy * offs[k], y = p[1] + dx * offs[k];
      pos.push(x, heightAt(x, y) + LIFT, -y);
      uv.push(offs[k] / tile, dist / tile);
      alpha.push(alphas[k]);
    }
    if (i > 0) {
      const a = (i - 1) * 4, b = i * 4;
      for (let k = 0; k < 3; k++) idx.push(a + k, b + k, a + k + 1, a + k + 1, b + k, b + k + 1);
    }
  }
  return { pos, uv, alpha, idx };
}

/**
 * A smooth, seeded wiggle in [-1, 1] along a distance: two sines of
 * different, irrational-ish wavelengths (metres) between `lo` and `hi`.
 */
export function wobbleCurve(seed, lo, hi) {
  const rand = mulberry32(seed);
  const w1 = lo + rand() * (hi - lo), w2 = lo + rand() * (hi - lo) * 0.6;
  const p1 = rand() * Math.PI * 2, p2 = rand() * Math.PI * 2;
  return (d) => 0.65 * Math.sin((d / w1) * Math.PI * 2 + p1) + 0.35 * Math.sin((d / w2) * Math.PI * 2 + p2);
}

function merge(parts) {
  const pos = [], uv = [], col = [], idx = [];
  for (const p of parts) {
    const off = pos.length / 3;
    pos.push(...p.pos);
    uv.push(...p.uv);
    for (const a of p.alpha) col.push(1, 1, 1, a);
    for (const i of p.idx) idx.push(i + off);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

// ------------------------------------------------------------ textures
/** The two kinds of paving, for the painter (stonePixels in stonepaint.js). */
export const PAVING = {
  path: { rMax: 60, rMin: 7, gap: 4, loose: true, seed: 9 },
  street: { rMax: 50, rMin: 5, gap: 2.5, seed: 5 },
};

/** Put painted stones on canvases and brush the washes over the colour, wrapping at the edges. */
function brush({ size, col, bump, washes }) {
  const canvas = (px) => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    c.getContext('2d').putImageData(new ImageData(px, size, size), 0, 0);
    return c;
  };
  const out = { col: canvas(col), bump: canvas(bump) }, g = out.col.getContext('2d');
  for (const { x, y, rad, rgb, a } of washes)
    for (const dx of [-size, 0, size])
      for (const dy of [-size, 0, size]) {
        const X = x + dx, Y = y + dy;
        if (X < -rad || X > size + rad || Y < -rad || Y > size + rad) continue;
        const gr = g.createRadialGradient(X, Y, 0, X, Y, rad);
        gr.addColorStop(0, `rgba(${rgb},${a})`);
        gr.addColorStop(1, `rgba(${rgb},0)`);
        g.fillStyle = gr;
        g.fillRect(X - rad, Y - rad, rad * 2, rad * 2);
      }
  return out;
}

function texture(c, srgb) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function material(painted) {
  return new THREE.MeshStandardMaterial({
    map: texture(painted.col, true),
    bumpMap: texture(painted.bump, false),
    bumpScale: 2.2,
    roughness: 0.86,
    metalness: 0,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

/**
 * Build the cobbled streets and stone walkways.
 * @param {object} world WorldData
 * @param {{door:number[], road:number[]}[]} homes village homes, for garden paths
 * @param {{path:object, street:object}} stones both kinds of PAVING, painted by stonePixels
 * @param {{pts:number[][], width:number}[]} [walks] extra paved walks laid with the street stones (the fountain plaza)
 */
export function buildCobbles(world, homes, stones, walks = []) {
  const H = (x, y) => world.heightAt(x, y);
  const inside = (pts) => pts.some(([x, y]) => world.insideBoundary(x, y) || world.boundaryDistance(x, y).d > -60);
  const streets = [], paths = [];
  for (const r of world.layout.roads) {
    if (!inside(r.pts)) continue;
    const seed = Math.round(r.pts[0][0] * 31 + r.pts[0][1] * 17) | 0;
    if (STREET_WIDTH[r.t]) streets.push(ribbon(r.pts, STREET_WIDTH[r.t], H, { tile: 6.4, wobble: WOBBLE, seed }));
    else if (PATH_WIDTH[r.t]) paths.push(ribbon(r.pts, PATH_WIDTH[r.t], H, { tile: 4.5, wobble: WOBBLE * 1.5, seed }));
  }
  walks.forEach((w, i) => streets.push(ribbon(w.pts, w.width, H, { tile: 6.4, wobble: WOBBLE, seed: 900 + i })));
  for (const h of homes) if (h.road) paths.push(ribbon([h.door, h.road], 1.4, H, { tile: 4.5, sample: 1.5, wobble: WOBBLE * 1.5, seed: Math.round(h.door[0] * 13 + h.door[1] * 7) | 0 }));

  const group = new THREE.Group();
  group.name = 'cobbles';
  const add = (parts, mat, order) => {
    if (!parts.length) return;
    const mesh = new THREE.Mesh(merge(parts), mat);
    mesh.receiveShadow = true;
    mesh.renderOrder = order;
    group.add(mesh);
  };
  add(paths, material(brush(stones.path)), 1);
  add(streets, material(brush(stones.street)), 2);
  return group;
}
