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
  constructor(scene, parts, max, { shadows = true } = {}) {
    this.parts = parts;
    this.index = Object.fromEntries(parts.map((p, i) => [p.name, i]));
    this.max = max;
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, flatShading: true });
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

export function humanParts() {
  return [
    { name: 'pelvis', parent: null, pivot: [0, 0.95, 0], geo: pivotBox(0.36, 0.14, 0.22, 0, 0, 0) },
    { name: 'torso', parent: 'pelvis', pivot: [0, 0.05, 0], geo: pivotBox(0.4, 0.56, 0.24, 0, 0.28, 0) },
    { name: 'mantle', parent: 'torso', pivot: [0, 0.5, 0], geo: pivotBox(0.54, 0.18, 0.34, 0, 0, 0) },
    { name: 'cloak', parent: 'torso', pivot: [0, 0.52, -0.15], geo: pivotBox(0.5, 1.0, 0.05, 0, -0.5, 0) },
    { name: 'head', parent: 'torso', pivot: [0, 0.58, 0], geo: pivotBox(0.22, 0.26, 0.24, 0, 0.13, 0) },
    { name: 'hair', parent: 'head', pivot: [0, 0.2, -0.02], geo: pivotBox(0.25, 0.14, 0.27, 0, 0.02, 0) },
    { name: 'hood', parent: 'head', pivot: [0, 0.13, -0.02], geo: pivotBox(0.29, 0.32, 0.3, 0, 0.02, -0.01) },
    { name: 'beard', parent: 'head', pivot: [0, 0.04, 0.11], geo: pivotBox(0.2, 0.16, 0.06, 0, -0.03, 0) },
    { name: 'armL', parent: 'torso', pivot: [0.26, 0.5, 0], geo: pivotBox(0.12, 0.34, 0.13, 0, -0.17, 0) },
    { name: 'foreL', parent: 'armL', pivot: [0, -0.33, 0], geo: pivotBox(0.11, 0.3, 0.12, 0, -0.15, 0) },
    { name: 'handL', parent: 'foreL', pivot: [0, -0.3, 0], geo: pivotBox(0.09, 0.11, 0.1, 0, -0.05, 0) },
    { name: 'armR', parent: 'torso', pivot: [-0.26, 0.5, 0], geo: pivotBox(0.12, 0.34, 0.13, 0, -0.17, 0) },
    { name: 'foreR', parent: 'armR', pivot: [0, -0.33, 0], geo: pivotBox(0.11, 0.3, 0.12, 0, -0.15, 0) },
    { name: 'handR', parent: 'foreR', pivot: [0, -0.3, 0], geo: pivotBox(0.09, 0.11, 0.1, 0, -0.05, 0) },
    { name: 'tool', parent: 'handR', pivot: [0, -0.06, 0], geo: axeGeometry() },
    { name: 'legL', parent: 'pelvis', pivot: [0.1, -0.03, 0], geo: pivotBox(0.15, 0.46, 0.17, 0, -0.23, 0) },
    { name: 'shinL', parent: 'legL', pivot: [0, -0.45, 0], geo: pivotBox(0.14, 0.47, 0.16, 0, -0.21, 0.02) },
    { name: 'legR', parent: 'pelvis', pivot: [-0.1, -0.03, 0], geo: pivotBox(0.15, 0.46, 0.17, 0, -0.23, 0) },
    { name: 'shinR', parent: 'legR', pivot: [0, -0.45, 0], geo: pivotBox(0.14, 0.47, 0.16, 0, -0.21, 0.02) },
    { name: 'skirt', parent: 'pelvis', pivot: [0, 0.04, 0], geo: skirtGeometry() },
  ];
}

function skirtGeometry() {
  const g = new THREE.CylinderGeometry(0.21, 0.32, 0.7, 8, 1, true);
  g.translate(0, -0.35, 0);
  return g;
}

function axeGeometry() {
  const handle = new THREE.BoxGeometry(0.05, 0.85, 0.05);
  handle.translate(0, 0.25, 0.0);
  const head = new THREE.BoxGeometry(0.04, 0.16, 0.22);
  head.translate(0, 0.6, 0.1);
  return mergeSimple([handle, head]);
}

function mergeSimple(geos) {
  const pos = [], nor = [], idx = [];
  let off = 0;
  for (const g of geos) {
    const p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); }
    for (let i = 0; i < g.index.count; i++) idx.push(g.index.getX(i) + off);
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
    tailL = 0.15, ears = true, antlers = null, mane = false,
  } = o;
  const y = legH + bodyH / 2;
  const parts = [
    { name: 'body', parent: null, pivot: [0, y, 0], geo: pivotBox(bodyW, bodyH, bodyL) },
    { name: 'neck', parent: 'body', pivot: [0, bodyH * 0.2, bodyL * 0.42], geo: pivotBox(neckW, neckL, neckW * 1.1, 0, neckL / 2, 0) },
    { name: 'head', parent: 'neck', pivot: [0, neckL, 0], geo: pivotBox(headW, headH, headL, 0, 0, headL * 0.35) },
    { name: 'tail', parent: 'body', pivot: [0, bodyH * 0.35, -bodyL / 2], geo: pivotBox(0.07, 0.07, tailL, 0, 0, -tailL / 2) },
  ];
  if (ears) {
    parts.push({ name: 'earL', parent: 'head', pivot: [headW * 0.35, headH * 0.5, 0], geo: pivotBox(0.05, 0.14, 0.04, 0.02, 0.06, 0) });
    parts.push({ name: 'earR', parent: 'head', pivot: [-headW * 0.35, headH * 0.5, 0], geo: pivotBox(0.05, 0.14, 0.04, -0.02, 0.06, 0) });
  }
  if (antlers) parts.push({ name: 'antlers', parent: 'head', pivot: [0, headH * 0.5, -0.02], geo: antlerGeometry(antlers) });
  if (mane) parts.push({ name: 'mane', parent: 'neck', pivot: [0, 0, -neckW * 0.55], geo: pivotBox(0.06, neckL, 0.1, 0, neckL / 2, 0) });
  for (const [n, x, z] of [['legFL', 1, 1], ['legFR', -1, 1], ['legBL', 1, -1], ['legBR', -1, -1]]) {
    parts.push({ name: n, parent: 'body', pivot: [x * (bodyW / 2 - legW / 2), -bodyH * 0.35, z * (bodyL / 2 - legW)], geo: pivotBox(legW, legH + bodyH * 0.15, legW * 1.1, 0, -(legH + bodyH * 0.15) / 2, 0) });
  }
  return parts;
}

function antlerGeometry(kind) {
  const bits = [];
  const add = (w, h, d, x, y, z, rz, rx = 0) => {
    const g = new THREE.BoxGeometry(w, h, d);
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
      if (big) add(0.18, 0.04, 0.25, s * 0.42, 0.62, -0.02, -s * 0.4);
    }
  }
  return mergeSimple(bits);
}

export function chickenParts() {
  return [
    { name: 'body', parent: null, pivot: [0, 0.24, 0], geo: pivotBox(0.2, 0.2, 0.28) },
    { name: 'tail', parent: 'body', pivot: [0, 0.06, -0.13], geo: pivotBox(0.06, 0.16, 0.1, 0, 0.06, -0.03) },
    { name: 'head', parent: 'body', pivot: [0, 0.08, 0.12], geo: pivotBox(0.1, 0.12, 0.1, 0, 0.07, 0.02) },
    { name: 'beak', parent: 'head', pivot: [0, 0.07, 0.07], geo: pivotBox(0.04, 0.03, 0.05, 0, 0, 0.02) },
    { name: 'comb', parent: 'head', pivot: [0, 0.13, 0.02], geo: pivotBox(0.02, 0.05, 0.07, 0, 0.02, 0) },
    { name: 'legL', parent: 'body', pivot: [0.05, -0.08, 0], geo: pivotBox(0.025, 0.16, 0.025, 0, -0.08, 0) },
    { name: 'legR', parent: 'body', pivot: [-0.05, -0.08, 0], geo: pivotBox(0.025, 0.16, 0.025, 0, -0.08, 0) },
  ];
}

export function rabbitParts() {
  return [
    { name: 'body', parent: null, pivot: [0, 0.16, 0], geo: pivotBox(0.16, 0.16, 0.28) },
    { name: 'head', parent: 'body', pivot: [0, 0.06, 0.13], geo: pivotBox(0.12, 0.12, 0.13, 0, 0.04, 0.04) },
    { name: 'earL', parent: 'head', pivot: [0.03, 0.1, 0.02], geo: pivotBox(0.03, 0.14, 0.025, 0, 0.07, 0) },
    { name: 'earR', parent: 'head', pivot: [-0.03, 0.1, 0.02], geo: pivotBox(0.03, 0.14, 0.025, 0, 0.07, 0) },
    { name: 'tail', parent: 'body', pivot: [0, 0.03, -0.15], geo: pivotBox(0.07, 0.07, 0.05) },
    { name: 'legB', parent: 'body', pivot: [0, -0.04, -0.08], geo: pivotBox(0.17, 0.1, 0.16, 0, -0.05, 0) },
    { name: 'legF', parent: 'body', pivot: [0, -0.05, 0.1], geo: pivotBox(0.12, 0.1, 0.05, 0, -0.05, 0) },
  ];
}
