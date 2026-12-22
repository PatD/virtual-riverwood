import * as THREE from 'three';
import { MeshKit, mat4 } from '../world/meshkit.js';
import { mulberry32 } from '../world/data.js';
import { resolveBox } from '../world/collision.js';
import { RoadGraph } from './roads.js';

// Horse-drawn traffic on the real streets: covered coaches, carts loaded with
// barrels and logs, and sleighs on runners, each with a driver on the bench
// and one or two horses in the shafts. They keep to the right of the road,
// follow it round every bend, and pull up rather than run you down.

const DRIVABLE = ['residential', 'secondary', 'tertiary', 'service', 'unclassified'];
const SPEED = 3.1; // m/s, a steady walk
const TROT = 6; // m/s with a passenger who has somewhere to be
const KEEP_RIGHT = 1.3; // metres right of the centre line
const HORSE_AHEAD = 3.3; // metres from carriage centre to horse centre
const SHOW = 240; // metres: beyond this the carriage is hidden (it still moves)
const WHEEL_R = 0.55;


/**
 * A polyline you can sample by distance. `at(s)` gives a point offset to the
 * right of travel, so traffic keeps to its own side of the road.
 */
export class Track {
  constructor(pts, keepRight = KEEP_RIGHT) {
    this.pts = pts;
    this.keepRight = keepRight;
    this.cum = [0];
    for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    this.length = this.cum[this.cum.length - 1];
  }

  /** [x, y, dx, dy] at distance s (clamped), in layout coords. */
  at(s) {
    const { pts, cum } = this;
    s = Math.max(0, Math.min(this.length, s));
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= s) lo = mid; else hi = mid; }
    const a = pts[lo], b = pts[Math.min(lo + 1, pts.length - 1)];
    const L = cum[hi] - cum[lo] || 1;
    const f = (s - cum[lo]) / L;
    let dx = b[0] - a[0], dy = b[1] - a[1];
    const dl = Math.hypot(dx, dy) || 1;
    dx /= dl; dy /= dl;
    // Right of travel is (dy, -dx).
    return [a[0] + (b[0] - a[0]) * f + dy * this.keepRight, a[1] + (b[1] - a[1]) * f - dx * this.keepRight, dx, dy];
  }

  /** [x, y] averaged over a carriage's length either side of s, so corners are rounded, not cut. */
  smooth(s, half = 2.4) {
    let x = 0, y = 0;
    for (let i = -4; i <= 4; i++) { const p = this.at(s + (i / 4) * half); x += p[0]; y += p[1]; }
    return [x / 9, y / 9];
  }

  /** The centre line from distance s to the end, for joining the next route onto. */
  tail(s) {
    const { pts, cum } = this;
    s = Math.max(0, Math.min(this.length, s));
    let i = 1;
    while (i < pts.length - 1 && cum[i] <= s) i++;
    const f = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
    return [[pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f], ...pts.slice(i)];
  }
}

// ------------------------------------------------------------ models
function wheelKit(spokes = 10) {
  const kit = new MeshKit();
  // Axis along X. Two half-width discs rolled opposite ways, so the wheel has
  // a capped face on both sides whichever way it is mounted.
  for (const r of [Math.PI / 2, -Math.PI / 2]) {
    kit.cylinder('plank', WHEEL_R - 0.06, WHEEL_R - 0.06, 0.03, 16, mat4(0, 0, 0, 0, 0, r), '#3a2c20');
    kit.cylinder('iron', WHEEL_R, WHEEL_R, 0.06, 18, mat4(0, 0, 0, 0, 0, r), '#3a3a3a');
    kit.cylinder('plank', 0.11, 0.11, 0.14, 8, mat4(0, 0, 0, 0, 0, r), '#5a4430');
  }
  // Felloe ring and spokes stand proud of the dark disc so they read
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI;
    for (const x of [-0.045, 0.045]) kit.box('plank', 0.03, WHEEL_R * 1.84, 0.06, mat4(x, 0, 0, 0, a), '#8a6c4e');
  }
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    for (const x of [-0.045, 0.045]) kit.box('plank', 0.03, 0.08, 0.24, mat4(x, Math.cos(a) * (WHEEL_R - 0.05), Math.sin(a) * (WHEEL_R - 0.05), 0, -a), '#8a6c4e');
  }
  return kit;
}

function coachKit(rand) {
  const kit = new MeshKit();
  const body = ['#5a3a2a', '#3a4a5a', '#4a3a3a', '#3a4a3a'][Math.floor(rand() * 4)];
  const trim = '#c8a85a';
  // Chassis and footboard
  kit.box('plank', 1.5, 0.14, 3.4, mat4(0, 0.92, -0.1), '#4a3828', { skipBottom: false });
  // Cabin, set to the rear
  kit.box('wood', 1.5, 1.35, 2.0, mat4(0, 1.68, -0.75), body, { skipBottom: false });
  for (const s of [-1, 1]) {
    kit.box('glow', 0.04, 0.45, 0.6, mat4(s * 0.76, 1.85, -0.75), '#ffbe70');
    kit.box('wood', 0.06, 0.08, 1.9, mat4(s * 0.77, 2.38, -0.75), trim);
    kit.box('wood', 0.06, 0.08, 1.9, mat4(s * 0.77, 1.05, -0.75), trim);
  }
  kit.box('plank', 1.0, 0.8, 0.06, mat4(0, 1.75, 0.27), body);
  // Arched roof from three tilted boards, snow on top
  kit.box('shingle', 0.7, 0.08, 2.2, mat4(-0.45, 2.47, -0.75, 0, 0, 0.32), '#3a2e26');
  kit.box('shingle', 0.7, 0.08, 2.2, mat4(0.45, 2.47, -0.75, 0, 0, -0.32), '#3a2e26');
  kit.box('shingle', 0.5, 0.08, 2.2, mat4(0, 2.58, -0.75), '#3a2e26');
  kit.box('snow', 0.9, 0.1, 2.0, mat4(0, 2.66, -0.75), '#ffffff');
  // Luggage on the roof
  if (rand() < 0.6) kit.box('cloth', 0.8, 0.3, 0.7, mat4(0, 2.8, -1.1), '#6a5a42');
  // Driver's bench and lantern posts
  kit.box('plank', 1.4, 0.1, 0.5, mat4(0, 1.5, 0.75), '#5a4430');
  kit.box('plank', 1.4, 0.4, 0.08, mat4(0, 1.7, 0.5), '#5a4430');
  kit.box('plank', 1.2, 0.06, 0.6, mat4(0, 1.08, 1.2, 0, -0.5), '#4a3828');
  for (const s of [-1, 1]) {
    kit.box('iron', 0.05, 0.5, 0.05, mat4(s * 0.72, 1.6, 0.95), '#2a2a2a');
    kit.box('glow', 0.14, 0.2, 0.14, mat4(s * 0.72, 1.9, 0.95), '#ffb35c');
  }
  return kit;
}

function wagonKit(rand) {
  const kit = new MeshKit();
  kit.box('plank', 1.5, 0.12, 3.2, mat4(0, 0.92, 0), '#7a6248', { skipBottom: false });
  for (const s of [-1, 1]) kit.box('plank', 0.08, 0.45, 3.2, mat4(s * 0.74, 1.2, 0), '#6a5440');
  kit.box('plank', 1.5, 0.45, 0.08, mat4(0, 1.2, -1.6), '#6a5440');
  const load = rand();
  if (load < 0.35) {
    // Barrels
    for (const [x, z] of [[-0.38, -1.1], [0.38, -1.1], [-0.38, -0.35], [0.38, -0.35]]) kit.cylinder('wood', 0.3, 0.3, 0.75, 10, mat4(x, 0.98, z), '#7a5a3a');
  } else if (load < 0.7) {
    // Logs
    for (let i = 0; i < 6; i++) kit.cylinder('wood', 0.15, 0.15, 2.4, 7, mat4(-0.5 + (i % 3) * 0.5, 1.13 + Math.floor(i / 3) * 0.26, -1.3, 0, Math.PI / 2), '#8a6a4a');
  } else {
    // Sacks and a hide
    for (let i = 0; i < 5; i++) kit.box('cloth', 0.5, 0.35, 0.6, mat4(-0.35 + (i % 2) * 0.7, 1.15 + Math.floor(i / 4) * 0.3, -1.2 + Math.floor(i / 2) * 0.6, rand() - 0.5), '#b8a47e');
    kit.box('cloth', 1.3, 0.06, 1.0, mat4(0, 1.4, -0.3, 0.2), '#6a4a30');
  }
  kit.box('snow', 1.2, 0.08, 0.9, mat4(0, 1.5, -0.9), '#ffffff');
  kit.box('plank', 1.4, 0.1, 0.45, mat4(0, 1.45, 1.0), '#5a4430');
  kit.box('plank', 1.2, 0.06, 0.5, mat4(0, 1.02, 1.45, 0, -0.5), '#5a4430');
  return kit;
}

function sleighKit(rand) {
  const kit = new MeshKit();
  const paint = ['#7a2a24', '#2f4a6a', '#3a5a3a', '#6a4a2a'][Math.floor(rand() * 4)];
  // Runners with curled fronts
  for (const s of [-1, 1]) {
    kit.box('iron', 0.08, 0.08, 3.0, mat4(s * 0.62, 0.06, 0), '#3a3a3a');
    kit.box('iron', 0.08, 0.08, 0.6, mat4(s * 0.62, 0.3, 1.65, 0, -0.9), '#3a3a3a');
    kit.box('iron', 0.08, 0.08, 0.35, mat4(s * 0.62, 0.62, 1.82, 0, -2.2), '#3a3a3a');
    for (const z of [-1.1, 0, 1.0]) kit.box('wood', 0.08, 0.5, 0.08, mat4(s * 0.62, 0.33, z), '#4a3828');
  }
  kit.box('plank', 1.4, 0.1, 2.8, mat4(0, 0.6, -0.1), '#4a3828', { skipBottom: false });
  for (const s of [-1, 1]) kit.box('wood', 0.08, 0.6, 2.4, mat4(s * 0.68, 0.95, -0.2), paint);
  kit.box('wood', 1.4, 0.9, 0.1, mat4(0, 1.1, -1.4), paint);
  kit.box('wood', 1.4, 0.5, 0.1, mat4(0, 0.95, 1.05, 0, 0.3), paint);
  kit.box('plank', 1.3, 0.12, 0.6, mat4(0, 1.0, -0.9), '#5a4430');
  kit.box('plank', 1.3, 0.12, 0.5, mat4(0, 1.05, 0.55), '#5a4430');
  kit.box('cloth', 1.2, 0.1, 0.9, mat4(0, 1.08, -0.7, 0, 0.1), rand() < 0.5 ? '#d8d0c0' : '#6a5440');
  kit.box('snow', 1.0, 0.06, 0.4, mat4(0, 1.58, -1.35), '#ffffff');
  return kit;
}

// ------------------------------------------------------------ traffic
export class Carriages {
  constructor(scene, world, life, materials, { count = 16, seed = 77 } = {}) {
    this.world = world;
    this.life = life;
    this.rand = mulberry32(seed);
    const roads = world.layout.roads.filter((r) => DRIVABLE.includes(r.t));
    this.graph = new RoadGraph(roads);
    this.nodes = this.graph.nodes.map((n, i) => i).filter((i) => this.graph.comp[i] === this.graph.mainComp && world.insideBoundary(this.graph.nodes[i].x, this.graph.nodes[i].y));
    this.open = new Set(this.nodes); // corners inside the mist
    this.group = new THREE.Group();
    this.group.name = 'carriages';
    scene.add(this.group);
    const wheel = wheelKit().build(materials);
    this.list = [];
    for (let i = 0; i < count && this.nodes.length > 1; i++) {
      const roll = this.rand();
      const type = roll < 0.35 ? 'coach' : roll < 0.75 ? 'wagon' : 'sleigh';
      this.list.push(this.makeCarriage(type, materials, wheel));
    }
  }

  makeCarriage(type, materials, wheel) {
    const r = this.rand;
    const obj = new THREE.Group();
    const body = (type === 'coach' ? coachKit(r) : type === 'wagon' ? wagonKit(r) : sleighKit(r)).build(materials);
    obj.add(body);
    // Shafts out to the horses
    const shafts = new MeshKit();
    const pair = type === 'coach';
    const spread = pair ? 1.25 : 0.5;
    for (const s of [-1, 1]) shafts.box('plank', 0.07, 0.07, 2.6, mat4(s * spread, type === 'sleigh' ? 0.75 : 0.95, 2.6, 0, 0.08), '#5a4430');
    if (pair) shafts.box('plank', 0.07, 0.07, 2.8, mat4(0, 0.95, 2.7, 0, 0.08), '#5a4430');
    obj.add(shafts.build(materials));
    const wheels = [];
    if (type !== 'sleigh') {
      const zs = type === 'coach' ? [-1.2, 0.9] : [-1.0, 0.95];
      for (const z of zs) for (const s of [-1, 1]) {
        const w = wheel.clone();
        w.position.set(s * 0.82, WHEEL_R, z);
        if (s < 0) w.rotation.y = Math.PI;
        obj.add(w);
        wheels.push(w);
      }
    }
    this.group.add(obj);

    // Horses from the village herd, so they share its look and animation.
    const horses = [];
    for (let k = 0; k < (pair ? 2 : 1); k++) {
      const h = this.life.addHorse(0, 0, { hitched: true });
      if (h) { h.size = 1.12 + r() * 0.06; horses.push({ agent: h, side: pair ? (k ? 0.68 : -0.68) : 0 }); }
    }
    const driver = this.life.addDriver();

    const c = { type, obj, wheels, horses, driver, track: null, s: 0, speed: 0, shuffle: 0, hold: 0, rider: false, bound: null, wheelSpin: 0, phase: r() * 10, wait: 0, seatY: type === 'sleigh' ? 1.06 : 1.55, seatZ: type === 'coach' ? 0.75 : type === 'wagon' ? 1.0 : 0.55 };
    // Start somewhere along a fresh route, not all at the route's beginning.
    this.newRoute(c, this.nodes[Math.floor(r() * this.nodes.length)]);
    if (c.track) c.s = r() * c.track.length * 0.7;
    return c;
  }

  newRoute(c, from) {
    const G = this.graph, r = this.rand;
    for (let tries = 0; tries < 12; tries++) {
      const to = this.nodes[Math.floor(r() * this.nodes.length)];
      const A = G.nodes[from], B = G.nodes[to];
      if (Math.hypot(A.x - B.x, A.y - B.y) < 250) continue;
      if (this.join(c, from, to, tries < 8)) return;
    }
    c.track = null;
  }

  /**
   * Carry on from the end of the present track (at node `from`) to node `to`,
   * without a jump. `onward` refuses a route that starts by turning back.
   */
  join(c, from, to, onward = true) {
    const G = this.graph, old = c.track;
    const P = old?.pts.at(-1), Q = old?.pts.at(-2);
    const joined = P && Math.hypot(P[0] - G.nodes[from].x, P[1] - G.nodes[from].y) < 1;
    const back = joined && onward ? G.nodes[from].edges.find((e) => Math.hypot(G.nodes[e.to].x - Q[0], G.nodes[e.to].y - Q[1]) < 1)?.to ?? -1 : -1;
    const path = G.route(from, to, 20000, { allow: (id) => this.open.has(id), notFirst: back });
    if (!path || path.length < 2) return false;
    if (joined) {
      const s0 = Math.max(0, c.s - 8);
      c.track = new Track([...old.tail(s0), ...path.slice(1)]);
      c.s -= s0;
    } else { c.track = new Track(path); c.s = 0; }
    c.end = to;
    return true;
  }

  /** Head for the corner nearest (x, y) from wherever this carriage is now. True if there is a way. */
  goTo(c, x, y) {
    if (!c.track) return false;
    const G = this.graph;
    let to = -1, best = Infinity;
    for (const id of this.nodes) { const n = G.nodes[id], d = (n.x - x) ** 2 + (n.y - y) ** 2; if (d < best) { best = d; to = id; } }
    // Leave the present road at the first corner far enough ahead to turn at.
    const { pts, cum } = c.track;
    for (let i = 1; i < pts.length; i++) {
      if (cum[i] < c.s + HORSE_AHEAD + 5) continue;
      const at = G.nodes.findIndex((n) => Math.hypot(n.x - pts[i][0], n.y - pts[i][1]) < 0.6);
      if (at < 0) continue;
      if (at === to) { c.track = new Track(pts.slice(0, i + 1)); c.end = to; return true; }
      const whole = c.track;
      c.track = new Track(pts.slice(0, i + 1));
      if (this.join(c, at, to)) return true;
      c.track = whole;
    }
    return false;
  }

  /** Push the player's circle (p, radius r) out of any carriage body. Returns the carriage hit. */
  pushOut(p, r) {
    let hit = null;
    for (const c of this.list) {
      if (!c.obj.visible) continue;
      const o = c.obj.position, yaw = c.obj.rotation.y;
      if (Math.abs(o.x - p.x) > 5 || Math.abs(o.z - p.z) > 5) continue;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const box = { x: o.x - fx * 0.25, z: o.z - fz * 0.25, hx: c.type === 'coach' ? 0.95 : 0.85, hz: c.type === 'coach' ? 1.85 : 1.6, yaw };
      if (resolveBox(box, p, r)) hit = c;
    }
    return hit;
  }

  /** Move every carriage; cam is the camera position (scene coords). */
  update(dt, cam) {
    const W = this.world;
    for (const c of this.list) {
      if (!c.track) { this.newRoute(c, this.nodes[Math.floor(this.rand() * this.nodes.length)]); continue; }
      // Where the lead horse is, to check the way ahead is clear of the player.
      const head = c.track.at(c.s + HORSE_AHEAD + 1.2);
      const toCam = Math.hypot(head[0] - cam.x, -head[1] - cam.z);
      const blocked = (toCam < 3.2 && !c.rider) || c.hold > 0;
      c.hold = Math.max(0, (c.hold || 0) - dt);
      c.wait = blocked ? 1.5 : Math.max(0, c.wait - dt);
      // Ease up to a walk or a trot, and pull up quickly.
      const want = blocked ? 0 : (c.rider ? TROT : SPEED) * (c.wait > 0 ? 0.4 : 1);
      c.speed = want < c.speed ? Math.max(want, c.speed - 9 * dt) : Math.min(want, c.speed + 2 * dt);
      const speed = c.speed;
      c.s += speed * dt;
      if (c.s >= c.track.length - HORSE_AHEAD - 2) {
        if (c.rider && c.bound) { c.bound = null; c.hold = 6; c.onArrive?.(); }
        this.newRoute(c, c.end);
        if (!c.track) continue;
      }

      const [x, y] = c.track.smooth(c.s);
      const back = c.track.smooth(c.s - 1.4), front = c.track.smooth(c.s + 1.4);
      const fx = front[0] - back[0], fy = front[1] - back[1];
      const yaw = Math.atan2(fx, -fy); // scene: forward = (sin yaw, cos yaw) in (x, z)
      const gB = W.heightAt(back[0], back[1]), gF = W.heightAt(front[0], front[1]);
      const pitch = -Math.atan2(gF - gB, Math.hypot(fx, fy) || 1);
      const near = Math.hypot(x - cam.x, -y - cam.z) < SHOW;
      c.obj.visible = near;
      c.obj.position.set(x, (gB + gF) / 2, -y);
      c.obj.rotation.set(pitch, yaw, 0, 'YXZ');
      c.wheelSpin += (speed * dt) / WHEEL_R;
      for (const w of c.wheels) w.rotation.x = c.wheelSpin;

      // Horses walk ahead along the road, so they lead it round bends.
      const hs = c.track.smooth(c.s + HORSE_AHEAD, 1.6), hb = c.track.smooth(c.s + HORSE_AHEAD - 0.9, 1.6), hf = c.track.smooth(c.s + HORSE_AHEAD + 0.9, 1.6);
      const hdx = hf[0] - hb[0], hdy = hf[1] - hb[1], hl = Math.hypot(hdx, hdy) || 1;
      const hyaw = Math.atan2(hdx, -hdy);
      c.phase += dt * speed * 2.3;
      for (const { agent, side } of c.horses) {
        const ax = hs[0] + (hdy / hl) * side, ay = hs[1] - (hdx / hl) * side;
        agent.pos.set(ax, W.heightAt(ax, ay), -ay);
        agent.yaw = hyaw;
        agent.walking = speed > 0.1;
        agent.walkPhase = c.phase + side;
        if (near) agent.hidden.delete('*'); else agent.hidden.add('*');
      }
      // Driver on the bench, reins in hand.
      const d = c.driver;
      if (d) {
        // They shuffle over when someone climbs up beside them.
        const over = c.rider && c.type !== 'sleigh' ? -0.36 : 0;
        c.shuffle += (over - c.shuffle) * Math.min(1, dt * 4);
        const seat = new THREE.Vector3(c.shuffle, c.seatY, c.seatZ).applyEuler(c.obj.rotation).add(c.obj.position);
        d.pos.set(seat.x, seat.y + 0.09 - 0.95 * d.size, seat.z);
        d.yaw = yaw;
        if (near) d.hidden.delete('*'); else d.hidden.add('*');
      }
    }
  }
}

