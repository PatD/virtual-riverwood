import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Collision, boxAlong, resolveBox, STEP_UP } from '../src/world/collision.js';
import { Player, EYE } from '../src/player.js';

// The player listens for keys and the pointer; give it a stand-in document and window.
const events = { addEventListener() {} };
globalThis.document ??= { ...events, pointerLockElement: null };
globalThis.window ??= events;

// A flat world with no fog wall, for driving the player directly.
const flatWorld = { groundAt: () => 0, boundaryDistance: () => ({ d: 1e9, x: 0, y: 0 }) };

function walker(collision, groundAt = () => 0) {
  const p = new Player(new THREE.PerspectiveCamera(), { requestPointerLock() {} }, flatWorld, collision);
  p.setSpace({ groundAt, collision, fogWall: false });
  p.placeAt(0, 0, 0);
  return p;
}

describe('collision shapes', () => {
  it('boxAlong makes a thin box covering the segment', () => {
    const b = boxAlong(0, 0, 10, 0, 0.1);
    expect(b.hx).toBeCloseTo(5.1);
    const p = { x: 5, z: 0.05 };
    expect(resolveBox(b, p, 0.3)).toBe(true);
    expect(Math.abs(p.z)).toBeGreaterThanOrEqual(0.4 - 1e-9);
  });

  it('a diagonal fence blocks along its whole length', () => {
    const col = new Collision([boxAlong(0, 0, 8, 8)], []);
    for (const t of [0.5, 4, 7.5]) expect(col.blocked(t, t, 0.35)).toBe(true);
    expect(col.blocked(4, 0, 0.35)).toBe(false);
  });

  it('floorAt returns only platforms within a step of the feet', () => {
    const col = new Collision([], [], [{ x: 0, z: 0, hx: 1, hz: 1, yaw: 0, top: 0.25 }, { x: 0, z: 0, hx: 1, hz: 1, yaw: 0, top: 2 }]);
    expect(col.floorAt(0, 0, 0)).toBeCloseTo(0.25);
    expect(col.floorAt(0, 0, 1.8)).toBeCloseTo(2);
    expect(col.floorAt(5, 5, 0)).toBe(-Infinity);
    expect(STEP_UP).toBeGreaterThan(0.25);
  });
});

describe('player movement', () => {
  it('does not tunnel through a thin rail at full run on a long frame', () => {
    const col = new Collision([boxAlong(-5, -1, 5, -1, 0.05)], []);
    const p = walker(col);
    p.vel.set(0, 0, -40); // 40 m/s toward the rail (scene -Z is north)
    p.keys.add('KeyW'); p.keys.add('ShiftLeft');
    for (let i = 0; i < 5; i++) p.update(0.05);
    expect(p.pos.z).toBeGreaterThan(-1);
  });

  it('climbs onto a door step', () => {
    const col = new Collision([], [], [{ x: 0, z: -2, hx: 1, hz: 0.5, yaw: 0, top: 0.25 }]);
    const p = walker(col);
    p.keys.add('KeyW');
    for (let i = 0; i < 25; i++) p.update(0.02);
    expect(p.pos.z).toBeLessThan(-1.6);
    for (let i = 0; i < 20; i++) { p.keys.clear(); p.update(0.02); }
    if (p.pos.z > -2.5) expect(p.pos.y).toBeCloseTo(0.25 + EYE, 1);
  });

  it('cannot walk up a cliff, but can walk up a gentle hill', () => {
    const cliff = (X, Z) => (Z < -1 ? (-1 - Z) * 3 : 0);
    const p = walker(new Collision([], []), cliff);
    p.keys.add('KeyW');
    for (let i = 0; i < 100; i++) p.update(0.02);
    expect(p.pos.z).toBeGreaterThan(-1.2);
    const hill = (X, Z) => (Z < -1 ? (-1 - Z) * 0.2 : 0);
    const q = walker(new Collision([], []), hill);
    q.keys.add('KeyW');
    for (let i = 0; i < 100; i++) q.update(0.02);
    expect(q.pos.z).toBeLessThan(-5);
  });

  it('is pushed out of moving bodies and reports the bump', () => {
    const p = walker(new Collision([], []));
    p.setSpace({ groundAt: () => 0, collision: new Collision([], []), fogWall: true });
    const villager = { kind: 'human', x: 0, z: -1.5 };
    let bumped = null;
    p.movers = (q, r) => {
      const dx = q.x - villager.x, dz = q.z - villager.z, d = Math.hypot(dx, dz);
      if (d >= r + 0.3) return null;
      q.x = villager.x + (dx / (d || 1)) * (r + 0.3); q.z = villager.z + (dz / (d || 1)) * (r + 0.3);
      return villager;
    };
    p.onBump = (t) => (bumped = t);
    p.keys.add('KeyW');
    for (let i = 0; i < 60; i++) p.update(0.02);
    expect(bumped).toBe(villager);
    expect(Math.hypot(p.pos.x - villager.x, p.pos.z - villager.z)).toBeGreaterThan(0.6);
  });
});
