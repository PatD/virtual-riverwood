import { describe, expect, it } from 'vitest';
import { riverwood } from './fixtures.js';

const world = riverwood();
const L = world.layout;
const added = L.buildings.filter((b) => b.added);
const on = (street) => added.filter((b) => b['addr:street'] === street);

describe('homes newer than OpenStreetMap', () => {
  it('fills Walton Farms with its real homes', () => {
    expect(added.length).toBeGreaterThan(140);
    expect(on('Gretzky Parkway').length).toBeGreaterThan(45);
    expect(on('Picabo Street').length).toBeGreaterThan(18);
    expect(on('Favre Street').length).toBeGreaterThan(30);
    expect(on('Thorpe Street').length).toBeGreaterThan(20);
    expect(on('Club Connection Boulevard').filter((b) => b.building === 'apartments')).toHaveLength(13);
  });

  it('keeps every one of them inside the fog wall', () => {
    for (const b of added) {
      expect(b.inside).toBe(1);
      expect(world.boundaryDistance(b.c[0], b.c[1]).d).toBeGreaterThan(12);
    }
  });

  it('never stacks two buildings on one spot', () => {
    const close = [];
    for (const b of added) for (const o of L.buildings) {
      if (o !== b && Math.hypot(o.c[0] - b.c[0], o.c[1] - b.c[1]) <= 7) close.push([b.id, o.id]);
    }
    expect(close).toEqual([]);
  });

  it('keeps them off the carriageways', () => {
    const blocked = new Set();
    const roads = L.roads.filter((q) => q.t === 'residential' && q.pts.some((p) => p[1] < -400));
    for (const b of added) {
      const ca = Math.cos(b.a), sa = Math.sin(b.a);
      for (const { pts } of roads) for (let i = 0; i < pts.length - 1; i++) for (let t = 0; t <= 1; t += 0.05) {
        const x = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t - b.c[0], y = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t - b.c[1];
        if (Math.abs(x * ca + y * sa) < b.w / 2 && Math.abs(y * ca - x * sa) < b.d / 2) blocked.add(`${b['addr:housenumber']} ${b['addr:street']}`);
      }
    }
    expect([...blocked]).toEqual([]);
  });

  it('names the two newest streets', () => {
    const names = L.roads.map((r) => r.n);
    expect(names).toContain('Favre Street');
    expect(names).toContain('Thorpe Street');
  });
});
