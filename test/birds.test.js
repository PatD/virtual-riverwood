import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Birds, SPECIES, archHeight, archShape, birdParts, roomOn } from '../src/life/birds.js';
import { clearSpan } from '../src/world/houses.js';
import { fence } from '../src/world/props.js';
import { MeshKit, mat4 } from '../src/world/meshkit.js';
import { squareWorld } from './fixtures.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// A row of ridges, rails and sign tops across the small test world.
function aviary() {
  const world = squareWorld();
  const perches = [];
  for (let x = -36; x <= 36; x += 8) for (let z = -36; z <= 36; z += 12) {
    const y = world.groundAt(x, z);
    perches.push({ kind: 'roof', a: V(x - 3, y + 8, z), b: V(x + 3, y + 8, z) });
    perches.push({ kind: 'fence', a: V(x, y + 1, z + 5), b: V(x + 2, y + 1, z + 5) });
  }
  const collision = { blocked: () => false, roofAt: () => -Infinity };
  const birds = new Birds(new THREE.Scene(), world, { perches, homes: Array(60).fill({}) }, collision, { isBlocked: () => false });
  birds.nextPassing = Infinity;
  return { world, birds };
}

describe('where birds sit', () => {
  it('keeps to a stretch of ridge clear of the chimneys', () => {
    expect(clearSpan(5, [])).toEqual([-5, 5]);
    expect(clearSpan(5, [2])).toEqual([-5, 1.1]);
    expect(clearSpan(5, [3, -3])).toEqual([-2.1, 2.1]);
    expect(clearSpan(0.6, [0])).toBe(null);
  });

  it('gets a rail between every pair of fence posts, on top of the snow', () => {
    const rails = fence(new MeshKit(), mat4(10, 5, 0), 7.2, () => 0.5);
    expect(rails.length).toBe(3);
    for (const { a, b } of rails) { expect(a.y).toBeCloseTo(6.04, 5); expect(b.x).toBeGreaterThan(a.x); }
  });

  it('fits only so many on a perch', () => {
    const rail = { kind: 'fence', a: V(0, 0, 0), b: V(2, 0, 0) }, sign = { kind: 'sign', a: V(0, 0, 0), b: V(0, 0, 0) };
    expect(roomOn(rail, 'sparrow')).toBeGreaterThan(5);
    expect(roomOn(rail, 'crow')).toBe(2);
    expect(roomOn(sign, 'crow')).toBe(1);
  });
});

describe('flight', () => {
  it('arches over a house in the way', () => {
    const a = V(0, 1, 0), b = V(40, 1, 0), roof = (x) => (x > 15 && x < 25 ? 12 : 0);
    const h = archHeight(a, b, roof);
    for (let u = 0.4; u <= 0.6; u += 0.05) expect(1 + archShape(u) * h).toBeGreaterThan(12);
    expect(archHeight(a, b, () => 0)).toBeLessThan(5);
  });
});

describe('the flocks', () => {
  let world, birds;
  beforeAll(() => { ({ world, birds } = aviary()); });

  it('has a colour for every part of every kind of bird', () => {
    const n = birdParts().length;
    for (const s of Object.values(SPECIES)) for (const c of s.colors) { expect(c.length).toBe(n); expect(c.every(Boolean)).toBe(true); }
  });

  it('stays put while you keep your distance, and leaves together when you come close', () => {
    const f = birds.flocks.find((o) => o.birds.length > 1);
    f.timer = Infinity;
    const was = f.perch, eye = f.pos.clone().add(V(0, 0, f.s.shy + 6));
    birds.update(0.02, eye, {});
    expect(f.state).toBe('sit');
    let flushed = 0;
    birds.onFlush = () => flushed++;
    birds.update(0.02, f.birds[0].pos.clone().add(V(0.5, 0, 0.5)), {});
    expect(f.state).toBe('fly');
    expect(flushed).toBeGreaterThan(0);
    expect(was.flock).toBe(null);
    expect(f.perch.flock).toBe(f);
    f.timer = Infinity;
    for (let i = 0; i < 2000 && f.state === 'fly'; i++) birds.update(0.03, V(200, 0, 200), {});
    expect(f.state).toBe('sit');
    for (const b of f.birds) {
      expect(b.pos.distanceTo(b.spot)).toBeLessThan(0.5);
      expect(Number.isFinite(b.yaw)).toBe(true);
    }
    expect(f.perch.a.distanceTo(was.a)).toBeGreaterThan(10);
  });

  it('never shares a perch, and only draws what is near', () => {
    for (let i = 0; i < 4000; i++) birds.update(0.05, V(0, 20, 0), {});
    const held = birds.flocks.map((f) => f.perch);
    expect(new Set(held).size).toBe(held.length);
    birds.update(0.02, V(5000, 0, 0), {});
    expect(birds.crowd.meshes[0].count).toBe(0);
  });

  it('sleeps through the night: no calls, no wandering', () => {
    let calls = 0;
    birds.onCall = () => calls++;
    const eye = V(0, 60, 0); // too high to startle any
    for (let i = 0; i < 400; i++) birds.update(0.05, eye, { darkness: 1 }); // let any still in the air land
    calls = 0;
    const at = birds.flocks.map((f) => f.perch);
    for (let i = 0; i < 4000; i++) birds.update(0.05, eye, { darkness: 1 });
    expect(calls).toBe(0);
    expect(birds.flocks.map((f) => f.perch)).toEqual(at);
    for (let i = 0; i < 4000; i++) birds.update(0.05, eye, { darkness: 0 });
    expect(calls).toBeGreaterThan(5);
  });

  it('sends a flock across the sky by day, well above the ground, and lets it go', () => {
    birds.nextPassing = 0;
    birds.update(0.02, V(0, 5, 0), { darkness: 1 });
    expect(birds.passing).toBe(null);
    birds.update(0.02, V(0, 5, 0), {});
    const f = birds.passing;
    expect(f.birds.length).toBeGreaterThan(4);
    let low = Infinity, near = Infinity;
    for (let i = 0; i < 3000 && birds.passing === f; i++) {
      birds.update(0.05, V(0, 5, 0), {});
      for (const b of f.birds) low = Math.min(low, b.pos.y - world.groundAt(b.pos.x, b.pos.z));
      near = Math.min(near, Math.hypot(f.pos.x, f.pos.z));
    }
    expect(birds.passing).not.toBe(f);
    expect(low).toBeGreaterThan(4);
    expect(near).toBeLessThan(200);
  });
});
