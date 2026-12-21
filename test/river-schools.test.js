import { describe, it, expect } from 'vitest';
import { riverwood } from './fixtures.js';
import { RiverPath } from '../src/world/riverpath.js';
import { riverTrail } from '../src/world/river.js';
import { startPose, roundabout } from '../src/world/start.js';
import { schoolBlocks } from '../src/world/houses.js';
import { wingsOf, blocksOf } from '../src/world/footprints.js';

const world = riverwood();

describe('the Neuse River', () => {
  const R = world.river;

  it('is baked with banks either side and lies inside the fog wall along its middle stretch', () => {
    expect(R).toBeTruthy();
    expect(R.n).toBeGreaterThan(100);
    for (let i = 0; i < R.n; i++) {
      expect(R.l[i]).toBeGreaterThanOrEqual(8);
      expect(R.r[i]).toBeGreaterThanOrEqual(8);
    }
    let inside = 0;
    for (let i = 0; i < R.n; i++) if (world.insideBoundary(R.x[i], R.y[i])) inside++;
    expect(inside * 6).toBeGreaterThan(1000); // over a kilometre of river in play
  });

  it('keeps the far bank inside the wall, so the whole river can be seen', () => {
    let ok = 0, n = 0;
    for (let i = 0; i < R.n; i += 5) {
      if (R.y[i] > 380 || R.y[i] < -900) continue;
      n++;
      const x = R.x[i] - R.nx(i) * (R.r[i] + 10), y = R.y[i] - R.ny(i) * (R.r[i] + 10);
      if (world.insideBoundary(x, y)) ok++;
    }
    expect(n).toBeGreaterThan(20);
    expect(ok / n).toBeGreaterThan(0.95);
  });

  it('flows downhill: the water never rises downstream and sits below both banks', () => {
    for (let i = 1; i < R.n; i++) expect(R.level[i]).toBeLessThanOrEqual(R.level[i - 1] + 1e-4);
    for (let i = 0; i < R.n; i += 7) {
      const bank = world.heightAt(R.x[i] + R.nx(i) * (R.l[i] + 6), R.y[i] + R.ny(i) * (R.l[i] + 6));
      expect(bank).toBeGreaterThan(R.level[i]);
      // The channel is cut below the surface.
      expect(world.rawHeight(R.x[i], R.y[i])).toBeLessThan(R.level[i]);
    }
  });

  it('tells water from bank', () => {
    const i = Math.floor(R.n / 2);
    expect(world.inRiver(R.x[i], R.y[i])).toBe(true);
    const bx = R.x[i] + R.nx(i) * (R.l[i] + 5), by = R.y[i] + R.ny(i) * (R.l[i] + 5);
    expect(world.inRiver(bx, by)).toBe(false);
    const q = R.query(bx, by);
    expect(q.edge).toBeCloseTo(-5, 0);
    expect(q.lat).toBeGreaterThan(0); // east bank is on the left looking downstream
  });

  it('works on a tiny straight river too', () => {
    const r = new RiverPath({ pts: Array.from({ length: 20 }, (_, i) => [0, 100 - i * 10, 10, 6]) });
    r.setLevels((x, y) => y / 100);
    expect(r.query(5, 50).edge).toBeCloseTo(5, 5); // left of a south-flowing river is east
    expect(r.query(-8, 50).edge).toBeCloseTo(-2, 5);
    expect(r.at(r.length / 2).y).toBeCloseTo(5, 5);
  });
});

describe('the Clayton River Walk', () => {
  it('runs for a good way inside the wall, between the village and the river', () => {
    const trail = riverTrail(world);
    let len = 0;
    for (let i = 1; i < trail.length; i++) len += Math.hypot(trail[i][0] - trail[i - 1][0], trail[i][1] - trail[i - 1][1]);
    expect(len).toBeGreaterThan(600);
    for (const p of trail) {
      expect(world.insideBoundary(p[0], p[1])).toBe(true);
      expect(world.inRiver(p[0], p[1])).toBe(false);
    }
  });
});

describe('the schools', () => {
  const schools = world.layout.buildings.filter((b) => b.building === 'school' && !b.lidarOnly);

  it('has both Riverwood Elementary and Riverwood Middle on their own grounds', () => {
    const names = schools.map((b) => b.name).sort();
    expect(names).toEqual(['Riverwood Elementary School', 'Riverwood Middle School']);
    for (const b of schools) {
      const ground = world.layout.areas.find((a) => a.k === 'school' && a.n === b.name);
      expect(ground).toBeTruthy();
      expect(b.inside).toBe(1);
    }
  });

  it('builds each school as its real blocks rather than one box', () => {
    for (const b of schools) {
      expect(b.parts.length).toBeGreaterThanOrEqual(5);
      const area = b.parts.reduce((s, [, , w, d]) => s + w * d, 0);
      // The blocks cover most of the real footprint, and far less than its bounding box.
      expect(area / b.area).toBeGreaterThan(0.85);
      expect(area / b.area).toBeLessThan(1.1);
      expect(area / (b.w * b.d)).toBeLessThan(0.6);
      const blocks = schoolBlocks(b);
      expect(blocks[0].part).toBe(0);
      for (const k of blocks) expect(k.w).toBeGreaterThanOrEqual(k.d);
    }
  });

  it('adds the mobile classrooms the map is missing', () => {
    const extra = world.layout.buildings.filter((b) => b.lidarOnly);
    expect(extra.filter((b) => b.name === 'Riverwood Elementary School').length).toBeGreaterThanOrEqual(3);
    for (const b of extra) expect(b.w * b.d).toBeLessThan(400);
  });

  it('splits a footprint round a courtyard without filling the courtyard', () => {
    const ring = [[-10, -10], [10, -10], [10, 10], [-10, 10]];
    const hole = [[-5, -5], [5, -5], [5, 5], [-5, 5]];
    const parts = wingsOf(ring, 20, 20, { cell: 1, max: 8, minArea: 10, minSide: 3, holes: [hole], rest: 0 });
    expect(parts.length).toBe(4);
    for (const [x, z, w, d] of parts) expect(Math.abs(x) - w / 2 >= 5 - 1e-6 || Math.abs(z) - d / 2 >= 5 - 1e-6).toBe(true);
  });
});

describe('blocks that turn with their wings', () => {
  it('finds a wing set at an angle to the rest', () => {
    // A 40 x 10 bar along x and a 30 x 8 bar at 30 degrees, overlapping at the origin.
    const t = Math.PI / 6, c = Math.cos(t), s = Math.sin(t);
    const bar2 = [[0, -4], [30, -4], [30, 4], [0, 4]].map(([x, z]) => [x * c - z * s, x * s + z * c]);
    const ring = [[-40, -5], [-2, -5], bar2[0], bar2[1], bar2[2], bar2[3], [-2, 5], [-40, 5]];
    const blocks = blocksOf(ring, { cell: 0.5, minSide: 3, minArea: 20 });
    expect(blocks.length).toBeGreaterThanOrEqual(2);
    expect(blocks.some((b) => Math.abs(b[4] - t) < 0.05 || Math.abs(b[4] - t + Math.PI / 2) < 0.05)).toBe(true);
  });
});

describe('where a walk begins', () => {
  it('starts on the green in the middle of the Athletic Club Boulevard roundabout', () => {
    const rb = roundabout(world);
    expect(rb).toBeTruthy();
    const s = startPose(world);
    const d = Math.hypot(s.x - rb.c[0], s.y - rb.c[1]);
    expect(d).toBeLessThan(rb.radius - 4);
    expect(world.insideBoundary(s.x, s.y)).toBe(true);
    // Facing the middle: forward is (-sin yaw, cos yaw) in layout terms.
    const fx = -Math.sin(s.facing), fy = Math.cos(s.facing);
    expect((rb.c[0] - s.x) * fx + (rb.c[1] - s.y) * fy).toBeGreaterThan(d * 0.99);
  });
});
