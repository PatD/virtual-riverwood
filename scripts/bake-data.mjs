#!/usr/bin/env node
// Bakes the real Riverwood layout (OpenStreetMap) and terrain (AWS Terrain Tiles)
// into small static files under public/data so the site needs no server.
//
//   NODE_USE_ENV_PROXY=1 node scripts/bake-data.mjs        # download + bake
//   node scripts/bake-data.mjs --offline                  # re-bake from .cache
//
// Map data © OpenStreetMap contributors (ODbL). Elevation: Mapzen/AWS Terrain Tiles.

import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const CACHE = path.join(ROOT, '.cache');
const OUT = path.join(ROOT, 'public', 'data');
const OFFLINE = process.argv.includes('--offline');

// Riverwood neighbourhood relation in OSM, plus a margin around its bounding box.
const RELATION_ID = 13972099;
// The west edge reaches over the Neuse River so its far bank sits inside the terrain.
const BBOX = { s: 35.678, w: -78.4445, n: 35.7025, e: -78.414 };
const ORIGIN = { lat: 35.6906264, lon: -78.429813 };
const TILE_Z = 15;
const HEIGHT_STEP = 4; // metres between heightmap samples

fs.mkdirSync(CACHE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

const UA = { 'User-Agent': 'virtual-riverwood-bake/0.1 (static site build script)' };

async function cached(name, url) {
  const file = path.join(CACHE, name);
  if (fs.existsSync(file)) return fs.readFileSync(file);
  if (OFFLINE) throw new Error(`Missing ${file} and --offline was given`);
  console.log('fetch', url);
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(file, buf);
  return buf;
}

// ---------- projection: local metres, x = east, y = north ----------
const R = 6378137;
const KX = Math.cos((ORIGIN.lat * Math.PI) / 180) * R * (Math.PI / 180);
const KY = R * (Math.PI / 180);
const r1 = (v) => Math.round(v * 10) / 10;
const project = (lat, lon) => [r1((lon - ORIGIN.lon) * KX), r1((lat - ORIGIN.lat) * KY)];

// ---------- geometry helpers ----------
function convexHull(pts) {
  const p = pts.map((q) => q.slice()).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], hi = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo.at(-2), lo.at(-1), q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (hi.length >= 2 && cross(hi.at(-2), hi.at(-1), q) <= 0) hi.pop(); hi.push(q); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}

// Minimum-area oriented bounding box: centre, width (along angle), depth, angle.
function obb(pts) {
  const hull = convexHull(pts);
  let best = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length];
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const c = Math.cos(ang), s = Math.sin(ang);
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const q of hull) {
      const u = q[0] * c + q[1] * s, v = -q[0] * s + q[1] * c;
      minU = Math.min(minU, u); maxU = Math.max(maxU, u); minV = Math.min(minV, v); maxV = Math.max(maxV, v);
    }
    const area = (maxU - minU) * (maxV - minV);
    if (!best || area < best.area) {
      const cu = (minU + maxU) / 2, cv = (minV + maxV) / 2;
      best = { area, c: [r1(cu * c - cv * s), r1(cu * s + cv * c)], w: r1(maxU - minU), d: r1(maxV - minV), a: Math.round(ang * 1000) / 1000 };
    }
  }
  // Normalise so w is the long side.
  if (best.d > best.w) { [best.w, best.d] = [best.d, best.w]; best.a = Math.round((best.a + Math.PI / 2) * 1000) / 1000; }
  delete best.area;
  return best;
}

function polyArea(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return s / 2;
}

function pointInPoly(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function distToPoly(p, poly) {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy));
  }
  return best;
}

// ---------- OSM ----------
const osm = JSON.parse(
  await cached('osm-map.json', `https://api.openstreetmap.org/api/0.6/map.json?bbox=${BBOX.w},${BBOX.s},${BBOX.e},${BBOX.n}`),
);
const nodes = new Map(), ways = new Map(), rels = [];
for (const e of osm.elements) {
  if (e.type === 'node') nodes.set(e.id, e);
  else if (e.type === 'way') ways.set(e.id, e);
  else rels.push(e);
}
const wayPts = (w) => w.nodes.map((id) => nodes.get(id)).filter(Boolean).map((n) => project(n.lat, n.lon));

function assembleRings(rel, role) {
  let segs = rel.members
    .filter((m) => m.type === 'way' && (!role || m.role === role))
    .map((m) => ways.get(m.ref)).filter(Boolean).map((w) => w.nodes.slice());
  const rings = [];
  while (segs.length) {
    let r = segs.shift();
    let changed = true;
    while (changed && r[0] !== r.at(-1)) {
      changed = false;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        if (s[0] === r.at(-1)) r = r.concat(s.slice(1));
        else if (s.at(-1) === r.at(-1)) r = r.concat(s.slice().reverse().slice(1));
        else if (s.at(-1) === r[0]) r = s.concat(r.slice(1));
        else if (s[0] === r[0]) r = s.slice().reverse().concat(r.slice(1));
        else continue;
        segs.splice(i, 1); changed = true; break;
      }
    }
    // Rings that don't close are clipped by the download box; drawing them would
    // flood whatever lies between their ends.
    const closed = r[0] === r.at(-1);
    const missing = r.some((id) => !nodes.has(id));
    if (closed && !missing) rings.push(r.map((id) => nodes.get(id)).map((n) => project(n.lat, n.lon)));
    else if (rel.id === RELATION_ID) rings.push(r.map((id) => nodes.get(id)).filter(Boolean).map((n) => project(n.lat, n.lon)));
  }
  return rings;
}

const hood = rels.find((r) => r.id === RELATION_ID);
if (!hood) throw new Error('Riverwood relation missing from OSM extract');
const boundary = assembleRings(hood, 'outer').sort((a, b) => Math.abs(polyArea(b)) - Math.abs(polyArea(a)))[0];
if (boundary.length > 1 && boundary[0][0] === boundary.at(-1)[0] && boundary[0][1] === boundary.at(-1)[1]) boundary.pop();

// The OSM outline stops at the main road, but the Riverwood Ranch section (Wrangler Drive,
// Stetson Lane, Gelbvieh Place...) and the Food Lion plaza on Pritchard Road are part of
// Riverwood too. Swap the north-east edge for one that wraps around them.
const NE_START = [442.2, 764.9], NE_END = [1005, 306.8];
const NE_EDGE = [[520, 870], [640, 915], [800, 895], [905, 770], [1000, 650], [1110, 540], [1135, 420], [1075, 320]];
{
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1;
  const i0 = boundary.findIndex((p) => near(p, NE_START));
  const i1 = boundary.findIndex((p) => near(p, NE_END));
  if (i0 < 0 || i1 < 0 || i1 <= i0) throw new Error('Riverwood outline changed in OSM; update NE_EDGE');
  boundary.splice(i0 + 1, i1 - i0 - 1, ...NE_EDGE);
}

// ---------- the Neuse River and the Clayton River Walk ----------
// West of Riverwood the Neuse runs south past the nature preserve, with the
// River Walk greenway along its east bank. The fog wall is moved out past the
// river's far bank so the whole bank, the trail and the water are in play.
const RIVER_Y = [-1320, 560]; // stretch of river kept (local north metres)
const river = (() => {
  const parts = [...ways.values()].filter((w) => w.tags?.waterway === 'river' && w.tags?.name === 'Neuse River').map((w) => w.nodes);
  // Chain the centreline ways end to end.
  let line = parts.shift();
  while (parts.length) {
    const i = parts.findIndex((p) => p[0] === line.at(-1) || p.at(-1) === line[0]);
    if (i < 0) break;
    const p = parts.splice(i, 1)[0];
    line = p[0] === line.at(-1) ? line.concat(p.slice(1)) : p.concat(line.slice(1));
  }
  let pts = line.map((id) => nodes.get(id)).filter(Boolean).map((n) => project(n.lat, n.lon));
  if (pts[0][1] < pts.at(-1)[1]) pts.reverse(); // flows north to south here
  // Resample every 6 m, then smooth the kinks out of the survey line.
  const dense = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 6));
    for (let k = 0; k < n; k++) dense.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  dense.push(pts.at(-1));
  const smooth = (arr, r) => arr.map((_, i) => {
    let sx = 0, sy = 0, n = 0;
    for (let k = Math.max(0, i - r); k <= Math.min(arr.length - 1, i + r); k++) { sx += arr[k][0]; sy += arr[k][1]; n++; }
    return [sx / n, sy / n];
  });
  const line2 = smooth(dense, 3).filter((p) => p[1] > RIVER_Y[0] && p[1] < RIVER_Y[1]);
  // Banks: the river-area multipolygon's outlines, densified.
  const bank = [];
  const rb = rels.find((r) => r.tags?.water === 'river' && r.members.some((m) => ways.has(m.ref)));
  for (const m of rb?.members || []) {
    const w = ways.get(m.ref);
    if (!w) continue;
    const q = wayPts(w);
    for (let i = 0; i < q.length - 1; i++) {
      const a = q[i], b = q[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3));
      for (let k = 0; k < n; k++) bank.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    }
  }
  const out = [];
  for (let i = 0; i < line2.length; i++) {
    const p = line2[i], a = line2[Math.max(0, i - 2)], b = line2[Math.min(line2.length - 1, i + 2)];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, tx = (b[0] - a[0]) / L, ty = (b[1] - a[1]) / L;
    const nx = -ty, ny = tx; // left of the flow (the east bank, flowing south)
    let left = Infinity, right = Infinity;
    for (const q of bank) {
      const dx = q[0] - p[0], dy = q[1] - p[1];
      if (Math.abs(dx) > 80 || Math.abs(dy) > 80) continue;
      if (Math.abs(dx * tx + dy * ty) > 5) continue;
      const s = dx * nx + dy * ny;
      if (s > 0) left = Math.min(left, s); else right = Math.min(right, -s);
    }
    out.push([p[0], p[1], Number.isFinite(left) ? left : 17, Number.isFinite(right) ? right : 17]);
  }
  // Keep widths believable and smooth (the mapped banks are rough in places).
  for (let pass = 0; pass < 3; pass++)
    for (const k of [2, 3]) {
      const v = out.map((q) => q[k]);
      for (let i = 0; i < out.length; i++) {
        let s = 0, n = 0;
        for (let j = Math.max(0, i - 3); j <= Math.min(out.length - 1, i + 3); j++) { s += Math.min(28, Math.max(8, v[j])); n++; }
        out[i][k] = s / n;
      }
    }
  return out.map(([x, y, l, r]) => [r1(x), r1(y), r1(l), r1(r)]);
})();

// Move the fog wall's west edge out past the river's far bank, from just south
// of the preserve to where the river bends away north-west.
{
  const W_START = [-516.1, -909.3], W_END = [-603.3, 407.4];
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1;
  const i0 = boundary.findIndex((p) => near(p, W_START));
  const i1 = boundary.findIndex((p) => near(p, W_END));
  if (i0 < 0 || i1 < 0 || i1 <= i0) throw new Error('Riverwood outline changed in OSM; update the river edge');
  const FAR = 26; // metres of far bank inside the wall
  const edge = [];
  // South to north along the far (west) bank.
  for (let i = river.length - 1; i >= 0; i -= 3) {
    const [x, y, , r] = river[i];
    if (y < -945 || y > 425) continue;
    const a = river[Math.max(0, i - 2)], b = river[Math.min(river.length - 1, i + 2)];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (b[1] - a[1]) / L, ny = -(b[0] - a[0]) / L; // right of flow (west)
    edge.push([r1(x + nx * (r + FAR)), r1(y + ny * (r + FAR))]);
  }
  boundary.splice(i0 + 1, i1 - i0 - 1, ...edge);
}

// South: Favre Street and Thorpe Street (the newest part of Walton Farms) and
// the pond below them lie outside the OSM outline. Take them in.
const SW_EDGE = [[90, -1190], [-15, -1200], [-75, -1172], [-135, -1130], [-190, -1040], [-200, -965]];
{
  const i = boundary.findIndex((p) => Math.hypot(p[0] + 46.8, p[1] + 831.6) < 1);
  if (i < 0) throw new Error('Riverwood outline changed in OSM; update SW_EDGE');
  boundary.splice(i, 1, ...SW_EDGE);
}

// Streets OSM has drawn but not named yet. Way 1513425892 is two streets: Thorpe
// Street runs west from Picabo Street to a short stub, Favre Street loops back.
const THORPE_STUB = [-112, -1096];
function nameStreets(way, pts) {
  if (way.id !== 1513425892 || way.tags.name) return [{ n: way.tags.name, pts }];
  const i = pts.reduce((m, p, k) => (p[1] < pts[m][1] ? k : m), 0); // the junction is the southernmost point
  return [{ n: 'Thorpe Street', pts: [...pts.slice(0, i + 1), THORPE_STUB] }, { n: 'Favre Street', pts: pts.slice(i) }];
}

const KEEP_MARGIN = 140; // things this far outside the fog wall are still drawn (they fade into fog)
const near = (p) => pointInPoly(p, boundary) || distToPoly(p, boundary) < KEEP_MARGIN;
const centroid = (pts) => [pts.reduce((s, q) => s + q[0], 0) / pts.length, pts.reduce((s, q) => s + q[1], 0) / pts.length];

const pick = (t, keys) => Object.fromEntries(keys.filter((k) => t[k] !== undefined).map((k) => [k, t[k]]));
const out = {
  attribution: 'Map data © OpenStreetMap contributors (ODbL). New homes: Overture Maps, Microsoft ML Buildings (ODbL). Elevation: AWS Terrain Tiles.',
  origin: ORIGIN,
  boundary,
  roads: [], buildings: [], water: [], waterways: [], areas: [], pois: [],
  // Neuse River centreline, flowing south: [x, y, width to east bank, width to west bank]
  river: { n: 'Neuse River', pts: river },
};

for (const w of ways.values()) {
  const t = w.tags || {};
  if (!Object.keys(t).length) continue;
  const pts = wayPts(w);
  if (pts.length < 2) continue;
  if (t.highway) {
    if (!pts.some(near)) continue;
    for (const s of nameStreets(w, pts)) out.roads.push({ t: t.highway, ...s, ...pick(t, ['lanes', 'service', 'oneway', 'bridge']) });
  } else if (t.building) {
    const c = centroid(pts);
    if (!near(c)) continue;
    const ring = pts[0][0] === pts.at(-1)[0] && pts[0][1] === pts.at(-1)[1] ? pts.slice(0, -1) : pts;
    if (ring.length < 3) continue;
    const box = obb(ring);
    out.buildings.push({
      id: w.id, ...box,
      area: Math.round(Math.abs(polyArea(ring))),
      inside: pointInPoly(c, boundary) ? 1 : 0,
      ...pick(t, ['building', 'building:levels', 'addr:housenumber', 'addr:street', 'name', 'amenity']),
    });
  } else if (t.natural === 'water' || t.water) {
    if (w.nodes[0] === w.nodes.at(-1) && pts.length === w.nodes.length) out.water.push({ n: t.name, w: t.water, pts });
  }
  else if (t.waterway) out.waterways.push({ t: t.waterway, n: t.name, pts });
  else if (t.leisure || t.landuse || t.natural || t.amenity) {
    if (!pts.some(near)) continue;
    out.areas.push({ k: t.leisure || t.landuse || t.natural || t.amenity, n: t.name, sport: t.sport, pts });
  }
}
for (const r of rels) {
  const t = r.tags || {};
  if (r.id === RELATION_ID) continue;
  if (t.building && t.type === 'multipolygon') {
    // Big buildings drawn with courtyards (Riverwood Middle School is one).
    const ring = assembleRings(r, 'outer').sort((a, b) => Math.abs(polyArea(b)) - Math.abs(polyArea(a)))[0];
    if (!ring || ring.length < 4) continue;
    const pts = ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1] ? ring.slice(0, -1) : ring;
    const c = centroid(pts);
    if (!near(c)) continue;
    const holes = assembleRings(r, 'inner').reduce((s, h) => s + Math.abs(polyArea(h)), 0);
    out.buildings.push({
      id: r.id, rel: 1, ...obb(pts),
      area: Math.round(Math.abs(polyArea(pts)) - holes),
      inside: pointInPoly(c, boundary) ? 1 : 0,
      ...pick(t, ['building', 'building:levels', 'addr:housenumber', 'addr:street', 'name', 'amenity']),
    });
    continue;
  }
  if (t.natural === 'water' && t.water !== 'river') for (const ring of assembleRings(r, 'outer')) out.water.push({ n: t.name, w: t.water, pts: ring });
}
// Homes that are standing but not in OSM yet (scripts/fetch-new-homes.py). An
// OSM building on the same spot wins, so these retire as the map catches up.
{
  const { homes } = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'new-homes.json'), 'utf8'));
  const mapped = out.buildings.slice();
  homes.forEach((h, i) => {
    const pts = h.ring.map(([lat, lon]) => project(lat, lon));
    const c = centroid(pts);
    if (!near(c) || mapped.some((b) => Math.hypot(b.c[0] - c[0], b.c[1] - c[1]) < 6)) return;
    out.buildings.push({
      id: 910000000 + i, added: 1, ...obb(pts),
      area: Math.round(Math.abs(polyArea(pts))),
      inside: pointInPoly(c, boundary) ? 1 : 0,
      building: h.building, 'building:levels': String(h.levels),
      ...(h.num ? { 'addr:housenumber': h.num, 'addr:street': h.street } : {}),
    });
  });
}
// School buildings carry no name in OSM; their grounds do.
for (const b of out.buildings) {
  if (b.building !== 'school' || b.name) continue;
  const g = out.areas.find((a) => a.k === 'school' && a.n && pointInPoly(b.c, a.pts));
  if (g) b.name = g.n;
}
for (const n of nodes.values()) {
  const t = n.tags;
  if (!t || !(t.amenity || t.leisure || t.name)) continue;
  const p = project(n.lat, n.lon);
  if (!near(p)) continue;
  out.pois.push({ p, ...pick(t, ['name', 'amenity', 'leisure', 'addr:street']) });
}

// ---------- terrain ----------
const tileXY = (lat, lon) => {
  const n = 2 ** TILE_Z;
  return [((lon + 180) / 360) * n, ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n];
};
const [tx0, ty0] = tileXY(BBOX.n, BBOX.w).map(Math.floor);
const [tx1, ty1] = tileXY(BBOX.s, BBOX.e).map(Math.floor);
const tiles = new Map();
for (let tx = tx0; tx <= tx1; tx++)
  for (let ty = ty0; ty <= ty1; ty++) {
    const buf = await cached(`terrarium-${TILE_Z}-${tx}-${ty}.png`, `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${TILE_Z}/${tx}/${ty}.png`);
    tiles.set(`${tx},${ty}`, PNG.sync.read(buf));
  }
function elevAt(lat, lon) {
  const [fx, fy] = tileXY(lat, lon);
  const px = fx * 256 - 0.5, py = fy * 256 - 0.5;
  const sample = (gx, gy) => {
    const tx = Math.floor(gx / 256), ty = Math.floor(gy / 256);
    const png = tiles.get(`${tx},${ty}`);
    if (!png) return null;
    const i = ((gy - ty * 256) * 256 + (gx - tx * 256)) * 4;
    return png.data[i] * 256 + png.data[i + 1] + png.data[i + 2] / 256 - 32768;
  };
  const x0 = Math.floor(px), y0 = Math.floor(py), ax = px - x0, ay = py - y0;
  const v = [sample(x0, y0), sample(x0 + 1, y0), sample(x0, y0 + 1), sample(x0 + 1, y0 + 1)];
  if (v.some((q) => q === null)) return v.find((q) => q !== null) ?? 0;
  return (v[0] * (1 - ax) + v[1] * ax) * (1 - ay) + (v[2] * (1 - ax) + v[3] * ax) * ay;
}

const [minX, minY] = project(BBOX.s, BBOX.w);
const [maxX, maxY] = project(BBOX.n, BBOX.e);
const cols = Math.floor((maxX - minX) / HEIGHT_STEP) + 1;
const rows = Math.floor((maxY - minY) / HEIGHT_STEP) + 1;
const heights = new Float32Array(cols * rows);
for (let j = 0; j < rows; j++)
  for (let i = 0; i < cols; i++) {
    const x = minX + i * HEIGHT_STEP, y = minY + j * HEIGHT_STEP;
    heights[j * cols + i] = elevAt(ORIGIN.lat + y / KY, ORIGIN.lon + x / KX);
  }
let hMin = Infinity, hMax = -Infinity;
for (const h of heights) { hMin = Math.min(hMin, h); hMax = Math.max(hMax, h); }
const q = new Uint16Array(heights.length);
for (let k = 0; k < heights.length; k++) q[k] = Math.round((heights[k] - hMin) * 100); // centimetres
fs.writeFileSync(path.join(OUT, 'height.bin'), Buffer.from(q.buffer));
out.terrain = { file: 'height.bin', minX, minY, step: HEIGHT_STEP, cols, rows, base: Math.round(hMin * 100) / 100, range: Math.round((hMax - hMin) * 100) / 100, unit: 0.01 };

fs.writeFileSync(path.join(OUT, 'riverwood.json'), JSON.stringify(out));
console.log(
  `baked: ${out.buildings.length} buildings (${out.buildings.filter((b) => b.inside).length} inside), ` +
    `${out.roads.length} roads, ${out.water.length} water, ${out.waterways.length} waterways, ${out.areas.length} areas; ` +
    `terrain ${cols}x${rows} @${HEIGHT_STEP}m, ${hMin.toFixed(1)}–${hMax.toFixed(1)} m`,
);
