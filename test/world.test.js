import { describe, expect, it } from 'vitest';
import { mulberry32, pointInPoly, polyCentroid, rollingHills, TERRAIN } from '../src/world/data.js';
import { riverwood, squareWorld } from './fixtures.js';

describe('rollingHills', () => {
  it('stays within 0..1 and is deterministic', () => {
    for (let i = 0; i < 500; i++) {
      const x = i * 37.3 - 9000, y = i * -21.7 + 4000;
      const h = rollingHills(x, y);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThanOrEqual(1);
      expect(rollingHills(x, y)).toBe(h);
    }
  });

  it('is smooth: nearby points have nearby heights', () => {
    for (let i = 0; i < 200; i++) {
      const x = i * 13.1, y = i * 7.9;
      expect(Math.abs(rollingHills(x, y) - rollingHills(x + 1, y))).toBeLessThan(0.05);
    }
  });
});

describe('WorldData terrain', () => {
  it('interpolates the heightfield between grid points', () => {
    const w = squareWorld();
    // Column i sits at x = -50 + 4i with height i metres, so x = -48 is 0.5 m.
    expect(w.heightAt(-50, 0)).toBeCloseTo(0);
    expect(w.heightAt(-48, 0)).toBeCloseTo(0.5);
    expect(w.heightAt(-30, 10)).toBeCloseTo(5);
  });

  it('agrees between layout and scene coordinates', () => {
    const w = squareWorld();
    expect(w.groundAt(12, -7)).toBeCloseTo(w.heightAt(12, 7));
  });

  it('multiplies real relief by the exaggeration factor', () => {
    const flat = squareWorld({ exaggeration: 1, hills: 0 });
    const tall = squareWorld({ exaggeration: 2.5, hills: 0 });
    expect(tall.heightAt(10, 3)).toBeCloseTo(flat.heightAt(10, 3) * 2.5);
  });

  it('adds rolling hills on top', () => {
    const plain = squareWorld({ exaggeration: 1, hills: 0 });
    const hilly = squareWorld({ exaggeration: 1, hills: 10 });
    const dx = hilly.heightAt(0, 0) - plain.heightAt(0, 0);
    expect(dx).toBeGreaterThanOrEqual(0);
    expect(dx).toBeLessThanOrEqual(10);
  });

  it('gives the real village plenty of relief to walk over', () => {
    const w = riverwood();
    let lo = Infinity, hi = -Infinity;
    for (let x = -600; x <= 600; x += 25) for (let y = -600; y <= 600; y += 25) {
      if (!w.insideBoundary(x, y)) continue;
      const h = w.heightAt(x, y);
      lo = Math.min(lo, h); hi = Math.max(hi, h);
    }
    expect(TERRAIN.exaggeration).toBeGreaterThan(1);
    expect(hi - lo).toBeGreaterThan(40);
  });
});

describe('WorldData boundary', () => {
  const w = squareWorld();

  it('knows inside from outside', () => {
    expect(w.insideBoundary(0, 0)).toBe(true);
    expect(w.insideBoundary(45, 0)).toBe(false);
  });

  it('measures signed distance to the fog wall', () => {
    const r = w.boundaryDistance(30, 0);
    expect(r.d).toBeCloseTo(10);
    expect(r.x).toBeCloseTo(40);
    expect(r.y).toBeCloseTo(0);
    expect(w.boundaryDistance(45, 0).d).toBeCloseTo(-5);
  });
});

describe('WorldData streets', () => {
  const w = squareWorld();

  it('finds the street you are standing on', () => {
    expect(w.nearestStreet(20, 3).n).toBe('Long Street');
    expect(w.nearestStreet(2, -25).n).toBe('Cross Lane');
  });

  it('prefers a real street over a footpath at similar distance', () => {
    expect(w.nearestStreet(1, 4).n).toBe('Long Street');
  });

  it('returns null far from any street', () => {
    expect(w.nearestStreet(30, 30, 10)).toBeNull();
  });
});

describe('helpers', () => {
  it('mulberry32 is repeatable and uniform-ish', () => {
    const a = mulberry32(42), b = mulberry32(42);
    let sum = 0;
    for (let i = 0; i < 2000; i++) {
      const v = a();
      expect(v).toBe(b());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      sum += v;
    }
    expect(sum / 2000).toBeCloseTo(0.5, 1);
  });

  it('pointInPoly handles a concave shape', () => {
    const L = [[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]];
    expect(pointInPoly(2, 8, L)).toBe(true);
    expect(pointInPoly(8, 8, L)).toBe(false);
  });

  it('polyCentroid finds the middle of a square', () => {
    const c = polyCentroid([[0, 0], [4, 0], [4, 4], [0, 4]]);
    expect(c[0]).toBeCloseTo(2);
    expect(c[1]).toBeCloseTo(2);
  });
});
