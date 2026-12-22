import * as THREE from 'three';
import { MeshKit, mat4 } from './meshkit.js';
import { mulberry32 } from './data.js';
import * as P from './props.js';
import { platformOf, boxOf } from './houses.js';

// The Neuse River and the Clayton River Walk along its east bank. The river is
// too quick to freeze: dark water racing south, white where it breaks over
// rocks and along the rimed banks. Fishers sit on the bank and on two little
// jetties; the greenway gets benches, waymarks and its footbridges.

const M = (parent, x, y, z, yaw = 0, pitch = 0, roll = 0) => parent.clone().multiply(mat4(x, y, z, yaw, pitch, roll));
export const TRAIL_NAME = 'Clayton River Walk';
const MAX_ROCKS = 16;

/**
 * The River Walk as one walkable line: its mapped pieces chained end to end,
 * keeping the longest run that stays inside the fog wall.
 */
export function riverTrail(world) {
  const pieces = world.layout.roads.filter((r) => r.n === TRAIL_NAME).map((r) => r.pts.map((p) => p.slice()));
  const key = (p) => `${Math.round(p[0])},${Math.round(p[1])}`;
  const chains = [];
  while (pieces.length) {
    let c = pieces.shift();
    let grew = true;
    while (grew) {
      grew = false;
      for (let i = 0; i < pieces.length; i++) {
        const p = pieces[i];
        if (key(p[0]) === key(c.at(-1))) c = c.concat(p.slice(1));
        else if (key(p.at(-1)) === key(c.at(-1))) c = c.concat(p.slice().reverse().slice(1));
        else if (key(p.at(-1)) === key(c[0])) c = p.concat(c.slice(1));
        else if (key(p[0]) === key(c[0])) c = p.slice().reverse().concat(c.slice(1));
        else continue;
        pieces.splice(i, 1); grew = true; break;
      }
    }
    chains.push(c);
  }
  // Inside runs of each chain, densified to ~4 m so walkers follow the curves.
  let best = [];
  for (const c of chains) {
    let run = [];
    for (let i = 0; i < c.length; i++) {
      const a = c[i], b = c[i + 1];
      const ok = (q) => world.insideBoundary(q[0], q[1]) && world.boundaryDistance(q[0], q[1]).d > 7;
      if (ok(a)) run.push(a);
      else { if (run.length > best.length) best = run; run = []; continue; }
      if (!b) break;
      const n = Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4);
      for (let k = 1; k < n; k++) {
        const q = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
        if (ok(q)) run.push(q); else { if (run.length > best.length) best = run; run = []; break; }
      }
    }
    if (run.length > best.length) best = run;
  }
  return best;
}

/** Points along a polyline every `step` metres, with their direction. */
function walk(pts, step) {
  const out = [];
  let carry = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!L) continue;
    let t = carry;
    while (t < L) { out.push({ x: a[0] + ((b[0] - a[0]) * t) / L, y: a[1] + ((b[1] - a[1]) * t) / L, dx: (b[0] - a[0]) / L, dy: (b[1] - a[1]) / L }); t += step; }
    carry = t - L;
  }
  return out;
}

function trailDistance(trail, x, y) {
  let best = Infinity;
  for (let i = 0; i < trail.length - 1; i++) {
    const a = trail[i], b = trail[i + 1], dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy));
  }
  return best;
}

/**
 * Build the river: water, rocks, bank fishing spots, jetties and the trail's
 * furniture. Returns { group, water, update(dt), spots, trail, rocks, jetties }.
 */
export function buildRiver(world, ground, village, materials) {
  const R = world.river;
  const group = new THREE.Group();
  group.name = 'river';
  if (!R) return { group, update() {}, spots: [], trail: [], rocks: [], jetties: [] };
  const rand = mulberry32(4242);
  const kit = new MeshKit();
  const H = (x, y) => world.heightAt(x, y);
  const inPlay = (x, y, m = 10) => world.insideBoundary(x, y) && world.boundaryDistance(x, y).d > m;

  // ---------------------------------------------------------------- trail
  const trail = riverTrail(world);
  if (trail.length > 1) {
    // A packed, boot-trodden track in the snow, a little wider than the old cycleway line.
    ground.stroke(trail, 3.4, '#d8d4cc', { alpha: 0.9, blur: 2 });
    ground.stroke(trail, 2.2, '#c3b9aa', { alpha: 0.85 });
    ground.stroke(trail, 0.5, '#b0a493', { alpha: 0.5, dash: [0.4, 0.9] });
    // Benches facing the water and waymarks every so often.
    const marks = walk(trail, 90);
    marks.forEach((m, i) => {
      const q = R.query(m.x, m.y);
      if (!q) return;
      // Which side of the trail is the river?
      const side = Math.sign((R.x[q.i] - m.x) * -m.dy + (R.y[q.i] - m.y) * m.dx) || 1;
      const nx = -m.dy * side, ny = m.dx * side; // towards the river
      if (i % 2 === 0) {
        const bx = m.x + nx * 2.6, by = m.y + ny * 2.6;
        if (!inPlay(bx, by) || world.inRiver(bx, by, -2) || ground.isBlocked(bx, by)) return;
        const bm = mat4(bx, H(bx, by) - 0.05, -by, Math.atan2(m.dy, m.dx)); // along the trail
        P.bench(kit, bm);
        village.colliders.push(boxOf(bm, 1.8, 0.25));
        ground.blockCircle(bx, by, 1.2);
      } else {
        const wx = m.x - nx * 1.9, wy = m.y - ny * 1.9;
        if (!inPlay(wx, wy) || ground.isBlocked(wx, wy)) return;
        const wm = mat4(wx, H(wx, wy), -wy, Math.atan2(m.dy, m.dx));
        // A carved waymark: a squared post with an arrow board and a cap of snow.
        kit.box('wood', 0.22, 1.5, 0.22, M(wm, 0, 0.7, 0), '#6a5644');
        kit.box('plank', 0.7, 0.2, 0.05, M(wm, 0.25, 1.25, 0.12), '#8a6e52');
        kit.extrude('plank', [[0.6, 1.15], [0.8, 1.25], [0.6, 1.35]], 0.05, M(wm, 0, 0, 0.12), '#8a6e52');
        kit.box('snow', 0.26, 0.06, 0.26, M(wm, 0, 1.48, 0), '#ffffff');
        village.circles.push({ x: wx, z: -wy, r: 0.2 });
        ground.blockCircle(wx, wy, 0.8);
      }
    });
  }
  // Footbridges where the greenway crosses side streams.
  const bridges = world.layout.roads.filter((r) => r.n === TRAIL_NAME && r.bridge && r.pts.length >= 2);
  for (const b of bridges) {
    const a = b.pts[0], c = b.pts.at(-1);
    const L = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const mx = (a[0] + c[0]) / 2, my = (a[1] + c[1]) / 2;
    if (L < 2 || !inPlay(mx, my, 6)) continue;
    const len = L + 3;
    const top = Math.max(H(a[0], a[1]), H(c[0], c[1])) + 0.3;
    const bm = mat4(mx, top, -my, Math.atan2(-(c[1] - a[1]), c[0] - a[0]));
    kit.box('plank', len, 0.16, 2.4, M(bm, 0, -0.08, 0), '#86705a');
    kit.box('snow', len - 0.3, 0.05, 1.6, M(bm, 0, 0.02, 0), '#eef2f6');
    for (const s of [1, -1]) {
      kit.box('wood', len, 0.12, 0.12, M(bm, 0, 0.95, s * 1.15), '#5e4c3c');
      kit.box('snow', len, 0.05, 0.14, M(bm, 0, 1.03, s * 1.15), '#ffffff');
      for (let i = 0; i <= Math.ceil(len / 2.2); i++) {
        const x = -len / 2 + (len * i) / Math.ceil(len / 2.2);
        kit.box('wood', 0.14, 2.2, 0.14, M(bm, x, -0.15, s * 1.15), '#5a4838');
      }
      village.colliders.push(boxOf(M(bm, 0, 0, s * 1.2), len, 0.1));
    }
    village.platforms.push(platformOf(M(bm, 0, -0.08, 0), len / 2, 1.2, 0.08));
  }

  // ---------------------------------------------------------------- rocks in the rapids
  const rocks = [];
  for (let s = 40; s < R.length - 40 && rocks.length < MAX_ROCKS; s += 25 + rand() * 55) {
    const p = R.at(s);
    if (world.boundaryDistance(p.x, p.y).d < -40) continue;
    const lat = (rand() * 2 - 1) * Math.min(p.l, p.r) * 0.7;
    const x = p.x + p.nx * lat, y = p.y + p.ny * lat;
    const r = 0.6 + rand() * 1.1;
    rocks.push({ x, y, r, level: p.level });
    const m = mat4(x, p.level - 1.2, -y, rand() * 6);
    kit.cylinder('stone', r * 0.55, r, 1.2 + r * 0.55, 7, m, '#6f6e6a');
    kit.cylinder('snow', r * 0.3, r * 0.52, 0.18, 7, M(m, 0, 1.2 + r * 0.55, 0), '#f2f5f8');
  }

  // ---------------------------------------------------------------- fishers on the bank
  const spots = [];
  const stool = (m) => {
    kit.cylinder('plank', 0.2, 0.2, 0.06, 8, M(m, 0, 0.42, 0), '#8a6e52');
    for (const [lx, lz] of [[0.12, 0.1], [-0.12, 0.1], [0, -0.14]]) kit.box('plank', 0.04, 0.42, 0.04, M(m, lx, 0.21, lz), '#6e5a48');
  };
  const pail = (m) => {
    kit.cylinder('plank', 0.17, 0.14, 0.32, 9, m, '#7f6a54');
    kit.cylinder('plain', 0.15, 0.15, 0.02, 9, M(m, 0, 0.3, 0), '#9fb6c2');
  };
  let last = -1e9;
  for (let s = 20; s < R.length; s += 8) {
    if (s - last < 70) continue;
    const p = R.at(s);
    // East bank (left of the flow), a couple of metres up from the water.
    const lat = p.l + 2.2;
    const x = p.x + p.nx * lat, y = p.y + p.ny * lat;
    if (!inPlay(x, y, 14)) continue;
    if (trail.length && trailDistance(trail, x, y) < 3) continue;
    const g = H(x, y), g2 = H(x + p.nx * 2, y + p.ny * 2);
    if (Math.abs(g2 - g) > 1.4) continue; // too steep a bank to sit on
    if (village.colliders.some((c) => Math.hypot(c.x - x, c.z + y) < 6)) continue;
    const face = [p.x + p.nx * (p.l * 0.4), p.y + p.ny * (p.l * 0.4)];
    const yaw = Math.atan2(-(face[0] - x), -(face[1] - y));
    const m = mat4(x, g, -y, yaw);
    stool(m);
    pail(M(m, 0.75, 0, 0.3));
    spots.push({ type: 'fishing', kind: 'river', p: [x, y], hole: face, level: g });
    village.circles.push({ x, z: -y, r: 0.35 });
    ground.blockCircle(x, y, 2);
    ground.stroke([[x, y], [x - p.nx * 1.5, y - p.ny * 1.5]], 1.4, '#cfc8bc', { alpha: 0.6 });
    last = s;
  }

  // ---------------------------------------------------------------- jetties
  const jetties = [];
  for (const frac of [0.32, 0.62]) {
    let p = null;
    for (let k = 0; k < 20 && !p; k++) {
      const q = R.at(R.length * frac + k * 12);
      const lx = q.x + q.nx * (q.l + 2), ly = q.y + q.ny * (q.l + 2);
      if (inPlay(lx, ly, 16) && !spots.some((s) => Math.hypot(s.p[0] - lx, s.p[1] - ly) < 15)) p = q;
    }
    if (!p) continue;
    const len = 9, wid = 1.8;
    const startLat = p.l + 2.5, endLat = startLat - len;
    const cx = p.x + p.nx * (startLat + endLat) / 2, cy = p.y + p.ny * (startLat + endLat) / 2;
    const top = Math.max(H(p.x + p.nx * startLat, p.y + p.ny * startLat) + 0.2, p.level + 0.7);
    // Local +X runs from the bank out over the water (against the east normal).
    const jyaw = Math.atan2(-p.ny, -p.nx);
    const jm = mat4(cx, top, -cy, jyaw);
    kit.box('plank', len, 0.14, wid, M(jm, 0, -0.07, 0), '#7e6852');
    for (let i = 0; i < 8; i++) kit.box('plank', 0.04, 0.15, wid + 0.02, M(jm, -len / 2 + (len * (i + 0.5)) / 8, -0.07, 0), '#5e4c3c');
    kit.box('snow', len - 0.4, 0.04, wid * 0.6, M(jm, -0.2, 0.02, -0.25), '#eef2f6');
    for (let i = 0; i <= 3; i++)
      for (const s of [1, -1]) {
        const x = -len / 2 + (len * i) / 3;
        kit.cylinder('wood', 0.11, 0.12, 4.2, 6, M(jm, x, -3.9, s * (wid / 2 + 0.05)), '#4e3e30');
        kit.box('snow', 0.22, 0.08, 0.22, M(jm, x, 0.34, s * (wid / 2 + 0.05)), '#ffffff');
      }
    village.platforms.push(platformOf(M(jm, 0, -0.07, 0), len / 2, wid / 2, 0.07));
    // A fisher's stool near the far end, looking out over the water.
    const at = (lat, side = 0) => [p.x + p.nx * lat + p.tx * side, p.y + p.ny * lat + p.ty * side];
    const [sx, sy] = at(endLat + 1.2, 0.3);
    stool(mat4(sx, top, -sy, jyaw));
    pail(mat4(...((q) => [q[0], top, -q[1]])(at(endLat + 2, -0.55)), 0));
    spots.push({ type: 'fishing', kind: 'river', jetty: true, p: [sx, sy], hole: at(endLat - 4, 0.3), level: top });
    // Where a boat ties up: alongside, upstream of the jetty.
    const [tx, ty] = at(endLat + 2.5, -(wid / 2 + 1.3));
    jetties.push({
      x: tx, y: ty, level: p.level, top, along: Math.atan2(p.ty, p.tx),
      shore: at(startLat + 2.5), // on the bank at its landward end
      clear: endLat - 3, // metres left of the river's middle where a boat passes its far end
    });
  }

  const props = kit.build(materials, { castShadow: true });
  group.add(props);

  // ---------------------------------------------------------------- the water
  const water = waterMesh(R, rocks);
  group.add(water);
  return {
    group, spots, trail, rocks, jetties,
    water,
    update(dt) { water.material.userData.time.value += dt; },
  };
}

/** A ribbon of water from bank to bank, flowing (in the shader) downstream. */
function waterMesh(R, rocks) {
  const LANES = 12, MARGIN = 2.5;
  const pos = [], uv = [], edge = [], idx = [];
  for (let i = 0; i < R.n; i++) {
    const nx = R.nx(i), ny = R.ny(i);
    const l = R.l[i] + MARGIN, r = R.r[i] + MARGIN;
    for (let k = 0; k <= LANES; k++) {
      const lat = -r + ((l + r) * k) / LANES;
      pos.push(R.x[i] + nx * lat, R.level[i], -(R.y[i] + ny * lat));
      uv.push(R.s[i], lat);
      edge.push(lat >= 0 ? R.l[i] - lat : R.r[i] + lat);
    }
  }
  const row = LANES + 1;
  for (let i = 0; i < R.n - 1; i++)
    for (let k = 0; k < LANES; k++) {
      const a = i * row + k, b = a + 1, c = a + row, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // The ribbon is built in local winding that faces down in places; force normals up.
  const nor = geo.getAttribute('normal');
  for (let i = 0; i < nor.count; i++) nor.setXYZ(i, 0, 1, 0);
  geo.computeBoundingSphere();

  const time = { value: 0 };
  const rockU = { value: Array.from({ length: MAX_ROCKS }, (_, i) => (rocks[i] ? new THREE.Vector3(rocks[i].x, -rocks[i].y, rocks[i].r) : new THREE.Vector3(1e6, 1e6, 0))) };
  const mat = new THREE.MeshStandardMaterial({ color: 0x2a3c42, roughness: 0.2, metalness: 0, side: THREE.DoubleSide });
  mat.userData.time = time;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.uniforms.uRocks = rockU;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aEdge;
        varying vec2 vRiv; varying float vEdge; varying vec3 vRivWorld;
        uniform float uTime;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRiv = uv; vEdge = aEdge;
        // Small standing waves and chop, strongest mid-stream.
        float mid = smoothstep(0.0, 6.0, aEdge);
        transformed.y += mid * (0.07 * sin(uv.x * 0.9 - uTime * 3.1 + uv.y * 0.6) + 0.05 * sin(uv.x * 1.9 + uv.y * 1.3 - uTime * 4.3));`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vRivWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vRiv; varying float vEdge; varying vec3 vRivWorld;
        uniform float uTime;
        uniform vec3 uRocks[${MAX_ROCKS}];
        float rHash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        float rNoise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); vec2 u = f*f*(3.0-2.0*f);
          return mix(mix(rHash(i), rHash(i+vec2(1,0)), u.x), mix(rHash(i+vec2(0,1)), rHash(i+vec2(1,1)), u.x), u.y); }
        float rFbm(vec2 p){ float v = 0.0; float a = 0.5; for(int i=0;i<4;i++){ v += a*rNoise(p); p = p*2.07 + 1.3; a *= 0.5; } return v; }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        // Along (a, metres downstream) and across (b) the river; patterns race downstream.
        float ra = vRiv.x, rb = vRiv.y, rt = uTime;
        float swirl = rFbm(vec2(rb * 0.3, ra * 0.16 - rt * 0.5));
        float streak = rFbm(vec2(rb * 1.2 + swirl, ra * 0.045 - rt * 0.12));
        float chop = rFbm(vec2(rb * 0.9 + 4.1, ra * 0.55 - rt * 1.9));
        float rivFoam = smoothstep(0.55, 0.8, streak * 0.55 + chop * 0.5);
        float rapids = 0.0;
        for (int i = 0; i < ${MAX_ROCKS}; i++) {
          vec2 d = vRivWorld.xz - uRocks[i].xy;
          float r = uRocks[i].z;
          // White water round each rock, trailing off downstream in a V.
          float ring = 1.0 - smoothstep(r, r + 3.5 + 2.0 * chop, length(d));
          rapids = max(rapids, ring);
        }
        float bankFoam = 1.0 - smoothstep(0.0, 1.8 + chop, vEdge);
        float rimIce = 1.0 - smoothstep(-0.4, 0.5 + 0.6 * swirl, vEdge);
        vec3 deep = vec3(0.04, 0.08, 0.09), shallow = vec3(0.14, 0.19, 0.19);
        vec3 wc = mix(shallow, deep, smoothstep(0.0, 9.0, vEdge)) * (0.75 + 0.5 * swirl);
        float white = clamp(rivFoam * 0.75 + bankFoam * 0.55 + rapids * (0.6 + 0.4 * chop), 0.0, 1.0);
        wc = mix(wc, vec3(0.86, 0.9, 0.92), white);
        wc = mix(wc, vec3(0.9, 0.94, 0.97), rimIce);
        diffuseColor.rgb = wc;
        float rivH = swirl * 0.6 + chop * 0.8 + streak * 0.3;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(0.3, 0.8, clamp(white + rimIce, 0.0, 1.0));`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          // Ripples: bump the normal by the screen-space slope of the flow pattern.
          vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
          vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1);
          vec2 dh = vec2(dFdx(rivH), dFdy(rivH)) * 0.9 * (1.0 - rimIce);
          vec3 grad = sign(det) * (dh.x * r1 + dh.y * r2);
          normal = normalize(abs(det) * normal - grad);
        }`);
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'river-water';
  mesh.receiveShadow = true;
  return mesh;
}
