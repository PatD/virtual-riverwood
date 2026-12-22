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
import { inPoly, wingsOf, blocksOf, roofForm } from '../src/world/footprints.js';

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

const rels = new Map();
for (const e of osm.elements) if (e.type === 'relation') rels.set(e.id, e);

/** Rings of a multipolygon relation with the given role, chained from its ways. */
function relRings(rel, role) {
  const segs = rel.members.filter((m) => m.type === 'way' && m.role === role).map((m) => ways.get(m.ref)).filter(Boolean).map((w) => w.nodes.slice());
  const out = [];
  while (segs.length) {
    let r = segs.shift();
    for (let guard = 0; r[0] !== r.at(-1) && guard < 100; guard++) {
      const i = segs.findIndex((s) => s[0] === r.at(-1) || s.at(-1) === r.at(-1));
      if (i < 0) break;
      const s = segs.splice(i, 1)[0];
      r = r.concat((s[0] === r.at(-1) ? s : s.slice().reverse()).slice(1));
    }
    const pts = r.map((id) => nodes.get(id)).filter(Boolean).map((n) => project(n.lat, n.lon));
    if (pts.length > 3) out.push(pts.slice(0, -1));
  }
  return out;
}

// Homes newer than OSM (and than the 2014 lidar): outlines from new-homes.json.
const NEW_HOMES = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'new-homes.json'), 'utf8')).homes;

const rings = new Map();
const holesOf = new Map();
let shaped = 0;
for (const b of layout.buildings) {
  delete b.wings; delete b.hgt; delete b.lv; delete b.roof; delete b.parts;
  let pts;
  if (b.rel) {
    const rel = rels.get(b.id);
    if (!rel) continue;
    pts = relRings(rel, 'outer').sort((p, q) => polyArea(q) - polyArea(p))[0];
    if (!pts) continue;
    pts = [...pts, pts[0]];
    holesOf.set(b.id, relRings(rel, 'inner'));
  } else if (b.added) {
    pts = NEW_HOMES[b.id - 910000000].ring.map(([lat, lon]) => project(lat, lon));
  } else {
    const way = ways.get(b.id);
    if (!way) continue;
    pts = way.nodes.map((id) => nodes.get(id)).filter(Boolean).map((n) => project(n.lat, n.lon));
  }
  if (pts.length > 2 && pts[0][0] === pts.at(-1)[0] && pts[0][1] === pts.at(-1)[1]) pts = pts.slice(0, -1);
  if (pts.length < 3) continue;
  rings.set(b.id, pts);
  const ring = localRing(b, pts);
  const fill = polyArea(ring) / (b.w * b.d);
  if (b.building === 'school') {
    // Schools are long classroom wings round courtyards, not one great box:
    // break the real footprint into its blocks (down to the 4 m link corridors).
    const holes = (holesOf.get(b.id) || []).map((h) => localRing(b, h));
    const parts = blocksOf(ring, { cell: 1, max: 20, minArea: 50, minSide: 4, holes, rest: 0.04 });
    if (parts.length > 1) { b.parts = parts; shaped++; }
    continue;
  }
  const big = (b.area || 0) > 420 || b.building === 'apartments';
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

// Check the school footprints against the lidar: every point the survey
// classed as building on the school grounds should fall inside a footprint.
const grounds = layout.areas.filter((a) => a.k === 'school');
const campus = []; // [x, y, inside a footprint?]
let gb = [Infinity, Infinity, -Infinity, -Infinity];
for (const a of grounds) for (const [x, y] of a.pts) gb = [Math.min(gb[0], x), Math.min(gb[1], y), Math.max(gb[2], x), Math.max(gb[3], y)];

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
    if (cls === 6 && x > gb[0] && x < gb[2] && y > gb[1] && y < gb[3] && grounds.some((a) => inPoly(x, y, a.pts))) {
      campus.push([x, y, (list || []).some((b) => b.building === 'school' && inPoly(x, y, b._pts) && !(holesOf.get(b.id) || []).some((h) => inPoly(x, y, h)))]);
    }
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
  delete b._pts; delete b._roof; delete b._ground; delete b._bb; // working notes, never for the map file
  if (b.added) continue; // nothing built there yet when the lidar flew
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
}

// Buildings on the school grounds that the map is missing (the elementary's
// mobile classrooms, a field-house): clusters of lidar building points well
// clear of every mapped footprint, boxed up as small school buildings.
function hull(pts) {
  const p = pts.map((q) => q.slice()).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], hi = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo.at(-2), lo.at(-1), q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (hi.length >= 2 && cross(hi.at(-2), hi.at(-1), q) <= 0) hi.pop(); hi.push(q); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}
function minBox(pts) {
  const h = hull(pts);
  let best = null;
  for (let i = 0; i < h.length; i++) {
    const a = h[i], b = h[(i + 1) % h.length], ang = Math.atan2(b[1] - a[1], b[0] - a[0]), c = Math.cos(ang), s2 = Math.sin(ang);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const q of h) { const u = q[0] * c + q[1] * s2, v = -q[0] * s2 + q[1] * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) { const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2; best = { area, c: [r1(cu * c - cv * s2), r1(cu * s2 + cv * c)], w: r1(u1 - u0), d: r1(v1 - v0), a: Math.round(ang * 1000) / 1000 }; }
  }
  if (best.d > best.w) { [best.w, best.d] = [best.d, best.w]; best.a = Math.round((best.a + Math.PI / 2) * 1000) / 1000; }
  return best;
}
function edgeDist(p, poly) {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy));
  }
  return best;
}
layout.buildings = layout.buildings.filter((b) => !b.lidarOnly);
const schoolsMapped = layout.buildings.filter((b) => b.building === 'school');
const loose = campus.filter((p) => !p[2] && !schoolsMapped.some((b) => [rings.get(b.id), ...(holesOf.get(b.id) || [])].some((r) => edgeDist(p, r) < 4)));
const cellOf = new Map();
for (const p of loose) { const k = Math.floor(p[0]) * 65536 + Math.floor(p[1]); if (!cellOf.has(k)) cellOf.set(k, []); cellOf.get(k).push(p); }
const seen = new Set();
let added = 0;
for (const k0 of cellOf.keys()) {
  if (seen.has(k0)) continue;
  const comp = [], stack = [k0];
  seen.add(k0);
  while (stack.length) {
    const k = stack.pop();
    comp.push(...cellOf.get(k));
    const gx = Math.floor(k / 65536), gy = k - gx * 65536;
    for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) {
      const n = (gx + dx) * 65536 + gy + dy;
      if (cellOf.has(n) && !seen.has(n)) { seen.add(n); stack.push(n); }
    }
  }
  if (comp.length < 60) continue;
  const box = minBox(comp.map((p) => [p[0], p[1]]));
  if (box.w * box.d < 40 || box.d < 4) continue;
  const g = grounds.find((a) => inPoly(box.c[0], box.c[1], a.pts));
  layout.buildings.push({ id: 900000000 + added, lidarOnly: 1, ...box, area: Math.round(box.w * box.d), inside: 1, building: 'school', name: g?.n, lv: 1, hgt: 4.2, roof: 'flat' });
  added++;
}
console.log(`schools: added ${added} unmapped buildings found in the lidar`);

if (campus.length) {
  const hit = campus.filter((p) => p[2]).length;
  console.log(`schools: ${hit} of ${campus.length} lidar building points on the school grounds (${Math.round((hit / campus.length) * 100)}%) fall inside the mapped school footprints`);
  for (const b of layout.buildings.filter((q) => q.building === 'school')) console.log(`  ${b.name || b.id}: ${b.w} x ${b.d} m, ${b.parts?.length || 1} blocks, ${b.hgt ?? '?'} m tall`);
  // A picture for checking by eye: lidar building points (red inside, yellow outside) over the outlines.
  if (process.argv.includes('--school-map')) {
    const { PNG } = await import('pngjs');
    const S = 2, W = Math.ceil((gb[2] - gb[0]) * S) + 20, H = Math.ceil((gb[3] - gb[1]) * S) + 20;
    const png = new PNG({ width: W, height: H });
    png.data.fill(255);
    const put = (x, y, c) => {
      const px = Math.round((x - gb[0]) * S) + 10, py = Math.round((gb[3] - y) * S) + 10;
      if (px < 0 || py < 0 || px >= W || py >= H) return;
      const i = (py * W + px) * 4; png.data[i] = c[0]; png.data[i + 1] = c[1]; png.data[i + 2] = c[2]; png.data[i + 3] = 255;
    };
    for (const [x, y, ins] of campus) for (const [dx, dy] of [[0, 0], [0.5, 0], [0, 0.5], [0.5, 0.5]]) put(x + dx, y + dy, ins ? [200, 60, 50] : [230, 180, 0]);
    const outline = (pts, c) => { for (let i = 0; i < pts.length; i++) { const a = pts[i], q = pts[(i + 1) % pts.length]; const n = Math.ceil(Math.hypot(q[0] - a[0], q[1] - a[1]) * S * 2); for (let k = 0; k <= n; k++) put(a[0] + ((q[0] - a[0]) * k) / n, a[1] + ((q[1] - a[1]) * k) / n, c); } };
    for (const a of grounds) outline(a.pts, [90, 140, 90]);
    for (const b of layout.buildings.filter((q) => q.building === 'school')) {
      if (b.lidarOnly) {
        const ca = Math.cos(b.a), sa = Math.sin(b.a);
        outline([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [b.c[0] + ca * (u * b.w) / 2 + sa * (v * b.d) / 2, b.c[1] + sa * (u * b.w) / 2 - ca * (v * b.d) / 2]), [40, 160, 60]);
        continue;
      }
      outline(rings.get(b.id), [20, 20, 20]);
      for (const h of holesOf.get(b.id) || []) outline(h, [20, 20, 20]);
      const ca = Math.cos(b.a), sa = Math.sin(b.a);
      for (const [x, z, w, d, t = 0] of b.parts || []) {
        const ct = Math.cos(t), st = Math.sin(t);
        const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => { const pu = (u * w) / 2, pv = (v * d) / 2; const lx = x + pu * ct - pv * st, lz = z + pu * st + pv * ct; return [b.c[0] + ca * lx + sa * lz, b.c[1] + sa * lx - ca * lz]; });
        outline(c, [40, 90, 200]);
      }
    }
    fs.writeFileSync(path.join(CACHE, 'school-lidar.png'), PNG.sync.write(png));
    console.log('wrote', path.join(CACHE, 'school-lidar.png'));
  }
}

const credit = ' Building heights and roofs: USGS 3DEP lidar.';
layout.attribution = layout.attribution.replace(credit, '');
layout.attribution = layout.attribution.includes(' Trees:') ? layout.attribution.replace(' Trees:', credit + ' Trees:') : layout.attribution + credit;
fs.writeFileSync(path.join(OUT, 'riverwood.json'), JSON.stringify(layout));
console.log(`${shaped} footprints split into wings; ${measured} buildings measured from ${roofPts} lidar roof points`);
console.log('roof forms', JSON.stringify(forms));
