// Spatial hash of solid things (house footprints as oriented boxes, small round
// props and tree trunks) in scene X/Z, used to keep the player and the animals
// out of walls.

const CELL = 16;

export class Collision {
  constructor(boxes, circles) {
    this.grid = new Map();
    for (const b of boxes) {
      b.c = Math.cos(b.yaw); b.s = Math.sin(b.yaw);
      const r = Math.hypot(b.hx, b.hz);
      this.insert(b, b.x, b.z, r, 'box');
    }
    for (const c of circles) this.insert(c, c.x, c.z, c.r, 'circle');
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
        if (o.kind === 'circle') {
          const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz), min = o.r + r;
          if (d < min && d > 1e-6) { p.x = o.x + (dx / d) * min; p.z = o.z + (dz / d) * min; hit = true; }
        } else {
          // Into the box's local frame. Scene yaw rotates +X to (cos, -sin) in X/Z.
          const dx = p.x - o.x, dz = p.z - o.z;
          const lx = dx * o.c - dz * o.s;
          const lz = dx * o.s + dz * o.c;
          const ex = o.hx + r, ez = o.hz + r;
          if (Math.abs(lx) < ex && Math.abs(lz) < ez) {
            let nx = lx, nz = lz;
            if (ex - Math.abs(lx) < ez - Math.abs(lz)) nx = Math.sign(lx) * ex; else nz = Math.sign(lz) * ez;
            p.x = o.x + nx * o.c + nz * o.s;
            p.z = o.z - nx * o.s + nz * o.c;
            hit = true;
          }
        }
      }
    }
    return hit;
  }

  blocked(x, z, r) {
    const p = { x, z };
    return this.resolve(p, r);
  }
}
