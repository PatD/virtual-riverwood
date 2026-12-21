import { describe, it, expect } from 'vitest';
import { findLandingSpot, flightFloor, flightCeiling, CEILING, FLY, FLY_FAST, landingTime } from '../src/raven.js';
import { Collision } from '../src/world/collision.js';
import { WALK, RUN } from '../src/player.js';

// A small village: two houses with roofs, on flat ground, inside a 200 m square.
function village() {
  const houses = [
    { x: 0, z: 0, hx: 6, hz: 5, yaw: 0, top: 9 },
    { x: 20, z: 0, hx: 5, hz: 5, yaw: 0.4, top: 8 },
  ];
  const fence = { x: 0, z: 20, hx: 8, hz: 0.12, yaw: 0 }; // no roof height
  const col = new Collision([...houses, fence], [{ x: -15, z: 0, r: 0.5 }]);
  return {
    col,
    opts: {
      blocked: (x, z, r) => col.blocked(x, z, r),
      roofAt: (x, z) => col.roofAt(x, z, 1.2),
      inside: (x, z) => Math.abs(x) < 100 && Math.abs(z) < 100,
      groundAt: () => 0,
    },
  };
}

describe('raven flight limits', () => {
  it('flies faster than running and climbs no higher than 3,000 ft', () => {
    expect(FLY).toBeGreaterThan(RUN);
    expect(FLY_FAST).toBeGreaterThan(FLY);
    expect(RUN).toBeGreaterThan(WALK);
    expect(CEILING).toBeCloseTo(914.4, 1);
    expect(flightCeiling(50, 10).max).toBeCloseTo(50 + 914.4, 1);
    expect(flightCeiling(50, 100).thin).toBe(0);
    expect(flightCeiling(50, CEILING).thin).toBe(1);
  });

  it('keeps the eye above roofs and the ground', () => {
    expect(flightFloor(10, -Infinity)).toBeGreaterThan(10);
    expect(flightFloor(10, 25)).toBeGreaterThan(25);
  });

  it('knows how tall the roof under you is, and nothing over open ground', () => {
    const { col } = village();
    expect(col.roofAt(0, 0)).toBe(9);
    expect(col.roofAt(6.5, 0)).toBe(9); // under the eaves, just outside the wall
    expect(col.roofAt(20, 0)).toBe(8);
    expect(col.roofAt(0, 40)).toBe(-Infinity);
    expect(col.roofAt(0, 20)).toBe(-Infinity); // fences don't count as roofs
  });

  it('takes a moment longer to glide down from higher up, within limits', () => {
    expect(landingTime(5, 0)).toBeGreaterThanOrEqual(1.1);
    expect(landingTime(900, 50)).toBeLessThanOrEqual(6);
    expect(landingTime(300, 0)).toBeGreaterThan(landingTime(20, 0));
  });
});

describe('landing', () => {
  it('lands straight down over open ground', () => {
    const { opts } = village();
    expect(findLandingSpot(0, 50, opts)).toEqual({ x: 0, z: 50 });
  });

  it('never lands on or inside a building, even when flying right over one', () => {
    const { col, opts } = village();
    for (const [x, z] of [[0, 0], [3, -2], [20, 0], [22, 3], [6.2, 0], [12, 0]]) {
      const s = findLandingSpot(x, z, opts);
      expect(s).not.toBeNull();
      expect(col.roofAt(s.x, s.z, 1.2)).toBe(-Infinity);
      expect(col.blocked(s.x, s.z, 1.3)).toBe(false);
      // and it is the nearest clear ground, not somewhere far off
      expect(Math.hypot(s.x - x, s.z - z)).toBeLessThan(15);
    }
  });

  it('stays inside the fog wall and off steep banks and people', () => {
    const { opts } = village();
    const s = findLandingSpot(99.5, 0, opts);
    expect(Math.abs(s.x)).toBeLessThan(100);
    const steep = findLandingSpot(0, 50, { ...opts, groundAt: (x) => (x < 3 ? x * 3 : 9) });
    expect(steep.x).toBeGreaterThanOrEqual(3);
    const crowd = findLandingSpot(0, 50, { ...opts, occupied: (x, z) => Math.hypot(x, z - 50) < 4 });
    expect(Math.hypot(crowd.x, crowd.z - 50)).toBeGreaterThanOrEqual(4);
  });

  it('gives up rather than landing somewhere unsafe', () => {
    const { opts } = village();
    expect(findLandingSpot(0, 0, { ...opts, inside: () => false, reach: 20 })).toBeNull();
  });
});
