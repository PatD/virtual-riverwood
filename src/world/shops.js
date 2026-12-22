// Every real business in the neighbourhood gets its own front door.
//
// The business listings come from OpenStreetMap. Each one is matched to the
// building it sits in (or right beside). A strip of shops under one roof gets
// one door per business along its street side, in the order they stand. A
// business with no mapped building nearby gets a small shop of its own, built
// where the listing is and turned to face the street. Pure data, no renderer.

const SNAP = 20; // metres: how far a listing may sit from its building
const MIN_AREA = 60; // ignore sheds and kiosks when matching
const DOOR_GAP = 5; // metres between shop doors along a front

const FOOTPATHS = new Set(['footway', 'cycleway', 'path']);

/**
 * Closest point on any street to (x, y), as [px, py, road], or null.
 * @param {object} [o]
 * @param {number} [o.max] how far to look, in metres
 * @param {(road:object) => boolean} [o.road] which streets count
 * @param {(px:number, py:number) => boolean} [o.point] which points on them count
 */
export function nearestStreetPoint(roads, x, y, { max = 60, road = null, point = null } = {}) {
  let best = null, bestD = max;
  for (const r of roads) {
    if (FOOTPATHS.has(r.t) || (road && !road(r))) continue;
    const p = r.pts;
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i], b = p[i + 1];
      // quick reject on bbox
      if (Math.min(a[0], b[0]) - bestD > x || Math.max(a[0], b[0]) + bestD < x || Math.min(a[1], b[1]) - bestD > y || Math.max(a[1], b[1]) + bestD < y) continue;
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
      const px = a[0] + t * dx, py = a[1] + t * dy, d = Math.hypot(x - px, y - py);
      if (d < bestD && (!point || point(px, py))) { bestD = d; best = [px, py, r]; }
    }
  }
  return best;
}

/**
 * The street point a building's front looks toward, or null. A business faces
 * the street in its address, even when a back lane or car park runs closer;
 * with no address, the nearest named street. Flats over shops that back onto a
 * lane also face the named street. Everything else faces the nearest street.
 */
export function frontagePoint(roads, b, x = b.c[0], y = b.c[1]) {
  const nearest = nearestStreetPoint(roads, x, y);
  const named = (r) => r.n && r.t !== 'service';
  if (b.shops?.length) {
    const street = b.shops.find((q) => q['addr:street'])?.['addr:street'];
    return (street && nearestStreetPoint(roads, x, y, { max: 200, road: (r) => r.n === street }))
      || nearestStreetPoint(roads, x, y, { road: named }) || nearest;
  }
  if (b.building === 'apartments' && nearest?.[2].t === 'service') return nearestStreetPoint(roads, x, y, { road: named }) || nearest;
  return nearest;
}

/** Which wall of a w by d block, turned by a, looks toward the offset (vx, vy)? */
export function sideFacing(w, d, a, vx, vy) {
  const ca = Math.cos(a), sa = Math.sin(a);
  const lx = vx * ca + vy * sa, lz = vx * sa - vy * ca;
  return Math.abs(lx) / (w / 2) > Math.abs(lz) / (d / 2) * 1.15 ? { axis: 'x', sign: Math.sign(lx) || 1 } : { axis: 'z', sign: Math.sign(lz) || 1 };
}

/** Distance from (x, y) to a building's oriented footprint; 0 inside. */
export function footprintDistance(b, x, y) {
  const ca = Math.cos(b.a), sa = Math.sin(b.a);
  const vx = x - b.c[0], vy = y - b.c[1];
  // Local axes: +x = (cos a, sin a), +z = (sin a, -cos a), as in the village.
  const lx = vx * ca + vy * sa, lz = vx * sa - vy * ca;
  const ox = Math.max(0, Math.abs(lx) - b.w / 2), oz = Math.max(0, Math.abs(lz) - b.d / 2);
  return Math.hypot(ox, oz);
}

/** Position of (x, y) along a building's long side, for ordering shops. */
export function alongFront(b, x, y) {
  const ca = Math.cos(b.a), sa = Math.sin(b.a);
  const vx = x - b.c[0], vy = y - b.c[1];
  return b.w >= b.d ? vx * ca + vy * sa : vx * sa - vy * ca;
}

/** How many shop doors fit along a frontage of `span` metres. */
export function doorsThatFit(span) {
  return Math.max(1, Math.floor((span - 1.5) / DOOR_GAP));
}

/**
 * Match business listings to buildings, and make new buildings for the rest.
 * @param {object[]} buildings layout buildings ({ id, c, w, d, a, area })
 * @param {object[]} pois listings ({ p: [x, y], name, amenity?, leisure? })
 * @param {object} o
 * @param {(x:number, y:number) => boolean} o.inside inside the walkable area
 * @param {(x:number, y:number) => number[]|null} o.nearestRoad [x, y] of the closest street point
 * @returns {{ assigned: Map<object, object[]>, built: object[], skipped: object[] }}
 *   assigned: building -> its listings, in street order (includes built ones)
 */
export function placeShops(buildings, pois, { inside, nearestRoad }) {
  const assigned = new Map();
  const loose = [], skipped = [];
  const named = pois.filter((p) => p.name);
  for (const p of named) {
    if (!inside(p.p[0], p.p[1])) { skipped.push(p); continue; }
    let best = null, bestD = SNAP;
    for (const b of buildings) {
      if ((b.area || b.w * b.d) < MIN_AREA) continue;
      if (Math.abs(b.c[0] - p.p[0]) > 200 || Math.abs(b.c[1] - p.p[1]) > 200) continue;
      const d = footprintDistance(b, p.p[0], p.p[1]);
      // Prefer the closer footprint; between two that both hold it, the smaller.
      if (d < bestD - 0.5 || (best && Math.abs(d - bestD) <= 0.5 && (b.area || 0) < (best.area || 0))) { best = b; bestD = d; }
    }
    if (best) {
      if (!assigned.has(best)) assigned.set(best, []);
      assigned.get(best).push(p);
    } else loose.push(p);
  }

  // Listings with no building: group neighbours (within 30 m) into one new shop.
  const built = [];
  const used = new Set();
  let nextId = 4_000_000_000;
  for (const p of loose) {
    if (used.has(p)) continue;
    const group = loose.filter((q) => !used.has(q) && Math.hypot(q.p[0] - p.p[0], q.p[1] - p.p[1]) < 30);
    group.forEach((q) => used.add(q));
    const cx = group.reduce((s, q) => s + q.p[0], 0) / group.length;
    const cy = group.reduce((s, q) => s + q.p[1], 0) / group.length;
    const w = Math.max(11, group.length * DOOR_GAP + 3), d = 10;
    // Turn the long side to the street, and keep it back from the road.
    const road = nearestRoad(cx, cy);
    let a = 0, x = cx, y = cy;
    if (road) {
      let vx = road[0] - cx, vy = road[1] - cy;
      const L = Math.hypot(vx, vy) || 1;
      vx /= L; vy /= L;
      a = Math.atan2(vx, -vy); // local +z points at the road
      const setback = d / 2 + 6;
      if (L < setback) { x = cx - vx * (setback - L); y = cy - vy * (setback - L); }
    }
    const b = { id: nextId++, c: [x, y], w, d, a, area: w * d, inside: 1, building: 'retail', synthetic: true };
    // Shuffle it clear of any building it would overlap.
    const clear = (bb) => buildings.every((o) => o === bb || footprintDistance(o, bb.c[0], bb.c[1]) > Math.max(bb.w, bb.d) / 2 + 2);
    for (let k = 0; k < 8 && !clear(b); k++) {
      const ang = (k / 8) * Math.PI * 2;
      b.c = [x + Math.cos(ang) * (6 + k * 2), y + Math.sin(ang) * (6 + k * 2)];
    }
    if (!clear(b)) { skipped.push(...group); continue; }
    built.push(b);
    buildings.push(b);
    assigned.set(b, group);
  }

  for (const [b, list] of assigned) list.sort((p, q) => alongFront(b, p.p[0], p.p[1]) - alongFront(b, q.p[0], q.p[1]));
  return { assigned, built, skipped };
}
