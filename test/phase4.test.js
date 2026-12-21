import { describe, expect, it } from 'vitest';
import { businessesIn, describeBuilding, themeFor } from '../src/world/businesses.js';
import { chooseHoles, edgeDistance } from '../src/world/icefishing.js';
import { Doors } from '../src/world/doors.js';
import { placeShops } from '../src/world/shops.js';
import { stickVector } from '../src/ui/touch.js';
import { riverwood } from './fixtures.js';

describe('themeFor', () => {
  it.each([
    [{ name: 'Food Lion' }, 'market'],
    [{ name: 'Subway', amenity: 'fast_food' }, 'tavern'],
    [{ name: 'Brown Bag Bagels, LLC' }, 'bakery'],
    [{ name: 'Pelican’s SnoBalls of Riverwood', amenity: 'ice_cream' }, 'sweets'],
    [{ name: 'Realo Discount Drugs', amenity: 'pharmacy' }, 'apothecary'],
    [{ name: 'Riverwood Veterinary Clinic', amenity: 'veterinary' }, 'vet'],
    [{ name: 'Kids First Pediatrics of Clayton', amenity: 'doctors' }, 'healer'],
    [{ name: 'Rainbow Child Care Center of Clayton', amenity: 'kindergarten' }, 'nursery'],
    [{ name: 'Hair Junkies' }, 'bath'],
    [{ name: 'Zenith Dry Cleaner' }, 'wash'],
    [{ name: 'State Employees Credit Union', amenity: 'atm' }, 'counting'],
    [{ name: 'Riverwood Postal Center', amenity: 'post_depot' }, 'post'],
    [{ name: 'Keep It on Pointe Dance Co. LLC', leisure: 'dance' }, 'dance'],
    [{ name: 'Image Builders Embroidery' }, 'weaver'],
    [{ name: 'BP', amenity: 'fuel' }, 'store'],
    [{ name: 'Something Unknown' }, 'store'],
  ])('%o is a %s', (poi, theme) => expect(themeFor(poi)).toBe(theme));
});

describe('businessesIn', () => {
  const strip = { c: [0, 0], w: 40, d: 12, a: 0 };
  const pois = [
    { name: 'East Shop', p: [15, 0] },
    { name: 'West Shop', p: [-15, 2] },
    { name: 'Far Away', p: [100, 0] },
    { p: [0, 0], amenity: 'bicycle_parking' },
  ];

  it('finds named businesses inside the footprint, west to east', () => {
    expect(businessesIn(strip, pois).map((p) => p.name)).toEqual(['West Shop', 'East Shop']);
  });

  it('respects the building’s rotation', () => {
    const turned = { ...strip, a: Math.PI / 2 }; // long side now runs north-south
    expect(businessesIn(turned, pois)).toHaveLength(0);
    expect(businessesIn(turned, [{ name: 'North', p: [0, 15] }])).toHaveLength(1);
  });

  it('names a row of shops after its grocery', () => {
    const d = describeBuilding({ building: strip }, [...pois, { name: 'Food Lion', p: [0, 1] }]);
    expect(d.title).toBe('Food Lion and 2 more');
    expect(d.sections.map((s) => s.theme)).toContain('market');
  });

  it('leaves ordinary houses alone', () => {
    expect(describeBuilding({ building: { c: [500, 500], w: 12, d: 9, a: 0 } }, pois)).toBeNull();
  });
});

describe('Riverwood buildings and ponds', () => {
  const world = riverwood();

  it('freezes every pond flat', () => {
    // Away from the bank (where the 4 m grid blends into the shore) the ice is level.
    for (const h of chooseHoles(world, { shore: 10 }).filter((h) => h.kind === 'pond')) expect(world.heightAt(h.x, h.y)).toBeCloseTo(h.level, 1);
  });

  it('cuts fishing holes on the ice, clear of the bank and each other', () => {
    const holes = chooseHoles(world);
    expect(holes.length).toBeGreaterThan(5);
    for (const h of holes) {
      const poly = world.frozen.find((p) => p.level === h.level);
      expect(edgeDistance(h.x, h.y, poly.pts)).toBeGreaterThan(2);
    }
    expect(holes.some((h) => h.kind === 'pool')).toBe(true);
  });

  it('puts every real business inside the walls behind a door of its own', () => {
    const buildings = world.layout.buildings.map((b) => ({ ...b }));
    const { assigned, skipped } = placeShops(buildings, world.layout.pois, { inside: (x, y) => world.insideBoundary(x, y), nearestRoad: () => null });
    const homes = [...assigned].flatMap(([b, list]) => list.map((p, i) => ({ building: b, kind: 'house', door: b.c, shops: [p], doorIndex: i })));
    homes.push(...buildings.filter((b) => b.building === 'school').map((b) => ({ building: b, kind: 'hall', door: b.c })));
    const doors = new Doors(world, homes);
    const titles = doors.homes.map((h) => doors.info(h)).filter((i) => i.shop).map((i) => i.title);
    expect(titles).toContain('Food Lion');
    expect(titles).toContain('Riverwood Veterinary Clinic');
    expect(titles).toContain('Riverwood Elementary School');
    const named = world.layout.pois.filter((p) => p.name && world.insideBoundary(p.p[0], p.p[1])).map((p) => p.name);
    for (const n of named) expect(titles).toContain(n);
    expect(skipped.every((p) => !world.insideBoundary(p.p[0], p.p[1]))).toBe(true);
  });
});

describe('Doors', () => {
  const world = { layout: { pois: [], areas: [] } };
  const home = { kind: 'house', door: [10, 0], building: { id: 42, c: [16, 0], w: 10, d: 8, a: 0 } };
  const doors = new Doors(world, [home, { kind: 'shed', door: [0, 50], building: { id: 1, c: [0, 52], w: 3, d: 3, a: 0 } }]);

  it('skips sheds', () => expect(doors.homes).toHaveLength(1));

  it('finds the door you face, not the one behind you', () => {
    expect(doors.at(9, 0, 1, 0)).toBe(home);
    expect(doors.at(9, 0, -1, 0)).toBeNull();
    expect(doors.at(2, 0, 1, 0)).toBeNull();
  });

  it('gives each house a stable household name', () => {
    expect(doors.info(home).title).toMatch(/'s house$/);
    expect(doors.info(home)).toBe(doors.info(home));
  });

  it('steps you out facing away from the building', () => {
    const p = doors.exitPose(home);
    // forward in layout = (-sin yaw, cos yaw); the building is to the east, so face west
    expect(-Math.sin(p.facing)).toBeCloseTo(-1);
    expect(Math.cos(p.facing)).toBeCloseTo(0);
  });
});

describe('stickVector', () => {
  it('ignores a resting thumb', () => expect(stickVector(3, 2, 56)).toEqual({ x: 0, y: 0 }));
  it('pushing up walks forward', () => {
    const v = stickVector(0, -28, 56);
    expect(v.x).toBeCloseTo(0);
    expect(v.y).toBeCloseTo(0.5);
  });
  it('clamps to the rim', () => {
    const v = stickVector(200, 0, 56);
    expect(Math.hypot(v.x, v.y)).toBeCloseTo(1);
  });
});
