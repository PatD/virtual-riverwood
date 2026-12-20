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
const BBOX = { s: 35.678, w: -78.442, n: 35.7025, e: -78.414 };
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

const KEEP_MARGIN = 140; // things this far outside the fog wall are still drawn (they fade into fog)
const near = (p) => pointInPoly(p, boundary) || distToPoly(p, boundary) < KEEP_MARGIN;
const centroid = (pts) => [pts.reduce((s, q) => s + q[0], 0) / pts.length, pts.reduce((s, q) => s + q[1], 0) / pts.length];

const pick = (t, keys) => Object.fromEntries(keys.filter((k) => t[k] !== undefined).map((k) => [k, t[k]]));
const out = {
  attribution: 'Map data © OpenStreetMap contributors (ODbL). Elevation: AWS Terrain Tiles.',
  origin: ORIGIN,
  boundary,
  roads: [], buildings: [], water: [], waterways: [], areas: [], pois: [],
};

for (const w of ways.values()) {
  const t = w.tags || {};
  if (!Object.keys(t).length) continue;
  const pts = wayPts(w);
  if (pts.length < 2) continue;
  if (t.highway) {
    if (!pts.some(near)) continue;
    out.roads.push({ t: t.highway, n: t.name, pts, ...pick(t, ['lanes', 'service', 'oneway']) });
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
  if (t.natural === 'water') for (const ring of assembleRings(r, 'outer')) out.water.push({ n: t.name, w: t.water, pts: ring });
}
for (const n of nodes.values()) {
  const t = n.tags;
  if (!t || !(t.amenity || t.leisure || t.name)) continue;
  const p = project(n.lat, n.lon);
  if (!near(p)) continue;
  out.pois.push({ p, ...pick(t, ['name', 'amenity', 'leisure']) });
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
