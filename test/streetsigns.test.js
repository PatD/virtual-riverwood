import { describe, it, expect } from 'vitest';
import { riverwood } from './fixtures.js';
import { findCorners, planSigns, signText } from '../src/world/streetsigns.js';
import { roundabout } from '../src/world/start.js';

const world = riverwood();
// A stand-in ground map: the streets themselves are blocked, everything else is open.
const ground = { isBlocked: (x, y) => { const r = world.nearestStreet(x, y, 4); return !!r && !/footway|cycleway|path/.test(r.t) && distTo(r, x, y) < 3; } };
function distTo(r, x, y) {
  let best = Infinity;
  for (let i = 0; i < r.pts.length - 1; i++) {
    const a = r.pts[i], b = r.pts[i + 1], dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy));
  }
  return best;
}

describe('street signs', () => {
  it('abbreviates the suffix the way a street sign does', () => {
    expect(signText('Mantle Drive')).toEqual({ main: 'Mantle', suffix: 'Dr' });
    expect(signText('Athletic Club Boulevard')).toEqual({ main: 'Athletic Club', suffix: 'Blvd' });
    expect(signText('Hansen Run')).toEqual({ main: 'Hansen Run', suffix: '' });
  });

  it('finds street corners with three or more arms, merging near-duplicates', () => {
    const corners = findCorners(world.layout.roads);
    expect(corners.length).toBeGreaterThan(60);
    for (const c of corners) expect(c.arms.length).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < corners.length; i++) for (let j = i + 1; j < corners.length; j++)
      expect(Math.hypot(corners[i].x - corners[j].x, corners[i].y - corners[j].y)).toBeGreaterThanOrEqual(14);
  });

  it('puts a sign off the street at each corner, none at the roundabout, naming the real streets', () => {
    const signs = planSigns(world, ground);
    expect(signs.length).toBeGreaterThan(60);
    const rb = roundabout(world);
    const names = new Set(world.layout.roads.map((r) => r.n).filter(Boolean));
    for (const s of signs) {
      expect(Math.hypot(s.corner[0] - rb.c[0], s.corner[1] - rb.c[1])).toBeGreaterThan(rb.radius + 20);
      expect(ground.isBlocked(s.x, s.y)).toBe(false);
      expect(Math.hypot(s.x - s.corner[0], s.y - s.corner[1])).toBeLessThan(10);
      expect(s.boards.length).toBeGreaterThanOrEqual(1);
      expect(s.boards.length).toBeLessThanOrEqual(2);
      for (const b of s.boards) expect(names.has(b.name)).toBe(true);
      if (s.boards.length === 2) expect(s.boards[0].name).not.toBe(s.boards[1].name);
    }
    expect(signs.some((s) => s.boards.map((b) => b.name).sort().join() === 'Mantle Drive,Mattingly Lane')).toBe(true);
  });
});
