import { describe, expect, it } from 'vitest';
import { frontagePoint, nearestStreetPoint, placeShops, sideFacing } from '../src/world/shops.js';
import { riverwood } from './fixtures.js';

const street = { n: 'High Street', t: 'residential', pts: [[-50, -20], [50, -20]] };
const lane = { t: 'service', pts: [[-50, 15], [50, 15]] };
const path = { n: 'High Street', t: 'footway', pts: [[-50, -5], [50, -5]] };
const roads = [street, lane, path];
const block = (extra) => ({ id: 1, c: [0, 0], w: 16, d: 12, a: 0, ...extra });

describe('which street a front faces', () => {
  it('faces a business to the street in its address, not a closer back lane', () => {
    const shop = block({ shops: [{ name: 'Baker', 'addr:street': 'High Street' }] });
    expect(frontagePoint(roads, shop).slice(0, 2)).toEqual([0, -20]);
    // No address: the named street still beats the lane.
    expect(frontagePoint(roads, block({ shops: [{ name: 'Baker' }] }))[2]).toBe(street);
    // Nothing named nearby: the lane will do.
    expect(frontagePoint([lane], shop)[2]).toBe(lane);
  });

  it('turns flats that back onto a lane to the street, and leaves houses alone', () => {
    expect(frontagePoint(roads, block({ building: 'apartments' }))[2]).toBe(street);
    expect(frontagePoint(roads, block({ building: 'house' }))[2]).toBe(lane);
  });

  it('can look only at points in front of a door', () => {
    expect(nearestStreetPoint(roads, 0, 0, { point: (x, y) => y < -6 })[2]).toBe(street);
    expect(nearestStreetPoint(roads, 0, 100)).toBe(null);
  });
});

describe('Riverwood shop fronts', () => {
  const world = riverwood();
  const { roads: streets, buildings, pois } = world.layout;
  const { assigned } = placeShops(buildings, pois, {
    inside: (x, y) => world.insideBoundary(x, y),
    nearestRoad: (x, y) => nearestStreetPoint(streets, x, y),
  });
  for (const [b, list] of assigned) b.shops = list;
  /** Outward direction of the wall the doors are on. */
  const front = (b) => {
    const [w, d, a] = b.w < b.d ? [b.d, b.w, b.a + Math.PI / 2] : [b.w, b.d, b.a];
    const p = frontagePoint(streets, b);
    const { axis, sign } = sideFacing(w, d, a, p[0] - b.c[0], p[1] - b.c[1]);
    return axis === 'z' ? [Math.sin(a) * sign, -Math.cos(a) * sign] : [Math.cos(a) * sign, Math.sin(a) * sign];
  };

  it('puts every business door on the side of the street in its address', () => {
    let checked = 0;
    for (const [b, list] of assigned) {
      for (const q of list) {
        if (!q['addr:street']) continue;
        const p = nearestStreetPoint(streets, b.c[0], b.c[1], { max: 200, road: (r) => r.n === q['addr:street'] });
        const v = [p[0] - b.c[0], p[1] - b.c[1]], [nx, ny] = front(b);
        expect((v[0] * nx + v[1] * ny) / Math.hypot(...v), q.name).toBeGreaterThan(0.7);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(25);
  });

  it('turns the whole row north of Athletic Club Boulevard to the boulevard', () => {
    const row = buildings.filter((b) => b.id >= 338692606 && b.id <= 338692613);
    expect(row).toHaveLength(8);
    for (const b of row) {
      const [nx, ny] = front(b); // the boulevard lies to the south-east
      expect(nx * Math.SQRT1_2 - ny * Math.SQRT1_2, b.id).toBeGreaterThan(0.9);
    }
  });
});
