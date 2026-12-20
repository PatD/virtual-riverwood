import * as THREE from 'three';
import { MeshKit, mat4 } from './meshkit.js';
import { mulberry32, pointInPoly } from './data.js';

// Every pond and pool in Riverwood has frozen over and become an ice-fishing
// camp: holes augered through the ice, stools, buckets of the day's catch,
// a few hide windbreaks and a fire on the bank.

const M = (parent, x, y, z, yaw = 0, pitch = 0, roll = 0) => parent.clone().multiply(mat4(x, y, z, yaw, pitch, roll));

/** Distance from (x, y) to the nearest edge of a polygon. */
export function edgeDistance(x, y, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy));
  }
  return best;
}

function polyArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return Math.abs(a) / 2;
}

/**
 * Choose fishing holes on each frozen pond or pool inside the boundary:
 * roughly one per 1,500 m² (at least one, at most 14), at least `shore` metres
 * from the bank and 6 m from each other.
 * @returns {{x:number, y:number, level:number, kind:string}[]}
 */
export function chooseHoles(world, { seed = 31, shore = 4 } = {}) {
  const rand = mulberry32(seed);
  const holes = [];
  for (const poly of world.frozen || []) {
    const pts = poly.pts;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    if (!world.insideBoundary(cx, cy) || world.boundaryDistance(cx, cy).d < 10) continue;
    const want = Math.max(1, Math.min(14, Math.round(polyArea(pts) / 1500)));
    const mine = [];
    for (let i = 0; i < want * 40 && mine.length < want; i++) {
      const x = x0 + rand() * (x1 - x0), y = y0 + rand() * (y1 - y0);
      if (!pointInPoly(x, y, pts)) continue;
      if (edgeDistance(x, y, pts) < (poly.kind === 'pool' ? 2.5 : shore)) continue;
      if (!world.insideBoundary(x, y) || world.boundaryDistance(x, y).d < 10) continue;
      if (mine.some((h) => Math.hypot(h.x - x, h.y - y) < 6)) continue;
      mine.push({ x, y, level: poly.level, kind: poly.kind });
    }
    holes.push(...mine);
  }
  return holes;
}

/**
 * Build the camp props and return the fishing spots for villagers:
 * `{ type: 'fishing', p: [stool x, y], hole: [x, y], face }`.
 */
export function buildIceFishing(world, village, holes) {
  const kit = new MeshKit();
  const rand = mulberry32(57);
  const spots = [];
  for (const h of holes) {
    const yaw = rand() * Math.PI * 2;
    const m = mat4(h.x, h.level, -h.y, yaw);
    // The hole: dark water in a ring of chipped ice and slush.
    kit.cylinder('plain', 0.36, 0.36, 0.02, 12, M(m, 0, 0.005, 0), '#1c2a33');
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + rand() * 0.4;
      kit.box('snow', 0.22 + rand() * 0.12, 0.06 + rand() * 0.05, 0.16, M(m, Math.cos(a) * 0.5, 0.02, Math.sin(a) * 0.5, -a, 0, rand() * 0.3), '#e8f0f6');
    }
    // A stool on the side the fisher faces from, a bucket and a spare rod.
    const sx = 0, sz = -1.05;
    kit.cylinder('plank', 0.2, 0.2, 0.06, 8, M(m, sx, 0.42, sz), '#8a6e52');
    for (const [lx, lz] of [[0.12, 0.1], [-0.12, 0.1], [0, -0.14]]) kit.box('plank', 0.04, 0.42, 0.04, M(m, sx + lx, 0.21, sz + lz), '#6e5a48');
    kit.cylinder('plank', 0.17, 0.14, 0.32, 9, M(m, 0.75, 0, -0.75), '#7f6a54');
    kit.cylinder('plain', 0.15, 0.15, 0.02, 9, M(m, 0.75, 0.3, -0.75), '#9fb6c2');
    for (let i = 0; i < 2; i++) kit.box('plain', 0.05, 0.03, 0.2, M(m, 0.72 + i * 0.07, 0.34, -0.75, rand()), '#b8c4c8');
    if (rand() < 0.5) kit.box('plank', 0.02, 0.02, 0.9, M(m, -0.7, 0.02, -0.6, 0.7), '#5a4a3a');
    // Some fishers rig a hide windbreak behind them.
    if (rand() < 0.45) {
      for (const x of [-0.8, 0.8]) kit.box('wood', 0.08, 1.5, 0.08, M(m, x, 0.7, -1.7, 0, -0.25), '#5e4c3c');
      kit.box('cloth', 1.7, 1.3, 0.04, M(m, 0, 0.75, -1.65, 0, -0.25), rand() < 0.5 ? '#8a7258' : '#6f6a60');
      kit.box('snow', 1.6, 0.06, 0.3, M(m, 0, 1.42, -1.82, 0, -0.25), '#ffffff');
    }
    const stool = new THREE.Vector3(sx, 0, sz).applyMatrix4(m);
    spots.push({ type: 'fishing', p: [stool.x, -stool.z], hole: [h.x, h.y], level: h.level, kind: h.kind });
    village.circles.push({ x: h.x, z: -h.y, r: 0.45 });
  }
  const group = kit.build(village.materials, { castShadow: true });
  group.name = 'icefishing';
  return { group, spots };
}
