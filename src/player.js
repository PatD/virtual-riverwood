import * as THREE from 'three';

// First-person walker: mouse look under pointer lock, WASD to move, Shift to
// run. Kept on the ground, out of walls, and inside the fog wall.

const EYE = 1.68;
const RADIUS = 0.35;
const WALK = 3.2;
const RUN = 7.5;
const WALL_KEEP = 5; // metres the player is held back from the fog wall

export class Player {
  constructor(camera, dom, world, collision) {
    this.camera = camera;
    this.dom = dom;
    this.world = world;
    this.collision = collision;
    this.yaw = 0;
    this.pitch = 0;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.keys = new Set();
    this.locked = false;
    this.bob = 0;
    this.stepAcc = 0;
    this.onStep = () => {};
    this.onWall = () => {};
    this.wallDist = Infinity;
    this._b = {};

    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.yaw -= e.movementX * 0.0022;
      this.pitch -= e.movementY * 0.0022;
      this.pitch = THREE.MathUtils.clamp(this.pitch, -1.45, 1.45);
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.dom;
      if (!this.locked) this.keys.clear();
    });
    window.addEventListener('keydown', (e) => { if (this.locked) this.keys.add(e.code); });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  lock() {
    // Chrome returns a promise that rejects outside a gesture; Safari returns nothing.
    try { this.dom.requestPointerLock()?.catch?.(() => {}); } catch { /* the pointerlockerror event handles it */ }
  }

  placeAt(x, y, facing = 0) {
    this.pos.set(x, this.world.heightAt(x, y) + EYE, -y);
    this.yaw = facing;
  }

  get forward() {
    return new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  update(dt) {
    const k = this.keys;
    const f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const s = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const running = k.has('ShiftLeft') || k.has('ShiftRight');
    const speed = running ? RUN : WALK;
    const fwd = this.forward;
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const want = new THREE.Vector3().addScaledVector(fwd, f).addScaledVector(right, s);
    if (want.lengthSq() > 0) want.normalize().multiplyScalar(speed);
    // Smooth acceleration, a little slippery as befits snow.
    this.vel.lerp(want, 1 - Math.exp(-dt * 8));

    const p = { x: this.pos.x + this.vel.x * dt, z: this.pos.z + this.vel.z * dt };
    this.collision.resolve(p, RADIUS);

    // Fog wall: slide along it instead of passing through.
    const b = this.world.boundaryDistance(p.x, -p.z, this._b);
    if (b.d < WALL_KEEP) {
      // Push back inward along the line to the closest boundary point.
      const nx = p.x - b.x, ny = -p.z - b.y;
      const len = Math.hypot(nx, ny) || 1;
      const sign = b.d < 0 ? -1 : 1;
      const tx = b.x + (nx / len) * sign * WALL_KEEP, ty = b.y + (ny / len) * sign * WALL_KEEP;
      p.x = tx; p.z = -ty;
      this.onWall();
    }
    this.wallDist = b.d;

    const moved = Math.hypot(p.x - this.pos.x, p.z - this.pos.z);
    this.pos.x = p.x; this.pos.z = p.z;
    const ground = this.world.groundAt(p.x, p.z);

    // Head bob and footsteps
    const sp = moved / Math.max(dt, 1e-4);
    if (sp > 0.5) {
      this.bob += moved * (running ? 1.5 : 1.9);
      this.stepAcc += moved;
      const stride = running ? 1.9 : 1.25;
      if (this.stepAcc > stride) { this.stepAcc = 0; this.onStep(running); }
    } else {
      this.bob *= 0.9;
    }
    const bobY = Math.sin(this.bob * 2) * (sp > 0.5 ? (running ? 0.07 : 0.04) : 0);
    this.pos.y = THREE.MathUtils.lerp(this.pos.y, ground + EYE + bobY, 1 - Math.exp(-dt * 14));

    this.camera.position.copy(this.pos);
    this.camera.rotation.set(this.pitch, this.yaw, Math.sin(this.bob) * (sp > 0.5 ? 0.004 : 0), 'YXZ');
  }
}
