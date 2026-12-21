#!/usr/bin/env node
// Adds real building shape detail to public/data/riverwood.json:
//
// - wings: the OpenStreetMap footprint broken into rectangles (main block,
//   L arms, garages, bump-outs), so homes are built in their real shape rather
//   than as one bounding box.
// - hgt, lv, roof: roof height, storeys and roof form (gable, hip or flat)
//   measured from the USGS 3DEP lidar (Johnston County 2014) points that the
//   survey classified as building.
//
//   node scripts/bake-buildings.mjs        # after bake-data (uses .cache)
//
// Wings are in each building's local frame, as the village uses it: x along
// the long side (angle a), z = (sin a, -cos a); [x, z, w, d], w along x.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLazPerf } from 'laz-perf';
import { inPoly, wingsOf, roofForm } from '../src/world/footprints.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, '.cache');
const OUT = path.join(ROOT, 'public', 'data');
const EPT = 'https://s3-us-west-2.amazonaws.com/usgs-lidar-public/NC_JohnstonCo_2014/';
const LIDAR_DEPTH = 9; // finer than the tree bake: about 5 points per square metre on roofs

const layout = JSON.parse(fs.readFileSync(path.join(OUT, 'riverwood.json'), 'utf8'));
const osm = JSON.parse(fs.readFileSync(path.join(CACHE, 'osm-map.json'), 'utf8'));
const O = layout.origin;

// ---------- projections (same as bake-data / bake-trees) ----------
const R = 6378137;
const KX = Math.cos((O.lat * Math.PI) / 180) * R * (Math.PI / 180);
const KY = R * (Math.PI / 180);
const project = (lat, lon) => [(lon - O.lon) * KX, (lat - O.lat) * KY];
const toMerc = (x, y) => {
  const lat = O.lat + y / KY, lon = O.lon + x / KX;
  return [(R * lon * Math.PI) / 180, R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))];
};
const toLocal = (mx, my) => {
  const lon = ((mx / R) * 180) / Math.PI;
  const lat = ((2 * Math.atan(Math.exp(my / R)) - Math.PI / 2) * 180) / Math.PI;
  return [(lon - O.lon) * KX, (lat - O.lat) * KY];
};
const r1 = (v) => Math.round(v * 10) / 10;

// ---------- footprints ----------
const nodes = new Map();
const ways = new Map();
for (const e of osm.elements) {
  if (e.type === 'node') nodes.set(e.id, e);
  else if (e.type === 'way') ways.set(e.id, e);
}

/** Ring of a building in its local frame (x along a, z = (sin a, -cos a)). */
export function localRing(b, pts) {
  const ca = Math.cos(b.a), sa = Math.sin(b.a);
  return pts.map(([x, y]) => {
    const vx = x - b.c[0], vy = y - b.c[1];
    return [vx * ca + vy * sa, vx * sa - vy * ca];
  });
}

function polyArea(p) {
  let s = 0;
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return Math.abs(s / 2);
}

const rings = new Map();
let shaped = 0;
for (const b of layout.buildings) {
  delete b.wings; delete b.hgt; delete b.lv; delete b.roof;
  const way = ways.get(b.id);
  if (!way) continue;
  let pts = way.nodes.map((id) => nodes.get(id)).filter(Boolean).map((n) => project(n.lat, n.lon));
  if (pts.length > 2 && pts[0][0] === pts.at(-1)[0] && pts[0][1] === pts.at(-1)[1]) pts = pts.slice(0, -1);
  if (pts.length < 3) continue;
  rings.set(b.id, pts);
  const ring = localRing(b, pts);
  const fill = polyArea(ring) / (b.w * b.d);
  const big = (b.area || 0) > 420 || b.building === 'school' || b.building === 'apartments';
  if (fill > 0.9 || big || b.w * b.d < 40) continue;
  const wings = wingsOf(ring, b.w, b.d);
  if (wings.length > 1) { b.wings = wings; shaped++; }
}

// ---------- lidar: heights and roof forms ----------
let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
for (const pts of rings.values()) for (const [x, y] of pts) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
minX -= 10; minY -= 10; maxX += 10; maxY += 10;
const [mw, ms] = toMerc(minX, minY), [me, mn] = toMerc(maxX, maxY);

async function tiles() {
  const ept = await (await fetch(EPT + 'ept.json')).json();
  const [bx0, by0, , bx1] = ept.bounds, span = bx1 - bx0;
  const hier = new Map();
  const load = async (k) => {
    const f = path.join(CACHE, 'lidar', `h-${k}.json`);
    if (!fs.existsSync(f)) fs.writeFileSync(f, Buffer.from(await (await fetch(EPT + 'ept-hierarchy/' + k + '.json')).arrayBuffer()));
    for (const [a, b] of Object.entries(JSON.parse(fs.readFileSync(f, 'utf8')))) hier.set(a, b);
  };
  await load('0-0-0-0');
  const want = [];
  const visit = async (dd, x, y, z) => {
    const k = `${dd}-${x}-${y}-${z}`;
    let n = hier.get(k);
    if (n === undefined) return;
    if (n === -1) { await load(k); n = hier.get(k); }
    const s = span / 2 ** dd, nx = bx0 + x * s, ny = by0 + y * s;
    if (nx > me || nx + s < mw || ny > mn || ny + s < ms) return;
    if (n > 0) want.push(k);
    if (dd < LIDAR_DEPTH) for (let i = 0; i < 8; i++) await visit(dd + 1, x * 2 + (i & 1), y * 2 + ((i >> 1) & 1), z * 2 + (i >> 2));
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
  return want;
}

// Spatial index of buildings (10 m cells) so each point finds its footprint fast.
const G = 10, index = new Map();
for (const b of layout.buildings) {
  const pts = rings.get(b.id);
  if (!pts) continue;
  b._pts = pts; b._roof = []; b._ground = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  b._bb = [x0, y0, x1, y1];
  for (let i = Math.floor((x0 - 6) / G); i <= Math.floor((x1 + 6) / G); i++)
    for (let j = Math.floor((y0 - 6) / G); j <= Math.floor((y1 + 6) / G); j++) {
      const k = i * 100003 + j;
      if (!index.has(k)) index.set(k, []);
      index.get(k).push(b);
    }
}

const want = await tiles();
const L = await createLazPerf();
let roofPts = 0;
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
    const cls = fmt >= 6 ? v.getUint8(16) : v.getUint8(15) & 31;
    if (cls !== 6 && cls !== 2) continue;
    const [x, y] = toLocal(v.getInt32(0, true) * sx + ox, v.getInt32(4, true) * sy + oy);
    const list = index.get(Math.floor(x / G) * 100003 + Math.floor(y / G));
    if (!list) continue;
    const z = v.getInt32(8, true) * sz + oz;
    for (const b of list) {
      const [x0, y0, x1, y1] = b._bb;
      if (cls === 2) {
        if (x > x0 - 6 && x < x1 + 6 && y > y0 - 6 && y < y1 + 6) b._ground.push(z);
      } else if (x >= x0 && x <= x1 && y >= y0 && y <= y1 && inPoly(x, y, b._pts)) {
        b._roof.push([x, y, z]); roofPts++;
      }
    }
  }
  L._free(pp); lz.delete(); L._free(fp);
}

const median = (a) => { const s = [...a].sort((p, q) => p - q); return s[Math.floor(s.length / 2)]; };
const pct = (a, q) => { const s = [...a].sort((p, q2) => p - q2); return s[Math.min(s.length - 1, Math.floor(s.length * q))]; };

let measured = 0;
const forms = { gable: 0, hip: 0, flat: 0, across: 0 };
for (const b of layout.buildings) {
  if (!b._pts) continue;
  const roof = b._roof, ground = b._ground;
  if (roof.length >= 12 && ground.length >= 5) {
    const g = median(ground);
    const hs = roof.map((p) => p[2] - g);
    const top = pct(hs, 0.95);
    if (top > 2 && top < 40) {
      b.hgt = r1(top);
      // Ridge heights: about 5-7 m for one storey with a pitched roof, 8-10 m for two.
      b.lv = top < 7.6 ? 1 : top < 10.8 ? 2 : 3;
      // Roof form over the main block.
      const ca = Math.cos(b.a), sa = Math.sin(b.a);
      const [wx, wz, ww, wd] = b.wings ? b.wings[0] : [0, 0, b.w, b.d];
      const local = [];
      roof.forEach(([x, y], i) => {
        const vx = x - b.c[0], vy = y - b.c[1];
        const lx = vx * ca + vy * sa - wx, lz = vx * sa - vy * ca - wz;
        if (Math.abs(lx) < ww / 2 && Math.abs(lz) < wd / 2) local.push([lx, lz, hs[i]]);
      });
      const form = roofForm(ww >= wd ? local : local.map(([x, z, h]) => [z, x, h]), Math.max(ww, wd), Math.min(ww, wd));
      if (form) { b.roof = form; forms[form]++; }
      measured++;
    }
  }
  delete b._pts; delete b._roof; delete b._ground; delete b._bb;
}

const credit = ' Building heights and roofs: USGS 3DEP lidar.';
layout.attribution = layout.attribution.replace(credit, '');
layout.attribution = layout.attribution.includes(' Trees:') ? layout.attribution.replace(' Trees:', credit + ' Trees:') : layout.attribution + credit;
fs.writeFileSync(path.join(OUT, 'riverwood.json'), JSON.stringify(layout));
console.log(`${shaped} footprints split into wings; ${measured} buildings measured from ${roofPts} lidar roof points`);
console.log('roof forms', JSON.stringify(forms));
