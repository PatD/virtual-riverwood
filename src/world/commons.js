import * as THREE from 'three';
import { MeshKit, mat4 } from './meshkit.js';
import { mulberry32, pointInPoly, polyCentroid } from './data.js';
import * as P from './props.js';
import { boxOf } from './houses.js';

// Shared village spaces: a market in the plaza car parks, campfires and a well
// on the commons (parks; the roundabout's fountain plaza is in plaza.js), archery butts on the sports pitches, lanterns along
// the streets. Returns "spots" where villagers like to gather.

const CLOTHS = ['#8a3a2a', '#c7a24a', '#2f5a6a', '#6a7a3a', '#7a4a6a', '#a8a090'];

export function buildCommons(world, ground, village, materials) {
  const rand = mulberry32(99);
  const kit = new MeshKit();
  const spots = [];
  const L = world.layout;
  const H = (x, y) => world.heightAt(x, y);
  const free = (x, y, r = 2) => !ground.isBlocked(x, y) && !ground.isBlocked(x + r, y) && !ground.isBlocked(x - r, y) && !ground.isBlocked(x, y + r) && !ground.isBlocked(x, y - r) && world.insideBoundary(x, y);
  const at = (x, y, yaw = 0) => mat4(x, H(x, y), -y, yaw);

  const randomPointIn = (pts) => {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [x, y] of pts) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    for (let i = 0; i < 60; i++) {
      const x = minX + rand() * (maxX - minX), y = minY + rand() * (maxY - minY);
      if (pointInPoly(x, y, pts)) return [x, y];
    }
    return polyCentroid(pts);
  };

  for (const a of L.areas) {
    if (!a.pts.length) continue;
    const c = polyCentroid(a.pts);
    if (!world.insideBoundary(c[0], c[1])) continue;
    if (a.k === 'parking') {
      // Market: a ring of stalls around a fire.
      const fire = randomPointIn(a.pts);
      const n = 3 + Math.floor(rand() * 3);
      for (let i = 0; i < n; i++) {
        const ang = (i / n) * Math.PI * 2 + rand() * 0.3;
        const x = fire[0] + Math.cos(ang) * 9, y = fire[1] + Math.sin(ang) * 9;
        if (!pointInPoly(x, y, a.pts)) continue;
        // Face the stall toward the fire
        P.stall(kit, at(x, y, ang + Math.PI / 2), rand, CLOTHS[Math.floor(rand() * CLOTHS.length)]);
        village.colliders.push({ x, z: -y, hx: 1.6, hz: 1.2, yaw: ang + Math.PI / 2 });
        spots.push({ type: 'market', p: [x + Math.cos(ang) * -2.2, y + Math.sin(ang) * -2.2], face: ang + Math.PI });
      }
      village.fires.push(P.campfire(kit, at(fire[0], fire[1]), rand));
      village.circles.push({ x: fire[0], z: -fire[1], r: 1.1 });
      spots.push({ type: 'fire', p: fire });
      P.bannerPole(kit, at(fire[0] + 5, fire[1] + 5), CLOTHS[0]);
      village.circles.push({ x: fire[0] + 5, z: -(fire[1] + 5), r: 0.2 });
    } else if (a.k === 'park' || a.k === 'playground') {
      const fire = randomPointIn(a.pts);
      if (free(fire[0], fire[1], 3)) {
        village.fires.push(P.campfire(kit, at(fire[0], fire[1]), rand));
        village.circles.push({ x: fire[0], z: -fire[1], r: 1.1 });
        spots.push({ type: 'fire', p: fire });
      }
      const w = randomPointIn(a.pts);
      if (free(w[0], w[1], 2)) {
        P.well(kit, at(w[0], w[1], rand() * 3));
        village.circles.push({ x: w[0], z: -w[1], r: 1.2 });
        spots.push({ type: 'well', p: [w[0] + 2, w[1]] });
      }
      for (let i = 0; i < 3; i++) {
        const b = randomPointIn(a.pts);
        if (free(b[0], b[1], 1)) { const m = at(b[0], b[1], rand() * 6); P.bench(kit, m); village.colliders.push(boxOf(m, 1.8, 0.22)); }
      }
      spots.push({ type: 'commons', p: randomPointIn(a.pts) });
      if (a.k === 'playground') spots.push({ type: 'play', p: c });
    } else if (a.k === 'pitch') {
      // Archery butts at one end, a fence along a side.
      for (let i = 0; i < 3; i++) {
        const p = randomPointIn(a.pts);
        if (free(p[0], p[1], 1)) { P.archeryTarget(kit, at(p[0], p[1], rand() * 0.5)); village.circles.push({ x: p[0], z: -p[1], r: 0.7 }); }
      }
      spots.push({ type: 'yard', p: c });
    } else if (a.k === 'school') {
      spots.push({ type: 'commons', p: c });
    }
  }

  // Lanterns along the streets, alternating sides, every ~45 m.
  for (const r of L.roads) {
    if (!['residential', 'secondary', 'tertiary'].includes(r.t)) continue;
    let acc = 20 + rand() * 20, side = 1;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const a = r.pts[i], b = r.pts[i + 1];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const dx = (b[0] - a[0]) / len, dy = (b[1] - a[1]) / len;
      let t = acc;
      while (t < len) {
        const off = (r.t === 'secondary' ? 7.5 : 5.2) * side;
        const x = a[0] + dx * t - dy * off, y = a[1] + dy * t + dx * off;
        if (!ground.isBlocked(x, y) && world.insideBoundary(x, y)) {
          // Arm reaches toward the road
          const yaw = Math.atan2(-dx * side, dy * side);
          const post = at(x, y, yaw);
          village.lights.push(P.lanternPost(kit, post));
          village.posts.push(post);
          village.circles.push({ x, z: -y, r: 0.25 });
          ground.blockCircle(x, y, 0.6);
        }
        side = -side;
        t += 45;
      }
      acc = t - len;
    }
  }

  const group = kit.build(materials);
  group.name = 'commons';
  return { group, spots };
}
