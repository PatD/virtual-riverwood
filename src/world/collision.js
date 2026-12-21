// Spatial hash of solid things (house footprints as oriented boxes, small round
// props and tree trunks) in scene X/Z, used to keep the player and the animals
// out of walls. Also holds walkable platforms (door steps and the like) that
// the player can step up onto.

const CELL = 16;
export const STEP_UP = 0.45; // tallest rise the player climbs without jumping

/** Push circle p (radius r) out of a round solid o. Mutates p; true on a hit. */
export function resolveCircle(o, p, r) {
  const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz), min = o.r + r;
  if (d >= min) return false;
  if (d > 1e-6) { p.x = o.x + (dx / d) * min; p.z = o.z + (dz / d) * min; }
  else p.x = o.x + min;
  return true;
}

/** Push circle p (radius r) out of an oriented box o ({x, z, hx, hz, yaw}). */
export function resolveBox(o, p, r) {
  const c = o.c ?? Math.cos(o.yaw), s = o.s ?? Math.sin(o.yaw);
  // Into the box's local frame. Scene yaw rotates +X to (cos, -sin) in X/Z.
  const dx = p.x - o.x, dz = p.z - o.z;
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const ex = o.hx + r, ez = o.hz + r;
  if (Math.abs(lx) >= ex || Math.abs(lz) >= ez) return false;
  let nx = lx, nz = lz;
  if (ex - Math.abs(lx) < ez - Math.abs(lz)) nx = (Math.sign(lx) || 1) * ex; else nz = (Math.sign(lz) || 1) * ez;
  p.x = o.x + nx * c + nz * s;
  p.z = o.z - nx * s + nz * c;
  return true;
}

/** A thin box from (ax, az) to (bx, bz), e.g. a fence run, in scene X/Z. */
export function boxAlong(ax, az, bx, bz, half = 0.12) {
  const len = Math.hypot(bx - ax, bz - az) || 1e-3;
  const ux = (bx - ax) / len, uz = (bz - az) / len;
  return { x: (ax + bx) / 2, z: (az + bz) / 2, hx: len / 2 + half, hz: half, yaw: Math.atan2(-uz, ux) };
}

function insideBox(o, x, z) {
  const dx = x - o.x, dz = z - o.z;
  return Math.abs(dx * o.c - dz * o.s) <= o.hx && Math.abs(dx * o.s + dz * o.c) <= o.hz;
}

export class Collision {
  constructor(boxes, circles, platforms = []) {
    this.grid = new Map();
    for (const b of boxes) this.addBox(b);
    for (const c of circles) this.insert(c, c.x, c.z, c.r, 'circle');
    for (const p of platforms) this.addPlatform(p);
  }

  addBox(b) {
    b.c = Math.cos(b.yaw); b.s = Math.sin(b.yaw);
    this.insert(b, b.x, b.z, Math.hypot(b.hx, b.hz), 'box');
  }

  /** A walkable top ({x, z, hx, hz, yaw, top}) the player can stand on. */
  addPlatform(b) {
    b.c = Math.cos(b.yaw); b.s = Math.sin(b.yaw);
    this.insert(b, b.x, b.z, Math.hypot(b.hx, b.hz), 'platform');
  }

  insert(o, x, z, r, kind) {
    o.kind = kind;
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++)
      for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
        const k = i * 100003 + j;
        let list = this.grid.get(k);
        if (!list) this.grid.set(k, (list = []));
        list.push(o);
      }
  }

  near(x, z) {
    return this.grid.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL)) || [];
  }

  /** Push a circle at (p.x, p.z) with radius r out of any solid. Mutates p. Returns true if it hit. */
  resolve(p, r) {
    let hit = false;
    for (let iter = 0; iter < 2; iter++) {
      for (const o of this.near(p.x, p.z)) {
        if (o.kind === 'circle') hit = resolveCircle(o, p, r) || hit;
        else if (o.kind === 'box') hit = resolveBox(o, p, r) || hit;
      }
    }
    return hit;
  }

  /**
   * Height of the highest platform under (x, z) that someone whose feet are
   * at `feet` can step onto, or -Infinity if there is none.
   */
  floorAt(x, z, feet = Infinity) {
    let best = -Infinity;
    for (const o of this.near(x, z)) {
      if (o.kind !== 'platform' || o.top > feet + STEP_UP || o.top <= best) continue;
      if (insideBox(o, x, z)) best = o.top;
    }
    return best;
  }

  /**
   * Top of the tallest building within `margin` of (x, z): its roof ridge
   * plus chimneys. -Infinity when there is none. Used to keep a flying raven above the rooftops.
   */
  roofAt(x, z, margin = 1) {
    let best = -Infinity;
    const r = margin; // boxes sit in every cell they overlap, so nearby cells suffice
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++)
      for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
        for (const o of this.grid.get(i * 100003 + j) || []) {
          if (o.kind !== 'box' || o.top === undefined || o.top <= best) continue;
          const dx = x - o.x, dz = z - o.z;
          if (Math.abs(dx * o.c - dz * o.s) > o.hx + margin || Math.abs(dx * o.s + dz * o.c) > o.hz + margin) continue;
          best = o.top;
        }
      }
    return best;
  }

  blocked(x, z, r) {
    const p = { x, z };
    return this.resolve(p, r);
  }
}
