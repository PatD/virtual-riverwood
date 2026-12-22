import * as THREE from 'three';
import { STEP_UP } from './world/collision.js';
import { FLY, FLY_FAST, CLIMB, ROOF_CLEARANCE, flightFloor, flightCeiling, ease, landingTime } from './raven.js';

// First-person walker. On desktop: mouse look under pointer lock, WASD to
// move, Shift to run, Space to jump. On touch screens the on-screen controls
// feed `touchMove`, `look()` and `jump()` instead. Kept on the ground, out of
// walls, and inside the fog wall, or inside a building's walls when indoors.
// R turns you into a raven (see raven.js): you fly where you look, over walls
// and rooftops, and R again glides you down to open ground.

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
    this.lookScale = 1; // from the settings menu
    this.bobbing = true; // the camera's sway while walking
    this.touchMove = { x: 0, y: 0 }; // joystick: x right, y forward, length up to 1
    this.bob = 0;
    this.stepAcc = 0;
    this.onStep = () => {};
    this.onWall = () => {};
    this.onLand = () => {};
    this.onRiver = () => {};
    this.onBump = () => {}; // (thing) when you walk into a person, an animal or a cart
    this.onFlap = () => {}; // (strength) a wingbeat
    this.onCeiling = () => {}; // reached the highest a raven may climb
    this.onLanded = () => {}; // back on two feet
    this.flying = false;
    this.landing = null; // { from, to, t, dur } while gliding down
    this.ride = null; // set while sitting on a carriage or in a boat
    this.altitude = 0; // eye height above the ground, metres
    this.roll = 0;
    this.flapT = 0;
    this.lastYaw = 0;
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
    sensitivity *= this.lookScale;
    this.yaw -= dx * sensitivity;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * sensitivity, -1.45, 1.45);
  }

  jump() {
    if (this.ride) return;
    if (this.flying) { // a strong wingbeat upward
      if (!this.landing) { this.vy = Math.max(this.vy, 0) + CLIMB * 0.8; this.onFlap(1); this.flapT = 0.3; }
      return;
    }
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
    this.ride = null;
    this.flying = false;
    this.landing = null;
    this.altitude = 0;
    this.roll = 0;
    this.vel.set(0, 0, 0);
    this.pos.set(x, this.space.groundAt(x, -y) + EYE, -y);
    this.yaw = facing;
    this.pitch = 0;
    this.vy = 0;
    this.airborne = false;
  }

  /** Turn into a raven and beat up into the air. */
  takeOff() {
    if (this.flying || this.space !== this.outdoors) return false;
    this.ride = null;
    this.flying = true;
    this.landing = null;
    this.airborne = false;
    this.vy = CLIMB * 1.1;
    this.flapT = 0;
    this.lastYaw = this.yaw;
    this.onFlap(1);
    return true;
  }

  /** Glide down to (x, z), scene coordinates, and stand up there. */
  landAt(x, z) {
    if (!this.flying || this.landing) return;
    const to = new THREE.Vector3(x, this.space.groundAt(x, z) + EYE, z);
    const dist = Math.hypot(x - this.pos.x, z - this.pos.z);
    this.landing = { from: this.pos.clone(), to, t: 0, dur: landingTime(this.pos.y - to.y, dist), pitch: this.pitch };
    this.vel.set(0, 0, 0);
    this.vy = 0;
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

  /** Take a seat: from now until placeAt or takeOff, `carry` moves you. */
  startRide(ride) {
    this.ride = ride;
    this.vel.set(0, 0, 0);
    this.vy = 0;
    this.airborne = false;
    this.pos.copy(ride.eye);
  }

  /** Riding: go where the seat goes, turning with it, free to look about. */
  carry(dt, eye, turn) {
    this.yaw += turn;
    // Across the ground exactly; the jolts up and down are softened.
    this.pos.set(eye.x, THREE.MathUtils.lerp(this.pos.y, eye.y, 1 - Math.exp(-dt * 12)), eye.z);
    this.wallDist = this.world.boundaryDistance(eye.x, -eye.z, this._b).d;
    this.camera.position.copy(this.pos);
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  update(dt) {
    if (this.ride) return;
    if (this.flying) { this.updateFlight(dt); return; }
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
      const bobY = Math.sin(this.bob * 2) * (walking && this.bobbing ? (running ? 0.07 : 0.04) : 0);
      // Walking off a ledge drops you; small rises are followed smoothly.
      if (this.pos.y - ground > 0.6) { this.airborne = true; this.vy = 0; }
      else this.pos.y = THREE.MathUtils.lerp(this.pos.y, ground + bobY, 1 - Math.exp(-dt * 14));
    }

    this.camera.position.copy(this.pos);
    this.camera.rotation.set(this.pitch, this.yaw, Math.sin(this.bob) * (walking && this.bobbing ? 0.004 : 0), 'YXZ');
  }
  /** Raven flight: where you look is where you go, over everything. */
  updateFlight(dt) {
    const L = this.landing;
    if (L) {
      // Glide down: across first, then a steep drop, flaring at the end.
      L.t = Math.min(1, L.t + dt / L.dur);
      const h = ease(Math.min(1, L.t * 1.25));
      const v = ease(L.t);
      this.pos.set(
        THREE.MathUtils.lerp(L.from.x, L.to.x, h),
        THREE.MathUtils.lerp(L.from.y, L.to.y, v),
        THREE.MathUtils.lerp(L.from.z, L.to.z, h),
      );
      // Keep the eye out of any roof on the way down.
      const roof = this.space.collision.roofAt?.(this.pos.x, this.pos.z) ?? -Infinity;
      if (roof > -Infinity) this.pos.y = Math.max(this.pos.y, Math.min(roof + ROOF_CLEARANCE, L.from.y));
      this.flapT -= dt;
      if (L.t > 0.8 && this.flapT <= 0) { this.onFlap(0.6); this.flapT = 0.25; }
      this.roll *= 0.9;
      if (L.t >= 1) {
        this.flying = false;
        this.landing = null;
        this.pos.copy(L.to);
        this.vel.set(0, 0, 0);
        this.vy = 0;
        this.airborne = false;
        this.altitude = 0;
        this.roll = 0;
        this.onLanded();
      }
      this.altitude = Math.max(0, this.pos.y - this.space.groundAt(this.pos.x, this.pos.z));
      this.camera.position.copy(this.pos);
      this.camera.rotation.set(this.pitch, this.yaw, this.roll, 'YXZ');
      return;
    }

    const { f, s, running } = this.intent();
    const k = this.keys;
    const lift = (k.has('Space') ? 1 : 0) - (k.has('KeyC') ? 1 : 0);
    const speed = running ? FLY_FAST : FLY;
    const cp = Math.cos(this.pitch);
    const look = new THREE.Vector3(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const want = new THREE.Vector3().addScaledVector(look, f * speed).addScaledVector(right, s * speed * 0.6);
    want.y += lift * CLIMB;
    const cur = new THREE.Vector3(this.vel.x, this.vy, this.vel.z);
    cur.lerp(want, 1 - Math.exp(-dt * 2.2));

    // Near the ceiling the air thins: climbing fades out.
    const ground = this.space.groundAt(this.pos.x, this.pos.z);
    const ceil = flightCeiling(ground, this.pos.y - ground);
    if (cur.y > 0) cur.y *= 1 - ceil.thin;

    const p = { x: this.pos.x + cur.x * dt, z: this.pos.z + cur.z * dt };
    let y = this.pos.y + cur.y * dt;

    // The fog wall holds a raven back just as it does a walker.
    const b = this.world.boundaryDistance(p.x, -p.z, this._b);
    if (b.d < WALL_KEEP) {
      const nx = p.x - b.x, ny = -p.z - b.y;
      const len = Math.hypot(nx, ny) || 1;
      const sign = b.d < 0 ? -1 : 1;
      p.x = b.x + (nx / len) * sign * WALL_KEEP; p.z = -(b.y + (ny / len) * sign * WALL_KEEP);
      this.onWall();
    }
    this.wallDist = b.d;

    // Over the river the floor is the water, not its bed.
    const rq = this.world.river?.query(p.x, -p.z, (this._rq ||= {}));
    const g = Math.max(this.space.groundAt(p.x, p.z), rq && rq.edge > 0 ? rq.level : -Infinity);
    const roof = this.space.collision.roofAt ? this.space.collision.roofAt(p.x, p.z) : -Infinity;
    const floor = flightFloor(g, roof);
    if (y < floor) { y = THREE.MathUtils.lerp(y, floor, 1 - Math.exp(-dt * 12)); if (y < floor - 1.5) y = floor - 1.5; cur.y = Math.max(cur.y, 0); }
    const max = g + (ceil.max - ground);
    if (y >= max) {
      if (this.pos.y < max) this.onCeiling();
      y = max; cur.y = Math.min(cur.y, 0);
    }

    this.pos.set(p.x, y, p.z);
    this.vel.set(cur.x, 0, cur.z);
    this.vy = cur.y;
    this.altitude = y - g;

    // Wingbeats: climbing, speeding up, or keeping aloft when slow.
    const sp = cur.length();
    this.flapT -= dt;
    const working = lift > 0 || (f > 0 && sp < speed * 0.85) || (running && f > 0);
    if (working && this.flapT <= 0) { this.onFlap(running ? 0.9 : 0.7); this.flapT = running ? 0.26 : 0.34; }

    // Bank into turns, a little rise and fall with each wingbeat.
    const turn = THREE.MathUtils.euclideanModulo(this.yaw - this.lastYaw + Math.PI, Math.PI * 2) - Math.PI;
    this.lastYaw = this.yaw;
    const rate = turn / Math.max(dt, 1e-4);
    const bank = THREE.MathUtils.clamp(rate * 0.06 - s * 0.12, -0.35, 0.35);
    this.roll = THREE.MathUtils.lerp(this.roll, bank, 1 - Math.exp(-dt * 4));
    this.bob += dt * (working ? 9 : 2.5);
    const beat = Math.sin(this.bob) * (working ? 0.05 : 0.015);

    this.camera.position.set(this.pos.x, this.pos.y + beat, this.pos.z);
    this.camera.rotation.set(this.pitch, this.yaw, this.roll, 'YXZ');
  }
}
