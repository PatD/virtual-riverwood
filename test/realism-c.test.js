import { describe, expect, it } from 'vitest';
import { wingsOf, roofForm, inPoly } from '../src/world/footprints.js';
import { riverwood } from './fixtures.js';

describe('footprint wings', () => {
  it('keeps a plain rectangle as one block', () => {
    const ring = [[-6, -4], [6, -4], [6, 4], [-6, 4]];
    const w = wingsOf(ring, 12, 8);
    expect(w).toHaveLength(1);
    expect(w[0][2] * w[0][3]).toBeCloseTo(96, 0);
  });

  it('splits an L into a main block and an arm that together cover it', () => {
    // 14 x 10 box with a 6 x 4 notch out of one corner
    const ring = [[-7, -5], [7, -5], [7, 1], [1, 1], [1, 5], [-7, 5]];
    const w = wingsOf(ring, 14, 10);
    expect(w.length).toBe(2);
    const area = w.reduce((s, [, , a, b]) => s + a * b, 0);
    expect(area).toBeGreaterThan(116 * 0.94);
    expect(area).toBeLessThanOrEqual(116 + 1e-6);
    for (const [x, z] of w) expect(inPoly(x, z, ring)).toBe(true);
  });

  it('ignores slivers', () => {
    const ring = [[-6, -4], [6, -4], [6, 4], [-6, 4], [-6, 4.6], [-6.4, 4.6], [-6.4, 4]];
    expect(wingsOf(ring, 12.4, 8.6)).toHaveLength(1);
  });
});

describe('roof form from lidar points', () => {
  const sample = (fn, w = 14, d = 9) => {
    const pts = [];
    for (let x = -w / 2 + 0.5; x < w / 2; x += 0.9) for (let z = -d / 2 + 0.5; z < d / 2; z += 0.9) pts.push([x, z, fn(x, z) + Math.sin(x * 7 + z * 3) * 0.08]);
    return pts;
  };
  it.each([
    ['gable', (x, z) => 8 - Math.abs(z) * 0.7],
    ['hip', (x, z) => 8 - Math.max(Math.abs(z), Math.abs(x) - 2.5) * 0.7],
    ['across', (x, z) => 8 - Math.abs(x) * 0.6],
    ['flat', () => 5],
  ])('recognises a %s roof', (form, fn) => expect(roofForm(sample(fn), 14, 9)).toBe(form));

  it('needs enough points', () => expect(roofForm([[0, 0, 5]], 10, 8)).toBe(null));
});

describe('baked building data', () => {
  const B = riverwood().layout.buildings.filter((b) => b.inside);
  it('has wings for some real L-shaped homes, inside their bounding box', () => {
    const shaped = B.filter((b) => b.wings);
    expect(shaped.length).toBeGreaterThan(100);
    for (const b of shaped) for (const [x, z, w, d] of b.wings) {
      expect(Math.abs(x) + w / 2).toBeLessThanOrEqual(b.w / 2 + 0.3);
      expect(Math.abs(z) + d / 2).toBeLessThanOrEqual(b.d / 2 + 0.3);
    }
  });
  it('has lidar heights and roof forms for most homes', () => {
    // Homes added from newer sources went up after the 2014 lidar flight.
    const homes = B.filter((b) => !b.added && (b.area || 0) > 60 && (b.area || 0) < 420);
    expect(homes.filter((b) => b.hgt).length / homes.length).toBeGreaterThan(0.6);
    for (const b of homes.filter((b) => b.hgt)) {
      expect(b.hgt).toBeGreaterThan(2);
      expect([1, 2, 3]).toContain(b.lv);
    }
    expect(new Set(homes.map((b) => b.roof).filter(Boolean))).toEqual(new Set(['gable', 'hip', 'across', 'flat']));
  });
});
