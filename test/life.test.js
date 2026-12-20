import { describe, expect, it } from 'vitest';
import { RoadGraph } from '../src/life/roads.js';
import { Collision } from '../src/world/collision.js';

describe('RoadGraph', () => {
  // A square loop with a long detour, plus an island that nothing reaches.
  const roads = [
    { t: 'residential', pts: [[0, 0], [100, 0], [100, 100]] },
    { t: 'residential', pts: [[0, 0], [0, 100], [100, 100]] },
    { t: 'footway', pts: [[0, 0], [50, 50], [100, 100]] },
    { t: 'residential', pts: [[130, 0], [140, 0]] },
    { t: 'motorway', pts: [[0, 0], [-100, 0]] },
  ];
  const g = new RoadGraph(roads);

  it('skips roads villagers cannot walk', () => {
    expect(g.nodes.some((n) => n.x === -100)).toBe(false);
  });

  it('routes along the shortest way', () => {
    const path = g.route(g.nearest(0, 0), g.nearest(100, 100));
    expect(path[0]).toEqual([0, 0]);
    expect(path.at(-1)).toEqual([100, 100]);
    expect(path).toContainEqual([50, 50]); // the diagonal footpath is shorter
  });

  it('snaps to the main network, not stray islands', () => {
    const i = g.nearest(135, 0);
    expect(g.comp[i]).toBe(g.mainComp);
    expect(g.nodes[i]).toMatchObject({ x: 100, y: 0 });
  });

  it('returns null between disconnected nodes', () => {
    const island = g.nearest(135, 0, false);
    expect(g.route(g.nearest(0, 0), island)).toBeNull();
  });
});

describe('Collision', () => {
  const box = { x: 0, z: 0, hx: 5, hz: 3, yaw: 0 };
  const post = { x: 20, z: 0, r: 1 };
  const c = new Collision([box], [post]);

  it('pushes a walker out of a house through the nearest wall', () => {
    const p = { x: 4.5, z: 0 };
    expect(c.resolve(p, 0.5)).toBe(true);
    expect(p.x).toBeCloseTo(5.5);
    expect(p.z).toBeCloseTo(0);
  });

  it('pushes out of round props', () => {
    const p = { x: 20.5, z: 0 };
    c.resolve(p, 0.4);
    expect(Math.hypot(p.x - 20, p.z)).toBeCloseTo(1.4);
  });

  it('leaves open ground alone', () => {
    const p = { x: 10, z: 10 };
    expect(c.resolve(p, 0.5)).toBe(false);
    expect(p).toEqual({ x: 10, z: 10 });
  });

  it('respects a rotated footprint', () => {
    const turned = new Collision([{ x: 0, z: 0, hx: 5, hz: 1, yaw: Math.PI / 2 }], []);
    expect(turned.blocked(0, 4, 0.3)).toBe(true); // long side now runs along Z
    expect(turned.blocked(4, 0, 0.3)).toBe(false);
  });
});
