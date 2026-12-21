import * as THREE from 'three';

// The frost dragon: a rare visitor that wheels over the village a few times
// an hour, minding its own business. If you stand still long enough while it
// is overhead, it comes down near you, roars and breathes a plume of frost,
// then takes off again as soon as you walk up to it. Typing DRAGON (in
// capitals) calls it down. There is no combat: it is something to watch.
//
// Everything here is procedural: the body is built from simple shapes and the
// frost is a small particle system. Sounds and messages go out through `on`
// callbacks so this file knows nothing about the HUD or Web Audio.

export const DRAGON = {
  maxPerHour: 3, // random fly-overs in any 60 minutes of play (summons don't count)
  firstWait: [5 * 60, 15 * 60], // seconds of play before the first fly-over can happen
  gap: [12 * 60, 26 * 60], // seconds between fly-overs
  circleTime: [110, 170], // how long one fly-over lasts, seconds
  still: 150, // seconds standing still before a dragon overhead comes down to you
  approach: 18, // metres: walk closer than this and it takes off
  ring: [24, 46], // landing distance from the player, metres
  stay: 120, // seconds it stays down if left alone
  cruise: 27, // m/s
  scale: 1,
};

const TAU = Math.PI * 2;
const rnd = (rand, [a, b]) => a + (b - a) * rand();
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = THREE.MathUtils.clamp;
const smooth = (t) => t * t * (3 - 2 * t);

/**
 * When the random fly-overs happen, counted in seconds of play. A fly-over
 * comes due after a random gap, and never more than `maxPerHour` start inside
 * any rolling hour.
 */
export class DragonSchedule {
  constructor(rand = Math.random, cfg = DRAGON) {
    this.rand = rand;
    this.cfg = cfg;
    this.t = 0;
    this.history = []; // start times of fly-overs
    this.next = rnd(rand, cfg.firstWait);
  }

  /** Fly-overs started in the last hour. */
  recent() { return this.history.filter((h) => this.t - h < 3600).length; }

  /** Advance the clock. True when a fly-over is due and allowed. */
  tick(dt) {
    this.t += dt;
    if (this.t < this.next) return false;
    if (this.recent() < this.cfg.maxPerHour) return true;
    // At the limit: wait until the oldest of the last hour's drops out.
    const oldest = Math.min(...this.history.filter((h) => this.t - h < 3600));
    this.next = oldest + 3600 + 1;
    return false;
  }

  /** A fly-over just started. */
  record() {
    this.history.push(this.t);
    this.history = this.history.filter((h) => this.t - h < 3600);
    this.next = this.t + rnd(this.rand, this.cfg.gap);
  }

  /** A summoned visit: no random fly-over straight afterwards. */
  summoned() {
    this.next = Math.max(this.next, this.t + this.cfg.gap[0] / 2);
  }
}

/** How long the player has stood in one spot, seconds. Small shuffles don't count. */
export class Stillness {
  constructor(radius = 0.8) {
    this.radius = radius;
    this.anchor = null;
    this.secs = 0;
  }

  /** `ok` false (indoors, flying) resets it; dt 0 (paused) holds it. */
  update(dt, x, z, ok = true) {
    if (!ok) { this.anchor = null; this.secs = 0; return 0; }
    if (!this.anchor || Math.hypot(x - this.anchor[0], z - this.anchor[1]) > this.radius) {
      this.anchor = [x, z];
      this.secs = 0;
    } else this.secs += dt;
    return this.secs;
  }
}

/**
 * Open ground for a dragon to land near the player at (px, pz), scene
 * coordinates, preferring the direction the player faces (fx, fz) so it comes
 * down in view, with a clear line of sight to it. `clear(x, z, r)` is true when a circle of radius r there is
 * free of buildings and well inside the fog wall; `groundAt` gives height.
 * Returns { x, z } or null.
 */
export function findDragonSpot(px, pz, fx, fz, { clear, groundAt }, ring = DRAGON.ring) {
  const fl = Math.hypot(fx, fz) || 1;
  fx /= fl; fz /= fl;
  const flat = (x, z) => {
    const g = groundAt(x, z);
    for (const [dx, dz] of [[5, 0], [-5, 0], [0, 5], [0, -5]]) if (Math.abs(groundAt(x + dx, z + dz) - g) > 2.2) return false;
    return true;
  };
  // Nothing solid (a well, a wall, a shed) between you and it.
  const inSight = (dx, dz, r) => {
    for (let k = 3; k < r - 6; k += 2.5) if (!clear(px + dx * k, pz + dz * k, 0.5)) return false;
    return true;
  };
  for (let r = ring[0]; r <= ring[1] + 24; r += 3) {
    let best = null, bestScore = -Infinity;
    const n = Math.round((TAU * r) / 4);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      const dx = Math.cos(a), dz = Math.sin(a);
      const x = px + dx * r, z = pz + dz * r;
      const score = dx * fx + dz * fz;
      if (score <= bestScore) continue;
      if (!clear(x, z, 7) || !flat(x, z) || !inSight(dx, dz, r)) continue;
      best = { x, z }; bestScore = score;
    }
    // Take a ring's best only if it is at least off to the side of the view.
    if (best && (bestScore > -0.2 || r > ring[1])) return best;
  }
  return null;
}

// ------------------------------------------------------------------ flight paths

/** A cubic Hermite segment; m0 and m1 are tangents scaled by the duration. */
export function hermite(out, s, t) {
  const t2 = t * t, t3 = t2 * t;
  return out.set(0, 0, 0)
    .addScaledVector(s.p0, 2 * t3 - 3 * t2 + 1).addScaledVector(s.m0, t3 - 2 * t2 + t)
    .addScaledVector(s.p1, -2 * t3 + 3 * t2).addScaledVector(s.m1, t3 - t2);
}
/** Velocity along a segment at t, metres per second. */
export function hermiteVel(out, s, t) {
  const t2 = t * t;
  return out.set(0, 0, 0)
    .addScaledVector(s.p0, 6 * t2 - 6 * t).addScaledVector(s.m0, 3 * t2 - 4 * t + 1)
    .addScaledVector(s.p1, -6 * t2 + 6 * t).addScaledVector(s.m1, 3 * t2 - 2 * t)
    .multiplyScalar(1 / s.dur);
}

/**
 * The way down: from where the dragon is (pos, moving at vel) to a point
 * 60 m short of the spot and 34 m up, then a glide in to land facing `face`
 * (a yaw). Two Hermite segments; the second ends almost at rest.
 */
export function planLanding(pos, vel, spot, groundY, face, speed = DRAGON.cruise) {
  const fwd = new THREE.Vector3(Math.sin(face), 0, Math.cos(face));
  const end = new THREE.Vector3(spot.x, groundY, spot.z);
  const mid = end.clone().addScaledVector(fwd, -62);
  mid.y = groundY + 34;
  const d1 = pos.distanceTo(mid);
  const dur1 = clamp(d1 / speed, 3, 40);
  const v0 = vel.lengthSq() > 1 ? vel.clone() : fwd.clone().multiplyScalar(speed);
  const vMid = fwd.clone().multiplyScalar(speed * 0.75).add(new THREE.Vector3(0, -4, 0));
  const dur2 = 6.5;
  const vEnd = fwd.clone().multiplyScalar(1.2).add(new THREE.Vector3(0, -0.8, 0));
  return [
    { p0: pos.clone(), m0: v0.multiplyScalar(dur1), p1: mid, m1: vMid.clone().multiplyScalar(dur1), dur: dur1 },
    { p0: mid.clone(), m0: vMid.multiplyScalar(dur2), p1: end, m1: vEnd.multiplyScalar(dur2), dur: dur2, final: true },
  ];
}

// ------------------------------------------------------------------ the model

function scaleTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#8a8a8a';
  g.fillRect(0, 0, 128, 128);
  for (let row = -1; row < 12; row++)
    for (let col = -1; col < 10; col++) {
      const x = col * 14 + (row % 2 ? 7 : 0), y = row * 11;
      const grd = g.createRadialGradient(x, y + 8, 1, x, y + 4, 11);
      grd.addColorStop(0, '#d8d8d8'); grd.addColorStop(0.75, '#9a9a9a'); grd.addColorStop(1, '#4a4a4a');
      g.fillStyle = grd;
      g.beginPath(); g.arc(x, y + 2, 8, 0, Math.PI); g.lineTo(x - 8, y - 4); g.lineTo(x + 8, y - 4); g.fill();
    }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 4);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const ell = (rx, ry, rz, w = 12, h = 9) => new THREE.SphereGeometry(1, w, h).scale(rx, ry, rz);
/** A tapered tube along +Z from 0 to len (or -Z with back = true). */
function tube(r0, r1, len, seg = 7, back = false) {
  const g = new THREE.CylinderGeometry(r1, r0, len, seg, 1);
  g.rotateX(Math.PI / 2); // +Y to +Z: the r0 end at -Z
  g.translate(0, 0, len / 2);
  if (back) g.rotateY(Math.PI);
  return g;
}
const cone = (r, len, seg = 6) => new THREE.ConeGeometry(r, len, seg).translate(0, len / 2, 0);

function membrane(points, tris) {
  const g = new THREE.BufferGeometry();
  const pos = [];
  for (const t of tris) for (const i of t) pos.push(...points[i]);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Builds the dragon: a group facing +Z with its feet at the origin, and the joints to animate. */
export function buildDragon() {
  const scales = scaleTexture();
  const hide = new THREE.MeshStandardMaterial({ color: 0x55657a, roughness: 0.72, metalness: 0.08, map: scales, bumpMap: scales, bumpScale: 2, flatShading: true });
  const belly = new THREE.MeshStandardMaterial({ color: 0xb4bec6, roughness: 0.8, flatShading: true });
  const bone = new THREE.MeshStandardMaterial({ color: 0xe0d7c2, roughness: 0.55, flatShading: true });
  const wingMat = new THREE.MeshStandardMaterial({ color: 0x5b6878, roughness: 0.85, side: THREE.DoubleSide, flatShading: true });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x9fe8ff, emissive: 0x7fd8ff, emissiveIntensity: 2.2 });
  const mouthMat = new THREE.MeshStandardMaterial({ color: 0x2a3440, roughness: 1, emissive: 0x5fb8e0, emissiveIntensity: 0 });

  const root = new THREE.Group();
  root.name = 'dragon';
  root.rotation.order = 'YXZ';
  const body = new THREE.Group();
  body.position.y = 2.6;
  root.add(body);
  const add = (parent, geo, mat, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  };
  const pivot = (parent, x = 0, y = 0, z = 0) => {
    const p = new THREE.Group();
    p.position.set(x, y, z);
    parent.add(p);
    return p;
  };

  // Torso: chest, belly and haunches.
  add(body, ell(1.25, 1.3, 1.8), hide, 0, 0.1, 0.9);
  add(body, ell(1.05, 0.9, 1.6), belly, 0, -0.35, 0.7);
  add(body, ell(1.1, 1.1, 1.8), hide, 0, 0, -1.2);
  // Spine ridges along the back.
  for (let i = 0; i < 6; i++) {
    const s = add(body, cone(0.16, 0.55 - i * 0.04, 4), bone, 0, 1.15 - Math.abs(i - 2) * 0.06, 2.0 - i * 0.85);
    s.rotation.x = -0.5;
  }

  // Neck: a chain of segments rising forward from the chest.
  const neck = [];
  let parent = pivot(body, 0, 0.55, 2.3);
  for (let i = 0; i < 5; i++) {
    const r = 0.62 - i * 0.05;
    add(parent, tube(r, r - 0.05, 0.85), i % 2 ? hide : hide);
    add(parent, ell(r * 0.8, r * 0.55, 0.45), belly, 0, -r * 0.45, 0.42);
    const ridge = add(parent, cone(0.11, 0.4, 4), bone, 0, r - 0.05, 0.4);
    ridge.rotation.x = -0.6;
    neck.push(parent);
    parent = pivot(parent, 0, 0, 0.8);
  }
  // Head: skull, snout, hinged jaw, horns and glowing eyes.
  const head = parent;
  add(head, ell(0.55, 0.48, 0.7), hide, 0, 0.05, 0.2);
  const snout = add(head, tube(0.42, 0.24, 1.25, 6), hide, 0, 0.05, 0.6);
  snout.scale.set(1, 0.72, 1);
  add(head, ell(0.42, 0.12, 0.6), mouthMat, 0, -0.18, 1.05);
  const jaw = pivot(head, 0, -0.22, 0.45);
  const lower = add(jaw, tube(0.34, 0.18, 1.3, 6), belly, 0, 0, 0);
  lower.scale.set(1, 0.42, 1);
  for (const sx of [-1, 1]) {
    const horn = add(head, cone(0.13, 1.35, 5), bone, sx * 0.32, 0.32, 0.0);
    horn.rotation.set(-1.05, 0, sx * -0.25);
    const horn2 = add(head, cone(0.08, 0.7, 4), bone, sx * 0.5, 0.05, -0.1);
    horn2.rotation.set(-1.3, 0, sx * -0.8);
    add(head, new THREE.SphereGeometry(0.08, 8, 6), eyeMat, sx * 0.36, 0.2, 0.6).castShadow = false;
    for (let k = 0; k < 3; k++) {
      const tooth = add(head, cone(0.035, 0.14, 3), bone, sx * 0.2, -0.17, 0.9 + k * 0.2);
      tooth.rotation.x = Math.PI;
    }
  }
  const mouth = new THREE.Object3D();
  mouth.position.set(0, -0.15, 1.7);
  head.add(mouth);

  // Tail: tapering segments with a bony spade at the tip.
  const tail = [];
  parent = pivot(body, 0, 0.1, -2.7);
  for (let i = 0; i < 9; i++) {
    const r = 0.72 * (1 - i / 9.5) + 0.06;
    add(parent, tube(r, r * 0.86, 0.95, 7, true), hide);
    if (i % 2 === 0) { const s = add(parent, cone(0.1, 0.38 * (1 - i / 12), 4), bone, 0, r - 0.05, -0.4); s.rotation.x = -0.6; }
    tail.push(parent);
    parent = pivot(parent, 0, 0, -0.9);
  }
  const spade = add(parent, new THREE.ConeGeometry(0.45, 1.1, 3).rotateX(-Math.PI / 2).scale(1, 0.15, 1), bone, 0, 0, -0.4);
  spade.castShadow = true;

  // Legs: thigh and shin pivots with clawed feet.
  const legs = [];
  for (const [lx, ly, lz, len, r] of [[0.95, -0.2, 1.4, 1.15, 0.36], [1.0, -0.15, -1.3, 1.25, 0.46]])
    for (const sx of [-1, 1]) {
      const hip = pivot(body, sx * lx, ly, lz);
      add(hip, ell(r, len * 0.6, r * 1.1), hide, 0, -len * 0.45, 0);
      const knee = pivot(hip, 0, -len, 0);
      add(knee, tube(r * 0.7, r * 0.5, 1.15, 6).rotateX(Math.PI / 2), hide);
      const foot = add(knee, ell(r * 0.85, 0.16, r * 1.4), hide, 0, -1.15, 0.2);
      for (let k = -1; k <= 1; k++) {
        const claw = add(foot, cone(0.06, 0.3, 4), bone, k * 0.18, 0, 0.45);
        claw.rotation.x = 1.6;
      }
      legs.push({ hip, knee, front: lz > 0 });
    }

  // Wings: shoulder and elbow pivots carrying a bony arm and a leathery membrane.
  // Built for the +X side; the other side is the same, mirrored.
  const wings = [];
  const L1 = 4.6;
  for (const sx of [1, -1]) {
    const side = pivot(body, 0, 0, 0);
    side.scale.x = sx;
    const shoulder = pivot(side, 0.9, 0.85, 1.1);
    shoulder.rotation.order = 'YZX';
    add(shoulder, tube(0.24, 0.17, L1, 6).rotateY(Math.PI / 2), bone);
    add(shoulder, membrane([[0, 0, 0], [L1, 0, 0], [L1, 0, -3.4], [-0.6, -0.1, -3.4]], [[0, 1, 2], [0, 2, 3]]), wingMat);
    const elbow = pivot(shoulder, L1, 0, 0);
    add(elbow, tube(0.17, 0.11, 4.6, 6).rotateY(Math.PI / 2), bone);
    const W = [4.6, 0, 0.2], T1 = [8.4, 0, -0.9], T2 = [7.4, 0, -3.4], T3 = [5.4, 0, -4.6], E2 = [0, 0, -3.4];
    add(elbow, membrane([[0, 0, 0], W, T1, T2, T3, E2], [[1, 2, 3], [1, 3, 4], [1, 4, 5], [1, 5, 0]]), wingMat);
    for (const T of [T1, T2, T3]) {
      const len = Math.hypot(T[0] - W[0], T[2] - W[2]);
      const f = add(elbow, tube(0.08, 0.03, len, 4), bone, W[0], 0, W[2]);
      f.rotation.y = Math.atan2(T[0] - W[0], T[2] - W[2]);
    }
    const claw = add(elbow, cone(0.07, 0.45, 4), bone, W[0], 0.1, W[2]);
    claw.rotation.x = 0.9;
    wings.push({ shoulder, elbow });
  }

  root.scale.setScalar(DRAGON.scale);
  return { root, body, neck, head, jaw, mouth, mouthMat, tail, legs, wings };
}

// ------------------------------------------------------------------ frost

const BREATH_VS = /* glsl */`
attribute float aLife; attribute float aSize; attribute vec3 aColor;
varying float vLife; varying vec3 vColor;
uniform float uScale;
void main() {
  vLife = aLife; vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aLife < 0.0 ? 0.0 : aSize * (0.35 + aLife * 1.8) * uScale / max(0.5, -mv.z);
}`;
const BREATH_FS = /* glsl */`
varying float vLife; varying vec3 vColor;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c);
  if (r > 0.5 || vLife < 0.0) discard;
  float a = smoothstep(0.5, 0.05, r) * pow(1.0 - vLife, 1.3) * 0.6;
  gl_FragColor = vec4(mix(vColor, vec3(1.0), vLife * 0.6), a);
}`;

/** Frost breath and snow kicked up by wings: one pool of soft particles. */
export class FrostParticles {
  constructor(scene, max = 900) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max).fill(-1);
    this.rate = new Float32Array(max);
    this.size = new Float32Array(max);
    this.color = new Float32Array(max * 3);
    this.floor = new Float32Array(max);
    this.next = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aLife', new THREE.BufferAttribute(this.life, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.color, 3));
    this.uniforms = { uScale: { value: 600 } };
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      vertexShader: BREATH_VS, fragmentShader: BREATH_FS, uniforms: this.uniforms,
      transparent: true, depthWrite: false,
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    this.alive = 0;
    scene.add(this.points);
  }

  emit(x, y, z, vx, vy, vz, life, size, [r, g, b], floor) {
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.color.set([r, g, b], i * 3);
    this.life[i] = 0;
    this.rate[i] = 1 / life;
    this.size[i] = size;
    this.floor[i] = floor;
    this.dirtyStatic = true;
  }

  update(dt) {
    let alive = 0;
    const drag = Math.exp(-dt * 1.6);
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] < 0) continue;
      this.life[i] += dt * this.rate[i];
      if (this.life[i] >= 1) { this.life[i] = -1; continue; }
      alive++;
      const k = i * 3;
      this.vel[k] *= drag; this.vel[k + 2] *= drag;
      this.vel[k + 1] = this.vel[k + 1] * drag - 2.2 * dt;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] += this.vel[k + 1] * dt;
      this.pos[k + 2] += this.vel[k + 2] * dt;
      if (this.pos[k + 1] < this.floor[i]) {
        // Frost spreads along the snow when it hits.
        this.pos[k + 1] = this.floor[i];
        this.vel[k + 1] = 0.3;
        this.vel[k] *= 1.4; this.vel[k + 2] *= 1.4;
      }
    }
    this.alive = alive;
    this.points.visible = alive > 0;
    const geo = this.points.geometry;
    if (alive > 0 || this.wasAlive) {
      geo.attributes.position.needsUpdate = true;
      geo.attributes.aLife.needsUpdate = true;
    }
    if (this.dirtyStatic) {
      geo.attributes.aSize.needsUpdate = true;
      geo.attributes.aColor.needsUpdate = true;
      this.dirtyStatic = false;
    }
    this.wasAlive = alive > 0;
  }
}

function frostPatch() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grd.addColorStop(0, 'rgba(235,250,255,0.95)');
  grd.addColorStop(0.6, 'rgba(200,235,255,0.6)');
  grd.addColorStop(1, 'rgba(200,235,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  // Crystalline streaks.
  g.strokeStyle = 'rgba(255,255,255,0.7)';
  for (let i = 0; i < 40; i++) {
    const a = Math.random() * TAU, r0 = Math.random() * 20, r1 = r0 + 15 + Math.random() * 30;
    g.lineWidth = 0.5 + Math.random() * 1.5;
    g.beginPath(); g.moveTo(64 + Math.cos(a) * r0, 64 + Math.sin(a) * r0); g.lineTo(64 + Math.cos(a) * r1, 64 + Math.sin(a) * r1); g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({
    map: tex, transparent: true, depthWrite: false, roughness: 0.15, metalness: 0.1, emissive: 0x9ad8ff, emissiveIntensity: 0.15,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  }));
  m.visible = false;
  m.renderOrder = 2;
  return m;
}

// ------------------------------------------------------------------ the dragon

/** The wing joints' angles when folded on the ground. */
export const FOLD = { sx: -1.4, sy: 1.4, sz: 0.2, ex: 0, ey: 2.6, ez: 0 };

const FROST = [0.72, 0.9, 1.0];
const SNOW = [0.95, 0.97, 1.0];

export class Dragon {
  /**
   * @param {THREE.Scene} scene
   * @param {object} o
   * @param {(x: number, z: number) => number} o.groundAt  terrain height, scene coordinates
   * @param {(x: number, z: number, r: number) => boolean} o.clear  open ground, well inside the fog wall
   * @param {() => number} [o.rand]
   */
  constructor(scene, { groundAt, clear, rand = Math.random }) {
    Object.assign(this, { groundAt, clear, rand });
    this.model = buildDragon();
    this.root = this.model.root;
    this.root.visible = false;
    scene.add(this.root);
    this.frost = new FrostParticles(scene);
    this.patch = frostPatch();
    scene.add(this.patch);
    this.patchLife = 0;
    this.schedule = new DragonSchedule(rand);
    this.stillness = new Stillness();
    this.state = 'away'; // away | circling | landing | landed | takeoff | leaving
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0; this.roll = 0;
    this.yawRate = 0;
    this.t = 0; // seconds in the current state
    this.flapPhase = 0;
    this.flapAmp = 0.6;
    this.glide = 0;
    this.groundPose = 0; // 0 in flight, 1 standing
    this.pose = { neckPitch: 0, neckYaw: 0, headPitch: 0, jaw: 0.05, rear: 0 };
    this.fold = { ...FOLD };
    this.shake = 0; // camera shake from a roar nearby, 0..1
    this.sighted = false;
    this.summonedVisit = false;
    this.on = { sighted() {}, landed() {}, roar() {}, breath() {}, wingbeat() {}, thud() {}, fled() {}, refused() {} };
    this._v = new THREE.Vector3(); this._w = new THREE.Vector3(); this._q = new THREE.Quaternion();
  }

  get visible() { return this.state !== 'away'; }

  /** Distance from the dragon to a scene point, horizontally. */
  distTo(x, z) { return Math.hypot(this.pos.x - x, this.pos.z - z); }

  /** Start a fly-over around a point near (px, pz). */
  startFlyover(px, pz) {
    const a = this.rand() * TAU;
    this.center = new THREE.Vector3(px + Math.cos(a) * 80 * this.rand(), 0, pz + Math.sin(a) * 80 * this.rand());
    this.radius = 110 + this.rand() * 90;
    this.orbit = this.rand() < 0.5 ? 1 : -1;
    this.baseAlt = 85 + this.rand() * 55;
    const b = this.rand() * TAU;
    this.pos.set(this.center.x + Math.cos(b) * 950, 0, this.center.z + Math.sin(b) * 950);
    this.pos.y = this.groundAt(this.center.x, this.center.z) + 230;
    this.vel.set(this.center.x - this.pos.x, 0, this.center.z - this.pos.z).setLength(DRAGON.cruise);
    this.yaw = Math.atan2(this.vel.x, this.vel.z);
    this.setState('circling');
    this.circleLeft = rnd(this.rand, DRAGON.circleTime);
    this.sighted = false;
    this.root.visible = true;
  }

  /**
   * Called when DRAGON is typed: come down near the player. `where` is
   * { x, z, fx, fz, onFoot } in scene coordinates. Returns what happened:
   * 'coming', 'here' (already down, it roars again), 'indoors', 'aloft' or 'nowhere'.
   */
  summon(where) {
    if (where.indoors) return 'indoors';
    if (!where.onFoot) return 'aloft';
    this.schedule.summoned();
    if (this.state === 'landed') { this.t = Math.min(this.t, 1.2); this.roared = false; this.breathed = false; return 'here'; }
    if (this.state === 'landing') return 'coming';
    const spot = findDragonSpot(where.x, where.z, where.fx, where.fz, this);
    if (!spot) {
      if (this.state === 'away') this.startFlyover(where.x, where.z);
      return 'nowhere';
    }
    if (this.state === 'away' || this.distTo(where.x, where.z) > 1200) {
      // Arrive out of the mist ahead of the player, so they see it coming.
      const face = Math.atan2(where.fx, where.fz) + (this.rand() - 0.5) * 1.6;
      this.pos.set(where.x + Math.sin(face) * 750, 0, where.z + Math.cos(face) * 750);
      this.pos.y = this.groundAt(where.x, where.z) + 200;
      this.vel.set(where.x - this.pos.x, -3, where.z - this.pos.z).setLength(DRAGON.cruise);
      this.yaw = Math.atan2(this.vel.x, this.vel.z);
      this.root.visible = true;
      this.sighted = true;
    }
    this.summonedVisit = true;
    this.beginLanding(spot, where.x, where.z);
    return 'coming';
  }

  beginLanding(spot, px, pz) {
    const face = Math.atan2(px - spot.x, pz - spot.z);
    this.landSpot = { x: spot.x, z: spot.z, y: this.groundAt(spot.x, spot.z), face };
    this.path = planLanding(this.pos, this.vel, spot, this.landSpot.y, face);
    this.seg = 0;
    this.segT = 0;
    this.setState('landing');
  }

  takeOff(px, pz) {
    // Away from the player, climbing hard.
    const away = Math.atan2(this.pos.x - px, this.pos.z - pz) + (this.rand() - 0.5) * 1.2;
    this.exit = new THREE.Vector3(this.pos.x + Math.sin(away) * 1300, this.pos.y + 320, this.pos.z + Math.cos(away) * 1300);
    this.takeoffYaw = away;
    this.setState('takeoff');
    this.on.fled(this.distTo(px, pz));
  }

  setState(s) {
    this.state = s;
    this.t = 0;
    if (s === 'landed') { this.roared = false; this.breathed = false; this.snorts = 0; }
  }

  /** Turn and fly toward a target at a cruising speed: smooth turns, banking into them. */
  steer(dt, target, speed, turnRate = 0.5) {
    const v = this.vel;
    const d = this._v.subVectors(target, this.pos);
    const yaw = Math.atan2(v.x, v.z);
    const want = Math.atan2(d.x, d.z);
    const turn = clamp(wrap(want - yaw), -turnRate * dt, turnRate * dt);
    this.yawRate = dt > 0 ? turn / dt : 0;
    const hs0 = Math.hypot(v.x, v.z);
    const hs = hs0 + (speed - hs0) * (1 - Math.exp(-dt * 0.8));
    const horiz = Math.hypot(d.x, d.z) || 1;
    const vyWant = clamp((d.y / horiz) * hs, -9, 9);
    const vy = v.y + (vyWant - v.y) * (1 - Math.exp(-dt * 1.2));
    const ny = yaw + turn;
    v.set(Math.sin(ny) * hs, vy, Math.cos(ny) * hs);
    this.pos.addScaledVector(v, dt);
    const floor = this.groundAt(this.pos.x, this.pos.z) + 40;
    if (this.pos.y < floor) { this.pos.y += (floor - this.pos.y) * Math.min(1, dt * 2); v.y = Math.max(v.y, 0); }
  }

  /**
   * @param {number} dt
   * @param {object} ctx  the player: { x, z, y, fx, fz, onFoot, indoors, paused }
   */
  update(dt, ctx) {
    const playDt = ctx.paused ? 0 : dt;
    const still = this.stillness.update(playDt, ctx.x, ctx.z, ctx.onFoot && !ctx.indoors);
    if (this.schedule.tick(playDt) && this.state === 'away' && !ctx.indoors) {
      this.schedule.record();
      this.summonedVisit = false;
      this.startFlyover(ctx.x, ctx.z);
    }
    this.shake = Math.max(0, this.shake - dt * 0.8);
    this.patchLife -= dt;
    if (this.patch.visible) {
      this.patch.material.opacity = clamp(this.patchLife / 12, 0, 1);
      if (this.patchLife <= 0) this.patch.visible = false;
    }
    this.frost.update(dt);
    if (this.state === 'away') return;
    this.t += dt;
    const dist = this.distTo(ctx.x, ctx.z);

    switch (this.state) {
      case 'circling': {
        // It lingers overhead while you stand watching, long enough to come down.
        if (!(still > 30 && this.t < DRAGON.still + 90)) this.circleLeft -= playDt;
        const ang = Math.atan2(this.pos.z - this.center.z, this.pos.x - this.center.x) + this.orbit * 0.55;
        const r = this.radius * (1 + 0.25 * Math.sin(this.t * 0.07));
        const target = this._w.set(this.center.x + Math.cos(ang) * r, 0, this.center.z + Math.sin(ang) * r);
        target.y = this.groundAt(target.x, target.z) + this.baseAlt + 25 * Math.sin(this.t * 0.11);
        this.steer(dt, target, DRAGON.cruise, 0.45);
        if (!this.sighted && dist < 520) { this.sighted = true; this.on.sighted(dist); }
        // Stood still long enough while it is overhead: it comes down to look.
        if (still > DRAGON.still && ctx.onFoot && !ctx.indoors && this.t > 12 && dist < 700 && this.t > (this.nextTry || 0)) {
          this.nextTry = this.t + 2; // the search is not cheap: try every couple of seconds
          const spot = findDragonSpot(ctx.x, ctx.z, ctx.fx, ctx.fz, this);
          if (spot) { this.beginLanding(spot, ctx.x, ctx.z); break; }
        }
        if (this.circleLeft <= 0) {
          const a = this.rand() * TAU;
          this.exit = new THREE.Vector3(this.pos.x + Math.cos(a) * 1400, this.pos.y + 250, this.pos.z + Math.sin(a) * 1400);
          this.setState('leaving');
        }
        break;
      }
      case 'leaving': {
        this.steer(dt, this.exit, DRAGON.cruise * 1.15, 0.5);
        if (this.pos.distanceTo(this.exit) < 120 || (dist > 1300 && this.t > 20)) { this.setState('away'); this.root.visible = false; }
        break;
      }
      case 'landing': {
        const s = this.path[this.seg];
        this.segT += dt / s.dur;
        if (this.segT >= 1) {
          if (s.final) {
            this.pos.copy(s.p1);
            this.vel.set(0, 0, 0);
            this.setState('landed');
            this.yaw = this.landSpot.face;
            this.on.thud(dist);
            this.kickSnow(26, 6);
            this.on.landed(dist);
            break;
          }
          this.seg++;
          this.segT = 0;
          break;
        }
        const prevYaw = this.yaw;
        hermite(this.pos, s, this.segT);
        hermiteVel(this.vel, s, this.segT);
        if (!s.final) {
          const floor = this.groundAt(this.pos.x, this.pos.z) + 30;
          if (this.pos.y < floor) this.pos.y = floor;
        }
        const hs = Math.hypot(this.vel.x, this.vel.z);
        if (hs > 2) this.yaw = Math.atan2(this.vel.x, this.vel.z);
        if (s.final && this.segT > 0.7) this.yaw = this.landSpot.face + wrap(this.yaw - this.landSpot.face) * (1 - (this.segT - 0.7) / 0.3);
        this.yawRate = dt > 0 ? wrap(this.yaw - prevYaw) / dt : 0;
        if (s.final && this.segT > 0.75 && this.rand() < dt * 8) this.kickSnow(3, 4);
        break;
      }
      case 'landed': {
        this.vel.set(0, 0, 0);
        this.yawRate = 0;
        // Settle, rear up and roar, then breathe a sweep of frost across the
        // snow between you, then watch you until you come closer.
        if (!this.roared && this.t > 1.4) { this.roared = true; this.on.roar(dist); this.shake = clamp(1.4 - dist / 60, 0, 1); }
        if (!this.breathed && this.t > 3.6) { this.breathed = true; this.on.breath(dist); }
        if (this.t > 3.6 && this.t < 6.6) this.breathe(dt, (this.t - 3.6) / 3);
        if (this.t > 10 && this.rand() < dt * 0.08) { this.snort(); }
        if (this.t > 2 && (dist < DRAGON.approach || ctx.indoors || !ctx.onFoot || this.t > DRAGON.stay)) this.takeOff(ctx.x, ctx.z);
        break;
      }
      case 'takeoff': {
        // A crouch, a leap and a few heavy wingbeats, then away.
        const k = this.t;
        if (k > 0.6 && k < 3.2) {
          const lift = (k - 0.6) / 2.6;
          this.pos.y = this.landSpot.y + 22 * smooth(lift);
          if (this.rand() < dt * 10) this.kickSnow(4, 5);
        }
        this.yaw = this.landSpot.face + wrap(this.takeoffYaw - this.landSpot.face) * smooth(clamp(k / 3, 0, 1));
        if (k >= 3.2) {
          this.vel.set(Math.sin(this.yaw) * 14, 8, Math.cos(this.yaw) * 14);
          this.setState('leaving');
        }
        break;
      }
    }
    this.animate(dt, ctx, dist);
  }

  /** A burst of snow thrown up around the dragon's feet by its wings. */
  kickSnow(n, speed) {
    const y = this.groundAt(this.pos.x, this.pos.z);
    for (let i = 0; i < n; i++) {
      const a = this.rand() * TAU, r = 2 + this.rand() * 5;
      this.frost.emit(this.pos.x + Math.cos(a) * r, y + 0.3, this.pos.z + Math.sin(a) * r,
        Math.cos(a) * speed * (0.5 + this.rand()), 1 + this.rand() * 3, Math.sin(a) * speed * (0.5 + this.rand()),
        1.4 + this.rand(), 0.9 + this.rand() * 0.8, SNOW, y);
    }
  }

  /** Frost from the mouth, while the head sweeps across (t 0..1). */
  breathe(dt, t) {
    const m = this.model.mouth;
    m.updateWorldMatrix(true, false);
    const p = m.getWorldPosition(this._v);
    const dir = this._w.set(0, 0, 1).applyQuaternion(m.getWorldQuaternion(this._q)).normalize();
    const floor = this.groundAt(p.x, p.z) + 0.15;
    const n = Math.round(dt * 260 * (t < 0.1 ? t * 10 : t > 0.9 ? (1 - t) * 10 : 1));
    for (let i = 0; i < n; i++) {
      const sp = 24 + this.rand() * 10, j = 3.2;
      this.frost.emit(p.x, p.y, p.z,
        dir.x * sp + (this.rand() - 0.5) * j, dir.y * sp + (this.rand() - 0.5) * j, dir.z * sp + (this.rand() - 0.5) * j,
        0.9 + this.rand() * 0.6, 0.9 + this.rand() * 0.7, FROST, floor);
    }
    // Where the plume meets the snow, a sheen of frost spreads.
    const hitD = 11;
    const hx = p.x + dir.x * hitD, hz = p.z + dir.z * hitD;
    if (!this.patch.visible || t < 0.05) {
      this.patch.position.set(hx, this.groundAt(hx, hz) + 0.06, hz);
      this.patch.visible = true;
      this.patchR = 1;
    }
    this.patch.position.x += (hx - this.patch.position.x) * 0.08;
    this.patch.position.z += (hz - this.patch.position.z) * 0.08;
    this.patch.position.y = this.groundAt(this.patch.position.x, this.patch.position.z) + 0.06;
    this.patchR = Math.min(7, this.patchR + dt * 2.4);
    this.patch.scale.set(this.patchR, 1, this.patchR * 1.3);
    this.patch.rotation.y = this.yaw;
    this.patchLife = 50;
  }

  /** A small huff of frosty breath while it waits. */
  snort() {
    const m = this.model.mouth;
    m.updateWorldMatrix(true, false);
    const p = m.getWorldPosition(this._v);
    const dir = this._w.set(0, 0, 1).applyQuaternion(m.getWorldQuaternion(this._q));
    for (let i = 0; i < 18; i++) {
      this.frost.emit(p.x, p.y, p.z, dir.x * 3 + (this.rand() - 0.5), dir.y * 3 + (this.rand() - 0.5), dir.z * 3 + (this.rand() - 0.5), 1.2, 0.6, FROST, -1e9);
    }
  }

  /** Pose the model: position, attitude, wingbeats, neck and legs. */
  animate(dt, ctx, dist) {
    const M = this.model, P = this.pose;
    const ground = this.state === 'landed' ? 1
      : this.state === 'landing' && this.path[this.seg].final ? smooth(clamp((this.segT - 0.82) / 0.18, 0, 1))
        : this.state === 'takeoff' ? 1 - smooth(clamp((this.t - 0.5) / 1.2, 0, 1)) : 0;
    this.groundPose = ground;

    // Attitude: pitch with the climb, bank into turns; level on the ground.
    const hs = Math.hypot(this.vel.x, this.vel.z);
    let pitchWant = hs > 1 ? -Math.atan2(this.vel.y, hs) * 0.8 : 0;
    const flare = this.state === 'landing' && this.path[this.seg].final ? smooth(clamp((this.segT - 0.6) / 0.3, 0, 1)) * (1 - ground) : 0;
    const climbing = this.state === 'takeoff' ? (1 - ground) * 0.5 : 0;
    pitchWant = pitchWant * (1 - flare) - flare * 0.55 - climbing;
    const rollWant = clamp(-this.yawRate * 1.3, -0.75, 0.75) * (1 - ground);
    const k = 1 - Math.exp(-dt * 3);
    this.pitch += (pitchWant * (1 - ground) - this.pitch) * k;
    this.roll += (rollWant - this.roll) * k;
    this.root.position.copy(this.pos);
    this.root.rotation.set(this.pitch, this.yaw, this.roll);

    // Wings: slow strokes and long glides when cruising; hard, fast beats when
    // landing or taking off; folded when standing.
    const hover = Math.max(flare, this.state === 'takeoff' ? 1 - smooth(clamp((this.t - 3) / 2, 0, 1)) : 0,
      this.state === 'landing' && this.path[this.seg].final ? clamp((this.segT - 0.5) * 2, 0, 1) : 0);
    if (this.state === 'circling' || this.state === 'leaving') {
      this.glide -= dt;
      if (this.glide < -6 - this.rand() * 4) this.glide = 4 + this.rand() * 5; // glide for a while, then beat again
    } else this.glide = -1;
    const gliding = this.glide > 0 && hover < 0.1;
    const ampWant = ground > 0.9 ? 0 : gliding ? 0.05 : 0.5 + hover * 0.55;
    this.flapAmp += (ampWant - this.flapAmp) * (1 - Math.exp(-dt * 2));
    const freq = 0.75 + hover * 0.7;
    const before = Math.sin(this.flapPhase);
    this.flapPhase += dt * TAU * freq;
    const now = Math.sin(this.flapPhase);
    if (before > 0 && now <= 0 && this.flapAmp > 0.25) this.on.wingbeat(dist, this.flapAmp);
    const flap = 0.08 + now * this.flapAmp;
    const F = this.fold, air = 1 - ground;
    for (const w of M.wings) {
      // Folded: the arm swept back along the flank with the membrane hanging
      // down like a cloak, and the forearm doubled back on it.
      w.shoulder.rotation.x = F.sx * ground;
      w.shoulder.rotation.z = flap * air + F.sz * ground;
      w.shoulder.rotation.y = 0.05 * air + F.sy * ground + Math.cos(this.flapPhase) * 0.12 * this.flapAmp * air;
      w.elbow.rotation.x = F.ex * ground;
      w.elbow.rotation.y = -now * 0.25 * this.flapAmp * air + F.ey * ground;
      w.elbow.rotation.z = Math.max(0, -now) * 0.3 * this.flapAmp * air + F.ez * ground;
    }

    // Legs tucked back in flight, standing on the ground.
    for (const l of M.legs) {
      l.hip.rotation.x = (l.front ? 1.1 : 1.3) * (1 - ground) + (l.front ? -0.1 : 0.25) * ground;
      l.knee.rotation.x = (l.front ? -0.6 : 0.4) * (1 - ground) + (l.front ? 0.1 : -0.45) * ground;
    }
    M.body.position.y = 2.6 - 0.25 * ground + (this.state === 'takeoff' && this.t < 0.6 ? -0.5 * smooth(this.t / 0.6) : 0);

    // Neck and head: stretched forward in flight; on the ground it rears up to
    // roar, lunges to breathe, then turns its head to watch you.
    let neckPitch = -0.12, neckYaw = 0, headPitch = 0.1, jaw = 0.05, rear = 0;
    if (this.state === 'landed') {
      const t = this.t;
      const toYou = wrap(Math.atan2(ctx.x - this.pos.x, ctx.z - this.pos.z) - this.yaw);
      neckPitch = -0.55; headPitch = 0.55; neckYaw = clamp(toYou, -0.9, 0.9) * 0.6;
      if (t > 1.0 && t < 3.6) { // rear up and roar
        const r = Math.sin(clamp((t - 1.0) / 2.6, 0, 1) * Math.PI);
        rear = r; neckPitch -= 0.35 * r; headPitch -= 0.25 * r; jaw = 0.05 + 0.75 * r;
      } else if (t >= 3.6 && t < 6.6) { // breathe frost in a sweep
        const b = (t - 3.6) / 3;
        neckPitch = -0.3; headPitch = 0.62; jaw = 0.7; neckYaw = Math.sin((b - 0.5) * Math.PI) * 0.55;
      }
    } else if (this.state === 'takeoff') {
      neckPitch = -0.5; headPitch = 0.4;
    }
    const kp = 1 - Math.exp(-dt * 5);
    P.neckPitch += (neckPitch - P.neckPitch) * kp;
    P.neckYaw += (neckYaw - P.neckYaw) * kp;
    P.headPitch += (headPitch - P.headPitch) * kp;
    P.jaw += (jaw - P.jaw) * (1 - Math.exp(-dt * 9));
    P.rear += (rear - P.rear) * kp;
    M.neck.forEach((n, i) => {
      n.rotation.x = i === 0 ? P.neckPitch : 0.08 + Math.sin(this.flapPhase * 0.5 + i) * 0.02 * (1 - ground);
      n.rotation.y = P.neckYaw / M.neck.length;
    });
    M.head.rotation.x = P.headPitch;
    M.jaw.rotation.x = P.jaw;
    M.mouthMat.emissiveIntensity = P.jaw > 0.4 ? (P.jaw - 0.4) * 3 : 0;
    M.body.rotation.x = -0.22 * P.rear;

    // Tail: streams straight in flight with a slow wave; curls on the ground.
    M.tail.forEach((s, i) => {
      s.rotation.y = Math.sin(this.t * 1.1 - i * 0.6) * (0.05 + 0.08 * ground);
      s.rotation.x = ground * (i === 0 ? -0.45 : i < 3 ? -0.1 : 0.05) + (1 - ground) * 0.02;
    });
  }
}
