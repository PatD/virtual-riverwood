import * as THREE from 'three';

// Riding along: on the bench of a passing carriage, or in a boat on the Neuse.
// This keeps the passenger's eye on their seat and works out who is close
// enough to ask; the carriages and boats do their own driving.

export const REACH = { carriage: 4.6, boat: 5.5 }; // metres
const SITTING = 0.8; // eye above the seat, metres

/** Where the passenger sits, in each vehicle's own frame. */
export const SEATS = {
  coach: [0.4, 1.55, 0.72], wagon: [0.4, 1.5, 0.98], sleigh: [0, 1.1, -0.85],
  boat: [1.1, 0.42, 0],
};

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Is (x, z) within reach of `at` and roughly ahead of someone facing (fx, fz)? */
export function ahead(at, x, z, fx, fz, reach) {
  const dx = at.x - x, dz = at.z - z, d = Math.hypot(dx, dz);
  return d < reach && (d < 1.5 || (dx * fx + dz * fz) / d > 0.55) ? d : Infinity;
}

export class Rides {
  constructor({ carriages, boats, player }) {
    Object.assign(this, { carriages, boats, player });
    this.now = null; // { kind, type, c | b, eye, yaw }
    this.onEnd = () => {};
  }

  /** A carriage or a waiting ferry you could climb onto from (x, z), facing (fx, fz). */
  near(x, z, fx, fz) {
    let best = null, bd = Infinity;
    for (const c of this.carriages.list) {
      if (!c.track || !c.obj.visible) continue;
      const d = ahead(c.obj.position, x, z, fx, fz, REACH.carriage);
      if (d < bd) { bd = d; best = { kind: 'carriage', type: c.type, c, who: c.driver }; }
    }
    for (const b of this.boats.boats) {
      if (b.kind !== 'moored' || b.trip || !b.far) continue;
      const d = ahead(b.mesh.position, x, z, fx, fz, REACH.boat);
      if (d < bd) { bd = d; best = { kind: 'boat', type: 'boat', b, who: b.crew[0] }; }
    }
    return best;
  }

  board(ride) {
    this.now = { ...ride, eye: new THREE.Vector3(), yaw: null };
    if (ride.c) { ride.c.rider = true; ride.c.hold = 60; } else this.boats.setOff(ride.b);
    this.place(this.now);
    this.player.startRide(this.now);
    // Look the way you are going, over the bow or the horses' ears.
    this.player.yaw = this.now.yaw;
    this.player.pitch = -0.05;
  }

  /** Back on your own feet (or wings): the carriage waits a moment, the ferry goes home. */
  end() {
    const r = this.now;
    if (!r) return;
    this.now = null;
    if (r.c) { Object.assign(r.c, { rider: false, bound: null, onArrive: null }); r.c.hold = Math.max(r.c.hold, 4); } else this.boats.setOff(r.b, true);
    if (this.player.ride === r) this.player.ride = null;
    this.onEnd(r);
  }

  /** Eye position and heading (as a camera yaw) for the seat right now. */
  place(r) {
    const obj = r.c ? r.c.obj : r.b.mesh;
    obj.updateMatrixWorld();
    r.eye.fromArray(SEATS[r.type]).applyMatrix4(obj.matrixWorld);
    r.eye.y += SITTING;
    // A camera looks along -Z; carriages point along +Z and boats along +X.
    r.yaw = r.c ? obj.rotation.y + Math.PI : headingOf(obj) - Math.PI / 2;
  }

  /** After the carriages and boats have moved: carry the passenger along. */
  update(dt) {
    const r = this.now;
    if (!r) return;
    if (this.player.ride !== r) { this.end(); return; } // travelled away, or took wing
    const was = r.yaw;
    this.place(r);
    this.player.carry(dt, r.eye, wrap(r.yaw - was));
  }
}

const _f = new THREE.Vector3();
/** Scene yaw of an object's own +X axis. */
function headingOf(obj) {
  _f.set(1, 0, 0).applyQuaternion(obj.quaternion);
  return Math.atan2(-_f.z, _f.x);
}
