import * as THREE from 'three';

// Low-poly articulated figures drawn with one InstancedMesh per body part, so
// hundreds of villagers and animals cost a few dozen draw calls. Each agent
// supplies a pose (part -> [rx, ry, rz]) and per-part colours every frame.

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const ZERO = [0, 0, 0];

/** Box geometry whose pivot (origin) sits at `pivotAt` within the box: e.g. [0, 1, 0] = top centre. */
export function pivotBox(w, h, d, ox = 0, oy = 0, oz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(ox, oy, oz);
  return g;
}

export class Crowd {
  /**
   * parts: [{ name, geo, parent, pivot: [x,y,z] }] — parents must come first.
   */
  constructor(scene, parts, max, { shadows = true, smooth = false } = {}) {
    this.parts = parts;
    this.index = Object.fromEntries(parts.map((p, i) => [p.name, i]));
    this.max = max;
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, flatShading: !smooth });
    this.meshes = parts.map((p) => {
      const mesh = new THREE.InstancedMesh(p.geo, mat, max);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, new THREE.Color(1, 1, 1));
      mesh.count = 0;
      mesh.castShadow = shadows;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      return mesh;
    });
    this.parentIdx = parts.map((p) => (p.parent ? this.index[p.parent] : -1));
    this.world = parts.map(() => new THREE.Matrix4());
  }

  /** Draw the given agents (already filtered to the visible ones). */
  draw(agents) {
    const n = Math.min(agents.length, this.max);
    const parts = this.parts;
    for (let a = 0; a < n; a++) {
      const ag = agents[a];
      _q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, ag.yaw);
      _s.setScalar(ag.size || 1);
      const root = _m.compose(ag.pos, _q, _s);
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        const parent = this.parentIdx[i] >= 0 ? this.world[this.parentIdx[i]] : root;
        const r = (ag.pose && ag.pose[part.name]) || ZERO;
        _e.set(r[0], r[1], r[2], 'YXZ');
        _q.setFromEuler(_e);
        _p.set(part.pivot[0], part.pivot[1], part.pivot[2]);
        const hide = ag.hidden && ag.hidden.has(part.name);
        _s.setScalar(hide ? 0 : 1);
        this.world[i].compose(_p, _q, _s).premultiply(parent);
        this.meshes[i].setMatrixAt(a, this.world[i]);
        this.meshes[i].setColorAt(a, ag.colors[i] || ag.colors.default);
      }
    }
    for (const mesh of this.meshes) {
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
}

// ---------------- body plans ----------------

/** Tapered cylinder (elliptical when sx != sz) whose origin is the pivot. */
export function pivotCyl(rTop, rBot, h, ox = 0, oy = 0, oz = 0, { sx = 1, sz = 1, seg = 10, open = false, theta = [0, Math.PI * 2] } = {}) {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open, theta[0], theta[1]);
  g.scale(sx, 1, sz);
  g.translate(ox, oy, oz);
  return g;
}

/** Ellipsoid (or a cap of one, with thetaLen < PI) centred at (ox, oy, oz). */
export function pivotBall(rx, ry, rz, ox = 0, oy = 0, oz = 0, thetaLen = Math.PI, seg = 12, faceGap = 0) {
  // faceGap (radians) leaves an opening facing +Z, for hoods.
  const g = new THREE.SphereGeometry(1, seg, Math.max(4, Math.round(seg * 0.7)), Math.PI / 2 + faceGap, Math.PI * 2 - faceGap * 2, 0, thetaLen);
  g.scale(rx, ry, rz);
  g.translate(ox, oy, oz);
  return g;
}

/** Rounded limb hanging down from its pivot: total length `len`, radius r. */
function limb(r, len, ox = 0, oz = 0) {
  const g = new THREE.CapsuleGeometry(r, Math.max(0.01, len - r * 2), 3, 8);
  g.translate(ox, -len / 2, oz);
  return g;
}

/**
 * Human figure. Parts after `skirt` are equipment that most people keep
 * hidden: knights show helm, sword and shield; archers show bow and quiver.
 */
export function humanParts() {
  return [
    { name: 'pelvis', parent: null, pivot: [0, 0.95, 0], geo: pivotCyl(0.17, 0.18, 0.18, 0, 0, 0, { sz: 0.66 }) },
    { name: 'torso', parent: 'pelvis', pivot: [0, 0.05, 0], geo: torsoGeometry() },
    { name: 'mantle', parent: 'torso', pivot: [0, 0.5, 0], geo: pivotCyl(0.13, 0.27, 0.17, 0, 0, 0, { sz: 0.72, seg: 12 }) },
    { name: 'cloak', parent: 'torso', pivot: [0, 0.52, 0], geo: pivotCyl(0.24, 0.36, 1.0, 0, -0.5, -0.01, { sz: 0.7, open: true, seg: 12, theta: [Math.PI * 0.55, Math.PI * 0.9] }) },
    { name: 'head', parent: 'torso', pivot: [0, 0.58, 0], geo: headGeometry() },
    { name: 'hair', parent: 'head', pivot: [0, 0.14, -0.01], geo: pivotBall(0.122, 0.14, 0.132, 0, 0, 0, Math.PI * 0.56) },
    { name: 'hood', parent: 'head', pivot: [0, 0.13, -0.015], geo: hoodGeometry() },
    { name: 'beard', parent: 'head', pivot: [0, 0.06, 0.08], geo: pivotBall(0.085, 0.1, 0.05, 0, -0.04, 0.01) },
    { name: 'armL', parent: 'torso', pivot: [0.25, 0.49, 0], geo: limb(0.065, 0.34) },
    { name: 'foreL', parent: 'armL', pivot: [0, -0.32, 0], geo: limb(0.056, 0.31) },
    { name: 'handL', parent: 'foreL', pivot: [0, -0.3, 0], geo: pivotBall(0.045, 0.06, 0.05, 0, -0.04, 0) },
    { name: 'armR', parent: 'torso', pivot: [-0.25, 0.49, 0], geo: limb(0.065, 0.34) },
    { name: 'foreR', parent: 'armR', pivot: [0, -0.32, 0], geo: limb(0.056, 0.31) },
    { name: 'handR', parent: 'foreR', pivot: [0, -0.3, 0], geo: pivotBall(0.045, 0.06, 0.05, 0, -0.04, 0) },
    { name: 'tool', parent: 'handR', pivot: [0, -0.06, 0], geo: axeGeometry() },
    { name: 'legL', parent: 'pelvis', pivot: [0.095, -0.03, 0], geo: limb(0.082, 0.47) },
    { name: 'shinL', parent: 'legL', pivot: [0, -0.44, 0], geo: bootGeometry() },
    { name: 'legR', parent: 'pelvis', pivot: [-0.095, -0.03, 0], geo: limb(0.082, 0.47) },
    { name: 'shinR', parent: 'legR', pivot: [0, -0.44, 0], geo: bootGeometry() },
    { name: 'skirt', parent: 'pelvis', pivot: [0, 0.04, 0], geo: skirtGeometry() },
    { name: 'helm', parent: 'head', pivot: [0, 0.13, 0], geo: helmGeometry() },
    { name: 'sword', parent: 'handR', pivot: [0, -0.05, 0], geo: swordGeometry() },
    { name: 'shield', parent: 'foreL', pivot: [0.07, -0.16, 0], geo: shieldGeometry() },
    { name: 'bow', parent: 'handL', pivot: [0, -0.04, 0.02], geo: bowGeometry() },
    { name: 'quiver', parent: 'torso', pivot: [0.05, 0.3, -0.15], geo: quiverGeometry() },
    { name: 'rod', parent: 'handR', pivot: [0, -0.05, 0.02], geo: rodGeometry() },
    { name: 'longrod', parent: 'handR', pivot: [0, -0.05, 0.02], geo: longRodGeometry() },
    { name: 'shovel', parent: 'handR', pivot: [0, -0.05, 0], geo: shovelGeometry() },
    { name: 'broom', parent: 'handR', pivot: [0, -0.05, 0], geo: broomGeometry() },
    { name: 'bundle', parent: 'torso', pivot: [0, 0.22, 0.26], geo: bundleGeometry() },
    { name: 'snowball', parent: 'handR', pivot: [0, -0.08, 0], geo: pivotBall(0.06, 0.06, 0.06, 0, 0, 0, Math.PI, 8) },
  ];
}

/** Which equipment parts a role shows; everything else in EQUIPMENT stays hidden. */
export const EQUIPMENT = ['helm', 'sword', 'shield', 'bow', 'quiver', 'rod', 'longrod', 'shovel', 'broom', 'bundle', 'snowball'];

function torsoGeometry() {
  // Broad at the shoulders, narrower at the waist, rounded over the top.
  const body = pivotCyl(0.215, 0.175, 0.5, 0, 0.25, 0, { sz: 0.62, seg: 12 });
  const shoulders = pivotBall(0.215, 0.08, 0.134, 0, 0.5, 0, Math.PI / 2);
  return mergeSimple([body, shoulders]);
}

function headGeometry() {
  const skull = pivotBall(0.11, 0.135, 0.12, 0, 0.13, 0);
  const nose = pivotBall(0.022, 0.035, 0.03, 0, 0.11, 0.115, Math.PI, 6);
  const neck = pivotCyl(0.055, 0.06, 0.08, 0, 0.0, 0, { seg: 8 });
  return mergeSimple([skull, nose, neck]);
}

function hoodGeometry() {
  const hood = pivotBall(0.145, 0.165, 0.155, 0, 0, -0.005, Math.PI * 0.72, 14, 0.85);
  const drape = pivotCyl(0.13, 0.17, 0.14, 0, -0.1, -0.03, { sz: 0.9, open: true, seg: 12, theta: [Math.PI * 0.6, Math.PI * 0.8] });
  return mergeSimple([hood, drape]);
}

function bootGeometry() {
  const shin = limb(0.072, 0.44, 0, 0.005);
  const foot = pivotBall(0.07, 0.05, 0.125, 0, -0.42, 0.045, Math.PI, 8);
  return mergeSimple([shin, foot]);
}

function helmGeometry() {
  const cap = pivotBall(0.135, 0.15, 0.145, 0, 0.01, 0, Math.PI * 0.47);
  const rim = pivotCyl(0.14, 0.142, 0.03, 0, 0.02, 0, { sz: 1.07, seg: 12 });
  const nasal = pivotBox(0.025, 0.1, 0.02, 0, -0.02, 0.148);
  const spike = new THREE.ConeGeometry(0.03, 0.08, 6);
  spike.translate(0, 0.17, 0);
  return mergeSimple([cap, rim, nasal, spike]);
}

function swordGeometry() {
  const grip = pivotBox(0.03, 0.12, 0.03, 0, 0.02, 0);
  const pommel = pivotBall(0.028, 0.028, 0.028, 0, 0.09, 0, Math.PI, 6);
  const guard = pivotBox(0.2, 0.03, 0.04, 0, -0.05, 0);
  const blade = pivotBox(0.05, 0.72, 0.012, 0, -0.42, 0);
  const tip = new THREE.ConeGeometry(0.025, 0.08, 4);
  tip.rotateX(Math.PI);
  tip.scale(1, 1, 0.25);
  tip.translate(0, -0.82, 0);
  return mergeSimple([grip, pommel, guard, blade, tip]);
}

function shieldGeometry() {
  const disc = new THREE.CylinderGeometry(0.3, 0.3, 0.035, 16);
  disc.rotateZ(Math.PI / 2);
  const boss = pivotBall(0.02, 0.07, 0.07, 0.02, 0, 0, Math.PI, 8);
  boss.rotateZ(0); // the boss bulges outward (+X)
  const rim = new THREE.TorusGeometry(0.3, 0.015, 4, 16);
  rim.rotateY(Math.PI / 2);
  return mergeSimple([disc, boss, rim]);
}

function bowGeometry() {
  const R = 0.62, half = Math.PI * 0.32;
  const limbs = new THREE.TorusGeometry(R, 0.016, 5, 14, half * 2);
  limbs.rotateZ(-half); // centre the arc on +X
  limbs.rotateY(-Math.PI / 2); // arc now bulges toward +Z, in the Y-Z plane
  limbs.translate(0, 0, -R + 0.02);
  const chord = 2 * R * Math.sin(half);
  const string = pivotBox(0.006, chord, 0.006, 0, 0, -R + 0.02 + R * Math.cos(half));
  return mergeSimple([limbs, string]);
}

function rodGeometry() {
  // A short ice-fishing rod pointing forward and down from the fist, with a reel.
  const pole = pivotCyl(0.008, 0.014, 0.75, 0, 0.3, 0, { seg: 5 });
  pole.rotateX(Math.PI / 2 + 0.35);
  const reel = pivotCyl(0.03, 0.03, 0.03, 0, 0, 0.05, { seg: 8 });
  reel.rotateZ(Math.PI / 2);
  const line = pivotBox(0.003, 0.6, 0.003, 0, -0.53, 0.63);
  return mergeSimple([pole, reel, line]);
}

function longRodGeometry() {
  // A river rod held out over the water at about 35 degrees, line hanging from
  // the tip. Angles are set for the seated fishing pose (hand frame tipped
  // about 0.73 rad forward from upright).
  const pole = pivotCyl(0.006, 0.018, 2.6, 0, 1.3, 0, { seg: 5 });
  pole.rotateX(1.69);
  const reel = pivotCyl(0.035, 0.035, 0.035, 0, 0, 0.12, { seg: 8 });
  reel.rotateZ(Math.PI / 2);
  const line = pivotBox(0.003, 2.0, 0.003, 0, -1.0, 0);
  line.rotateX(0.73);
  line.translate(0, 2.6 * Math.cos(1.69), 2.6 * Math.sin(1.69));
  return mergeSimple([pole, reel, line]);
}

function quiverGeometry() {
  const tube = pivotCyl(0.065, 0.055, 0.52, 0, 0, 0, { seg: 8 });
  const bits = [tube];
  for (let i = 0; i < 4; i++) bits.push(pivotBox(0.012, 0.12, 0.05, (i - 1.5) * 0.025, 0.31, (i % 2) * 0.02 - 0.01));
  const g = mergeSimple(bits);
  g.rotateZ(-0.35);
  return g;
}

function skirtGeometry() {
  const g = new THREE.CylinderGeometry(0.21, 0.32, 0.7, 8, 1, true);
  g.translate(0, -0.35, 0);
  return g;
}

function shovelGeometry() {
  // A wooden snow shovel: long handle down from the fist, broad flat blade.
  const handle = new THREE.BoxGeometry(0.04, 1.1, 0.04);
  handle.translate(0, -0.35, 0);
  const blade = new THREE.BoxGeometry(0.34, 0.32, 0.03);
  blade.translate(0, -1.02, 0.03);
  return mergeSimple([handle, blade]);
}

function broomGeometry() {
  const handle = new THREE.BoxGeometry(0.035, 1.05, 0.035);
  handle.translate(0, -0.3, 0);
  const twigs = pivotCyl(0.04, 0.12, 0.38, 0, -1.0, 0, { seg: 6 });
  return mergeSimple([handle, twigs]);
}

function bundleGeometry() {
  // An armful of split logs carried across the chest: two rows lying side to side.
  const logs = [];
  for (const [y, z] of [[0, 0], [0, 0.09], [0, 0.18], [0.085, 0.045], [0.085, 0.135]]) {
    const l = pivotCyl(0.045, 0.045, 0.5, 0, 0, 0, { seg: 6 });
    l.rotateZ(Math.PI / 2);
    l.translate(0, y, z);
    logs.push(l);
  }
  return mergeSimple(logs);
}

function axeGeometry() {
  const handle = new THREE.BoxGeometry(0.05, 0.85, 0.05);
  handle.translate(0, 0.25, 0.0);
  const head = new THREE.BoxGeometry(0.04, 0.16, 0.22);
  head.translate(0, 0.6, 0.1);
  return mergeSimple([handle, head]);
}

/**
 * Freeze a figure in one pose as a single geometry (in the figure's own frame,
 * feet at the origin, facing +Z): for statues. `hidden` parts are left out.
 */
export function posedGeometry(parts, pose = {}, hidden = new Set()) {
  const index = Object.fromEntries(parts.map((p, i) => [p.name, i]));
  const world = [];
  const geos = [];
  parts.forEach((p, i) => {
    const r = pose[p.name] || ZERO;
    _e.set(r[0], r[1], r[2], 'YXZ');
    _q.setFromEuler(_e);
    const m = new THREE.Matrix4().compose(_p.set(p.pivot[0], p.pivot[1], p.pivot[2]), _q, _s.set(1, 1, 1));
    if (p.parent) m.premultiply(world[index[p.parent]]);
    world[i] = m;
    if (!hidden.has(p.name)) geos.push(p.geo.clone().applyMatrix4(m));
  });
  const g = mergeSimple(geos);
  g.userData.joints = Object.fromEntries(parts.map((p, i) => [p.name, world[i]]));
  return g;
}

export function mergeSimple(geos) {
  const pos = [], nor = [], idx = [];
  let off = 0;
  for (const g of geos) {
    const p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(g.index.getX(i) + off);
    else for (let i = 0; i < p.count; i++) idx.push(i + off);
    off += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setIndex(idx);
  return out;
}

/** Four-legged animal. Dimensions in metres for size = 1. */
export function quadrupedParts(o) {
  const {
    bodyL = 1.2, bodyH = 0.5, bodyW = 0.4, legH = 0.8, legW = 0.1,
    neckL = 0.55, neckW = 0.2, headL = 0.4, headH = 0.22, headW = 0.2,
    tailL = 0.15, ears = true, antlers = null, mane = false, tuft = false,
  } = o;
  const y = legH + bodyH / 2;
  const legLen = legH + bodyH * 0.15;
  const parts = [
    { name: 'body', parent: null, pivot: [0, y, 0], geo: bodyGeometry(bodyL, bodyH, bodyW) },
    { name: 'neck', parent: 'body', pivot: [0, bodyH * 0.2, bodyL * 0.42], geo: neckGeometry(neckL, neckW) },
    { name: 'head', parent: 'neck', pivot: [0, neckL, 0], geo: snoutGeometry(headL, headH, headW) },
    { name: 'tail', parent: 'body', pivot: [0, bodyH * 0.35, -bodyL / 2], geo: tailGeometry(tailL, tuft || mane, mane ? 1.05 : 0) },
  ];
  if (ears) {
    for (const [n, s] of [['earL', 1], ['earR', -1]]) {
      const ear = pivotCyl(0, 0.032, 0.14, 0, 0.07, 0, { sz: 0.55, seg: 6 });
      ear.rotateZ(-s * 0.25);
      ear.translate(s * 0.015, 0, 0);
      parts.push({ name: n, parent: 'head', pivot: [s * headW * 0.32, headH * 0.38, -headL * 0.02], geo: ear });
    }
  }
  if (antlers) parts.push({ name: 'antlers', parent: 'head', pivot: [0, headH * 0.4, -0.02], geo: antlerGeometry(antlers) });
  if (mane) {
    // A crest of hair down the back of the neck, thick at the poll.
    const crest = pivotCyl(0.05, 0.035, neckL * 1.02, 0, neckL / 2, 0, { sz: 1.9, seg: 8 });
    parts.push({ name: 'mane', parent: 'neck', pivot: [0, 0, -neckW * 0.42], geo: crest });
  }
  for (const [n, x, z] of [['legFL', 1, 1], ['legFR', -1, 1], ['legBL', 1, -1], ['legBR', -1, -1]]) {
    parts.push({ name: n, parent: 'body', pivot: [x * (bodyW / 2 - legW * 0.6), -bodyH * 0.3, z * (bodyL / 2 - legW * 1.3)], geo: legGeometry(legLen, legW, z < 0, bodyH * 0.32) });
  }
  return parts;
}

/** A barrel of a body: a long ellipsoid with a deeper chest and a round rump. */
function bodyGeometry(L, H, W) {
  const barrel = pivotBall(W * 0.47, H * 0.46, L * 0.5, 0, 0, 0, Math.PI, 16);
  const chest = pivotBall(W * 0.5, H * 0.52, L * 0.22, 0, H * 0.02, L * 0.29, Math.PI, 12);
  const withers = pivotBall(W * 0.34, H * 0.3, L * 0.16, 0, H * 0.28, L * 0.3, Math.PI, 10);
  const rump = pivotBall(W * 0.53, H * 0.5, L * 0.24, 0, H * 0.06, -L * 0.28, Math.PI, 12);
  return mergeSimple([barrel, chest, withers, rump]);
}

/** A neck rising from its pivot: deep where it meets the chest, slimmer at the throat. */
function neckGeometry(L, W) {
  const neck = pivotCyl(W * 0.4, W * 0.56, L, 0, L / 2, 0, { sz: 1.25, seg: 10 });
  const base = pivotBall(W * 0.56, W * 0.5, W * 0.7, 0, 0, 0, Math.PI, 10);
  const poll = pivotBall(W * 0.42, W * 0.36, W * 0.5, 0, L, 0, Math.PI, 10);
  return mergeSimple([neck, base, poll]);
}

/** A skull tapering into a muzzle, pointing forward (+Z) from the neck. */
function snoutGeometry(L, H, W) {
  const skull = pivotBall(W * 0.5, H * 0.52, L * 0.3, 0, 0, L * 0.08, Math.PI, 12);
  const muzzle = pivotCyl(H * 0.3, H * 0.44, L * 0.62, 0, 0, 0, { sx: W / H, seg: 10 });
  muzzle.rotateX(Math.PI / 2);
  muzzle.translate(0, -H * 0.08, L * 0.42);
  const nose = pivotBall(W * 0.36, H * 0.3, L * 0.13, 0, -H * 0.1, L * 0.72, Math.PI, 10);
  const jaw = pivotBall(W * 0.42, H * 0.3, L * 0.24, 0, -H * 0.22, L * 0.18, Math.PI, 10);
  return mergeSimple([skull, muzzle, nose, jaw]);
}

/** A tail trailing back (-Z) from its root: a hairy switch for horses, a brush or a stub for the rest. `hang` lets it down (radians). */
function tailGeometry(L, hairy, hang = 0) {
  const tail = pivotCyl(hairy ? 0.09 : 0.025, hairy ? 0.05 : 0.045, L, 0, -L / 2, 0, { seg: 8 });
  tail.rotateX(Math.PI / 2);
  const tip = pivotBall(hairy ? 0.09 : 0.035, hairy ? 0.09 : 0.035, hairy ? 0.06 : 0.04, 0, 0, -L, Math.PI, 8);
  const g = mergeSimple([tail, tip]);
  if (hang) g.rotateX(-hang);
  return g;
}

/**
 * A leg hanging from the hip or shoulder: the muscled upper part reaches `up`
 * metres back into the body so it blends in, then a slim shank, a fetlock and
 * a hoof or paw.
 */
function legGeometry(len, w, hind, up) {
  const upLen = len * 0.42, back = hind ? -w * 0.2 : 0, r0 = w * (hind ? 1.05 : 0.88);
  const upper = pivotCyl(r0, w * 0.5, up + upLen, 0, (up - upLen) / 2, back, { sz: 1.3, seg: 10 });
  const top = pivotBall(r0, w * 0.7, r0 * 1.3, 0, up, back, Math.PI, 10);
  const shank = pivotCyl(w * 0.4, w * 0.47, len - upLen - w * 0.4, 0, -(upLen + len - w * 0.4) / 2, 0, { sz: 1.15, seg: 8 });
  const fetlock = pivotBall(w * 0.44, w * 0.42, w * 0.48, 0, -len + w * 0.55, 0, Math.PI, 8);
  const hoof = pivotCyl(w * 0.42, w * 0.52, w * 0.36, 0, -len + w * 0.18, w * 0.05, { seg: 8 });
  return mergeSimple([upper, top, shank, fetlock, hoof]);
}

function antlerGeometry(kind) {
  const bits = [];
  // Round tines: a tapered cylinder of length h, rotated and moved like the old boxes.
  const add = (w, h, d, x, y, z, rz, rx = 0) => {
    const r = Math.min(w, d) / 2;
    const g = new THREE.CylinderGeometry(r * 0.6, r, h, 6);
    g.rotateX(rx);
    g.rotateZ(rz);
    g.translate(x, y, z);
    bits.push(g);
  };
  if (kind === 'horns') {
    for (const s of [1, -1]) add(0.05, 0.25, 0.05, s * 0.07, 0.1, -0.05, -s * 0.3, -0.6);
  } else {
    const big = kind === 'elk';
    const k = big ? 1.5 : 1;
    for (const s of [1, -1]) {
      add(0.04 * k, 0.45 * k, 0.04 * k, s * 0.15 * k, 0.2 * k, -0.05, -s * 0.5);
      add(0.035 * k, 0.3 * k, 0.035 * k, s * 0.3 * k, 0.42 * k, 0.0, -s * 0.15);
      add(0.03 * k, 0.22 * k, 0.03 * k, s * 0.2 * k, 0.4 * k, 0.08, s * 0.3, 0.5);
      if (big) {
        // The elk's broad palm, flattened.
        bits.push(pivotBall(0.14, 0.03, 0.12, s * 0.42, 0.62, -0.02, Math.PI, 8));
      }
    }
  }
  return mergeSimple(bits);
}

export function chickenParts() {
  return [
    { name: 'body', parent: null, pivot: [0, 0.24, 0], geo: mergeSimple([pivotBall(0.1, 0.1, 0.15), pivotBall(0.08, 0.08, 0.06, 0, 0.03, 0.09, Math.PI, 10)]) },
    { name: 'tail', parent: 'body', pivot: [0, 0.06, -0.13], geo: pivotBall(0.03, 0.09, 0.06, 0, 0.06, -0.03, Math.PI, 8) },
    { name: 'head', parent: 'body', pivot: [0, 0.08, 0.12], geo: mergeSimple([pivotBall(0.05, 0.06, 0.055, 0, 0.07, 0.02, Math.PI, 10), pivotCyl(0.035, 0.045, 0.08, 0, 0.01, 0.0, { seg: 8 })]) },
    { name: 'beak', parent: 'head', pivot: [0, 0.07, 0.07], geo: (() => { const g = new THREE.ConeGeometry(0.018, 0.05, 6); g.rotateX(Math.PI / 2); g.translate(0, 0, 0.02); return g; })() },
    { name: 'comb', parent: 'head', pivot: [0, 0.13, 0.02], geo: pivotBall(0.012, 0.03, 0.04, 0, 0.015, 0, Math.PI, 8) },
    { name: 'legL', parent: 'body', pivot: [0.05, -0.08, 0], geo: pivotCyl(0.012, 0.012, 0.16, 0, -0.08, 0, { seg: 5 }) },
    { name: 'legR', parent: 'body', pivot: [-0.05, -0.08, 0], geo: pivotCyl(0.012, 0.012, 0.16, 0, -0.08, 0, { seg: 5 }) },
  ];
}

export function rabbitParts() {
  return [
    { name: 'body', parent: null, pivot: [0, 0.16, 0], geo: mergeSimple([pivotBall(0.08, 0.08, 0.14), pivotBall(0.09, 0.09, 0.09, 0, 0.01, -0.06, Math.PI, 10)]) },
    { name: 'head', parent: 'body', pivot: [0, 0.06, 0.13], geo: pivotBall(0.06, 0.06, 0.07, 0, 0.04, 0.04, Math.PI, 10) },
    { name: 'earL', parent: 'head', pivot: [0.03, 0.1, 0.02], geo: pivotBall(0.017, 0.07, 0.012, 0, 0.07, 0, Math.PI, 6) },
    { name: 'earR', parent: 'head', pivot: [-0.03, 0.1, 0.02], geo: pivotBall(0.017, 0.07, 0.012, 0, 0.07, 0, Math.PI, 6) },
    { name: 'tail', parent: 'body', pivot: [0, 0.03, -0.15], geo: pivotBall(0.035, 0.035, 0.03, 0, 0, 0, Math.PI, 8) },
    { name: 'legB', parent: 'body', pivot: [0, -0.04, -0.08], geo: mergeSimple([pivotBall(0.04, 0.05, 0.08, 0.055, -0.05, 0, Math.PI, 8), pivotBall(0.04, 0.05, 0.08, -0.055, -0.05, 0, Math.PI, 8)]) },
    { name: 'legF', parent: 'body', pivot: [0, -0.05, 0.1], geo: mergeSimple([pivotCyl(0.018, 0.018, 0.1, 0.035, -0.05, 0, { seg: 6 }), pivotCyl(0.018, 0.018, 0.1, -0.035, -0.05, 0, { seg: 6 })]) },
  ];
}
