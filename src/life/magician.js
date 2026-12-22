import * as THREE from 'three';
import { Crowd, humanParts, mergeSimple, pivotBall, pivotCyl } from './rig.js';

// The wandering magician: there is only ever one in the village. Fjolvar walks
// the lanes for a few minutes with an antler staff, stopping to work a spell,
// then goes in a whirl of light and turns up somewhere else a while later.
//
// The spells are a small particle simulation: every mote has a position and a
// velocity, and is moved by gravity, drag against the wind, bounces off the
// snow, or the pull of the spell. It is one draw call, and nothing is simulated
// or sent to the graphics card when he is away or far off.

export const MAGICIAN = {
  name: 'Fjolvar',
  out: [180, 360], // seconds he walks about before going
  away: [150, 420], // seconds until he turns up again
  firstAway: [60, 180],
  near: [90, 320], // metres from you when he appears
  sight: 340, // metres at which his magic is simulated and drawn
  castGap: [9, 16], // seconds between spells with you close enough to watch
  castGapFar: [22, 40],
  audience: 60, // metres
};

const TAU = Math.PI * 2;
const range = (r, [a, b]) => a + (b - a) * r();

// ---------------------------------------------------------------- particles

/** What moves a mote. */
export const MODE = {
  FREE: 0, // gravity, drag and bouncing
  WHIRL: 1, // spun round the caster like leaves in a gust
  GATHER: 2, // drawn in to the staff's crystal
  STAR: 3, // the bolt itself: flies up, then bursts
};

const VS = /* glsl */ `
attribute vec4 aColor; attribute float aSize;
uniform float uScale; uniform float uFog;
varying vec4 vColor;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float d = max(-mv.z, 0.1);
  float px = aSize * uScale / d;
  // Never smaller than a pixel or two (dimmed instead), never a screenful up close.
  vColor = aColor * min(1.0, px / 1.6) * exp(-uFog * uFog * d * d);
  gl_PointSize = clamp(px, 1.6, 260.0);
  gl_Position = projectionMatrix * mv;
}`;
const FS = /* glsl */ `
uniform float uDay;
varying vec4 vColor;
void main(){
  float g = max(0.0, 1.0 - length(gl_PointCoord - 0.5) * 2.0);
  float core = g * g * g;
  // By night light adds to the dark; by day the mote also covers the snow
  // behind it, or it would be lost against white.
  float body = min(1.0, g * g * 2.0);
  gl_FragColor = vec4(vColor.rgb * (mix(g * g, body, uDay) + core), vColor.a * body * uDay);
}`;

export class MagicParticles {
  /** groundAt(x, z) gives the height of the snow. */
  constructor(scene, groundAt, max = 800) {
    this.groundAt = groundAt;
    this.max = max;
    this.count = 0; // live motes are kept packed at the front
    const f = (n) => new Float32Array(max * n);
    Object.assign(this, { pos: f(3), vel: f(3), rgb: f(3), age: f(1), span: f(1), base: f(1), grav: f(1), drag: f(1), bounce: f(1), mode: new Uint8Array(max), color: f(4), size: f(1) });
    this.axis = new THREE.Vector3(); // foot of the whirl
    this.focus = new THREE.Vector3(); // the crystal
    this.wind = [0, 0];
    this.onBurst = null;
    const g = (this.geo = new THREE.BufferGeometry());
    const attr = (a, n) => new THREE.BufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', attr(this.pos, 3));
    g.setAttribute('aColor', attr(this.color, 4));
    g.setAttribute('aSize', attr(this.size, 1));
    g.setDrawRange(0, 0);
    this.uniforms = { uScale: { value: 600 }, uFog: { value: 0 }, uDay: { value: 1 } };
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      vertexShader: VS, fragmentShader: FS, uniforms: this.uniforms, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    this.points.visible = false;
    scene.add(this.points);
  }

  emit(x, y, z, vx, vy, vz, rgb, { life = 2, size = 0.12, gravity = 9.8, drag = 0.4, bounce = 0, mode = MODE.FREE } = {}) {
    if (this.count >= this.max) return -1;
    const i = this.count++, k = i * 3;
    this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z;
    this.vel[k] = vx; this.vel[k + 1] = vy; this.vel[k + 2] = vz;
    this.rgb[k] = rgb[0]; this.rgb[k + 1] = rgb[1]; this.rgb[k + 2] = rgb[2];
    this.age[i] = 0; this.span[i] = life; this.base[i] = size;
    this.grav[i] = gravity; this.drag[i] = drag; this.bounce[i] = bounce; this.mode[i] = mode;
    return i;
  }

  /** Move the last live mote into slot i. */
  remove(i) {
    const j = --this.count;
    if (i === j) return;
    for (const a of [this.pos, this.vel, this.rgb]) a.copyWithin(i * 3, j * 3, j * 3 + 3);
    for (const a of [this.age, this.span, this.base, this.grav, this.drag, this.bounce, this.mode]) a[i] = a[j];
  }

  /** The spell lets go: whirling motes keep the speed they have and fly off. */
  release(kick = 2) {
    for (let i = 0; i < this.count; i++) {
      if (this.mode[i] !== MODE.WHIRL) continue;
      const k = i * 3, dx = this.pos[k] - this.axis.x, dz = this.pos[k + 2] - this.axis.z, r = Math.hypot(dx, dz) || 1;
      this.mode[i] = MODE.FREE;
      this.vel[k] += (dx / r) * kick; this.vel[k + 2] += (dz / r) * kick;
      this.vel[k + 1] += kick * 0.6;
      this.grav[i] = 5; this.drag[i] = 0.9; this.bounce[i] = 0.35;
      this.age[i] = Math.max(this.age[i], this.span[i] - 2.2);
    }
  }

  update(dt) {
    const { pos, vel, wind, axis, focus } = this;
    for (let i = this.count - 1; i >= 0; i--) {
      const k = i * 3;
      let dead = (this.age[i] += dt) >= this.span[i];
      let ax = 0, ay = -this.grav[i], az = 0;
      const m = this.mode[i];
      if (m === MODE.WHIRL) {
        // A spring holds each mote near the wall of a funnel that widens with
        // height, while the moving air drags it round and up.
        const dx = pos[k] - axis.x, dz = pos[k + 2] - axis.z, r = Math.hypot(dx, dz) || 0.01;
        const nx = dx / r, nz = dz / r, h = pos[k + 1] - axis.y;
        const wall = 0.75 + h * 0.28;
        const vr = vel[k] * nx + vel[k + 2] * nz, vt = -vel[k] * nz + vel[k + 2] * nx;
        const inward = -18 * (r - wall) - 5 * vr - (vt * vt) / Math.max(r, 0.3);
        const round = 4 * (5.2 - vt);
        ax = nx * inward - nz * round; az = nz * inward + nx * round;
        ay = 3 * (0.75 - vel[k + 1]);
      } else if (m === MODE.GATHER) {
        // Pulled harder the closer it gets, with enough drag to spiral in.
        const dx = focus.x - pos[k], dy = focus.y - pos[k + 1], dz = focus.z - pos[k + 2], d = Math.hypot(dx, dy, dz) || 0.01;
        const pull = 5 + 5 / (d + 0.25);
        ax = (dx / d) * pull - vel[k] * 1.2; ay = (dy / d) * pull - vel[k + 1] * 1.2; az = (dz / d) * pull - vel[k + 2] * 1.2;
        if (d < 0.12) dead = true;
      }
      vel[k] += ax * dt; vel[k + 1] += ay * dt; vel[k + 2] += az * dt;
      if (m === MODE.FREE) {
        const e = 1 - Math.exp(-this.drag[i] * dt);
        vel[k] += (wind[0] - vel[k]) * e; vel[k + 1] -= vel[k + 1] * e; vel[k + 2] += (wind[1] - vel[k + 2]) * e;
      }
      pos[k] += vel[k] * dt; pos[k + 1] += vel[k + 1] * dt; pos[k + 2] += vel[k + 2] * dt;
      if (this.bounce[i] > 0 && vel[k + 1] < 0) {
        const floor = this.groundAt(pos[k], pos[k + 2]) + 0.03;
        if (pos[k + 1] < floor) {
          pos[k + 1] = floor;
          vel[k + 1] *= -this.bounce[i];
          vel[k] *= 0.6; vel[k + 2] *= 0.6;
          this.age[i] += this.span[i] * 0.08; // snow takes some of the heat
        }
      }
      if (m === MODE.STAR && vel[k + 1] < 1) { dead = true; this.burst = [pos[k], pos[k + 1], pos[k + 2]]; }
      if (dead) { this.remove(i); continue; }
    }
    if (this.burst) { const b = this.burst; this.burst = null; this.onBurst?.(...b); }
    this.paint();
  }

  /** Colours and sizes for this frame: white-hot when new, deepening and dimming with age. */
  paint() {
    const { color, rgb } = this;
    for (let i = 0; i < this.count; i++) {
      const t = this.age[i] / this.span[i], k = i * 3, c = i * 4;
      const fade = Math.min(1, t * 12) * (1 - t) ** 0.8, hot = Math.max(0, 1 - t * 2.5) * 0.3;
      const twinkle = 0.8 + 0.2 * Math.sin(this.age[i] * 23 + this.base[i] * 900);
      for (let n = 0; n < 3; n++) color[c + n] = (rgb[k + n] + (1 - rgb[k + n]) * hot) * fade * twinkle;
      color[c + 3] = fade;
      this.size[i] = this.base[i] * (1 - t * 0.55);
    }
    this.geo.setDrawRange(0, this.count);
    this.points.visible = this.count > 0;
    if (this.count) for (const n of ['position', 'aColor', 'aSize']) this.geo.attributes[n].needsUpdate = true;
  }

  clear() { this.count = 0; this.points.visible = false; }
}

// ---------------------------------------------------------------- the figure

/** A tapering stick from a to b, for antlers and the staff's fork. */
function stick(a, b, r0, r1) {
  const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), len = d.length();
  const g = pivotCyl(r1, r0, len, 0, len / 2, 0, { seg: 5 });
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(THREE.Object3D.DEFAULT_UP, d.normalize()));
  return g.translate(...a);
}

function antlerCrown() {
  const bits = [];
  for (const s of [1, -1]) {
    bits.push(
      stick([0.07 * s, 0.12, 0], [0.17 * s, 0.23, -0.04], 0.017, 0.013),
      stick([0.17 * s, 0.23, -0.04], [0.2 * s, 0.38, -0.02], 0.013, 0.005),
      stick([0.17 * s, 0.23, -0.04], [0.27 * s, 0.29, -0.01], 0.01, 0.004),
      stick([0.12 * s, 0.175, -0.02], [0.13 * s, 0.26, 0.05], 0.01, 0.004),
    );
  }
  return mergeSimple(bits);
}

const CRYSTAL_Y = 0.86; // above the hand
function staffGeometry() {
  const bits = [stick([0, -1.12, 0], [0.012, -0.2, 0.006], 0.017, 0.021), stick([0.012, -0.2, 0.006], [0, 0.66, 0], 0.021, 0.019)];
  // Three antler tines cradle the crystal.
  for (let i = 0; i < 3; i++) {
    const c = Math.cos((i / 3) * TAU), s = Math.sin((i / 3) * TAU);
    bits.push(stick([0, 0.64, 0], [c * 0.085, 0.78, s * 0.085], 0.016, 0.012), stick([c * 0.085, 0.78, s * 0.085], [c * 0.05, 0.98 + i * 0.03, s * 0.05], 0.012, 0.004));
  }
  return mergeSimple(bits);
}

/** Woven bands: a belt, a stripe down the front of the robe and a border at the hem. */
function trimGeometry() {
  const hem = pivotCyl(0.355, 0.376, 0.1, 0, -0.8, 0, { open: true, seg: 14, sz: 0.92 });
  const belt = pivotCyl(0.2, 0.208, 0.06, 0, -0.03, 0, { open: true, seg: 14, sz: 0.92 });
  return mergeSimple([hem, belt, stick([0, 0, 0.17], [0, -0.78, 0.33], 0.022, 0.03)]);
}

export function magicianParts() {
  const keep = ['pelvis', 'torso', 'mantle', 'cloak', 'head', 'hood', 'armL', 'foreL', 'handL', 'armR', 'foreR', 'handR', 'legL', 'shinL', 'legR', 'shinR'];
  const crystal = new THREE.OctahedronGeometry(0.05);
  crystal.scale(0.8, 1.5, 0.8);
  return [
    ...humanParts().filter((p) => keep.includes(p.name)),
    { name: 'robe', parent: 'pelvis', pivot: [0, 0.06, 0], geo: pivotCyl(0.19, 0.37, 0.86, 0, -0.43, 0, { open: true, seg: 14, sz: 0.92 }) },
    { name: 'trim', parent: 'pelvis', pivot: [0, 0.06, 0], geo: trimGeometry() },
    { name: 'beard', parent: 'head', pivot: [0, 0.07, 0.085], geo: mergeSimple([pivotBall(0.085, 0.1, 0.05, 0, -0.04, 0), pivotBall(0.05, 0.19, 0.035, 0, -0.17, 0.02)]) },
    { name: 'crown', parent: 'head', pivot: [0, 0.13, -0.01], geo: antlerCrown() },
    { name: 'staff', parent: 'handR', pivot: [0, -0.05, 0], geo: staffGeometry() },
    { name: 'crystal', parent: 'staff', pivot: [0, CRYSTAL_Y, 0], geo: mergeSimple([crystal]) },
  ];
}

const LOOK = {
  pelvis: '#4a3626', torso: '#4c4a58', mantle: '#8d8272', cloak: '#34333f', head: '#d9ab8a', hood: '#3c3b49', beard: '#b9b4aa',
  armL: '#4c4a58', foreL: '#5a5768', handL: '#d9ab8a', armR: '#4c4a58', foreR: '#5a5768', handR: '#d9ab8a',
  legL: '#2a2a2e', legR: '#2a2a2e', shinL: '#3a2a20', shinR: '#3a2a20', robe: '#4c4a58', trim: '#a07a3e', crown: '#c9bb9c', staff: '#7d6a52',
};

// ---------------------------------------------------------------- spells

const GOLD = [1, 0.5, 0.1], EMBER = [1, 0.26, 0.05], TEAL = [0.1, 0.85, 0.7], GREEN = [0.2, 0.95, 0.4], VIOLET = [0.55, 0.25, 1], BLUE = [0.2, 0.5, 1];

/** Each spell: how long it takes, the light it gives, and its colours. */
export const SPELLS = {
  embers: { dur: 4.6, light: 0xff9040, colors: [GOLD, GOLD, EMBER] },
  whirl: { dur: 5.4, light: 0x40e0b0, colors: [TEAL, GREEN, BLUE] },
  star: { dur: 6.2, light: 0x9070ff, colors: [VIOLET, BLUE, TEAL] },
};
const NAMES = Object.keys(SPELLS);

export class Magician {
  constructor(scene, life, rand = Math.random) {
    this.life = life;
    this.rand = rand;
    this.crowd = new Crowd(scene, magicianParts(), 1, { smooth: true });
    // Bits too small for their shadow to be missed.
    for (const n of ['handL', 'handR', 'beard', 'trim', 'crystal', 'pelvis']) this.crowd.meshes[this.crowd.index[n]].castShadow = false;
    this.magic = new MagicParticles(scene, (x, z) => life.world.groundAt(x, z));
    this.magic.onBurst = (x, y, z) => this.burst(x, y, z);
    this.orb = this.magic.focus;
    this.on = { spell() {}, burst() {} }; // (name, distance), (distance)
    const a = (this.agent = life.newAgent('human', 0, 0, { behavior: 'magician', lateral: 2.1, speedBase: 1.05, size: 1.04 }));
    Object.assign(a, { name: MAGICIAN.name, role: 'magician', female: false, street: 'every lane and none' });
    a.colors = this.crowd.parts.map((p) => (p.name === 'crystal' ? new THREE.Color(1.2, 3, 2.8) : new THREE.Color(LOOK[p.name])));
    a.hidden.add('*');
    a.state = 'away';
    this.timer = range(rand, MAGICIAN.firstAway);
    this.nodes = life.graph.nodes.filter((n, i) => life.graph.comp[i] === life.graph.mainComp && life.world.insideBoundary(n.x, n.y) && life.world.boundaryDistance(n.x, n.y).d > 12);
    this.spell = null; // { name, t }
    this.last = null;
    this.acc = 0;
    this.raise = 0; // how high the staff is held, 0..1
    this.camDist = Infinity;
    // The glow of the crystal, lent one of the village's movable lights.
    this.light = { x: 0, y: 0, z: 0, color: new THREE.Color(0x60e0d0), power: 0, distance: 13 };
    this.flash = 0;
    this.draw(false);
  }

  get out() { return this.agent.state !== 'away'; }

  /** Turn up on a lane not far from the player (layout x, y), or anywhere if none is near. */
  appear(px, py) {
    const [lo, hi] = MAGICIAN.near;
    const near = this.nodes.filter((n) => { const d = Math.hypot(n.x - px, n.y - py); return d > lo && d < hi; });
    const from = near.length ? near : this.nodes;
    const n = from[Math.floor(this.rand() * from.length)];
    if (!n) return false;
    const a = this.agent;
    a.at = [n.x, n.y];
    a.pos.set(n.x, 0, -n.y);
    this.life.setGround(a);
    this.life.planPatrol(a);
    if (!a.path) { this.timer = 10; return false; }
    // Set off from the side of the lane he walks on.
    const [x, y] = this.life.pointOnPath(a, 0);
    a.pos.set(x, 0, -y);
    this.life.setGround(a);
    a.hidden.delete('*');
    this.timer = range(this.rand, MAGICIAN.out);
    this.castIn = 4 + this.rand() * 6;
    this.orb.set(a.pos.x, a.pos.y + 1.9, a.pos.z);
    this.arriving = true;
    return true;
  }

  cast(name, leaving = false) {
    this.spell = { name, t: 0, leaving };
    this.last = name;
    this.agent.state = 'cast';
    this.acc = 0;
    this.on.spell(name, this.camDist);
  }

  /** One step of his routine, called by Life for each person each frame. */
  step(a, dt, t, camX, camZ, poses) {
    const d = (this.camDist = Math.hypot(a.pos.x - camX, a.pos.z - camZ));
    if (a.state === 'away') {
      if ((this.timer -= dt) <= 0) this.appear(camX, -camZ);
      return;
    }
    const pose = a.pose;
    let raise = 0;
    this.timer -= dt;
    if (this.spell) {
      const s = this.spell, dur = SPELLS[s.name].dur;
      s.t += dt;
      raise = Math.min(1, s.t / 0.7) * Math.min(1, Math.max(0, (dur - s.t) / 0.6));
      poses.idle(pose, t, a.seed);
      this.life.setGround(a);
      if (s.leaving && s.released) { this.leave(); return; }
      if (s.t >= dur) {
        this.spell = null;
        this.castIn = range(this.rand, d < MAGICIAN.audience ? MAGICIAN.castGap : MAGICIAN.castGapFar);
        a.state = a.path && a.pathT < a.pathLen ? 'walk' : 'pause';
        a.timer = 1.5;
      }
    } else if (a.listening > 0) {
      a.listening -= dt;
      a.yaw = turn(a.yaw, Math.atan2(camX - a.pos.x, camZ - a.pos.z), dt * 4);
      poses.talk(pose, t, a.seed);
      pose.head = [0, 0, 0];
      pose.armL = [-0.5 + Math.sin(t * 2.2) * 0.2, -0.2, 0.25]; pose.foreL = [-1 + Math.sin(t * 3.1) * 0.25, 0, 0];
      this.castIn = 0.8; // something to watch as you part
    } else if (this.timer <= 0) this.cast('whirl', true);
    else if ((this.castIn -= dt) <= 0) {
      const next = NAMES.filter((n) => n !== this.last);
      this.cast(next[Math.floor(this.rand() * next.length)]);
    } else if (a.state === 'walk' && a.path) {
      a.pathT += dt * a.speedBase * this.life.giveWay(a, dt, camX, camZ);
      const [x, y, dx, dy] = this.life.pointOnPath(a, Math.min(a.pathT, a.pathLen));
      a.pos.x = x; a.pos.z = -y;
      this.life.setGround(a, Math.abs(Math.sin(a.phase)) * 0.025);
      a.yaw = turn(a.yaw, Math.atan2(dx, -dy), dt * 5);
      a.phase += dt * a.speedBase * 3.2;
      poses.walk(pose, a.phase, 0.62);
      if (a.pathT >= a.pathLen) { a.at = [x, y]; a.state = 'pause'; a.timer = 3 + this.rand() * 5; }
    } else {
      a.timer -= dt;
      this.life.setGround(a);
      poses.idle(pose, t, a.seed);
      if (a.timer <= 0) { a.at = [a.pos.x, -a.pos.z]; this.life.planPatrol(a); if (!a.path) a.timer = 5; }
    }
    this.raise = raise;
    this.holdStaff(pose, a.state === 'walk' && !this.spell ? Math.sin(a.phase) * 0.12 : 0);
  }

  /** Staff arm: upright beside him, lifted overhead as a spell builds. */
  holdStaff(pose, swing) {
    const u = this.raise * this.raise * (3 - 2 * this.raise);
    pose.armR = [-0.35 + swing - 1.75 * u, 0, -0.12 - 0.2 * u];
    pose.foreR = [-1.05 + 0.6 * u, 0, 0];
    if (u > 0) {
      pose.armL = [pose.armL[0] - 1.1 * u, 0, pose.armL[2] + 0.45 * u];
      pose.foreL = [pose.foreL[0] - 0.3 * u, 0, 0];
      pose.torso = [pose.torso[0] - 0.08 * u, 0, 0];
      pose.head = [pose.head[0] - 0.3 * u, pose.head[1] * (1 - u), 0];
    }
    // Undo the arm's turns so the staff stands straight, leaning out a touch.
    _q.identity();
    for (const part of ['torso', 'armR', 'foreR']) _q.multiply(_r.setFromEuler(_e.set(...pose[part], 'YXZ')));
    _q.invert().multiply(_r.setFromEuler(_e.set(0.04 + swing * 0.5, 0, 0.05, 'YXZ')));
    _e.setFromQuaternion(_q, 'YXZ');
    pose.staff = [_e.x, _e.y, _e.z];
  }

  leave() {
    const a = this.agent;
    a.state = 'away';
    a.path = null;
    a.listening = 0;
    a.hidden.add('*');
    this.spell = null;
    this.raise = 0;
    this.timer = range(this.rand, MAGICIAN.away);
  }

  /** Called by Life once people are placed: draws him if he can be seen, and finds the crystal. */
  draw(visible) {
    for (const m of this.crowd.meshes) m.visible = visible;
    const a = this.agent;
    if (visible) {
      this.crowd.draw([a]);
      this.orb.setFromMatrixPosition(this.crowd.world[this.crowd.index.crystal]);
    } else if (this.out) this.orb.set(a.pos.x, a.pos.y + 1.95 + this.raise * 0.8, a.pos.z);
  }

  // -------------------------------------------------------------- effects
  /** Emit and move the motes. `wind` is [x, z] in m/s. */
  updateMagic(dt, { darkness = 0, fogDensity = 0, wind = [0, 0], scale = 600 } = {}) {
    const m = this.magic, seen = this.camDist < MAGICIAN.sight;
    const L = this.light;
    this.flash = Math.max(0, this.flash - dt * 1.8);
    if (!seen && this.out) { m.clear(); L.power = 0; this.arriving = false; if (this.spell) this.runSpell(0, false); return; }
    m.wind = wind;
    m.uniforms.uScale.value = scale; m.uniforms.uFog.value = fogDensity; m.uniforms.uDay.value = 0.95 * (1 - darkness);
    if (this.out) {
      m.axis.copy(this.agent.pos);
      if (this.arriving) { this.arriving = false; this.puff(); }
      this.glow(dt);
      if (this.spell) this.runSpell(dt, true);
    }
    if (m.count || m.points.visible) m.update(dt);
    const want = this.out ? 2.2 + this.raise * 5 : 0;
    L.power += (want - L.power) * Math.min(1, dt * 5);
    if (L.power < 0.02) L.power = 0;
    L.pulse = L.power * (0.92 + 0.08 * Math.sin(this.life.time * 9)) + this.flash * 9;
    L.color.lerp(_c.set(this.spell ? SPELLS[this.spell.name].light : 0x60e0d0), Math.min(1, dt * 4));
    L.x = this.orb.x; L.y = this.orb.y; L.z = this.orb.z;
    L.distance = 13 + this.flash * 14;
  }

  /** The crystal's halo, and a few motes that drift off as he walks. */
  glow(dt) {
    const r = this.rand, o = this.orb, m = this.magic, c = this.spell ? pickOf(SPELLS[this.spell.name].colors, r) : r() < 0.6 ? TEAL : BLUE;
    this.haloAcc = (this.haloAcc || 0) + dt * 30;
    while (this.haloAcc >= 1) {
      this.haloAcc--;
      // Short-lived overlapping puffs of light at the crystal make a soft, living glow.
      m.emit(o.x, o.y, o.z, 0, 0, 0, c, { life: 0.22, size: 0.42 + this.raise * 0.5 + r() * 0.15, gravity: 0, drag: 0 });
      if (r() < 0.4) m.emit(o.x, o.y, o.z, (r() - 0.5) * 0.7, (r() - 0.3) * 0.7, (r() - 0.5) * 0.7, c, { life: 1.4 + r() * 1.4, size: 0.05 + r() * 0.04, gravity: -0.12, drag: 0.7 });
    }
  }

  puff() {
    const r = this.rand, p = this.agent.pos;
    for (let i = 0; i < 90; i++) {
      const a = r() * TAU, v = 1 + r() * 3;
      this.magic.emit(p.x + Math.cos(a) * 0.3, p.y + r() * 1.9, p.z + Math.sin(a) * 0.3, Math.cos(a) * v, 0.5 + r() * 2.5, Math.sin(a) * v, r() < 0.5 ? TEAL : BLUE, { life: 1 + r() * 1.6, size: 0.08 + r() * 0.08, gravity: 3, drag: 1.2, bounce: 0.35 });
    }
  }

  /** Emission over a spell's course. With `visible` false only the milestones happen. */
  runSpell(dt, visible) {
    const s = this.spell, r = this.rand, m = this.magic, o = this.orb, p = this.agent.pos, cols = SPELLS[s.name].colors;
    const emit = (rate, fn) => { if (!visible) return; this.acc += dt * rate; while (this.acc >= 1) { this.acc--; fn(); } };
    if (s.name === 'embers') {
      // A fountain of sparks: up, over, and bouncing across the snow.
      if (s.t > 0.7 && s.t < 3.7) emit(110, () => {
        const a = r() * TAU, v = r() * 1.9;
        m.emit(o.x, o.y, o.z, Math.cos(a) * v, 3.2 + r() * 2.6, Math.sin(a) * v, pickOf(cols, r), { life: 1.5 + r() * 1.5, size: 0.1 + r() * 0.1, gravity: 9.8, drag: 0.35, bounce: 0.3 + r() * 0.25 });
      });
    } else if (s.name === 'whirl') {
      // Light lifted off the snow and spun round him, then let go.
      if (s.t > 0.4 && s.t < 3.8) emit(95, () => {
        const a = r() * TAU, d = 1 + r() * 0.8;
        m.emit(p.x + Math.cos(a) * d, p.y + 0.05, p.z + Math.sin(a) * d, -Math.sin(a) * 2, 0.4, Math.cos(a) * 2, pickOf(cols, r), { life: 5 + r() * 1.5, size: 0.1 + r() * 0.1, mode: MODE.WHIRL });
      });
      if (s.t > 4.2 && !s.released) { s.released = true; if (visible) { m.release(2.4); this.flash = 0.7; } }
    } else {
      // Light is drawn into the crystal, then thrown up to burst over the roofs.
      if (s.t > 0.4 && s.t < 2.1) emit(80, () => {
        const a = r() * TAU, y = r() * 2 - 1, q = Math.sqrt(1 - y * y), R = 1.4 + r() * 0.6;
        const x = Math.cos(a) * q, z = Math.sin(a) * q;
        m.emit(o.x + x * R, o.y + y * R * 0.8, o.z + z * R, -z * 2.2, 0, x * 2.2, pickOf(cols, r), { life: 2.5, size: 0.1 + r() * 0.08, mode: MODE.GATHER });
      });
      if (s.t > 2.4 && !s.thrown) {
        s.thrown = true;
        if (visible) { m.emit(o.x, o.y, o.z, (r() - 0.5) * 2, 19, (r() - 0.5) * 2, cols[0], { life: 4, size: 0.6, gravity: 9.8, mode: MODE.STAR }); this.flash = 0.5; }
      }
      // Sparks shed behind the bolt.
      if (s.thrown) for (let i = 0; i < m.count; i++) if (m.mode[i] === MODE.STAR) {
        const k = i * 3;
        emit(90, () => m.emit(m.pos[k], m.pos[k + 1], m.pos[k + 2], (r() - 0.5) * 0.8, m.vel[k + 1] * 0.15, (r() - 0.5) * 0.8, pickOf(cols, r), { life: 0.6 + r() * 0.7, size: 0.18 + r() * 0.14, gravity: 3, drag: 1 }));
        break;
      }
    }
  }

  /** The star breaks: an even shell of sparks, slowed by the air and falling. */
  burst(x, y, z) {
    const r = this.rand, cols = SPELLS.star.colors;
    for (let i = 0; i < 190; i++) {
      const a = r() * TAU, u = r() * 2 - 1, q = Math.sqrt(1 - u * u), v = 6 + r() * 3;
      this.magic.emit(x, y, z, Math.cos(a) * q * v, u * v, Math.sin(a) * q * v, i % 7 ? pickOf(cols, r) : GOLD, { life: 1.6 + r() * 1.8, size: 0.32 + r() * 0.28, gravity: 2.4, drag: 1.2 });
    }
    this.magic.emit(x, y, z, 0, 0, 0, cols[0], { life: 0.5, size: 5, gravity: 0 });
    this.on.burst(this.camDist);
  }
}

const _c = new THREE.Color(), _q = new THREE.Quaternion(), _r = new THREE.Quaternion(), _e = new THREE.Euler();
const pickOf = (arr, r) => arr[Math.floor(r() * arr.length)];
function turn(cur, want, step) {
  const d = Math.atan2(Math.sin(want - cur), Math.cos(want - cur));
  return cur + THREE.MathUtils.clamp(d, -step, step);
}
