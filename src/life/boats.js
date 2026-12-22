import * as THREE from 'three';
import { MeshKit, mat4 } from '../world/meshkit.js';
import { mulberry32 } from '../world/data.js';

// Boats on the Neuse: rowboats running down with the current, a pair pulling
// hard upstream, one anchored in the slack water with its owner fishing, and
// empty boats tied up at the jetties. The people aboard are ordinary villagers
// (drawn by Life), seated and rowing in time with their oars.

const M = (parent, x, y, z, yaw = 0, pitch = 0, roll = 0) => parent.clone().multiply(mat4(x, y, z, yaw, pitch, roll));
const FERRY = { down: 3.6, up: 3 }; // m/s with a passenger aboard, and coming home

const HULLS = ['#6e5640', '#7d6248', '#5e4a38', '#80684e'];
const TRIM = ['#7a2a24', '#2f4a6a', '#5a6a3a', '#c7a24a'];

/** A clinker rowboat about 4.4 m long, bow toward local +X, floor at y = 0. */
function boatMesh(materials, rand) {
  const kit = new MeshKit();
  const root = new THREE.Matrix4();
  const hull = HULLS[Math.floor(rand() * HULLS.length)], trim = TRIM[Math.floor(rand() * TRIM.length)];
  kit.box('plank', 3.3, 0.08, 1.0, M(root, -0.25, 0.02, 0), hull, { skipBottom: false });
  for (const s of [1, -1]) {
    // Two strakes a side, flaring outward, and a painted gunwale.
    kit.box('plank', 3.4, 0.26, 0.05, M(root, -0.3, 0.16, s * 0.56, 0, s * -0.3), hull);
    kit.box('plank', 3.5, 0.26, 0.05, M(root, -0.3, 0.4, s * 0.66, 0, s * -0.22), hull);
    kit.box('plank', 3.5, 0.06, 0.09, M(root, -0.3, 0.54, s * 0.69), trim);
    // The bow: planks swept in to the stem.
    kit.box('plank', 1.25, 0.52, 0.05, M(root, 1.92, 0.3, s * 0.35, s * 0.52), hull);
  }
  kit.box('wood', 0.09, 0.62, 0.09, M(root, 2.45, 0.32, 0, 0, 0, -0.25), '#4e3e30'); // stem post
  kit.box('plank', 0.06, 0.52, 1.25, M(root, -2.02, 0.3, 0), hull); // transom
  kit.box('plank', 0.07, 0.06, 1.3, M(root, -2.02, 0.56, 0), trim);
  for (const x of [-1.3, -0.15, 1.1]) kit.box('plank', 0.26, 0.05, 1.18, M(root, x, 0.4, 0), '#8a7258');
  kit.box('snow', 0.5, 0.06, 0.9, M(root, 1.6, 0.1, 0), '#eef2f6');
  const g = kit.build(materials, { castShadow: true, receiveShadow: false });
  return g;
}

/** One oar, pivoting at the oarlock: shaft along local +Z (outboard), blade at the end. */
function oarMesh(material) {
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 2.7), material);
  shaft.position.z = 0.75;
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.15, 0.55), material);
  blade.position.z = 1.85;
  g.add(shaft, blade);
  return g;
}

export class Boats {
  /**
   * @param {THREE.Scene} scene
   * @param {object} world WorldData (with .river)
   * @param {object} life the villagers (rowers and passengers are its agents)
   * @param {object} materials shared village materials
   * @param {{jetties: object[]}} river what buildRiver returned
   */
  constructor(scene, world, life, materials, river) {
    this.world = world;
    this.life = life;
    this.R = world.river;
    this.boats = [];
    this.rocks = river.rocks || [];
    this.group = new THREE.Group();
    this.group.name = 'boats';
    scene.add(this.group);
    if (!this.R) return;
    const R = this.R;
    const rand = (this.rand = mulberry32(808));
    const oarMat = new THREE.MeshStandardMaterial({ color: '#8a6e52', roughness: 0.85 });

    // The visible stretch: where the river is inside (or just beyond) the mist.
    let s0 = Infinity, s1 = -Infinity;
    for (let i = 0; i < R.n; i++) if (world.boundaryDistance(R.x[i], R.y[i]).d > -35) { s0 = Math.min(s0, R.s[i]); s1 = Math.max(s1, R.s[i]); }
    if (!Number.isFinite(s0)) return;
    this.s0 = Math.max(0, s0 - 30); this.s1 = Math.min(R.length, s1 + 30);
    const span = this.s1 - this.s0;

    const make = (kind, opts) => {
      const mesh = boatMesh(materials, rand);
      this.group.add(mesh);
      const b = { kind, mesh, s: this.s0 + rand() * span, lat: 0, latBase: 0, phase: rand() * 10, crew: [], oars: [], ...opts };
      if (kind !== 'anchored') {
        for (const side of [1, -1]) {
          const o = oarMesh(oarMat);
          o.position.set(-0.15, 0.58, side * 0.68);
          o.userData.side = side;
          mesh.add(o);
          b.oars.push(o);
        }
      }
      this.boats.push(b);
      return b;
    };
    const seat = (b, role, x, facing, pose) => {
      const p = b.mesh.position;
      const a = life.newAgent('human', p.x, -p.z, { behavior: 'boater', boat: b, seatX: x, facing, boatPose: pose });
      life.dress(a, rand, role === 'fisher' ? 'fisher' : 'villager');
      a.role = role;
      a.street = 'the river';
      if (pose === 'fish') { a.hidden.add('rod'); a.hidden.delete('longrod'); }
      b.crew.push(a);
      return a;
    };

    // Two rowboats running down with the current, one rowed upstream, one with a passenger.
    for (let i = 0; i < 2; i++) { const b = make('down', { speed: 2.2 + rand() * 0.6, latBase: (rand() - 0.5) * 10 }); seat(b, 'boatman', -0.15, -1, 'steer'); }
    { const b = make('up', { speed: 0.85, latBase: 6 + rand() * 3 }); seat(b, 'boatman', -0.15, 1, 'row'); }
    { const b = make('pair', { speed: 1.9, latBase: -4 }); seat(b, 'boatman', -0.15, 1, 'row'); seat(b, 'villager', -1.3, 1, 'sit'); }
    // Anchored in the slack water near the far bank, fishing.
    {
      const b = make('anchored', { s: this.s0 + span * 0.45, latBase: 0 });
      const p = R.at(b.s);
      b.latBase = -(p.r - 7);
      seat(b, 'fisher', -0.15, 0, 'fish');
      seat(b, 'fisher', 1.1, 0, 'fish');
    }
    // Empty boats tied up at the jetties.
    // At each jetty a boatman waits for passengers. The upper one runs down to the
    // lower jetty with the current, the lower one rows back up.
    const jetties = river.jetties || [];
    jetties.forEach((j, i) => {
      const q = R.query(j.x, j.y, {});
      const b = make('moored', { jetty: j, home: { s: q?.s ?? 0, lat: q?.lat ?? 0 }, trip: null });
      seat(b, 'boatman', -0.15, 1, 'wait');
      const o = jetties[i ? 0 : 1];
      if (o) { const t = R.query(o.x, o.y, {}); b.far = { jetty: o, s: t.s, clear: o.clear }; b.s = b.home.s; b.lat = b.home.lat; }
    });
    this.update(0, new THREE.Vector3(1e6, 0, 1e6));
  }

  /** The boatman pushes off: to the other jetty, or home again once empty. */
  setOff(b, home = false) {
    b.trip = { to: home ? b.home.s : b.far.s, home, rider: !home, done: false };
    b.crew[0].boatPose = 'row';
  }

  /** One frame of a ferry's crossing: out past the end of the jetty, along the river, and in again. */
  ferry(b, dt, p) {
    const R = this.R, t = b.trip;
    const left = t.to - b.s, dir = Math.sign(left) || 1;
    t.dir = dir;
    // Near a jetty, stay outside its far end; in open water, keep to mid-river.
    const berth = (s0, clear) => (Math.abs(b.s - s0) < 26 ? clear : null);
    let want = berth(b.home.s, b.jetty.clear) ?? berth(b.far.s, b.far.clear) ?? 1.5;
    const near = Math.abs(left);
    if (near < 0.4) {
      if (!t.home) { b.speedNow = 0; t.done = true; }
      else {
        // Slide in alongside, then tie up.
        want = b.home.lat; b.speedNow = 0;
        if (Math.abs(b.lat - b.home.lat) < 0.15) { b.trip = null; b.crew[0].boatPose = 'wait'; }
      }
    } else {
      const outside = b.lat < want + 1.2 || Math.abs(b.s - b.home.s) > 26;
      const top = !outside ? 0 : (dir > 0 ? FERRY.down : FERRY.up) * Math.min(1, near / 12 + 0.1);
      b.speedNow = (b.speedNow || 0) + THREE.MathUtils.clamp(top - (b.speedNow || 0), -2 * dt, 0.8 * dt);
      b.s += dir * Math.min(near, b.speedNow * dt);
    }
    R.at(b.s, p);
    for (const r of this.rocks) {
      const dx = r.x - p.x, dy = r.y - p.y, ahead = (dx * p.tx + dy * p.ty) * dir;
      if (ahead < -4 || ahead > 34) continue;
      const rl = dx * p.nx + dy * p.ny;
      if (Math.abs(rl - want) < r.r + 3) want = rl + Math.sign(want - rl || 1) * (r.r + 3.5);
    }
    if (want !== b.home.lat) want = Math.max(-p.r + 4, Math.min(p.l - 4, want));
    const slide = THREE.MathUtils.clamp((want - b.lat) * 0.6, -0.9, 0.9);
    b.lat += slide * dt;
    // The bow swings toward where the boat is going.
    const turn = (dir > 0 ? 0 : Math.PI) + Math.atan2(slide * dir, Math.max(1.6, b.speedNow || 0)) * 0.7;
    b.turn += Math.atan2(Math.sin(turn - b.turn), Math.cos(turn - b.turn)) * Math.min(1, dt * 0.7);
  }

  /** Called every frame before Life.update. */
  update(dt, cam) {
    const R = this.R;
    if (!R) return;
    this.time = (this.time || 0) + dt;
    const t = this.time;
    const p = (this._p ||= {});
    for (const b of this.boats) {
      b.phase += dt;
      let x, y, level, yaw;
      if (b.trip) {
        this.ferry(b, dt, p);
        x = p.x + p.nx * b.lat; y = p.y + p.ny * b.lat; level = p.level;
        yaw = Math.atan2(p.ty, p.tx) + b.turn + Math.sin(t * 0.5 + b.phase) * 0.03;
      } else if (b.kind === 'moored') {
        b.turn = 0; b.s = b.home.s; b.lat = b.home.lat;
        x = b.jetty.x; y = b.jetty.y; level = b.jetty.level;
        yaw = b.jetty.along + Math.sin(t * 0.4 + b.phase) * 0.05;
      } else {
        if (b.kind === 'down' || b.kind === 'pair') b.s += b.speed * dt;
        else if (b.kind === 'up') b.s -= b.speed * dt;
        // Round again once out of sight in the mist.
        if (b.s > this.s1) b.s = this.s0;
        if (b.s < this.s0) b.s = this.s1;
        R.at(b.s, p);
        // Steer wide of rocks a little way ahead.
        let want = b.latBase;
        const dir = b.kind === 'up' ? -1 : 1;
        for (const r of this.rocks) {
          const dx = r.x - p.x, dy = r.y - p.y, ahead = (dx * p.tx + dy * p.ty) * dir;
          if (ahead < -4 || ahead > 30) continue;
          const rl = dx * p.nx + dy * p.ny;
          if (Math.abs(rl - want) < r.r + 3) want = rl + Math.sign(want - rl || 1) * (r.r + 3.5);
        }
        want = Math.max(-p.r + 4, Math.min(p.l - 4, want));
        b.lat += (want - b.lat) * Math.min(1, dt * 0.6);
        if (b.kind === 'anchored') b.lat = b.latBase + Math.sin(t * 0.2 + b.phase) * 0.6;
        x = p.x + p.nx * b.lat; y = p.y + p.ny * b.lat; level = p.level;
        yaw = Math.atan2(p.ty, p.tx) + (b.kind === 'up' ? Math.PI : 0) + Math.sin(t * 0.5 + b.phase) * 0.06;
        if (b.kind === 'anchored') yaw = Math.atan2(-p.ty, -p.tx) + Math.sin(t * 0.3 + b.phase) * 0.15; // bow into the current
      }
      const far = (x - cam.x) ** 2 + (-y - cam.z) ** 2 > 450 * 450;
      b.mesh.visible = !far;
      // Bob and roll on the chop.
      const bob = Math.sin(t * 2.1 + b.phase) * 0.05 + Math.sin(t * 3.3 + b.phase * 2) * 0.03;
      b.mesh.position.set(x, level - 0.12 + bob, -y);
      b.mesh.rotation.set(0, 0, 0);
      b.mesh.rotateY(yaw);
      b.mesh.rotateX(Math.sin(t * 1.7 + b.phase) * 0.04);
      b.mesh.rotateZ(Math.sin(t * 1.3 + b.phase * 1.7) * 0.03);
      b.mesh.updateMatrixWorld(true);
      // Oars in time with the rower's stroke (see humanRow).
      const stroke = b.trip ? (b.speedNow > 0.3 ? 1 : 0.25) : b.kind === 'down' ? 0.35 : b.kind === 'moored' ? 0 : 1;
      const c = Math.sin((t + b.phase) * (b.kind === 'down' ? 1.1 : 2.2));
      for (const o of b.oars) {
        const s = o.userData.side;
        o.rotation.set(0, 0, 0);
        o.rotateY(s * (0.15 + 0.55 * c * stroke));
        o.rotateX(s * (c > 0 ? -0.05 : 0.18) - s * 0.18);
      }
      for (const a of b.crew) {
        // Seat position on the boat, in the scene.
        const v = (this._v ||= new THREE.Vector3()).set(a.seatX, 0.42, 0).applyMatrix4(b.mesh.matrixWorld);
        a.pos.set(v.x, v.y + 0.09 - 0.95 * a.size, v.z);
        const fwd = (this._f ||= new THREE.Vector3()).set(1, 0, 0).applyQuaternion(b.mesh.quaternion);
        // facing 1: toward the stern (rowers), -1 / 0: toward the bow
        const f = a.facing === 1 ? -1 : 1;
        a.yaw = Math.atan2(fwd.x * f, fwd.z * f) + (a.boatPose === 'fish' ? (a.seatX > 0 ? 1.3 : -1.3) : 0);
        a.stroke = c * stroke;
        if (far) a.hidden.add('*'); else a.hidden.delete('*');
      }
    }
  }
}
