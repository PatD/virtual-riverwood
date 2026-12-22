import { describe, it, expect } from 'vitest';
import { riverwood } from './fixtures.js';
import { planEntrance, ENTRANCE_PANEL } from '../src/world/entrance.js';
import { planSigns, layoutAtlas } from '../src/world/streetsigns.js';

const world = riverwood();
const streets = world.layout.roads.filter((r) => !/footway|cycleway|path/.test(r.t));

/** Metres from (x, y) to the nearest street centreline. */
function toStreet(x, y) {
  let best = Infinity;
  for (const r of streets) for (let i = 0; i < r.pts.length - 1; i++) {
    const a = r.pts[i], b = r.pts[i + 1], dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy));
  }
  return best;
}

describe('entrance sign', () => {
  const plan = planEntrance(world);

  it('stands on the Athletic Club Boulevard median beside Pritchard Road', () => {
    expect(plan).not.toBeNull();
    expect(world.insideBoundary(plan.x, plan.y)).toBe(true);
    const mouth = [(758.2 + 771.3) / 2, (440.9 + 434.6) / 2]; // the two junction points on Pritchard Road
    expect(Math.hypot(plan.x - mouth[0], plan.y - mouth[1])).toBeLessThan(20);
  });

  it('is clear of both carriageways from end to end', () => {
    for (let s = -1; s <= 1; s += 0.1) {
      const d = s * plan.halfWidth;
      expect(toStreet(plan.x + Math.cos(plan.yaw) * d, plan.y + Math.sin(plan.yaw) * d)).toBeGreaterThan(3.2);
    }
  });

  it('faces Pritchard Road', () => {
    // Out along the front lies the junction; the front of a scene yaw looks along (sin, -cos).
    expect(Math.sin(plan.yaw)).toBeCloseTo(plan.n[0], 6);
    expect(-Math.cos(plan.yaw)).toBeCloseTo(plan.n[1], 6);
    expect(plan.n[1]).toBeGreaterThan(0.5);
  });

  it('keeps clear of the street signs', () => {
    for (const s of planSigns(world, { isBlocked: () => false })) expect(Math.hypot(s.x - plan.x, s.y - plan.y)).toBeGreaterThan(5);
  });

  it('has its board in the carved atlas without overlapping the names', () => {
    const names = Array.from({ length: 60 }, (_, i) => `Street ${i}`);
    const { cells, height } = layoutAtlas(names, () => 700, [ENTRANCE_PANEL]);
    const p = cells.get(ENTRANCE_PANEL.name);
    for (const n of names) expect(cells.get(n).y + cells.get(n).h).toBeLessThan(p.y);
    expect(p.x + p.w).toBeLessThan(2048);
    expect(p.y + p.h).toBeLessThan(height);
  });
});
