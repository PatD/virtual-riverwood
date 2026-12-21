import { mulberry32, pointInPoly } from './data.js';
import { describeBuilding, themeFor, THEMES } from './businesses.js';
import { NAMES_F, NAMES_M } from '../life/life.js';

// Every house, hall and shop door you can walk through, with what's behind it.

const REACH = 2.8; // metres from the door step

export class Doors {
  constructor(world, homes) {
    this.homes = homes.filter((h) => h.kind !== 'shed');
    this.pois = world.layout.pois || [];
    this.schools = (world.layout.areas || []).filter((a) => a.k === 'school' && a.n).map((a) => ({ name: a.n, contains: (x, y) => pointInPoly(x, y, a.pts) }));
    this.cache = new Map();
    // Bucket doors on a 20 m grid so the per-frame lookup stays cheap.
    this.cell = 20;
    this.grid = new Map();
    for (const h of this.homes) {
      const k = this.key(h.door[0], h.door[1]);
      if (!this.grid.has(k)) this.grid.set(k, []);
      this.grid.get(k).push(h);
    }
  }

  key(x, y) { return `${Math.floor(x / this.cell)},${Math.floor(y / this.cell)}`; }

  /** The door you're standing at and facing (layout x, y and a facing vector), if any. */
  at(x, y, fx = 0, fy = 0) {
    let best = null, bestD = REACH;
    const gx = Math.floor(x / this.cell), gy = Math.floor(y / this.cell);
    for (let i = gx - 1; i <= gx + 1; i++)
      for (let j = gy - 1; j <= gy + 1; j++)
        for (const h of this.grid.get(`${i},${j}`) || []) {
          const dx = h.door[0] - x, dy = h.door[1] - y, d = Math.hypot(dx, dy);
          if (d >= bestD) continue;
          // Facing roughly toward the building, not walking away from it.
          const bx = h.building.c[0] - x, by = h.building.c[1] - y, bl = Math.hypot(bx, by) || 1;
          if ((fx || fy) && (bx * fx + by * fy) / bl < 0.2) continue;
          best = h; bestD = d;
        }
    return best;
  }

  /** Title, subtitle and interior sections for a building, worked out once. */
  info(home) {
    let v = this.cache.get(home);
    if (v) return v;
    // A shop door leads to that business (or the few sharing that door).
    const desc = home.shops ? shopInfo(home.shops) : describeBuilding(home, [], this.schools);
    if (desc) v = { ...desc, shop: true };
    else {
      const r = mulberry32(home.building.id % 2147483647 || 7);
      const female = r() < 0.5;
      const name = female ? NAMES_F[Math.floor(r() * NAMES_F.length)] : NAMES_M[Math.floor(r() * NAMES_M.length)];
      const big = home.kind === 'hall';
      v = { title: big ? `${name}'s longhall` : `${name}'s house`, subtitle: big ? 'Longhall' : 'Home', shop: false, sections: null };
    }
    v.seed = ((home.building.id % 2147483647) + (home.doorIndex || 0) * 7919) % 2147483647 || 1;
    this.cache.set(home, v);
    return v;
  }

  /** Where to stand on leaving: on the step, facing away from the door. */
  exitPose(home) {
    const dx = home.door[0] - home.building.c[0], dy = home.door[1] - home.building.c[1];
    return { x: home.door[0], y: home.door[1], facing: Math.atan2(-dx, dy) };
  }
}

/** Title, subtitle and interior sections for the business(es) behind one shop door. */
export function shopInfo(shops) {
  const sections = shops.slice(0, 4).map((p) => ({ theme: themeFor(p), name: p.name }));
  const first = sections[0];
  if (shops.length === 1) return { title: first.name, subtitle: THEMES[first.theme].label, sections };
  return { title: `${first.name} and ${shops.length - 1} more`, subtitle: 'Shared shopfront', sections };
}
