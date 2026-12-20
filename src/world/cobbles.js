import * as THREE from 'three';
import { mulberry32 } from './data.js';

// Cobbled streets and stone walkways. Every real street becomes a ribbon of
// grey setts laid over the snow, with frost in the joints and a soft snowy
// fringe where it meets the drifts. Garden paths from each door to the street
// and the footpaths get a looser stone path pressed into dark earth.

const STREET_WIDTH = { secondary: 8, primary: 9, tertiary: 7.2, residential: 5.6, unclassified: 4.8, service: 3.6 };
const PATH_WIDTH = { footway: 1.7, cycleway: 1.9, path: 1.4 };
const FRINGE = 0.35; // metres of feathered edge each side
const LIFT = 0.07; // metres above the snow, to stay clear of it
const SAMPLE = 2; // metres between cross-sections

/**
 * Lay a ribbon along a polyline. Returns flat arrays ready for a BufferGeometry:
 * each cross-section has four vertices (outer fringe, edge, edge, outer fringe),
 * with alpha 0 at the fringe and 1 across the stones.
 * @param {number[][]} pts layout polyline [[x, y], ...]
 * @param {number} width stone width in metres
 * @param {(x:number, y:number) => number} heightAt ground height in layout coords
 */
export function ribbon(pts, width, heightAt, { tile = 2.5, sample = SAMPLE } = {}) {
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
  const half = width / 2, offs = [-half - FRINGE, -half, half, half + FRINGE], alphas = [0, 1, 1, 0];
  let dist = 0;
  for (let i = 0; i < res.length; i++) {
    const p = res[i], prev = res[Math.max(0, i - 1)], next = res[Math.min(res.length - 1, i + 1)];
    let dx = next[0] - prev[0], dy = next[1] - prev[1];
    const L = Math.hypot(dx, dy) || 1;
    dx /= L; dy /= L;
    if (i > 0) dist += Math.hypot(p[0] - res[i - 1][0], p[1] - res[i - 1][1]);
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
/**
 * Paint tileable setts: a jittered grid of rounded, irregular grey stones in
 * dark earth, frost in the joints. `loose` spaces them out for garden paths.
 * Returns colour and bump canvases.
 */
function paintStones({ size = 512, cells = 12, loose = false, seed = 5 }) {
  const col = document.createElement('canvas'), bump = document.createElement('canvas');
  col.width = col.height = bump.width = bump.height = size;
  const g = col.getContext('2d'), b = bump.getContext('2d');
  const r = mulberry32(seed);
  // Earth and grit between the stones
  g.fillStyle = loose ? '#6a5e52' : '#6e6862';
  g.fillRect(0, 0, size, size);
  b.fillStyle = '#000';
  b.fillRect(0, 0, size, size);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = r() < 0.5 ? 'rgba(40,32,26,0.3)' : 'rgba(200,196,190,0.25)';
    g.fillRect(r() * size, r() * size, 1 + r() * 3, 1 + r() * 3);
  }
  const cell = size / cells;
  const stones = [];
  for (let j = 0; j < cells; j++)
    for (let i = 0; i < cells; i++) {
      if (loose && r() < 0.35) continue;
      // Rows offset like laid setts; looser paths drift more.
      const jit = loose ? 0.3 : 0.14;
      stones.push({
        x: (i + 0.5 + (j % 2) * 0.5 + (r() - 0.5) * jit) * cell,
        y: (j + 0.5 + (r() - 0.5) * jit) * cell,
        rx: cell * (loose ? 0.34 + r() * 0.1 : 0.44 + r() * 0.08),
        ry: cell * (loose ? 0.3 + r() * 0.1 : 0.4 + r() * 0.08),
        rot: (r() - 0.5) * 0.5,
        tone: 140 + Math.floor(r() * 70),
        warm: Math.floor(r() * 10) - 4,
        sides: 14,
        wob: (() => { const k = Array.from({ length: 5 }, () => 0.8 + r() * 0.3); return Array.from({ length: 14 }, (_, q) => (k[Math.floor(q / 3) % 5] + k[(Math.floor(q / 3) + 1) % 5]) / 2); })(),
      });
    }
  const shape = (ctx, s, dx, dy, k = 1) => {
    ctx.beginPath();
    for (let q = 0; q < s.sides; q++) {
      const a = (q / s.sides) * Math.PI * 2 + s.rot;
      const px = s.x + dx + Math.cos(a) * s.rx * s.wob[q] * k, py = s.y + dy + Math.sin(a) * s.ry * s.wob[q] * k;
      q ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    }
    ctx.closePath();
  };
  for (const s of stones)
    for (const dx of [-size, 0, size])
      for (const dy of [-size, 0, size]) {
        if (s.x + dx < -cell || s.x + dx > size + cell || s.y + dy < -cell || s.y + dy > size + cell) continue;
        // Shadow, body, sunlit top-left, frost crust
        g.fillStyle = 'rgba(30,26,22,0.45)';
        shape(g, s, dx + 2, dy + 3, 1.02); g.fill();
        const t = s.tone;
        g.fillStyle = `rgb(${t + s.warm},${t},${t - s.warm - 2})`;
        shape(g, s, dx, dy); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.2)';
        shape(g, s, dx - s.rx * 0.18, dy - s.ry * 0.2, 0.6); g.fill();
        if (r() < 0.6) {
          g.fillStyle = 'rgba(240,245,250,0.6)';
          shape(g, s, dx + s.rx * 0.15, dy - s.ry * 0.3, 0.42); g.fill();
        }
        // Height for the bump map: domed stones
        const grad = b.createRadialGradient(s.x + dx - s.rx * 0.2, s.y + dy - s.ry * 0.2, 1, s.x + dx, s.y + dy, Math.max(s.rx, s.ry));
        grad.addColorStop(0, '#fff');
        grad.addColorStop(1, '#555');
        b.fillStyle = grad;
        shape(b, s, dx, dy); b.fill();
      }
  // Snow packed into the joints here and there
  for (let i = 0; i < (loose ? 260 : 320); i++) {
    g.fillStyle = `rgba(240,245,250,${0.25 + r() * 0.35})`;
    g.beginPath();
    g.ellipse(r() * size, r() * size, 2 + r() * 6, 1 + r() * 3, r() * 3, 0, Math.PI * 2);
    g.fill();
  }
  return { col, bump };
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
 */
export function buildCobbles(world, homes) {
  const H = (x, y) => world.heightAt(x, y);
  const inside = (pts) => pts.some(([x, y]) => world.insideBoundary(x, y) || world.boundaryDistance(x, y).d > -60);
  const streets = [], paths = [];
  for (const r of world.layout.roads) {
    if (!inside(r.pts)) continue;
    if (STREET_WIDTH[r.t]) streets.push(ribbon(r.pts, STREET_WIDTH[r.t], H, { tile: 3.2 }));
    else if (PATH_WIDTH[r.t]) paths.push(ribbon(r.pts, PATH_WIDTH[r.t], H, { tile: 2 }));
  }
  for (const h of homes) if (h.road) paths.push(ribbon([h.door, h.road], 1.4, H, { tile: 2, sample: 1.5 }));

  const group = new THREE.Group();
  group.name = 'cobbles';
  const add = (parts, mat, order) => {
    if (!parts.length) return;
    const mesh = new THREE.Mesh(merge(parts), mat);
    mesh.receiveShadow = true;
    mesh.renderOrder = order;
    group.add(mesh);
  };
  add(paths, material(paintStones({ cells: 6, loose: true, seed: 9 })), 1);
  add(streets, material(paintStones({ cells: 10, seed: 5 })), 2);
  return group;
}
