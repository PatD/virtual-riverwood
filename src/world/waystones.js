import * as THREE from 'three';
import { MeshKit, mat4 } from './meshkit.js';
import { mulberry32 } from './data.js';

// Waystones: carved standing stones at street corners. Eight of them, spread
// evenly across Riverwood by farthest-point sampling over real intersections,
// let you fast-travel from the map.

const STREETS = new Set(['residential', 'secondary', 'tertiary', 'unclassified', 'service']);

/** Street intersections: points where three or more street segments meet, with the names of those streets. */
export function findIntersections(roads) {
  const nodes = new Map();
  const key = (p) => `${Math.round(p[0] * 2)},${Math.round(p[1] * 2)}`;
  for (const r of roads) {
    if (!STREETS.has(r.t)) continue;
    r.pts.forEach((p, i) => {
      const k = key(p);
      let n = nodes.get(k);
      if (!n) nodes.set(k, (n = { x: p[0], y: p[1], degree: 0, names: new Set() }));
      // Interior points join two segments; endpoints join one.
      n.degree += i === 0 || i === r.pts.length - 1 ? 1 : 2;
      if (r.n) n.names.add(r.n);
    });
  }
  return [...nodes.values()].filter((n) => n.degree >= 3).map((n) => ({ x: n.x, y: n.y, names: [...n.names] }));
}

/**
 * Pick `count` points spread as evenly as possible: start from a random
 * candidate, then repeatedly take the candidate farthest from all chosen ones.
 * @param {{x:number,y:number}[]} candidates
 */
export function spreadEvenly(candidates, count, seed = 8) {
  if (candidates.length <= count) return candidates.slice();
  const rand = mulberry32(seed);
  const chosen = [candidates[Math.floor(rand() * candidates.length)]];
  const dist = candidates.map((c) => Math.hypot(c.x - chosen[0].x, c.y - chosen[0].y));
  while (chosen.length < count) {
    let best = 0;
    for (let i = 1; i < candidates.length; i++) if (dist[i] > dist[best]) best = i;
    const c = candidates[best];
    chosen.push(c);
    for (let i = 0; i < candidates.length; i++) dist[i] = Math.min(dist[i], Math.hypot(candidates[i].x - c.x, candidates[i].y - c.y));
  }
  return chosen;
}

/** A readable name for a corner: "Mantle Drive and Payton Drive". */
export function cornerName(names) {
  const unique = [...new Set(names)].slice(0, 2);
  if (!unique.length) return 'a quiet crossroads';
  return unique.join(' and ');
}

export function chooseWaystones(world, count = 8) {
  const candidates = findIntersections(world.layout.roads).filter(
    (c) => world.insideBoundary(c.x, c.y) && world.boundaryDistance(c.x, c.y).d > 40,
  );
  return spreadEvenly(candidates, count).map((c, i) => ({
    id: i,
    name: cornerName(c.names),
    // Stand the stone at the corner, set back off the roadway.
    x: c.x,
    y: c.y,
  }));
}

/** Build the stone models; nudges each stone off the street and returns where to arrive. */
export function buildWaystones(world, ground, village, stones) {
  const kit = new MeshKit();
  const rand = mulberry32(77);
  for (const s of stones) {
    // Find a free spot 6–10 m from the junction centre.
    let px = s.x, py = s.y;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2, r = 7 + (i % 3);
      const x = s.x + Math.cos(a) * r, y = s.y + Math.sin(a) * r;
      if (!ground.isBlocked(x, y) && !ground.isBlocked(x + 1.5, y) && !ground.isBlocked(x - 1.5, y)) { px = x; py = y; break; }
    }
    s.stone = [px, py];
    // Arrive between the stone and the junction, facing the junction.
    s.arrive = [px + (s.x - px) * 0.45, py + (s.y - py) * 0.45];
    s.face = Math.atan2(-(s.x - px), s.y - py);
    const h = world.heightAt(px, py);
    const yaw = Math.atan2(s.x - px, -(s.y - py));
    const m = mat4(px, h, -py, yaw);
    const M = (x, y, z, ry = 0, rx = 0, rz = 0) => m.clone().multiply(mat4(x, y, z, ry, rx, rz));
    // Tapered monolith
    kit.extrude('stone', [[-0.55, 0], [0.55, 0], [0.42, 2.6], [0.1, 3.0], [-0.38, 2.75]], 0.55, M(0, -0.2, 0), '#a39e94');
    kit.box('snow', 0.5, 0.12, 0.5, M(-0.02, 2.82, 0, 0, 0, 0.35), '#ffffff');
    // Glowing carved knotwork: a vertical stroke with crossing ticks
    kit.box('glow', 0.07, 1.6, 0.04, M(0, 1.35, 0.29), '#ffb35c');
    for (const y of [0.8, 1.3, 1.8]) kit.box('glow', 0.42, 0.06, 0.04, M(0, y, 0.29, 0, 0, y === 1.3 ? 0 : 0.6), '#ffb35c');
    kit.box('glow', 0.3, 0.3, 0.04, M(0, 2.25, 0.29, 0, 0, Math.PI / 4), '#ffb35c');
    // Ring of small stones
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + rand() * 0.2;
      kit.box('stone', 0.35, 0.25 + rand() * 0.15, 0.3, M(Math.cos(a) * 1.6, 0.08, Math.sin(a) * 1.6, -a), '#8e8a84');
    }
    village.circles.push({ x: px, z: -py, r: 0.7 });
    village.lights.push(new THREE.Vector3(0, 1.6, 0.6).applyMatrix4(m));
    ground.blockCircle(px, py, 1.8);
  }
  const group = kit.build(village.materials);
  group.name = 'waystones';
  return group;
}
