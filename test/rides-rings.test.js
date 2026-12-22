import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Carriages, Track } from '../src/life/carriages.js';
import { RoadGraph } from '../src/life/roads.js';
import { SEATS, ahead } from '../src/life/rides.js';
import { RING_R, RingCourse, layCourse, through } from '../src/rings.js';
import { chooseWaystones } from '../src/world/waystones.js';
import { roundabout } from '../src/world/start.js';
import { riverwood } from './fixtures.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

describe('carriage routes', () => {
  const roads = [
    { t: 'residential', pts: [[0, 0], [100, 0], [200, 0]] },
    { t: 'residential', pts: [[100, 0], [100, 100], [200, 100], [200, 0]] },
  ];
  /** Just the routing half of Carriages, on a small ladder of streets. */
  const fleet = () => {
    const f = Object.create(Carriages.prototype);
    f.graph = new RoadGraph(roads);
    f.nodes = f.graph.nodes.map((_, i) => i);
    f.open = new Set(f.nodes);
    return f;
  };

  it('rounds corners instead of jumping across them', () => {
    const t = new Track([[0, 0], [50, 0], [50, 50]]);
    let worst = 0, sharp = 0;
    for (let s = 40; s < 60; s += 0.1) {
      const a = t.smooth(s), b = t.smooth(s + 0.1), c = t.at(s), d = t.at(s + 0.1);
      worst = Math.max(worst, Math.hypot(a[0] - b[0], a[1] - b[1]));
      sharp = Math.max(sharp, Math.hypot(c[0] - d[0], c[1] - d[1]));
    }
    expect(sharp).toBeGreaterThan(1);
    expect(worst).toBeLessThan(0.35);
  });

  it('joins the next route on without a jump', () => {
    const f = fleet(), end = f.graph.nearest(200, 0);
    const c = { track: new Track([[0, 0], [100, 0], [200, 0]]), s: 194 };
    const before = c.track.at(c.s);
    expect(f.join(c, end, f.graph.nearest(100, 100))).toBe(true);
    const after = c.track.at(c.s);
    expect(Math.hypot(before[0] - after[0], before[1] - after[1])).toBeLessThan(1e-6);
    expect(c.track.pts.at(-1)).toEqual([100, 100]);
    // Onward round the block, not straight back the way it came.
    expect(c.track.pts).toContainEqual([200, 100]);
  });

  it('turns for a destination at the next corner', () => {
    const f = fleet();
    const c = { track: new Track([[0, 0], [100, 0], [200, 0]]), s: 20, end: f.graph.nearest(200, 0) };
    const before = c.track.at(c.s);
    expect(f.goTo(c, 100, 98)).toBe(true);
    const after = c.track.at(c.s);
    expect(Math.hypot(before[0] - after[0], before[1] - after[1])).toBeLessThan(1e-6);
    expect(c.track.pts.at(-1)).toEqual([100, 100]);
    expect(c.track.pts).not.toContainEqual([200, 0]);
  });
});

describe('climbing aboard', () => {
  it('needs you close by and looking at it', () => {
    expect(ahead({ x: 0, z: -3 }, 0, 0, 0, -1, 4.6)).toBe(3);
    expect(ahead({ x: 0, z: 3 }, 0, 0, 0, -1, 4.6)).toBe(Infinity);
    expect(ahead({ x: 0, z: -6 }, 0, 0, 0, -1, 4.6)).toBe(Infinity);
  });
  it('has a seat in everything that rolls, slides or floats', () => {
    expect(Object.keys(SEATS).sort()).toEqual(['boat', 'coach', 'sleigh', 'wagon']);
  });
});

describe('the ring course', () => {
  it('knows a pass through the ring from a near miss', () => {
    const c = V(0, 50, 0), n = V(0, 0, 1);
    expect(through(V(1, 51, -2), V(1, 51, 2), c, n)).toBe(true);
    expect(through(V(1, 51, 2), V(1, 51, -2), c, n)).toBe(true); // either way
    expect(through(V(RING_R + 1, 50, -2), V(RING_R + 1, 50, 2), c, n)).toBe(false);
    expect(through(V(1, 51, -2), V(1, 51, -1), c, n)).toBe(false);
  });

  it('stays over the village, clear of what is below, with no leg too long', () => {
    const world = riverwood();
    const [x, y] = roundabout(world).c;
    const topAt = (a, b) => world.heightAt(a, b) + 12;
    const rings = layCourse({ x, y }, chooseWaystones(world, 8), { topAt, edge: (a, b) => world.boundaryDistance(a, b).d });
    expect(rings.length).toBeGreaterThan(10);
    expect(rings.length).toBeLessThan(36);
    rings.forEach((r, i) => {
      const next = rings[(i + 1) % rings.length];
      expect(world.boundaryDistance(r.x, r.y).d).toBeGreaterThan(60);
      expect(r.h - RING_R).toBeGreaterThan(topAt(r.x, r.y) + 4);
      expect(Math.hypot(next.x - r.x, next.y - r.y)).toBeLessThan(400);
    });
  });

  it('is flown in order and ends where it began', () => {
    const course = new RingCourse(new THREE.Scene(), [{ x: 0, y: 0, h: 50 }, { x: 0, y: 200, h: 50 }, { x: 200, y: 200, h: 50 }]);
    const log = [];
    course.on = { start: () => log.push('start'), ring: (n) => log.push(n), finish: (t) => log.push(t > 0 ? 'finish' : 'too soon'), quit: () => log.push('quit') };
    const fly = (i) => { const g = course.rings[i]; for (const k of [-3, 3]) course.update(0.1, g.pos.clone().addScaledVector(g.n, k), true); course.known = false; };
    fly(1); // nothing until the start ring
    expect(log).toEqual([]);
    fly(0); fly(2); fly(1); fly(2); fly(0);
    expect(log).toEqual(['start', 1, 2, 'finish']);
    fly(0);
    course.update(0.1, V(0, 0, 0), false); // landed
    expect(log.slice(-2)).toEqual(['start', 'quit']);
  });
});
