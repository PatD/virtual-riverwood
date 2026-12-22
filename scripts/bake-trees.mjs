#!/usr/bin/env node
// Bakes every real tree around Riverwood into public/data/trees.bin.
//
// Where the trees are, and how tall: the 1 m High Resolution Canopy Height
// Map (WRI and Meta, from Maxar satellite imagery taken Dec 2018 to Apr 2019,
// calibrated against NASA GEDI space lidar). Individual crowns are picked out
// as local height peaks.
//
// Which are evergreen: the USGS 3D Elevation Program lidar for Johnston
// County (2014), flown in winter with the leaves off. Pulses go straight
// through bare hardwoods to the ground but stop in pine needles, so the share
// of last returns caught up in the canopy tells pine from oak.
//
// Run after bake-data (it reads riverwood.json for the origin, grid and
// streets): `npm run bake-data`. Downloads are cached in .cache/.
//
// Canopy heights: Tolan et al. 2024, WRI and Meta, CC BY 4.0.
// Lidar: U.S. Geological Survey 3DEP, public domain.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fromUrl } from 'geotiff';
import { createLazPerf } from 'laz-perf';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, '.cache');
const OUT = path.join(ROOT, 'public', 'data');
const CHM_URL = 'https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float/chm/032012002.tif';
const EPT = 'https://s3-us-west-2.amazonaws.com/usgs-lidar-public/NC_JohnstonCo_2014/';
const LIDAR_DEPTH = 8; // octree depth: about 1.4 points per square metre here
const MARGIN = 150; // metres of forest kept beyond the fog wall

const layout = JSON.parse(fs.readFileSync(path.join(OUT, 'riverwood.json'), 'utf8'));
const { origin: O, terrain: T } = layout;
fs.mkdirSync(path.join(CACHE, 'lidar'), { recursive: true });

// ---------- projections: Web Mercator <-> local metres (x east, y north) ----------
const R = 6378137;
const KX = Math.cos((O.lat * Math.PI) / 180) * R * (Math.PI / 180);
const KY = R * (Math.PI / 180);
const toMerc = (x, y) => {
  const lat = O.lat + y / KY, lon = O.lon + x / KX;
  return [(R * lon * Math.PI) / 180, R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))];
};
const toLocal = (mx, my) => {
  const lon = ((mx / R) * 180) / Math.PI;
  const lat = ((2 * Math.atan(Math.exp(my / R)) - Math.PI / 2) * 180) / Math.PI;
  return [(lon - O.lon) * KX, (lat - O.lat) * KY];
};
const x0 = T.minX, y0 = T.minY, x1 = T.minX + (T.cols - 1) * T.step, y1 = T.minY + (T.rows - 1) * T.step;
const [mw, ms] = toMerc(x0, y0), [me, mn] = toMerc(x1, y1);

// ---------- canopy height (satellite) ----------
async function canopy() {
  const file = path.join(CACHE, 'chm-window.bin');
  const metaFile = path.join(CACHE, 'chm-window.json');
  if (fs.existsSync(file) && fs.existsSync(metaFile)) {
    return { ...JSON.parse(fs.readFileSync(metaFile, 'utf8')), data: new Uint8Array(fs.readFileSync(file)) };
  }
  console.log('fetch canopy height window from', CHM_URL);
  const tiff = await fromUrl(CHM_URL);
  const img = await tiff.getImage();
  const [bx0, , , by1] = img.getBoundingBox();
  const res = img.getResolution()[0];
  const c0 = Math.floor((mw - bx0) / res), c1 = Math.ceil((me - bx0) / res);
  const r0 = Math.floor((by1 - mn) / res), r1 = Math.ceil((by1 - ms) / res);
  const data = await img.readRasters({ window: [c0, r0, c1, r1], interleave: true });
  const meta = { w: c1 - c0, h: r1 - r0, mx0: bx0 + c0 * res, my0: by1 - r0 * res, res };
  fs.writeFileSync(file, Buffer.from(data.buffer, data.byteOffset, data.byteLength));
  fs.writeFileSync(metaFile, JSON.stringify(meta));
  return { ...meta, data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
}

// ---------- leaf-off lidar (government) ----------
async function lidarEvergreen() {
  const eptFile = path.join(CACHE, 'lidar', 'ept.json');
  if (!fs.existsSync(eptFile)) fs.writeFileSync(eptFile, Buffer.from(await (await fetch(EPT + 'ept.json')).arrayBuffer()));
  const ept = JSON.parse(fs.readFileSync(eptFile, 'utf8'));
  const [bx0, by0, , bx1] = ept.bounds, span = bx1 - bx0;
  const hier = new Map();
  const load = async (k) => {
    const f = path.join(CACHE, 'lidar', `h-${k}.json`);
    if (!fs.existsSync(f)) fs.writeFileSync(f, Buffer.from(await (await fetch(EPT + 'ept-hierarchy/' + k + '.json')).arrayBuffer()));
    for (const [a, b] of Object.entries(JSON.parse(fs.readFileSync(f, 'utf8')))) hier.set(a, b);
  };
  await load('0-0-0-0');
  const want = [];
  const visit = async (d, x, y, z) => {
    const k = `${d}-${x}-${y}-${z}`;
    let n = hier.get(k);
    if (n === undefined) return;
    if (n === -1) { await load(k); n = hier.get(k); }
    const s = span / 2 ** d, nx = bx0 + x * s, ny = by0 + y * s;
    if (nx > me || nx + s < mw || ny > mn || ny + s < ms) return;
    if (n > 0) want.push(k);
    if (d < LIDAR_DEPTH) for (let i = 0; i < 8; i++) await visit(d + 1, x * 2 + (i & 1), y * 2 + ((i >> 1) & 1), z * 2 + (i >> 2));
  };
  await visit(0, 0, 0, 0);
  const queue = want.filter((k) => !fs.existsSync(path.join(CACHE, 'lidar', `${k}.laz`)));
  if (queue.length) console.log('fetch', queue.length, 'lidar tiles from', EPT);
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (queue.length) {
      const k = queue.pop();
      const r = await fetch(EPT + 'ept-data/' + k + '.laz');
      if (!r.ok) throw new Error(`${r.status} for lidar ${k}`);
      fs.writeFileSync(path.join(CACHE, 'lidar', `${k}.laz`), Buffer.from(await r.arrayBuffer()));
    }
  }));

  // Decode: keep each point's grid cell, height and whether it's a last return.
  const { cols, rows, step } = T, N = cols * rows;
  const L = await createLazPerf();
  const ground = new Float32Array(N).fill(Infinity);
  const cell = [], zs = [], lastFlag = [];
  for (const k of want) {
    const buf = fs.readFileSync(path.join(CACHE, 'lidar', `${k}.laz`));
    const fp = L._malloc(buf.length);
    L.HEAPU8.set(buf, fp);
    const lz = new L.LASZip();
    lz.open(fp, buf.length);
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.length);
    const [sx, sy, sz, ox, oy, oz] = [131, 139, 147, 155, 163, 171].map((o) => dv.getFloat64(o, true));
    const fmt = lz.getPointFormat(), len = lz.getPointLength(), count = lz.getCount();
    const pp = L._malloc(len);
    for (let i = 0; i < count; i++) {
      lz.getPoint(pp);
      const v = new DataView(L.HEAPU8.buffer, pp, len);
      const b = v.getUint8(14);
      const ret = fmt >= 6 ? b & 15 : b & 7, nret = fmt >= 6 ? b >> 4 : (b >> 3) & 7;
      const cls = fmt >= 6 ? v.getUint8(16) : v.getUint8(15) & 31;
      if (cls === 7 || cls === 18 || cls === 6) continue; // noise and buildings
      const [x, y] = toLocal(v.getInt32(0, true) * sx + ox, v.getInt32(4, true) * sy + oy);
      const ci = Math.floor((x - T.minX) / step + 0.5), cj = Math.floor((y - T.minY) / step + 0.5);
      if (ci < 0 || cj < 0 || ci >= cols || cj >= rows) continue;
      const c = cj * cols + ci, z = v.getInt32(8, true) * sz + oz;
      if (cls === 2 && z < ground[c]) ground[c] = z;
      cell.push(c); zs.push(z); lastFlag.push(ret === nret ? 1 : 0);
    }
    L._free(pp); lz.delete(); L._free(fp);
  }
  // Fill gaps in the ground surface from neighbours
  for (let it = 0; it < 40; it++) {
    let left = 0;
    const g2 = ground.slice();
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const c = j * cols + i;
        if (ground[c] !== Infinity) continue;
        let s = 0, n = 0;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const ii = i + di, jj = j + dj;
          if (ii < 0 || jj < 0 || ii >= cols || jj >= rows) continue;
          const g = ground[jj * cols + ii];
          if (g !== Infinity) { s += g; n++; }
        }
        if (n) g2[c] = s / n; else left++;
      }
    ground.set(g2);
    if (!left) break;
  }
  const last = new Float32Array(N), lastHi = new Float32Array(N);
  for (let p = 0; p < cell.length; p++) {
    if (!lastFlag[p]) continue;
    const c = cell[p];
    last[c]++;
    if (zs[p] - ground[c] > 3) lastHi[c]++;
  }
  // Share of last returns stuck in the canopy, smoothed over ~12 m.
  const ratio = new Float32Array(N).fill(-1);
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      let a = 0, h = 0;
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const ii = i + di, jj = j + dj;
          if (ii < 0 || jj < 0 || ii >= cols || jj >= rows) continue;
          a += last[jj * cols + ii]; h += lastHi[jj * cols + ii];
        }
      if (a >= 4) ratio[j * cols + i] = h / a;
    }
  console.log('lidar points', cell.length, 'from', want.length, 'tiles');
  return ratio;
}

// ---------- find individual crowns on the canopy height map ----------
function crowns(chm) {
  const { w, h, data, res } = chm;
  // 3x3 smoothing so one crown gives one peak
  const s = new Float32Array(w * h);
  for (let r = 1; r < h - 1; r++)
    for (let c = 1; c < w - 1; c++) {
      let a = 0;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) a += data[(r + dr) * w + c + dc] * (dr || dc ? 1 : 2);
      s[r * w + c] = a / 10;
    }
  const ground = Math.cos((O.lat * Math.PI) / 180) * res; // metres per pixel on the ground
  const peaks = [];
  for (let r = 3; r < h - 3; r++)
    for (let c = 3; c < w - 3; c++) {
      const v = s[r * w + c];
      if (v < 4) continue;
      // Taller trees have wider crowns: look further for a higher neighbour.
      const rad = Math.max(2, Math.min(5, Math.round((1.2 + 0.1 * v) / ground)));
      let top = true;
      for (let dr = -rad; dr <= rad && top; dr++)
        for (let dc = -rad; dc <= rad; dc++) {
          if (dr * dr + dc * dc > rad * rad || (!dr && !dc)) continue;
          const rr = r + dr, cc = c + dc;
          if (rr < 0 || cc < 0 || rr >= h || cc >= w) continue;
          const u = s[rr * w + cc];
          if (u > v || (u === v && (dr < 0 || (dr === 0 && dc < 0)))) { top = false; break; }
        }
      if (top) peaks.push([c, r, v]);
    }
  // Thin crowded peaks, tallest first
  peaks.sort((a, b) => b[2] - a[2]);
  const kept = [], grid = new Map(), G = 10;
  for (const [c, r, v] of peaks) {
    const [x, y] = toLocal(chm.mx0 + (c + 0.5) * res, chm.my0 - (r + 0.5) * res);
    const minD = spacing(v, x, y);
    const gx = Math.floor(x / G), gy = Math.floor(y / G);
    let ok = true;
    for (let i = gx - 1; i <= gx + 1 && ok; i++)
      for (let j = gy - 1; j <= gy + 1 && ok; j++)
        for (const t of grid.get(`${i},${j}`) || []) if (Math.hypot(t[0] - x, t[1] - y) < minD) { ok = false; break; }
    if (!ok) continue;
    const t = [x, y, data[r * w + c] > v ? data[r * w + c] : v];
    kept.push(t);
    const k = `${gx},${gy}`;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(t);
  }
  // The canopy model is smooth, so a whole wood can be one flat plateau with a
  // single peak. Fill the rest of every canopy patch at a natural spacing,
  // taking each tree's height from the canopy where it stands.
  let seed = 20181216;
  const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const STEP = 2.5;
  const [lx0, ly0] = toLocal(chm.mx0, chm.my0 - h * res), [lx1, ly1] = toLocal(chm.mx0 + w * res, chm.my0);
  for (let y = ly0; y < ly1; y += STEP)
    for (let x = lx0; x < lx1; x += STEP) {
      const px = x + (rnd() - 0.5) * STEP, py = y + (rnd() - 0.5) * STEP;
      const [mx, my] = toMerc(px, py);
      const c = Math.floor((mx - chm.mx0) / res), r = Math.floor((chm.my0 - my) / res);
      if (c < 1 || r < 1 || c >= w - 1 || r >= h - 1) continue;
      const v = s[r * w + c];
      if (v < 4) continue;
      const minD = spacing(v, px, py);
      const gx = Math.floor(px / G), gy = Math.floor(py / G);
      let ok = true;
      for (let i = gx - 1; i <= gx + 1 && ok; i++)
        for (let j = gy - 1; j <= gy + 1 && ok; j++)
          for (const t of grid.get(`${i},${j}`) || []) if (Math.hypot(t[0] - px, t[1] - py) < minD) { ok = false; break; }
      if (!ok) continue;
      const t = [px, py, v * (0.88 + rnd() * 0.18)];
      kept.push(t);
      const k = `${gx},${gy}`;
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(t);
    }
  return kept;
}

// Spacing between trunks: wider for tall trees, and wider out in the mist
// beyond the boundary where only the silhouette of the forest matters.
function spacing(h, x, y) {
  const base = 4.6 + 0.12 * h;
  return boundaryDistance(x, y) < -20 ? base * 1.45 : base;
}

// ---------- keep trees off streets, out of houses, and near the village ----------
function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function boundaryDistance(x, y) {
  const poly = layout.boundary;
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)));
    best = Math.min(best, Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy));
  }
  return pointInPoly(x, y, poly) ? best : -best;
}
const HALF = { secondary: 6, primary: 7, tertiary: 5, residential: 4.5, unclassified: 4, service: 3.2, footway: 1.4, cycleway: 1.5, path: 1.2 };
function clearance() {
  // 2 m raster of everywhere a trunk can't stand: streets and house footprints
  const S = 2, cols = Math.ceil((x1 - x0) / S) + 1, rows = Math.ceil((y1 - y0) / S) + 1;
  const mask = new Uint8Array(cols * rows);
  const mark = (x, y) => {
    const i = Math.round((x - x0) / S), j = Math.round((y - y0) / S);
    if (i >= 0 && j >= 0 && i < cols && j < rows) mask[j * cols + i] = 1;
  };
  for (const r of layout.roads) {
    const half = (HALF[r.t] || 3) + 1;
    for (let k = 0; k < r.pts.length - 1; k++) {
      const [ax, ay] = r.pts[k], [bx, by] = r.pts[k + 1];
      const L = Math.hypot(bx - ax, by - ay), n = Math.ceil(L / 1);
      for (let s = 0; s <= n; s++) {
        const px = ax + ((bx - ax) * s) / n, py = ay + ((by - ay) * s) / n;
        for (let ox = -half; ox <= half; ox += S) for (let oy = -half; oy <= half; oy += S) if (ox * ox + oy * oy <= half * half) mark(px + ox, py + oy);
      }
    }
  }
  for (const b of layout.buildings) {
    const ca = Math.cos(b.a), sa = Math.sin(b.a);
    for (let u = -b.w / 2 - 1.5; u <= b.w / 2 + 1.5; u += 1)
      for (let v = -b.d / 2 - 1.5; v <= b.d / 2 + 1.5; v += 1) mark(b.c[0] + ca * u + sa * v, b.c[1] + sa * u - ca * v);
  }
  return (x, y) => {
    const i = Math.round((x - x0) / S), j = Math.round((y - y0) / S);
    return i >= 0 && j >= 0 && i < cols && j < rows && mask[j * cols + i] === 1;
  };
}

// ---------- go ----------
const chm = await canopy();
const ratio = await lidarEvergreen();
const blocked = clearance();
const found = crowns(chm);
const trees = [];
let evergreenN = 0;
for (const [x, y, h] of found) {
  if (x < x0 + 2 || y < y0 + 2 || x > x1 - 2 || y > y1 - 2) continue;
  if (boundaryDistance(x, y) < -MARGIN) continue;
  if (blocked(x, y)) continue;
  const ci = Math.round((x - T.minX) / T.step), cj = Math.round((y - T.minY) / T.step);
  const r = ratio[cj * T.cols + ci];
  // Canopy share of last returns: ~0.1 in bare hardwoods, 0.45+ in pine stands.
  const ever = r < 0 ? 0.5 : Math.max(0, Math.min(1, (r - 0.12) / 0.3));
  if (ever > 0.5) evergreenN++;
  trees.push([x, y, Math.min(h, 40), ever]);
}
const buf = Buffer.alloc(trees.length * 6);
trees.forEach(([x, y, h, e], i) => {
  buf.writeInt16LE(Math.round(x * 4), i * 6);
  buf.writeInt16LE(Math.round(y * 4), i * 6 + 2);
  buf.writeUInt8(Math.round(h * 4) & 255, i * 6 + 4);
  buf.writeUInt8(Math.round(e * 255), i * 6 + 5);
});
fs.writeFileSync(path.join(OUT, 'trees.bin'), buf);
layout.trees = {
  file: 'trees.bin', count: trees.length, record: 'int16 x*4, int16 y*4, uint8 height*4, uint8 evergreen*255',
  source: 'Canopy: High Resolution Canopy Height Maps, WRI and Meta (CC BY 4.0), Maxar imagery 2018-12 to 2019-04. Evergreen share: USGS 3DEP lidar, Johnston County 2014 (leaf-off).',
};
layout.attribution = layout.attribution.replace(/ Trees:.*$/, '') + ' Trees: WRI and Meta canopy height (CC BY 4.0); USGS 3DEP lidar.';
fs.writeFileSync(path.join(OUT, 'riverwood.json'), JSON.stringify(layout));
console.log(`inside the boundary: ${trees.filter((t) => boundaryDistance(t[0], t[1]) > 0).length}`);
console.log(`trees.bin: ${trees.length} trees (${evergreenN} mostly evergreen) from ${found.length} crowns, ${(buf.length / 1024).toFixed(0)} KB`);
