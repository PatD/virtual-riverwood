import * as THREE from 'three';
import { mergeSimple } from './life/rig.js';

// The raven's ring course: a loop of hanging rings above the rooftops, flown
// against the clock. The first ring hangs over the fountain and shows itself to
// anyone in raven form; flying through it starts the timer.

export const RING_R = 7.5; // metres, centre to rim
const GAP = 290; // the most open air between two rings, metres
const EDGE = 70; // metres kept from the fog wall
const CLEAR = 13; // metres from the ring's middle down to the highest roof or treetop beneath it
const GIVE_UP = 600; // seconds

/**
 * Lay the course out through the given places (layout [x, y]), as a loop from
 * `start` and back to it. Returns [{ x, y, h }], h being the scene height.
 * @param {{x: number, y: number}[]} places
 * @param {{topAt: (x: number, y: number) => number, edge: (x: number, y: number) => number}} o
 *   `topAt` is the highest thing within a ring's width; `edge` the distance to the fog wall
 */
export function layCourse(start, places, { topAt, edge }) {
  const inside = (p) => {
    // Too close to the mist: slide in toward the start until it isn't.
    for (let k = 0; k < 40 && edge(p.x, p.y) < EDGE; k++) p = { x: p.x + (start.x - p.x) * 0.05, y: p.y + (start.y - p.y) * 0.05 };
    return p;
  };
  const loop = places.map(inside).filter((p) => Math.hypot(p.x - start.x, p.y - start.y) > 120)
    .sort((a, b) => Math.atan2(a.y - start.y, a.x - start.x) - Math.atan2(b.y - start.y, b.x - start.x));
  // Begin with the place nearest the start, so the first leg is short.
  const first = loop.reduce((b, p, i) => (Math.hypot(p.x - start.x, p.y - start.y) < Math.hypot(loop[b].x - start.x, loop[b].y - start.y) ? i : b), 0);
  const stops = [start, ...loop.slice(first), ...loop.slice(0, first), start];
  const rings = [];
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i], b = stops[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / GAP));
    for (let k = 0; k < n; k++) rings.push(inside({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n }));
  }
  // Rise and dip a little from ring to ring, always clear of what is below.
  return rings.map((p, i) => ({ x: p.x, y: p.y, h: topAt(p.x, p.y) + CLEAR + 9 * (1 + Math.sin(i * 1.9)) }));
}

/** Did a flight from p to q (scene Vector3) pass through a ring at c facing n? */
export function through(p, q, c, n, r = RING_R) {
  const a = (p.x - c.x) * n.x + (p.y - c.y) * n.y + (p.z - c.z) * n.z;
  const b = (q.x - c.x) * n.x + (q.y - c.y) * n.y + (q.z - c.z) * n.z;
  if (a === 0 || a * b > 0) return false; // setting off from the ring's own plane is not a pass
  const f = a / (a - b);
  return Math.hypot(p.x + (q.x - p.x) * f - c.x, p.y + (q.y - p.y) * f - c.y, p.z + (q.z - p.z) * f - c.z) <= r;
}

/** A gold hoop with eight bosses, facing +Z. */
function hoop() {
  const parts = [new THREE.TorusGeometry(RING_R, 0.2, 6, 48), new THREE.TorusGeometry(RING_R - 0.75, 0.07, 4, 48)];
  for (let i = 0; i < 8; i++) {
    const g = new THREE.OctahedronGeometry(0.62);
    g.scale(1, 1.5, 0.7);
    g.rotateZ((i / 8) * Math.PI * 2 - Math.PI / 2);
    g.translate(Math.cos((i / 8) * Math.PI * 2) * RING_R, Math.sin((i / 8) * Math.PI * 2) * RING_R, 0);
    parts.push(g);
  }
  return mergeSimple(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
}

const NEXT = new THREE.Color('#ffc05a'), LATER = new THREE.Color('#9db4c6');

export class RingCourse {
  constructor(scene, rings) {
    this.rings = rings.map((r, i) => {
      const a = rings[(i + rings.length - 1) % rings.length], b = rings[(i + 1) % rings.length];
      const pos = new THREE.Vector3(r.x, r.h, -r.y);
      const n = new THREE.Vector3(b.x - a.x, 0, -(b.y - a.y)).normalize();
      return { pos, n, yaw: Math.atan2(n.x, n.z) };
    });
    // The start doubles as the finish; face it down the first leg.
    this.next = -1; // index of the ring to fly through next, or -1 while not racing
    this.passed = 0;
    this.time = 0;
    this.last = new THREE.Vector3();
    this.known = false; // is `last` a point on this flight?
    this.on = { start() {}, ring() {}, finish() {}, quit() {} };
    const geo = hoop();
    this.meshes = [0, 1].map((k) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: k ? LATER : NEXT, fog: false, transparent: true, opacity: k ? 0.6 : 1 }));
      m.visible = false;
      m.name = 'raven-ring';
      scene.add(m);
      return m;
    });
  }

  get racing() { return this.next >= 0; }
  get total() { return this.rings.length; }

  /** The ring to make for, or the start while idle. */
  get goal() { return this.rings[this.racing ? this.next : 0]; }

  quit() {
    if (!this.racing) return;
    this.next = -1;
    this.on.quit();
  }

  update(dt, eye, flying) {
    const [a, b] = this.meshes;
    a.visible = flying;
    b.visible = flying && this.racing && this.passed < this.total - 1;
    if (!flying) { this.quit(); this.known = false; return; }
    if (this.racing && (this.time += dt) > GIVE_UP) this.quit();
    // A jump (fast travel) is not flying through anything.
    if (this.known && this.last.distanceTo(eye) < 30) {
      const g = this.goal;
      if (through(this.last, eye, g.pos, g.n)) this.pass();
    }
    this.last.copy(eye);
    this.known = true;
    this.pulse = (this.pulse || 0) + dt;
    this.put(a, this.goal, 1 + Math.sin(this.pulse * 3) * 0.03);
    if (b.visible) this.put(b, this.rings[(this.next + 1) % this.total], 1);
  }

  put(mesh, ring, scale) {
    mesh.position.copy(ring.pos);
    mesh.rotation.y = ring.yaw;
    mesh.scale.setScalar(scale);
  }

  pass() {
    if (!this.racing) { this.time = 0; this.passed = 0; this.next = 1; this.on.start(); return; }
    this.passed++;
    if (this.next === 0) { this.next = -1; this.on.finish(this.time); return; }
    this.next = (this.next + 1) % this.total;
    this.on.ring(this.passed);
  }
}
