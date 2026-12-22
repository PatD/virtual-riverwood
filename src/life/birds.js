import * as THREE from 'three';
import { mulberry32 } from '../world/data.js';
import { Crowd, mergeSimple, pivotBall, pivotCyl } from './rig.js';

// Winter birds of the Carolina Piedmont. Cardinals, sparrows, blue jays and
// crows sit on roof ridges, fence rails and street signs or peck about in the
// yards, fly off when you come too close and settle somewhere else nearby.
// Now and then a flock of blackbirds or crows crosses the sky.
//
// Every bird is one instance of the same small figure, in its own colours, so
// they all cost one Crowd between them and add no new shader. Only the flocks
// near enough to make out are moved or drawn.

const TAU = Math.PI * 2;
const CELL = 60; // metres, for finding the next perch
const NIGHT = 0.6; // darkness from which birds are asleep

const palette = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, new THREE.Color(v)]));

/**
 * size: 1 = a cardinal at life size (drawn a third larger than life, to read at a distance).
 * shy: metres at which it takes off. range: metres to which it is drawn. gap: metres between neighbours.
 */
export const SPECIES = {
  cardinal: {
    size: 1.35, shy: 6, range: 130, speed: 8.5, beat: 13, gap: 0.8, group: [1, 2], crest: true, mask: true,
    on: ['fence', 'roof', 'sign', 'ground'],
    looks: [
      palette({ body: '#b01e28', belly: '#c42c34', wing: '#86202a', tail: '#8e1f28', mask: '#171112', beak: '#e0712c', legs: '#5a3a30' }), // he
      palette({ body: '#9c8260', belly: '#b89c74', wing: '#8a4a3c', tail: '#8e4436', crest: '#a4503c', mask: '#54443a', beak: '#dc7434', legs: '#5a3a30' }), // she
    ],
  },
  sparrow: {
    size: 0.95, shy: 4.5, range: 95, speed: 9, beat: 17, gap: 0.24, group: [4, 7], crest: false, mask: true,
    on: ['fence', 'ground', 'roof'],
    looks: [
      palette({ body: '#7a5a40', belly: '#c4b9a8', wing: '#5c4230', tail: '#4e3a2c', mask: '#2a221e', beak: '#4a4038', legs: '#8a6a58' }),
      palette({ body: '#8c7256', belly: '#cbc0ae', wing: '#6a523c', tail: '#5a4634', mask: '#8c7256', beak: '#7a664e', legs: '#8a6a58' }),
    ],
  },
  jay: {
    size: 1.6, shy: 7, range: 140, speed: 9, beat: 10, gap: 1, group: [1, 2], crest: true, mask: true,
    on: ['roof', 'fence', 'sign'],
    looks: [palette({ body: '#4a70ac', belly: '#d2d8de', wing: '#2f5cae', tail: '#2c56a4', crest: '#4e7cc0', mask: '#1c2430', beak: '#22242a', legs: '#26262a' })],
  },
  crow: {
    size: 2.6, shy: 10, range: 220, speed: 10, beat: 5, gap: 1.1, group: [1, 4], crest: false, mask: false,
    on: ['roof', 'roof', 'sign', 'ground'],
    looks: [palette({ body: '#15161b', belly: '#17181d', wing: '#1c1f28', tail: '#14151a', beak: '#1a1a1c', legs: '#161618' })],
  },
  blackbird: { // only seen passing over, in flocks
    size: 1.3, shy: 0, range: 340, speed: 13, beat: 10, gap: 1, group: [26, 40], crest: false, mask: false,
    on: [],
    looks: [palette({ body: '#14151b', belly: '#17181f', wing: '#1b1d27', tail: '#121318', beak: '#1c1c1e', legs: '#161618' })],
  },
};

/** What sits where: small birds favour fences and yards, crows the rooftops. */
const MIX = [['sparrow', 0.42], ['cardinal', 0.34], ['crow', 0.16], ['jay', 0.08]];

/** A small songbird facing +Z, feet at the origin. Folded and spread wings are separate parts; one pair is always hidden. */
export function birdParts() {
  const cone = (r, len, ox, oy, oz, tilt = Math.PI / 2) => {
    const g = new THREE.ConeGeometry(r, len, 6);
    g.translate(0, len / 2, 0); g.rotateX(tilt); g.translate(ox, oy, oz);
    return g;
  };
  const feather = (s) => mergeSimple([
    pivotBall(0.055, 0.007, 0.036, s * 0.045, 0, -0.002, Math.PI, 8),
    pivotBall(0.06, 0.005, 0.026, s * 0.112, 0, -0.012, Math.PI, 8),
  ]);
  return [
    { name: 'body', parent: null, pivot: [0, 0.067, 0], geo: pivotBall(0.038, 0.04, 0.066, 0, 0, 0, Math.PI, 10) },
    { name: 'belly', parent: 'body', pivot: [0, -0.008, 0.01], geo: pivotBall(0.035, 0.037, 0.054, 0, 0, 0, Math.PI, 8) },
    { name: 'fold', parent: 'body', pivot: [0, 0.006, -0.02], geo: mergeSimple([-1, 1].map((s) => pivotBall(0.012, 0.027, 0.062, s * 0.033, 0, 0, Math.PI, 8))) },
    { name: 'tail', parent: 'body', pivot: [0, 0.004, -0.052], geo: pivotBall(0.019, 0.005, 0.05, 0, 0, -0.04, Math.PI, 8) },
    { name: 'head', parent: 'body', pivot: [0, 0.03, 0.05], geo: pivotBall(0.03, 0.03, 0.032, 0, 0.012, 0.004, Math.PI, 10) },
    { name: 'crest', parent: 'head', pivot: [0, 0.03, 0], geo: cone(0.02, 0.05, 0, 0, 0, -0.55) },
    { name: 'mask', parent: 'head', pivot: [0, 0.006, 0.023], geo: pivotBall(0.019, 0.02, 0.015, 0, 0, 0, Math.PI, 8) },
    { name: 'beak', parent: 'head', pivot: [0, 0.01, 0.03], geo: cone(0.011, 0.03, 0, 0, 0) },
    { name: 'wingL', parent: 'body', pivot: [0.026, 0.018, 0.012], geo: feather(1) },
    { name: 'wingR', parent: 'body', pivot: [-0.026, 0.018, 0.012], geo: feather(-1) },
    { name: 'legs', parent: null, pivot: [0, 0.047, 0], geo: mergeSimple([-1, 1].map((s) => pivotCyl(0.0035, 0.003, 0.05, s * 0.014, -0.022, 0, { seg: 4 }))) },
  ];
}

const FALLBACK = { fold: 'wing', wingL: 'wing', wingR: 'wing' }; // anything else unnamed takes the body's colour
for (const s of Object.values(SPECIES)) {
  const extra = [...(s.crest ? [] : ['crest']), ...(s.mask ? [] : ['mask'])];
  s.sitting = new Set(['wingL', 'wingR', ...extra]);
  s.flying = new Set(['fold', 'legs', ...extra]);
}

/** How far through its climb and descent a hop from perch to perch is, 0..1..0: up quickly, level, down quickly. */
export const archShape = (u) => 1 - (2 * u - 1) ** 4;

/** How high a flight from a to b must arch to pass over whatever `topAt(x, z)` finds on the way. */
export function archHeight(a, b, topAt) {
  let h = 1.2 + Math.hypot(b.x - a.x, b.z - a.z) * 0.05;
  for (let i = 1; i < 12; i++) {
    const u = i / 12;
    const need = topAt(a.x + (b.x - a.x) * u, a.z + (b.z - a.z) * u) + 0.8 - (a.y + (b.y - a.y) * u);
    if (need > 0) h = Math.max(h, need / archShape(u));
  }
  return Math.min(h, 30);
}

/** How many birds of a kind fit on a perch. */
export function roomOn(perch, species) {
  if (perch.kind === 'ground') return 8;
  const len = Math.hypot(perch.b.x - perch.a.x, perch.b.z - perch.a.z);
  return 1 + Math.floor(len / SPECIES[species].gap);
}

const _s = new THREE.Sphere();

export class Birds {
  /**
   * @param {{perches: {kind: string, a: THREE.Vector3, b: THREE.Vector3}[], homes: object[]}} village
   * @param {{blocked: Function, roofAt: Function}} collision
   * @param {{density?: number}} [opts] flocks per home
   */
  constructor(scene, world, village, collision, ground, { density = 0.42 } = {}) {
    this.world = world;
    this.collision = collision;
    this.rand = mulberry32(1851);
    this.crowd = new Crowd(scene, birdParts(), 220, { shadows: false, smooth: true });
    for (const s of Object.values(SPECIES)) {
      s.colors ??= s.looks.map((l) => this.crowd.parts.map((p) => l[p.name] || l[FALLBACK[p.name] || 'body']));
    }
    this.drawn = [];
    this.flocks = [];
    this.passing = null; // the flock crossing the sky, if any
    this.nextPassing = 12;
    this.nextCall = 3;
    /** Called with (species, metres away, -1 left .. 1 right). */
    this.onCall = () => {};
    this.onFlush = () => {};

    this.perches = [...village.perches, ...this.yards(village.homes, ground)];
    this.grid = new Map();
    for (const p of this.perches) {
      p.flock = null;
      const k = this.key(p.a.x, p.a.z);
      if (!this.grid.has(k)) this.grid.set(k, []);
      this.grid.get(k).push(p);
    }
    this.settle(Math.round(village.homes.length * density));
  }

  key(x, z) { return `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`; }

  /** Open snow beside some of the houses, and on the plaza's lawn, where birds come down to feed. */
  yards(homes, ground) {
    const r = this.rand, out = [];
    const add = (x, y, radius, lawn = false) => {
      if (!this.world.insideBoundary(x, y) || (!lawn && ground.isBlocked(x, y)) || this.collision.blocked(x, -y, radius)) return;
      const a = new THREE.Vector3(x, this.world.heightAt(x, y), -y);
      out.push({ kind: 'ground', a, b: a, radius });
    };
    for (const h of homes) {
      if (r() > 0.5 || !h.building) continue;
      const b = h.building, ang = r() * TAU, rad = Math.hypot(b.w, b.d) / 2 + 3 + r() * 3;
      add(b.c[0] + Math.cos(ang) * rad, b.c[1] + Math.sin(ang) * rad, 1.4);
    }
    const P = this.world.plaza;
    if (P) for (let i = 0; i < 10; i++) { // the whole island is kept clear of trees, so counts as blocked
      const ang = ((i + r() * 0.6) / 10) * TAU, rad = P.pondR + 2.5;
      add(P.c[0] + Math.cos(ang) * rad, P.c[1] + Math.sin(ang) * rad, 1, true);
    }
    return out;
  }

  /** Put the first flocks on their perches, spread through the village; two are always on the plaza. */
  settle(count) {
    const r = this.rand, P = this.world.plaza;
    if (P) {
      const lawn = this.perches.filter((p) => p.kind === 'ground' && Math.hypot(p.a.x - P.c[0], -p.a.z - P.c[1]) < P.island);
      if (lawn.length) this.addFlock('sparrow', lawn[0]);
      if (lawn.length > 1) this.addFlock('cardinal', lawn[lawn.length >> 1]);
    }
    for (let i = 0; i < count * 4 && this.flocks.length < count && this.perches.length; i++) {
      let roll = r(), kind = MIX[0][0];
      for (const [k, w] of MIX) { kind = k; if ((roll -= w) < 0) break; }
      const want = SPECIES[kind].on[Math.floor(r() * SPECIES[kind].on.length)];
      const p = this.perches[Math.floor(r() * this.perches.length)];
      if (p.flock || p.kind !== want) continue;
      this.addFlock(kind, p);
    }
  }

  addFlock(kind, perch) {
    const r = this.rand, s = SPECIES[kind];
    const [lo, hi] = s.group;
    const n = Math.min(lo + Math.floor(r() * (hi - lo + 1)), roomOn(perch, kind));
    const f = { kind, s, perch, state: 'sit', timer: 10 + r() * 60, birds: [], pos: perch.a.clone(), t: 0 };
    for (let i = 0; i < n; i++) f.birds.push(this.newBird(s, i));
    perch.flock = f;
    this.assign(f, perch);
    for (const b of f.birds) { b.pos.copy(b.spot); b.yaw = b.faceYaw; }
    this.flocks.push(f);
    return f;
  }

  newBird(s, i) {
    const r = this.rand;
    return {
      pos: new THREE.Vector3(), yaw: 0, size: s.size * (0.94 + r() * 0.12), hidden: s.sitting, colors: s.colors[i % s.colors.length],
      pose: { body: [0, 0, 0], head: [0, 0, 0], tail: [0, 0, 0], wingL: [0, 0, 0], wingR: [0, 0, 0] },
      spot: new THREE.Vector3(), from: new THREE.Vector3(), faceYaw: 0, phase: r() * TAU, off: new THREE.Vector3(),
      look: 0, lookTo: 0, lookIn: r() * 2, act: 1 + r() * 4, peck: 0, hop: 0, wait: 0, dur: 1, u: 1, arch: 0, side: 0,
    };
  }

  /** Give each bird of a flock its place on a perch. */
  assign(f, perch) {
    const r = this.rand, { a, b, kind } = perch, n = f.birds.length;
    const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
    const across = Math.atan2(-dz, dx); // looking square off a ridge or a rail
    // The row sits somewhere along the perch, shoulder to shoulder or spaced out.
    const row = (n - 1) * f.s.gap, start = r() * Math.max(0, len - row);
    f.birds.forEach((bird, i) => {
      if (kind === 'ground') { this.groundSpot(perch, bird.spot); bird.faceYaw = r() * TAU; return; }
      const u = len > 0.01 ? Math.min(1, (start + i * f.s.gap + (r() - 0.5) * f.s.gap * 0.35) / len) : 0;
      bird.spot.lerpVectors(a, b, Math.max(0, u));
      bird.faceYaw = len > 0.01 ? across + (r() < 0.7 ? 0 : Math.PI) + (r() - 0.5) * 0.7 : r() * TAU;
    });
  }

  groundSpot(perch, out) {
    const a = this.rand() * TAU, d = Math.sqrt(this.rand()) * perch.radius;
    const x = perch.a.x + Math.cos(a) * d, z = perch.a.z + Math.sin(a) * d;
    return out.set(x, this.world.groundAt(x, z), z);
  }

  /** Another free perch this kind likes, 14 to 100 m off, or further if there is none (and away from `scare`, if given). */
  nextPerch(f, scare = null, reach = 100) {
    const { x, z } = f.pos, cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), n = Math.ceil(reach / CELL), found = [];
    for (let i = cx - n; i <= cx + n; i++) for (let j = cz - n; j <= cz + n; j++) {
      for (const p of this.grid.get(`${i},${j}`) || []) {
        if (p.flock || !f.s.on.includes(p.kind) || roomOn(p, f.kind) < f.birds.length) continue;
        const d = Math.hypot(p.a.x - x, p.a.z - z);
        if (d < 14 || d > reach || (scare && p.a.distanceTo(scare) < 22)) continue;
        found.push(p);
      }
    }
    if (!found.length) return reach < 200 ? this.nextPerch(f, scare, 220) : null;
    return found[Math.floor(this.rand() * found.length)];
  }

  /** Send a flock to another perch. A frightened one leaves at once, together. */
  fly(f, scare = null) {
    const to = this.nextPerch(f, scare);
    if (!to) return false;
    const r = this.rand;
    f.perch.flock = null;
    f.perch = to;
    to.flock = f;
    f.state = 'fly';
    for (const b of f.birds) b.from.copy(b.pos);
    this.assign(f, to);
    const arch = archHeight(f.birds[0].from, f.birds[0].spot, (x, z) => Math.max(this.world.groundAt(x, z), this.collision.roofAt(x, z, 1)));
    for (const b of f.birds) {
      b.wait = r() * (scare ? 0.35 : 1.6);
      b.u = 0;
      b.dur = Math.max(1, b.from.distanceTo(b.spot) / (f.s.speed * (0.9 + r() * 0.2)));
      b.arch = arch + r() * 1.5;
      b.side = (r() - 0.5) * 5;
    }
    return true;
  }

  /**
   * @param {THREE.Vector3} eye
   * @param {{darkness?: number, snow?: number, frustum?: THREE.Frustum, people?: object[], quiet?: boolean, right?: {x: number, z: number}}} ctx
   *   people: villagers in sight, who also scare birds off the ground
   */
  update(dt, eye, { darkness = 0, snow = 0, frustum = null, people = [], quiet = false, right = null } = {}) {
    const asleep = darkness > NIGHT;
    const drawn = this.drawn;
    drawn.length = 0;
    let caller = null, callers = 0;
    for (const f of this.flocks) {
      const d = f.pos.distanceTo(eye), near = d < f.s.range;
      if (!near && f.state === 'sit') continue;
      if (f.state === 'sit') {
        f.timer -= dt;
        let scare = d < f.s.shy + 1 && f.birds.some((b) => b.pos.distanceTo(eye) < f.s.shy) ? eye : null;
        if (!scare && f.perch.kind === 'ground') for (const p of people) if (Math.abs(p.pos.x - f.pos.x) < 3 && Math.abs(p.pos.z - f.pos.z) < 3) { scare = p.pos; break; }
        if (scare) {
          if (this.fly(f, scare) && !quiet) this.onFlush(f.kind, d, f.birds.length);
        } else if (f.timer <= 0) {
          f.timer = 25 + this.rand() * 65;
          if (!asleep) this.fly(f);
        }
      }
      if (f.state === 'fly') this.moveFlying(f, dt);
      else for (const b of f.birds) this.moveSitting(f, b, dt, asleep);
      if (!near) continue;
      if (f.state === 'sit' && !asleep && this.rand() < 1 / ++callers) caller = f;
      this.show(f.birds, f.pos, f.state === 'fly' ? 18 : 6, frustum);
    }
    this.passOver(dt, eye, asleep || snow > 0.7, frustum);
    this.nextCall -= dt;
    if (this.nextCall <= 0) {
      this.nextCall = 3 + this.rand() * 7;
      if (this.passing?.kind === 'crow' && this.rand() < 0.5) caller = this.passing;
      if (caller && !quiet) {
        const dx = caller.pos.x - eye.x, dz = caller.pos.z - eye.z, l = Math.hypot(dx, dz) || 1;
        this.onCall(caller.kind, caller.pos.distanceTo(eye), right ? (dx * right.x + dz * right.z) / l : 0);
      }
    }
    this.crowd.draw(drawn);
  }

  /** Queue a flock for drawing if any of it can be in view. */
  show(birds, centre, radius, frustum) {
    if (frustum) { _s.center.copy(centre); _s.radius = radius; if (!frustum.intersectsSphere(_s)) return; }
    for (const b of birds) this.drawn.push(b);
  }

  /** Perched or feeding: quick looks about, a peck, a hop. */
  moveSitting(f, b, dt, asleep) {
    const r = this.rand, onGround = f.perch.kind === 'ground';
    b.hidden = f.s.sitting;
    if (b.hop > 0) {
      b.hop = Math.max(0, b.hop - dt / 0.22);
      const u = 1 - b.hop;
      b.pos.lerpVectors(b.from, b.spot, u);
      b.pos.y += Math.sin(u * Math.PI) * 0.07 * b.size;
    }
    b.yaw = turn(b.yaw, b.faceYaw, dt * 9);
    b.lookIn -= dt;
    if (b.lookIn <= 0) { b.lookIn = 0.4 + r() * 2.2; b.lookTo = (r() - 0.5) * 2.2; }
    b.look += ((asleep ? 2.4 : b.lookTo) - b.look) * Math.min(1, dt * (asleep ? 2 : 16)); // asleep, the bill is tucked over the shoulder
    b.act -= dt;
    if (b.act <= 0 && !asleep) {
      b.act = onGround ? 0.5 + r() * 1.8 : 2 + r() * 7;
      if (onGround && r() < 0.45) {
        // Hop toward another bit of the feeding patch, a hand's breadth at a time.
        this.groundSpot(f.perch, _p);
        const d = _p.distanceTo(b.pos), k = Math.min(1, (0.14 * b.size) / (d || 1));
        b.from.copy(b.pos);
        b.spot.lerpVectors(b.pos, _p, k);
        b.spot.y = this.world.groundAt(b.spot.x, b.spot.z);
        b.faceYaw = Math.atan2(_p.x - b.pos.x, _p.z - b.pos.z);
        b.hop = 1;
      } else if (onGround) b.peck = 1;
      else if (r() < 0.4) b.faceYaw += (r() - 0.5) * 0.8;
    }
    b.peck = Math.max(0, b.peck - dt / 0.5);
    const dip = Math.sin(b.peck * Math.PI) ** 2;
    const { body, head, tail } = b.pose;
    const lean = asleep ? -0.25 : onGround ? -0.2 : -0.5;
    body[0] = lean + dip * 1.0;
    head[0] = -lean * 0.8 + dip * 0.3;
    head[1] = b.look * (1 - dip);
    tail[0] = Math.max(0, Math.sin(b.phase + b.act * 3)) * 0.12;
  }

  moveFlying(f, dt) {
    let done = 0;
    f.t += dt;
    f.pos.set(0, 0, 0);
    for (const b of f.birds) {
      if (b.wait > 0) b.wait -= dt;
      else if (b.u < 1) {
        const x = b.pos.x, y = b.pos.y, z = b.pos.z;
        b.u = Math.min(1, b.u + dt / b.dur);
        const e = b.u - Math.sin(b.u * TAU) * 0.08; // quicker in the middle than at either end
        b.pos.lerpVectors(b.from, b.spot, e);
        b.pos.y += archShape(e) * b.arch;
        const dx = b.spot.x - b.from.x, dz = b.spot.z - b.from.z, l = Math.hypot(dx, dz) || 1, side = Math.sin(e * Math.PI) * b.side;
        b.pos.x += (-dz / l) * side; b.pos.z += (dx / l) * side;
        const vx = b.pos.x - x, vz = b.pos.z - z, vy = b.pos.y - y;
        b.yaw = turn(b.yaw, Math.atan2(vx, vz), dt * 12);
        // Songbirds bound along: a burst of wingbeats, then wings shut for a moment.
        this.beat(f.s, b, f.t, Math.atan2(vy, Math.hypot(vx, vz)), f.kind !== 'crow' && b.u > 0.2 && b.u < 0.8);
      }
      if (b.u >= 1) { done++; b.hidden = f.s.sitting; b.pos.copy(b.spot); b.hop = 0; }
      f.pos.addScaledVector(b.pos, 1 / f.birds.length);
    }
    if (done === f.birds.length) { f.state = 'sit'; f.timer = 25 + this.rand() * 65; }
  }

  /** Wings, pitch and tail for a bird in the air. */
  beat(s, b, t, climb, bounding) {
    const { body, head, tail, wingL, wingR } = b.pose;
    const shut = bounding && Math.sin(t * 5 + b.phase) > 0.55;
    b.hidden = shut ? s.sitting : s.flying;
    const w = Math.sin(t * s.beat * TAU * 0.5 + b.phase) * 0.85 + 0.15;
    wingL[2] = w; wingR[2] = -w;
    wingL[1] = 0.12; wingR[1] = -0.12;
    body[0] = -THREE.MathUtils.clamp(climb, -0.8, 0.9) * 0.7;
    head[0] = -body[0] * 0.6; head[1] = 0;
    tail[0] = 0;
  }

  /** Now and then a whole flock goes by overhead, from one edge of sight to the other. */
  passOver(dt, eye, grounded, frustum) {
    const r = this.rand;
    let f = this.passing;
    if (!f) {
      this.nextPassing -= dt;
      if (this.nextPassing > 0 || grounded) return;
      this.nextPassing = 25 + r() * 45;
      const kind = r() < 0.65 ? 'blackbird' : 'crow', s = SPECIES[kind];
      const n = kind === 'crow' ? 5 + Math.floor(r() * 5) : s.group[0] + Math.floor(r() * (s.group[1] - s.group[0] + 1));
      const yaw = r() * TAU, miss = (r() - 0.5) * 110, back = 330;
      f = this.passing = { kind, s, yaw, t: 0, alt: 20 + r() * 22, birds: [], pos: new THREE.Vector3() };
      f.pos.set(eye.x - Math.sin(yaw) * back + Math.cos(yaw) * miss, 0, eye.z - Math.cos(yaw) * back - Math.sin(yaw) * miss);
      f.pos.y = this.world.groundAt(f.pos.x, f.pos.z) + f.alt;
      const wide = kind === 'crow' ? 11 : 8;
      for (let i = 0; i < n; i++) {
        const b = this.newBird(s, i);
        b.off.set((r() + r() - 1) * wide, (r() + r() - 1) * wide * 0.4, (r() + r() - 1) * wide * 1.4);
        f.birds.push(b);
      }
    }
    f.t += dt;
    const yaw = f.yaw + Math.sin(f.t * 0.22) * 0.35;
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    f.pos.x += sin * f.s.speed * dt;
    f.pos.z += cos * f.s.speed * dt;
    f.pos.y += (this.world.groundAt(f.pos.x, f.pos.z) + f.alt - f.pos.y) * Math.min(1, dt * 0.4);
    if (Math.hypot(f.pos.x - eye.x, f.pos.z - eye.z) > 420) { this.passing = null; return; }
    for (const b of f.birds) {
      // The flock breathes: it stretches and bunches, and each bird drifts within it.
      const k = 1 + 0.35 * Math.sin(f.t * 0.7 + b.off.z * 0.12);
      const ox = b.off.x * k + Math.sin(f.t * 0.9 + b.phase) * 0.9, oz = b.off.z + Math.cos(f.t * 0.6 + b.phase) * 0.9;
      b.pos.set(f.pos.x + ox * cos + oz * sin, f.pos.y + b.off.y * k + Math.sin(f.t * 1.3 + b.phase) * 0.6, f.pos.z - ox * sin + oz * cos);
      b.yaw = yaw + Math.sin(f.t * 0.8 + b.phase) * 0.12;
      this.beat(f.s, b, f.t, 0, f.kind === 'blackbird');
    }
    this.show(f.birds, f.pos, 26, frustum);
  }
}

const _p = new THREE.Vector3();

/** Turn an angle toward another by at most `step`, the short way round. */
function turn(from, to, step) {
  const d = THREE.MathUtils.euclideanModulo(to - from + Math.PI, TAU) - Math.PI;
  return from + THREE.MathUtils.clamp(d, -step, step);
}
