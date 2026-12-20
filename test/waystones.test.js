import { describe, expect, it } from 'vitest';
import { chooseWaystones, cornerName, findIntersections, spreadEvenly } from '../src/world/waystones.js';
import { riverwood } from './fixtures.js';

describe('findIntersections', () => {
  it('finds a T junction and names both streets', () => {
    const roads = [
      { n: 'Oak Street', t: 'residential', pts: [[-10, 0], [0, 0], [10, 0]] },
      { n: 'Elm Lane', t: 'residential', pts: [[0, 0], [0, 10]] },
    ];
    const found = findIntersections(roads);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ x: 0, y: 0 });
    expect(found[0].names.sort()).toEqual(['Elm Lane', 'Oak Street']);
  });

  it('ignores bends, dead ends and footpaths', () => {
    const roads = [
      { n: 'Bendy Road', t: 'residential', pts: [[0, 0], [5, 0], [5, 5]] },
      { n: 'Trail', t: 'footway', pts: [[5, 0], [5, -5]] },
    ];
    expect(findIntersections(roads)).toEqual([]);
  });
});

describe('spreadEvenly', () => {
  const grid = [];
  for (let x = 0; x <= 100; x += 5) for (let y = 0; y <= 100; y += 5) grid.push({ x, y });

  it('returns the requested number of distinct points', () => {
    const picks = spreadEvenly(grid, 8);
    expect(picks).toHaveLength(8);
    expect(new Set(picks).size).toBe(8);
  });

  it('keeps picks well apart', () => {
    const picks = spreadEvenly(grid, 4, 1);
    let minGap = Infinity;
    for (let i = 0; i < picks.length; i++) for (let j = i + 1; j < picks.length; j++)
      minGap = Math.min(minGap, Math.hypot(picks[i].x - picks[j].x, picks[i].y - picks[j].y));
    expect(minGap).toBeGreaterThan(45);
  });

  it('returns everything when there are too few candidates', () => {
    expect(spreadEvenly(grid.slice(0, 3), 8)).toHaveLength(3);
  });
});

describe('cornerName', () => {
  it('joins two street names', () => expect(cornerName(['A Street', 'B Road', 'A Street'])).toBe('A Street and B Road'));
  it('falls back for unnamed corners', () => expect(cornerName([])).toBe('a quiet crossroads'));
});

describe('Riverwood waystones', () => {
  const world = riverwood();
  const stones = chooseWaystones(world, 8);

  it('places eight, all inside the mist', () => {
    expect(stones).toHaveLength(8);
    for (const s of stones) expect(world.boundaryDistance(s.x, s.y).d).toBeGreaterThan(40);
  });

  it('spreads them across the village rather than clumping', () => {
    let minGap = Infinity;
    for (let i = 0; i < stones.length; i++) for (let j = i + 1; j < stones.length; j++)
      minGap = Math.min(minGap, Math.hypot(stones[i].x - stones[j].x, stones[i].y - stones[j].y));
    expect(minGap).toBeGreaterThan(250);
  });

  it('is the same eight on every visit', () => {
    expect(chooseWaystones(world, 8).map((s) => s.name)).toEqual(stones.map((s) => s.name));
  });
});
