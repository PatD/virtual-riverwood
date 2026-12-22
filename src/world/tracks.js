import * as THREE from 'three';
import { STREET_WIDTH, PATH_WIDTH, LIFT } from './cobbles.js';

// Footprints, hoofprints and the ruts of wheels and runners, pressed into the
// snow by whoever passes near the visitor and slowly filled in again. All of
// them are one instanced quad whose shader draws the shape and darkens the
// ground already painted beneath it, so they cost a single draw call.

export const KIND = { boot: 0, hoof: 1, paw: 2, rut: 3 };
const LIFE = 270; // seconds until a print has filled in, in still weather
const NEAR = 45, NEAR_CART = 90; // metres from the visitor within which tracks are made
const FLOATS = 12; // per print: x y z yaw | width length slopeX slopeZ | born kind strength -

// How each creature treads: distance between prints, half the width of its
// trail, and the size of a print, in metres.
export const GAITS = {
  human: { kind: 'boot', step: 0.72, side: 0.11, w: 0.14, l: 0.32 },
  horse: { kind: 'hoof', step: 0.62, side: 0.16, w: 0.17, l: 0.18 },
  dog: { kind: 'paw', step: 0.3, side: 0.08, w: 0.09, l: 0.1 },
  deer: { kind: 'hoof', step: 0.5, side: 0.1, w: 0.08, l: 0.11 },
  elk: { kind: 'hoof', step: 0.65, side: 0.14, w: 0.13, l: 0.16 },
  goat: { kind: 'hoof', step: 0.34, side: 0.09, w: 0.07, l: 0.09 },
  fox: { kind: 'paw', step: 0.3, side: 0.05, w: 0.07, l: 0.08 },
};

/** Which ground is paved: returns (x, y) => true on a cobbled street, path or walk. */
export function pavedMap(world, homes = [], walks = []) {
  const cell = 16, grid = new Map();
  const lay = (pts, width) => {
    const half = width / 2 + 0.15;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
      const seg = [ax, ay, bx - ax, by - ay, half * half];
      for (let gx = Math.floor((Math.min(ax, bx) - half) / cell); gx <= Math.floor((Math.max(ax, bx) + half) / cell); gx++)
        for (let gy = Math.floor((Math.min(ay, by) - half) / cell); gy <= Math.floor((Math.max(ay, by) + half) / cell); gy++) {
          const k = gx * 65536 + gy;
          if (!grid.has(k)) grid.set(k, []);
          grid.get(k).push(seg);
        }
    }
  };
  for (const r of world.layout.roads) { const w = STREET_WIDTH[r.t] || PATH_WIDTH[r.t]; if (w) lay(r.pts, w); }
  for (const w of walks) lay(w.pts, w.width);
  for (const h of homes) if (h.road) lay([h.door, h.road], 1.4);
  return (x, y) => {
    for (const [ax, ay, dx, dy, r2] of grid.get(Math.floor(x / cell) * 65536 + Math.floor(y / cell)) || []) {
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      if ((x - ax - dx * t) ** 2 + (y - ay - dy * t) ** 2 < r2) return true;
    }
    return false;
  };
}

export class Tracks {
  /**
   * @param {THREE.Scene} scene
   * @param {object} world
   * @param {(x: number, y: number) => boolean} paved
   * @param {{max?: number}} [o] how many prints are remembered; the oldest make way
   */
  constructor(scene, world, paved, { max = 4000 } = {}) {
    this.world = world;
    this.paved = paved;
    this.max = max;
    this.head = 0; // next slot to write
    this.made = 0;
    this.clock = 0; // seconds of filling in; runs faster in heavy snow
    this.data = new Float32Array(max * FLOATS);
    for (let i = 0; i < max; i++) this.data[i * FLOATS + 8] = -1e6;
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5]), 3));
    geo.setIndex([0, 2, 1, 0, 3, 2]);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, FLOATS).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aPlace', new THREE.InterleavedBufferAttribute(this.buffer, 4, 0));
    geo.setAttribute('aShape', new THREE.InterleavedBufferAttribute(this.buffer, 4, 4));
    geo.setAttribute('aState', new THREE.InterleavedBufferAttribute(this.buffer, 4, 8));
    geo.instanceCount = 0;
    this.uniforms = { uClock: { value: 0 }, uFog: { value: 0 }, uHead: { value: 0 }, uMax: { value: max } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true, depthWrite: false, toneMapped: false,
      // The ground's colour is multiplied by what this draws.
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      vertexShader: /* glsl */ `
        attribute vec4 aPlace, aShape, aState;
        uniform float uClock, uHead, uMax;
        varying vec2 vAt; varying float vKind, vDeep, vDist; varying vec2 vSize;
        void main() {
          float age = (uClock - aState.x) / ${LIFE.toFixed(1)};
          // Prints about to be written over fade first, so none blinks out.
          float slot = mod(uHead - float(gl_InstanceID) - 1.0 + uMax, uMax) / uMax;
          vDeep = aState.z * clamp(1.0 - age, 0.0, 1.0) * (1.0 - smoothstep(0.85, 0.98, slot));
          vKind = aState.y; vSize = aShape.xy; vAt = position.xz * 2.0;
          if (vDeep < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          float c = cos(aPlace.w), s = sin(aPlace.w);
          vec2 q = position.xz * aShape.xy;
          vec2 d = vec2(q.x * c + q.y * s, -q.x * s + q.y * c);
          vec4 mv = viewMatrix * vec4(aPlace.x + d.x, aPlace.y + dot(d, aShape.zw), aPlace.z + d.y, 1.0);
          vDist = -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uFog;
        varying vec2 vAt; varying float vKind, vDeep, vDist; varying vec2 vSize;
        float blob(vec2 p, vec2 c, vec2 r) { return 1.0 - smoothstep(0.72, 1.0, length((p - c) / r)); }
        void main() {
          vec2 p = vAt; // -1..1, toes toward +y
          float k;
          if (vKind < 0.5) k = max(blob(p, vec2(0.0, 0.34), vec2(0.9, 0.62)), blob(p, vec2(0.0, -0.62), vec2(0.7, 0.36))); // sole and heel
          else if (vKind < 1.5) { // a horseshoe, or a cloven print when narrow
            float o = blob(p, vec2(0.0), vec2(0.95));
            float cut = vSize.x < 0.1 ? 1.0 - smoothstep(0.08, 0.2, abs(p.x)) : blob(p, vec2(0.0, -0.45), vec2(0.45, 0.8)) * 0.6;
            k = o * (1.0 - cut);
          } else if (vKind < 2.5) { // pad and four toes
            k = blob(p, vec2(0.0, -0.35), vec2(0.6, 0.5));
            k = max(k, blob(p, vec2(-0.72, 0.15), vec2(0.27, 0.36))); k = max(k, blob(p, vec2(0.72, 0.15), vec2(0.27, 0.36)));
            k = max(k, blob(p, vec2(-0.28, 0.62), vec2(0.27, 0.36))); k = max(k, blob(p, vec2(0.28, 0.62), vec2(0.27, 0.36)));
          } else k = 1.0 - smoothstep(0.55, 1.0, abs(p.x)); // a rut runs on into the next
          float fog = exp(-uFog * uFog * vDist * vDist) * (1.0 - smoothstep(55.0, 85.0, vDist));
          k *= vDeep * fog;
          if (k < 0.01) discard;
          // Pressed snow lies in blue shadow.
          gl_FragColor = vec4(mix(vec3(1.0), vec3(0.56, 0.63, 0.74), k), 1.0);
        }`,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.name = 'tracks';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3; // after the cobbles (1 and 2), before smoke and flames
    scene.add(this.mesh);
    this.gait = new WeakMap(); // creature -> { x, z, left }
    this.dirty = [Infinity, -Infinity];
  }

  /** Press one print at scene (x, z), toes toward (sin yaw, cos yaw). */
  press(kind, x, z, yaw, w, l, strength = 1) {
    const W = this.world, e = 0.3;
    const paved = this.paved(x, -z);
    const i = this.head * FLOATS, d = this.data;
    d[i] = x; d[i + 1] = W.groundAt(x, z) + (paved ? LIFT + 0.012 : 0.012); d[i + 2] = z; d[i + 3] = yaw;
    d[i + 4] = w; d[i + 5] = l;
    d[i + 6] = (W.groundAt(x + e, z) - W.groundAt(x - e, z)) / (2 * e);
    d[i + 7] = (W.groundAt(x, z + e) - W.groundAt(x, z - e)) / (2 * e);
    d[i + 8] = this.clock; d[i + 9] = KIND[kind]; d[i + 10] = strength * (paved ? 0.45 : 1);
    this.dirty[0] = Math.min(this.dirty[0], this.head);
    this.dirty[1] = Math.max(this.dirty[1], this.head);
    this.head = (this.head + 1) % this.max;
    this.made++;
  }

  /** Follow something walking at scene (x, z); each full stride leaves the next print. */
  tread(who, gait, x, z, size = 1, stride = 1) {
    let g = this.gait.get(who);
    if (!g) { this.gait.set(who, { x, z, left: false }); return; }
    const dx = x - g.x, dz = z - g.z, d = Math.hypot(dx, dz), step = gait.step * size * stride;
    if (d < step) return;
    if (d < 3) {
      const s = (g.left ? 1 : -1) * gait.side * size, ux = dx / d, uz = dz / d;
      this.press(gait.kind, x + uz * s, z - ux * s, Math.atan2(ux, uz), gait.w * size, gait.l * size);
    }
    g.x = x; g.z = z; g.left = !g.left;
  }

  /** A pair of wheel ruts or runner grooves behind a carriage. */
  roll(c, x, z, half, width) {
    let g = this.gait.get(c);
    if (!g) { this.gait.set(c, { x, z }); return; }
    const dx = x - g.x, dz = z - g.z, d = Math.hypot(dx, dz);
    if (d < 1.1) return;
    if (d < 3) for (const s of [-half, half]) this.press('rut', (x + g.x) / 2 + (dz / d) * s, (z + g.z) / 2 - (dx / d) * s, Math.atan2(dx, dz), width, d, 0.85);
    g.x = x; g.z = z;
  }

  /**
   * @param {{x: number, z: number, walking: boolean, running: boolean, who: object}} me the visitor
   * @param {object} life
   * @param {object[]} carriages
   */
  update(dt, me, life, carriages, { snow = 0, fogDensity = 0 } = {}) {
    this.clock += dt * (1 + snow * 1.6);
    if (me.walking) this.tread(me.who, GAITS.human, me.x, me.z, 1, me.running ? 1.5 : 1);
    else this.gait.delete(me.who);
    const near = (p, r) => Math.abs(p.x - me.x) < r && Math.abs(p.z - me.z) < r;
    for (const a of life.visibleHumans || []) {
      if ((a.state === 'walk' || a.state === 'run') && near(a.pos, NEAR)) this.tread(a, GAITS.human, a.pos.x, a.pos.z, a.size);
    }
    for (const kind of ['dog', 'deer', 'elk', 'goat', 'fox', 'horse']) for (const a of life.agents[kind] || []) {
      if (!a.hidden.has('*') && near(a.pos, NEAR)) this.tread(a, GAITS[kind], a.pos.x, a.pos.z, a.size || 1);
    }
    for (const c of carriages) {
      const p = c.obj.position;
      if (c.obj.visible && near(p, NEAR_CART)) this.roll(c, p.x, p.z, c.type === 'sleigh' ? 0.62 : 0.82, c.type === 'sleigh' ? 0.11 : 0.09);
    }
    this.uniforms.uClock.value = this.clock;
    this.uniforms.uFog.value = fogDensity;
    this.uniforms.uHead.value = this.head;
    this.upload();
  }

  upload() {
    const [a, b] = this.dirty;
    if (b < a) return;
    this.mesh.geometry.instanceCount = Math.min(this.made, this.max);
    this.buffer.addUpdateRange(a * FLOATS, (b - a + 1) * FLOATS);
    this.buffer.needsUpdate = true;
    this.dirty = [Infinity, -Infinity];
  }
}
