import { describe, expect, it } from 'vitest';
import { SURFACE_STEP, TERRAIN } from '../src/world/data.js';
import { ribbon } from '../src/world/cobbles.js';
import { footprint, HOUSE_SCALE } from '../src/world/houses.js';
import { groundOffset } from '../src/world/props.js';
import { mat4 } from '../src/world/meshkit.js';
import { riverwood } from './fixtures.js';

describe('ground surface', () => {
  const world = riverwood();
  const t = world.t, step = t.step * SURFACE_STEP;

  it('passes exactly through the terrain mesh vertices', () => {
    for (let k = 0; k < 50; k++) {
      const i = 10 + k * 3, j = 20 + k * 5;
      const x = t.minX + i * step, y = t.minY + j * step;
      expect(world.heightAt(x, y)).toBeCloseTo(world.heights[j * SURFACE_STEP * t.cols + i * SURFACE_STEP], 5);
    }
  });

  it('is flat within each mesh triangle, so nothing floats between vertices', () => {
    // Midpoint of a triangle edge is the average of its two ends.
    const x0 = t.minX + 120 * step, y0 = t.minY + 140 * step;
    const a = world.heightAt(x0, y0), b = world.heightAt(x0 + step, y0);
    expect(world.heightAt(x0 + step / 2, y0)).toBeCloseTo((a + b) / 2, 5);
  });

  it('keeps the exaggeration about 20% below the last version', () => {
    expect(TERRAIN.exaggeration).toBeCloseTo(2.2 * 0.8, 2);
    expect(TERRAIN.hills).toBeCloseTo(7 * 0.8, 2);
  });
});

describe('ribbon', () => {
  const flat = () => 10;

  it('lays four vertices per cross-section along a street', () => {
    const r = ribbon([[0, 0], [10, 0]], 6, flat, { sample: 2 });
    expect(r.pos.length / 3).toBe(6 * 4); // 0, 2, 4, 6, 8, 10 m
    expect(r.alpha.slice(0, 4)).toEqual([0, 1, 1, 0]);
    expect(r.idx.length).toBe(5 * 3 * 6);
  });

  it('sits just above the ground and spans the requested width', () => {
    const r = ribbon([[0, 0], [10, 0]], 6, flat);
    const zs = [r.pos[5], r.pos[8]]; // inner edge vertices of the first section (scene z = -y)
    expect(Math.abs(zs[0] - zs[1])).toBeCloseTo(6);
    expect(r.pos[1]).toBeGreaterThan(10);
    expect(r.pos[1]).toBeLessThan(10.2);
  });
});

describe('houses', () => {
  it('builds ordinary homes 5% smaller than their footprint', () => {
    const [w, d] = footprint({ w: 14, d: 10, area: 140 });
    expect(w).toBeCloseTo(14 * HOUSE_SCALE);
    expect(d).toBeCloseTo(10 * HOUSE_SCALE);
  });

  it('leaves big halls and schools at full size', () => {
    expect(footprint({ w: 40, d: 20, area: 800 })).toEqual([40, 20]);
  });
});

describe('groundOffset', () => {
  it('measures the ground under a point of a frame, for setting posts', () => {
    const m = mat4(0, 5, 0, 0);
    const slope = (X) => 5 + X * 0.5; // rises half a metre per metre east
    expect(groundOffset(m, slope, 2)).toBeCloseTo(1);
    expect(groundOffset(m, slope, -2)).toBeCloseTo(-1);
    expect(groundOffset(m, null, 2)).toBe(0);
  });
});

describe('hand-laid cobbles', () => {
  it('packs stones of many sizes without overlap, wrapping at the edges', async () => {
    const { packStones } = await import('../src/world/stonepaint.js');
    const { mulberry32 } = await import('../src/world/data.js');
    const size = 512, gap = 2;
    const stones = packStones({ size, rMax: 40, rMin: 5, gap, rand: mulberry32(3) });
    expect(stones.length).toBeGreaterThan(150);
    const radii = stones.map((s) => s.r);
    expect(Math.max(...radii)).toBeGreaterThan(30);
    expect(Math.min(...radii)).toBeLessThan(8);
    // A real mix: no single size dominates
    const big = radii.filter((r) => r > 20).length, small = radii.filter((r) => r < 12).length;
    expect(big).toBeGreaterThan(10);
    expect(small).toBeGreaterThan(big);
    const wrap = (d) => d - size * Math.round(d / size);
    for (let i = 0; i < stones.length; i++)
      for (let j = i + 1; j < stones.length; j++) {
        const a = stones[i], b = stones[j];
        expect(Math.hypot(wrap(a.x - b.x), wrap(a.y - b.y))).toBeGreaterThanOrEqual(a.r + b.r + gap - 1e-9);
      }
  });

  it('leaves bare earth between stones on loose paths', async () => {
    const { packStones } = await import('../src/world/stonepaint.js');
    const { mulberry32 } = await import('../src/world/data.js');
    const tight = packStones({ size: 512, rMax: 40, rMin: 5, gap: 2, rand: mulberry32(4) });
    const loose = packStones({ size: 512, rMax: 40, rMin: 5, gap: 2, skip: 0.3, rand: mulberry32(4) });
    const area = (st) => st.reduce((a, s) => a + s.r * s.r, 0);
    expect(area(loose)).toBeLessThan(area(tight) * 0.9);
  });
});

describe('hand-laid wobble', () => {
  const flat = () => 10;
  const straight = [[0, 0], [100, 0]];

  it('leaves a ribbon straight unless asked', () => {
    const r = ribbon(straight, 6, flat);
    for (let i = 0; i < r.pos.length; i += 12) expect(r.pos[i + 5] + r.pos[i + 8]).toBeCloseTo(0, 6);
  });

  it('drifts a few percent off true, gently, and meets the ends exactly', () => {
    const r = ribbon(straight, 6, flat, { wobble: 0.03, seed: 4 });
    const n = r.pos.length / 12;
    let maxOff = 0, maxStep = 0, prev = 0;
    for (let k = 0; k < n; k++) {
      const zl = r.pos[k * 12 + 5], zr = r.pos[k * 12 + 8];
      const mid = (zl + zr) / 2;
      maxOff = Math.max(maxOff, Math.abs(mid));
      if (k) maxStep = Math.max(maxStep, Math.abs(mid - prev));
      prev = mid;
      // Width stays within about 3% x 2 edges of what was asked.
      expect(Math.abs(Math.abs(zl - zr) - 6)).toBeLessThan(6 * 0.03 * 2.4 + 1e-6);
    }
    expect(maxOff).toBeGreaterThan(0.1);
    expect(maxOff).toBeLessThan(0.03 * 9 + 0.2);
    expect(maxStep).toBeLessThan(0.3); // over 2 m: a curve, not a kink
    const first = r.pos.slice(0, 12), last = r.pos.slice(-12);
    expect((first[5] + first[8]) / 2).toBeCloseTo(0, 6);
    expect((last[5] + last[8]) / 2).toBeCloseTo(0, 6);
  });
});
