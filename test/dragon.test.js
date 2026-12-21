import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { DRAGON, DragonSchedule, Stillness, findDragonSpot, planLanding, hermite, hermiteVel } from '../src/dragon.js';
import { TypedWords } from '../src/controls.js';

/** A seeded random number generator, so the runs are repeatable. */
function seeded(seed = 1) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

describe('dragon fly-overs', () => {
  it('never come more than a few times in any hour of play', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const sch = new DragonSchedule(seeded(seed), { ...DRAGON, gap: [10, 20], firstWait: [5, 10] }); // as often as it could want
      const starts = [];
      for (let t = 0; t < 6 * 3600; t += 1) if (sch.tick(1)) { sch.record(); starts.push(sch.t); }
      for (const s of starts) expect(starts.filter((x) => x >= s && x - s < 3600).length).toBeLessThanOrEqual(DRAGON.maxPerHour);
      expect(starts.length).toBeGreaterThanOrEqual(DRAGON.maxPerHour * 5);
    }
  });

  it('are random and rare with the real timings: none in the first few minutes, 2 to 3 an hour', () => {
    const sch = new DragonSchedule(seeded(7));
    const starts = [];
    for (let t = 0; t < 10 * 3600; t += 1) if (sch.tick(1)) { sch.record(); starts.push(sch.t); }
    expect(starts[0]).toBeGreaterThanOrEqual(DRAGON.firstWait[0]);
    expect(starts.length / 10).toBeGreaterThan(1.5);
    expect(starts.length / 10).toBeLessThanOrEqual(DRAGON.maxPerHour);
  });

  it('wait a while after a summoned visit', () => {
    const sch = new DragonSchedule(seeded(3));
    sch.t = sch.next - 1;
    sch.summoned();
    expect(sch.next - sch.t).toBeGreaterThanOrEqual(DRAGON.gap[0] / 2);
  });
});

describe('standing still', () => {
  it('counts seconds in one spot, ignores small shuffles, resets on a walk or indoors', () => {
    const s = new Stillness();
    for (let i = 0; i < 100; i++) s.update(1, (i % 2) * 0.3, 0);
    expect(s.secs).toBeGreaterThan(95);
    s.update(0, 0.1, 0); // paused: held
    expect(s.secs).toBeGreaterThan(95);
    s.update(1, 5, 0);
    expect(s.secs).toBe(0);
    for (let i = 0; i < 10; i++) s.update(1, 5, 0);
    expect(s.update(1, 5, 0, false)).toBe(0);
  });
});

describe('where the dragon lands', () => {
  const groundAt = () => 0;
  it('comes down in front of you, at a distance, on open ground', () => {
    const spot = findDragonSpot(0, 0, 0, -1, { clear: () => true, groundAt });
    const d = Math.hypot(spot.x, spot.z);
    expect(d).toBeGreaterThanOrEqual(DRAGON.ring[0]);
    expect(d).toBeLessThanOrEqual(DRAGON.ring[1]);
    expect(spot.z / d).toBeLessThan(-0.95); // straight ahead
  });

  it('keeps clear of buildings, and of anything blocking the view of it', () => {
    // A big hall stands straight ahead, 20 to 50 m away.
    const hall = (x, z, r) => x + r > 20 && x - r < 50 && Math.abs(z) - r < 12;
    const clear = (x, z, r) => !hall(x, z, r);
    const spot = findDragonSpot(0, 0, 1, 0, { clear, groundAt });
    expect(spot).not.toBeNull();
    expect(clear(spot.x, spot.z, 7)).toBe(true);
    // Not hidden behind the hall either.
    for (let k = 0; k <= 1; k += 0.05) expect(hall(spot.x * k, spot.z * k, 0)).toBe(false);
  });

  it('avoids steep slopes and gives up when nowhere is open', () => {
    const steep = (x) => x * 0.8;
    expect(findDragonSpot(0, 0, 1, 0, { clear: () => true, groundAt: steep })).toBeNull();
    expect(findDragonSpot(0, 0, 1, 0, { clear: () => false, groundAt })).toBeNull();
  });

  it('glides in to touch down at the spot almost at rest, facing you', () => {
    const pos = new THREE.Vector3(500, 200, -300), vel = new THREE.Vector3(-27, 0, 0);
    const face = Math.atan2(0 - 30, 0 - 0); // spot (30, 0) facing the player at the origin
    const path = planLanding(pos, vel, { x: 30, z: 0 }, 2, face);
    const p = new THREE.Vector3(), v = new THREE.Vector3();
    expect(hermite(p, path[0], 0).distanceTo(pos)).toBeLessThan(1e-6);
    expect(hermiteVel(v, path[0], 0).distanceTo(vel)).toBeLessThan(1e-6);
    const last = path[path.length - 1];
    expect(hermite(p, last, 1).distanceTo(new THREE.Vector3(30, 2, 0))).toBeLessThan(1e-6);
    hermiteVel(v, last, 1);
    expect(v.length()).toBeLessThan(2);
    expect(v.x).toBeLessThan(0); // still drifting toward the player as it lands
    // It comes in over the ground, not through it.
    for (let t = 0; t <= 0.9; t += 0.05) expect(hermite(p, last, t).y).toBeGreaterThan(2);
  });
});

describe('typing DRAGON', () => {
  it('calls the word and keeps its letters from firing their own keys', () => {
    let called = 0;
    const w = new TypedWords({ DRAGON: () => called++ });
    const res = [...'DRAGON'].map((k) => w.key(k));
    expect(called).toBe(1);
    expect(res[1]).toBe(true); // the R doesn't turn you into a raven
  });

  it('ignores lower case, and a slip restarts the word', () => {
    let called = 0;
    const w = new TypedWords({ DRAGON: () => called++ });
    expect([...'dragon'].map((k) => w.key(k)).some(Boolean)).toBe(false);
    for (const k of 'DRAXDRAGON') w.key(k);
    expect(called).toBe(1);
    for (const k of 'DRAG') w.key(k);
    w.key('e');
    for (const k of 'ON') w.key(k);
    expect(called).toBe(1);
    // A capital R on its own still turns you into a raven.
    expect(w.key('R')).toBe(false);
  });
});
