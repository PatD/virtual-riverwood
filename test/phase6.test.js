import { describe, expect, it } from 'vitest';
import { alongFront, doorsThatFit, footprintDistance, placeShops } from '../src/world/shops.js';
import { Track } from '../src/life/carriages.js';
import { shopInfo } from '../src/world/doors.js';

const box = (id, x, y, w, d, a = 0) => ({ id, c: [x, y], w, d, a, area: w * d });
const always = () => true;

describe('shop placement', () => {
  it('measures distance to an oriented footprint', () => {
    const b = box(1, 0, 0, 20, 10);
    expect(footprintDistance(b, 3, 2)).toBe(0);
    expect(footprintDistance(b, 13, 0)).toBeCloseTo(3);
    const r = box(2, 0, 0, 20, 10, Math.PI / 2); // long side now runs north-south
    expect(footprintDistance(r, 0, 9)).toBe(0);
    expect(footprintDistance(r, 9, 0)).toBeCloseTo(4);
  });

  it('gives each business to the building it stands in, in street order', () => {
    const strip = box(1, 0, 0, 40, 12);
    const house = box(2, 0, 30, 10, 8);
    const pois = [
      { p: [12, 0], name: 'Bakery' },
      { p: [-14, 1], name: 'Barber' },
      { p: [2, 7], name: 'Pharmacy' }, // just outside the front wall
      { p: [100, 100], amenity: 'bicycle_parking' }, // unnamed: ignored
    ];
    const { assigned, built } = placeShops([strip, house], pois, { inside: always, nearestRoad: () => null });
    expect(built).toHaveLength(0);
    expect(assigned.get(strip).map((p) => p.name)).toEqual(['Barber', 'Pharmacy', 'Bakery']);
    expect(assigned.has(house)).toBe(false);
  });

  it('builds a small shop facing the street for a business with no building', () => {
    const buildings = [box(1, 0, 0, 10, 10)];
    const pois = [{ p: [200, 0], name: 'Credit Union' }];
    const road = [200, 3];
    const { assigned, built } = placeShops(buildings, pois, { inside: always, nearestRoad: () => road });
    expect(built).toHaveLength(1);
    const b = built[0];
    expect(buildings).toContain(b);
    expect(assigned.get(b)[0].name).toBe('Credit Union');
    // Set back from the road, with its +Z face (the street side) toward it.
    expect(Math.hypot(b.c[0] - road[0], b.c[1] - road[1])).toBeGreaterThanOrEqual(b.d / 2 + 5.9);
    const fz = [Math.sin(b.a), -Math.cos(b.a)];
    const toRoad = [road[0] - b.c[0], road[1] - b.c[1]];
    expect(fz[0] * toRoad[0] + fz[1] * toRoad[1]).toBeGreaterThan(0);
  });

  it('groups neighbouring homeless businesses under one new roof', () => {
    const pois = [{ p: [0, 0], name: 'A' }, { p: [10, 0], name: 'B' }, { p: [300, 0], name: 'C' }];
    const { built } = placeShops([], pois, { inside: always, nearestRoad: () => null });
    expect(built).toHaveLength(2);
    expect(built.some((b) => b.w >= 13)).toBe(true);
  });

  it('skips businesses outside the walkable area', () => {
    const { assigned, skipped } = placeShops([box(1, 0, 0, 10, 10)], [{ p: [0, 0], name: 'Far' }], { inside: () => false, nearestRoad: () => null });
    expect(assigned.size).toBe(0);
    expect(skipped.map((p) => p.name)).toEqual(['Far']);
  });

  it('orders along the long side and spaces doors', () => {
    expect(alongFront(box(1, 0, 0, 30, 10), 5, 0)).toBeCloseTo(5);
    expect(doorsThatFit(4)).toBe(1);
    expect(doorsThatFit(41.5)).toBe(8);
  });

  it('names a shop door after its business', () => {
    expect(shopInfo([{ name: "Domino's", amenity: 'fast_food' }])).toMatchObject({ title: "Domino's", subtitle: 'Mead hall and kitchen' });
    const two = shopInfo([{ name: 'Subway' }, { name: "Han-Dee Hugo's" }]);
    expect(two.title).toBe('Subway and 1 more');
    expect(two.sections).toHaveLength(2);
  });
});

describe('carriage tracks', () => {
  it('measures the route and keeps to the right of travel', () => {
    const t = new Track([[0, 0], [100, 0], [100, 50]], 1.3);
    expect(t.length).toBeCloseTo(150);
    const [x, y, dx, dy] = t.at(50);
    expect([dx, dy]).toEqual([1, 0]);
    expect(x).toBeCloseTo(50);
    expect(y).toBeCloseTo(-1.3); // heading east, right is south
    const [x2, y2] = t.at(125); // heading north, right is east
    expect(x2).toBeCloseTo(101.3);
    expect(y2).toBeCloseTo(25);
  });

  it('clamps past either end', () => {
    const t = new Track([[0, 0], [10, 0]], 0);
    expect(t.at(-5).slice(0, 2)).toEqual([0, 0]);
    expect(t.at(50).slice(0, 2)).toEqual([10, 0]);
  });
});
