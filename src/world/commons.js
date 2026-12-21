import * as THREE from 'three';
import { MeshKit, mat4 } from './meshkit.js';
import { mulberry32, pointInPoly, polyCentroid } from './data.js';
import * as P from './props.js';
import { boxOf } from './houses.js';
import { roundabout } from './start.js';

// Shared village spaces: a market in the plaza car parks, campfires and a well
// on the commons (parks), archery butts on the sports pitches, lanterns along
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

  // The green in the middle of the Athletic Club Boulevard roundabout is the
  // village commons, where a walk begins: a well, a fire ringed by benches,
  // the village banner and lanterns round the edge.
  const rb = roundabout(world);
  if (rb) {
    const [cx, cy] = rb.c, inner = rb.radius - 5;
    P.well(kit, at(cx, cy, 0.4));
    village.circles.push({ x: cx, z: -cy, r: 1.2 });
    ground.blockCircle(cx, cy, 2);
    spots.push({ type: 'well', p: [cx + 2, cy] });
    if (inner > 7) {
      const fx = cx + inner * 0.5, fy = cy - inner * 0.25;
      village.fires.push(P.campfire(kit, at(fx, fy), rand));
      village.circles.push({ x: fx, z: -fy, r: 1.1 });
      ground.blockCircle(fx, fy, 1.5);
      spots.push({ type: 'fire', p: [fx, fy] });
      for (let i = 0; i < 3; i++) {
        const ang = 1.2 + i * 2.1, bx = fx + Math.cos(ang) * 3.2, by = fy + Math.sin(ang) * 3.2;
        const m = at(bx, by, ang + Math.PI / 2);
        P.bench(kit, m);
        village.colliders.push(boxOf(m, 1.8, 0.22));
        ground.blockCircle(bx, by, 1);
      }
      const px = cx - inner * 0.45, py = cy + inner * 0.3;
      P.bannerPole(kit, at(px, py), CLOTHS[2]);
      village.circles.push({ x: px, z: -py, r: 0.2 });
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2 + 0.3, lx = cx + Math.cos(ang) * (inner - 0.8), ly = cy + Math.sin(ang) * (inner - 0.8);
        if (ground.isBlocked(lx, ly)) continue;
        village.lights.push(P.lanternPost(kit, at(lx, ly, Math.atan2(-Math.cos(ang), Math.sin(ang)))));
        village.circles.push({ x: lx, z: -ly, r: 0.25 });
        ground.blockCircle(lx, ly, 0.6);
      }
      spots.push({ type: 'commons', p: [cx - 3, cy - 3] });
      ground.fill(Array.from({ length: 24 }, (_, i) => [cx + Math.cos((i / 24) * Math.PI * 2) * 4.5, cy + Math.sin((i / 24) * Math.PI * 2) * 4.5]), '#d3d0c8', { alpha: 0.6, blur: 3 });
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
          village.lights.push(P.lanternPost(kit, at(x, y, yaw)));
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
