import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, pointInPoly } from './data.js';

// Snow-laden pines and bare winter hardwoods, plus boulders. Every tree stands
// where a real one does: positions and heights come from a satellite canopy
// height map, and whether it's an evergreen pine or a leafless hardwood from
// winter lidar (see scripts/bake-trees.mjs). Without that data it falls back
// to a procedural forest that follows the streams, woods and back yards.

const CHUNK = 200;

function colored(geo, hex) {
  const c = new THREE.Color(hex);
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (geo.index) return geo.toNonIndexed();
  return geo;
}

function pineGeometry(tiers, height, radius, seed) {
  const r = mulberry32(seed);
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.18, 0.3, height * 0.3, 6);
  trunk.translate(0, height * 0.15, 0);
  parts.push(colored(trunk, '#4a3a2e'));
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers;
    const rad = radius * (1 - t * 0.78);
    const h = (height * 0.75) / tiers * 1.6;
    const y = height * 0.2 + t * height * 0.72;
    const cone = new THREE.ConeGeometry(rad, h, 8, 1, true);
    cone.rotateY(r() * Math.PI);
    cone.translate(0, y + h / 2, 0);
    parts.push(colored(cone, i % 2 ? '#2f4433' : '#2a3e30'));
    // Snow resting on the tier: a flatter, slightly smaller cone on top
    const snow = new THREE.ConeGeometry(rad * 0.86, h * 0.55, 8, 1, true);
    snow.rotateY(r() * Math.PI);
    snow.translate(0, y + h * 0.5 + h * 0.55 / 2 + 0.05, 0);
    parts.push(colored(snow, '#eef2f6'));
  }
  const g = mergeGeometries(parts);
  g.computeVertexNormals();
  return g;
}

function rockGeometry() {
  const g = new THREE.DodecahedronGeometry(1, 0);
  g.scale(1.3, 0.7, 1);
  const rock = new THREE.Color('#7d7c78'), snow = new THREE.Color('#f0f3f7');
  const ng = g.index ? g.toNonIndexed() : g;
  ng.computeVertexNormals();
  const n = ng.attributes.normal;
  const c2 = new Float32Array(ng.attributes.position.count * 3);
  for (let i = 0; i < ng.attributes.position.count; i++) {
    const c = n.getY(i) > 0.55 ? snow : rock;
    c2[i * 3] = c.r; c2[i * 3 + 1] = c.g; c2[i * 3 + 2] = c.b;
  }
  ng.setAttribute('color', new THREE.BufferAttribute(c2, 3));
  return ng;
}

/**
 * A bare winter hardwood: tapering trunk, limbs forking upward and outward,
 * finer twigs at the tips, and snow lying along the tops of the big limbs.
 * Built about `height` metres tall; scaled per tree.
 */
export function bareTreeGeometry(height, spread, seed) {
  const r = mulberry32(seed);
  const parts = [];
  const bark = ['#4a4038', '#55493f', '#3f3832'][Math.floor(r() * 3)];
  const up = new THREE.Vector3(0, 1, 0);
  const limb = (from, dir, len, r0, r1, depth) => {
    const g = new THREE.CylinderGeometry(r1, r0, len, depth > 1 ? 4 : 5, 1, true);
    g.translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir));
    g.translate(from.x, from.y, from.z);
    parts.push(colored(g, bark));
    // Snow along the upper side of the thicker limbs
    if (depth === 1 && dir.y < 0.92) {
      const sn = new THREE.BoxGeometry(r0 * 1.5, r0 * 0.5, len * 0.8);
      sn.translate(0, r0 * 0.75, 0);
      const flat = new THREE.Vector3(dir.x, 0, dir.z).normalize();
      sn.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(flat.x, dir.y, flat.z).normalize()));
      sn.translate(from.x + dir.x * len * 0.5, from.y + dir.y * len * 0.5, from.z + dir.z * len * 0.5);
      parts.push(colored(sn, '#eef2f6'));
    }
    const end = from.clone().addScaledVector(dir, len);
    if (depth >= 2) return;
    const n = depth === 0 ? 4 : 3;
    for (let i = 0; i < n; i++) {
      const az = (i / n) * Math.PI * 2 + r() * 1.2;
      const tilt = (depth === 0 ? 0.55 : 0.5) + r() * 0.35;
      const d = new THREE.Vector3(Math.cos(az) * Math.sin(tilt), Math.cos(tilt), Math.sin(az) * Math.sin(tilt));
      d.lerp(dir, 0.35).normalize();
      // Branch from partway up the limb so the crown fills out
      const at = depth === 0 ? from.clone().addScaledVector(dir, len * (0.55 + i * 0.12)) : end;
      limb(at, d, len * (depth === 0 ? 0.55 * spread : 0.7), r1 * (depth === 0 ? 0.75 : 1), r1 * 0.45, depth + 1);
    }
  };
  limb(new THREE.Vector3(0, -0.4, 0), new THREE.Vector3((r() - 0.5) * 0.08, 1, (r() - 0.5) * 0.08).normalize(), height * 0.62, 0.42, 0.24, 0);
  const g = mergeGeometries(parts);
  g.computeVertexNormals();
  return g;
}

export function buildVegetation(world, ground, village) {
  const rand = mulberry32(1234);
  const variants = [
    { geo: pineGeometry(5, 11, 3.2, 1), list: new Map() },
    { geo: pineGeometry(7, 15, 2.6, 2), list: new Map() },
    { geo: pineGeometry(4, 8, 3.0, 3), list: new Map() },
  ];
  const rocks = { geo: rockGeometry(), list: new Map() };

  // Building proximity grid (20 m cells).
  const bgrid = new Map();
  for (const b of world.layout.buildings) {
    const k = `${Math.floor(b.c[0] / 20)},${Math.floor(b.c[1] / 20)}`;
    if (!bgrid.has(k)) bgrid.set(k, []);
    bgrid.get(k).push(b);
  }
  const nearBuilding = (x, y, r) => {
    const gx = Math.floor(x / 20), gy = Math.floor(y / 20);
    for (let i = gx - 1; i <= gx + 1; i++)
      for (let j = gy - 1; j <= gy + 1; j++)
        for (const b of bgrid.get(`${i},${j}`) || []) if (Math.hypot(b.c[0] - x, b.c[1] - y) < r + Math.max(b.w, b.d) / 2) return true;
    return false;
  };
  const woods = world.layout.areas.filter((a) => a.k === 'wood' || a.k === 'nature_reserve');
  const parks = world.layout.areas.filter((a) => a.k === 'park');
  // Streams: sample points for a cheap distance test
  const streamPts = [];
  for (const w of world.layout.waterways) for (let i = 0; i < w.pts.length - 1; i++) {
    const a = w.pts[i], b = w.pts[i + 1], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 10);
    for (let s = 0; s <= n; s++) streamPts.push([a[0] + ((b[0] - a[0]) * s) / n, a[1] + ((b[1] - a[1]) * s) / n]);
  }
  const sgrid = new Map();
  for (const p of streamPts) { const k = `${Math.floor(p[0] / 30)},${Math.floor(p[1] / 30)}`; if (!sgrid.has(k)) sgrid.set(k, []); sgrid.get(k).push(p); }
  const nearStream = (x, y, r) => {
    const gx = Math.floor(x / 30), gy = Math.floor(y / 30);
    for (let i = gx - 1; i <= gx + 1; i++) for (let j = gy - 1; j <= gy + 1; j++)
      for (const p of sgrid.get(`${i},${j}`) || []) if (Math.hypot(p[0] - x, p[1] - y) < r) return true;
    return false;
  };

  const tmp = {};
  const place = (target, x, y, s, yaw) => {
    const k = `${Math.floor(x / CHUNK)},${Math.floor(y / CHUNK)}`;
    if (!target.list.has(k)) target.list.set(k, []);
    target.list.get(k).push([x, world.heightAt(x, y), -y, s, yaw]);
  };

  // Real trees from satellite canopy and winter lidar, where baked.
  if (world.trees) {
    const T = world.trees;
    const bare = [
      { geo: bareTreeGeometry(12, 1.0, 11), h: 12, list: new Map() },
      { geo: bareTreeGeometry(14, 0.75, 12), h: 14, list: new Map() },
      { geo: bareTreeGeometry(10, 1.25, 13), h: 10, list: new Map() },
    ];
    variants.push(...bare);
    const pines = [{ v: variants[2], h: 8 }, { v: variants[0], h: 11 }, { v: variants[1], h: 15 }];
    for (let i = 0; i < T.count; i++) {
      const x = T.x[i], y = T.y[i];
      const bd = world.boundaryDistance(x, y, tmp).d;
      if (bd > -4 && bd < 5) continue; // keep the fog wall's edge reading as mist
      if (bd > 0 && ground.isBlocked(x, y)) continue;
      // Per-tree dice so a mixed stand is a mix, weighted by the lidar.
      const roll = ((Math.sin(i * 12.9898 + x * 78.233) * 43758.5453) % 1 + 1) % 1;
      const h = Math.max(4, Math.min(T.h[i], 30));
      let v, s;
      if (roll < T.ever[i]) {
        const p = h < 9.5 ? pines[0] : h < 13 ? pines[1] : pines[2];
        v = p.v; s = h / p.h;
      } else {
        const b = bare[i % 3];
        v = b; s = h / b.h;
      }
      place(v, x, y, s, roll * Math.PI * 2 * 7);
      if (bd > 0) village.circles.push({ x, z: -y, r: Math.min(0.6, 0.25 + 0.02 * h) });
    }
    // A few boulders still lie about in the open
    for (let k = 0; k < 260; k++) {
      const x = world.minX + rand() * (world.maxX - world.minX), y = world.minY + rand() * (world.maxY - world.minY);
      if (world.boundaryDistance(x, y, tmp).d > 0 && !ground.isBlocked(x, y)) place(rocks, x, y, 0.5 + rand() * 1.2, rand() * 6);
    }
  }

  const STEP = 6.5;
  if (!world.trees) for (let y = world.minY + 4; y < world.maxY - 4; y += STEP)
    for (let x = world.minX + 4; x < world.maxX - 4; x += STEP) {
      const px = x + (rand() - 0.5) * STEP * 0.9, py = y + (rand() - 0.5) * STEP * 0.9;
      const bd = world.boundaryDistance(px, py, tmp).d;
      if (bd < -150) continue;
      if (ground.isBlocked(px, py)) continue;
      let p;
      if (bd < -8) p = 0.7;
      else if (bd < 6) p = 0.0; // keep the fog wall's edge clear so it reads as mist, not trees
      else if (woods.some((a) => pointInPoly(px, py, a.pts))) p = 0.45;
      else if (nearStream(px, py, 22)) p = 0.35;
      else if (nearBuilding(px, py, 9)) p = 0.0;
      else if (parks.some((a) => pointInPoly(px, py, a.pts))) p = 0.04;
      else if (!nearBuilding(px, py, 22)) p = 0.18;
      else p = 0.05;
      if (rand() > p) {
        if (bd > 0 && rand() < 0.006) place(rocks, px, py, 0.5 + rand() * 1.2, rand() * 6);
        continue;
      }
      const v = variants[rand() < 0.45 ? 0 : rand() < 0.6 ? 1 : 2];
      const s = 0.75 + rand() * 0.6;
      place(v, px, py, s, rand() * Math.PI * 2);
      if (bd > 0) village.circles.push({ x: px, z: -py, r: 0.5 * s });
    }

  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  const group = new THREE.Group();
  group.name = 'vegetation';
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  let total = 0;
  for (const v of [...variants, rocks]) {
    for (const [k, items] of v.list) {
      const mesh = new THREE.InstancedMesh(v.geo, mat, items.length);
      let cx = 0, cz = 0;
      items.forEach(([x, h, z, s, yaw], i) => {
        q.setFromAxisAngle(up, yaw);
        m4.compose(new THREE.Vector3(x, h - 0.2, z), q, new THREE.Vector3(s, s * (0.9 + ((i * 7919) % 100) / 400), s));
        mesh.setMatrixAt(i, m4);
        cx += x; cz += z;
      });
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      mesh.userData.center = new THREE.Vector3(cx / items.length, 0, cz / items.length);
      mesh.userData.chunk = k;
      group.add(mesh);
      total += items.length;
    }
  }
  group.userData.count = total;
  return group;
}
