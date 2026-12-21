import * as THREE from 'three';
import { STEP_UP } from './world/collision.js';

// First-person walker. On desktop: mouse look under pointer lock, WASD to
// move, Shift to run, Space to jump. On touch screens the on-screen controls
// feed `touchMove`, `look()` and `jump()` instead. Kept on the ground, out of
// walls, and inside the fog wall, or inside a building's walls when indoors.

export const EYE = 1.68;
const RADIUS = 0.35;
export const WALK = 4.6;
export const RUN = 9.5;
const JUMP_SPEED = 5.4; // m/s upward: about a 1.1 m hop
const GRAVITY = 13.5;
const WALL_KEEP = 5; // metres the player is held back from the fog wall
const RIVER_KEEP = 0.6; // metres the player is held back from the river's edge
const MAX_SUBSTEP = RADIUS * 0.6; // swept movement: never skip past a thin rail
const STEEP = 0.75; // rise over run where banks start to slow you (about 37°)
const CLIFF = 1.25; // rise over run you cannot walk up at all (about 51°)

export class Player {
  constructor(camera, dom, world, collision) {
    this.camera = camera;
    this.dom = dom;
    this.world = world;
    this.outdoors = { groundAt: (X, Z) => world.groundAt(X, Z), collision, fogWall: true };
    this.space = this.outdoors;
    this.yaw = 0;
    this.pitch = 0;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.vy = 0;
    this.airborne = false;
    this.keys = new Set();
    this.locked = false;
    this.touch = false; // true when playing with on-screen touch controls
    this.touchMove = { x: 0, y: 0 }; // joystick: x right, y forward, length up to 1
    this.bob = 0;
    this.stepAcc = 0;
    this.onStep = () => {};
    this.onWall = () => {};
    this.onLand = () => {};
    this.onRiver = () => {};
    this.onBump = () => {}; // (thing) when you walk into a person, an animal or a cart
    this.movers = null; // (p, r) => thing hit, pushes p out of moving bodies outdoors
    this.wallDist = Infinity;
    this._b = {};

    document.addEventListener('mousemove', (e) => {
      if (this.locked) this.look(e.movementX, e.movementY);
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.dom;
      if (!this.locked) this.keys.clear();
    });
    window.addEventListener('keydown', (e) => {
      if (!this.locked) return;
      this.keys.add(e.code);
      if (e.code === 'Space' || e.key === ' ') { e.preventDefault(); this.jump(); }
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  /** True when the player is in control: pointer locked, or on touch controls. */
  get active() { return this.locked || this.touch; }

  lock() {
    if (this.touch) return;
    // Chrome returns a promise that rejects outside a gesture; Safari returns nothing.
    try { this.dom.requestPointerLock()?.catch?.(() => {}); } catch { /* the pointerlockerror event handles it */ }
  }

  /** Turn the view by a pointer movement in pixels. */
  look(dx, dy, sensitivity = 0.0022) {
    this.yaw -= dx * sensitivity;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * sensitivity, -1.45, 1.45);
  }

  jump() {
    if (this.airborne) return;
    this.vy = JUMP_SPEED;
    this.airborne = true;
  }

  /** Switch between outdoors and a building's interior ({ groundAt, collision, fogWall }). */
  setSpace(space) {
    this.space = space || this.outdoors;
    this.vel.set(0, 0, 0);
    this.vy = 0;
    this.airborne = false;
  }

  /** Ground under (X, Z): the terrain, or a step or platform you can stand on. */
  floorAt(X, Z, feet = Infinity) {
    const g = this.space.groundAt(X, Z);
    const top = this.space.collision.floorAt ? this.space.collision.floorAt(X, Z, feet) : -Infinity;
    return Math.max(g, top);
  }

  placeAt(x, y, facing = 0) {
    this.pos.set(x, this.space.groundAt(x, -y) + EYE, -y);
    this.yaw = facing;
    this.pitch = 0;
    this.vy = 0;
    this.airborne = false;
  }

  get forward() {
    return new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  /** Movement intent from keys and the joystick: forward, strafe, running. */
  intent() {
    const k = this.keys;
    let f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    let s = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let running = k.has('ShiftLeft') || k.has('ShiftRight');
    const t = this.touchMove;
    const tl = Math.hypot(t.x, t.y);
    if (tl > 0.08) {
      f = t.y; s = t.x;
      running = tl > 0.92; // push the stick to the rim to run
    }
    return { f, s, running };
  }

  update(dt) {
    const { f, s, running } = this.intent();
    const speed = running ? RUN : WALK;
    const fwd = this.forward;
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const want = new THREE.Vector3().addScaledVector(fwd, f).addScaledVector(right, s);
    const mag = Math.min(1, want.length());
    if (mag > 0) want.normalize().multiplyScalar(speed * Math.max(mag, this.touch ? 0.35 : 1));
    // Smooth acceleration, a little slippery as befits snow; less grip in the air.
    this.vel.lerp(want, 1 - Math.exp(-dt * (this.airborne ? 2 : 8)));

    // Swept movement: move in short substeps, resolving each, so running or a
    // long frame can't carry you through a fence rail or a thin wall.
    const p = { x: this.pos.x, z: this.pos.z };
    const total = Math.hypot(this.vel.x, this.vel.z) * dt;
    const n = Math.min(12, Math.max(1, Math.ceil(total / MAX_SUBSTEP)));
    const feet = this.pos.y - EYE;
    let bumped = null;
    for (let i = 0; i < n; i++) {
      const sx = (this.vel.x * dt) / n, sz = (this.vel.z * dt) / n;
      const len = Math.hypot(sx, sz);
      let k = 1;
      if (!this.airborne && len > 1e-5) {
        // Slope limit: steep banks slow you, cliffs stop you. Platforms (steps) don't count.
        const g0 = this.space.groundAt(p.x, p.z), g1 = this.space.groundAt(p.x + sx, p.z + sz);
        const rise = (g1 - g0) / len;
        if (rise > STEEP) k = Math.max(0, (CLIFF - rise) / (CLIFF - STEEP));
      }
      const ox = p.x, oz = p.z;
      p.x += sx * k; p.z += sz * k;
      this.space.collision.resolve(p, RADIUS);
      if (this.space.fogWall && this.movers) bumped = this.movers(p, RADIUS) || bumped;
      // A platform too tall to step onto blocks like a wall.
      if (this.space.collision.floorAt && !this.airborne) {
        const top = this.space.collision.floorAt(p.x, p.z);
        if (top > feet + STEP_UP && top > this.space.groundAt(p.x, p.z) + STEP_UP) { p.x = ox; p.z = oz; }
      }
    }
    if (bumped) this.onBump(bumped);

    if (this.space.fogWall) {
      // Fog wall: slide along it instead of passing through.
      const b = this.world.boundaryDistance(p.x, -p.z, this._b);
      if (b.d < WALL_KEEP) {
        const nx = p.x - b.x, ny = -p.z - b.y;
        const len = Math.hypot(nx, ny) || 1;
        const sign = b.d < 0 ? -1 : 1;
        p.x = b.x + (nx / len) * sign * WALL_KEEP; p.z = -(b.y + (ny / len) * sign * WALL_KEEP);
        this.onWall();
      }
      this.wallDist = b.d;
      // The river is too fast and cold to wade: hold the player at the water's
      // edge (a jetty or footbridge underfoot is fine).
      const R = this.world.river;
      const q = R && R.query(p.x, -p.z, (this._rq ||= {}));
      this.riverEdge = q ? -q.edge : Infinity;
      if (q && q.edge > -RIVER_KEEP && !(this.space.collision.floorAt?.(p.x, p.z) > q.level)) {
        const push = q.edge + RIVER_KEEP, side = q.lat >= 0 ? 1 : -1;
        const nx = R.nx(q.i), ny = R.ny(q.i);
        p.x += nx * side * push; p.z -= ny * side * push;
        this.onRiver();
      }
    } else { this.wallDist = Infinity; this.riverEdge = Infinity; }

    const moved = Math.hypot(p.x - this.pos.x, p.z - this.pos.z);
    this.pos.x = p.x; this.pos.z = p.z;
    const ground = this.floorAt(p.x, p.z, feet) + EYE;

    // Head bob and footsteps (not while in the air)
    const sp = moved / Math.max(dt, 1e-4);
    const walking = sp > 0.5 && !this.airborne;
    if (walking) {
      this.bob += moved * (running ? 1.5 : 1.9);
      this.stepAcc += moved;
      const stride = running ? 1.9 : 1.25;
      if (this.stepAcc > stride) { this.stepAcc = 0; this.onStep(running); }
    } else {
      this.bob *= 0.9;
    }

    if (this.airborne) {
      this.vy -= GRAVITY * dt;
      this.pos.y += this.vy * dt;
      if (this.pos.y <= ground && this.vy < 0) {
        this.pos.y = ground;
        this.vy = 0;
        this.airborne = false;
        this.onLand();
      }
    } else {
      const bobY = Math.sin(this.bob * 2) * (walking ? (running ? 0.07 : 0.04) : 0);
      // Walking off a ledge drops you; small rises are followed smoothly.
      if (this.pos.y - ground > 0.6) { this.airborne = true; this.vy = 0; }
      else this.pos.y = THREE.MathUtils.lerp(this.pos.y, ground + bobY, 1 - Math.exp(-dt * 14));
    }

    this.camera.position.copy(this.pos);
    this.camera.rotation.set(this.pitch, this.yaw, Math.sin(this.bob) * (walking ? 0.004 : 0), 'YXZ');
  }
}
