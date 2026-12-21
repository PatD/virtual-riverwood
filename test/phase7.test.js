import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeTrees } from '../src/world/data.js';
import { bareTreeGeometry } from '../src/world/vegetation.js';
import { riverwood } from './fixtures.js';

const world = riverwood();
const dir = new URL('../public/data/', import.meta.url);
const raw = readFileSync(new URL(world.layout.trees.file, dir));
const T = decodeTrees(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));

describe('real trees', () => {
  it('decodes the 6-byte tree records', () => {
    const b = new ArrayBuffer(12), v = new DataView(b);
    v.setInt16(0, -400, true); v.setInt16(2, 1234, true); v.setUint8(4, 80); v.setUint8(5, 255);
    v.setInt16(6, 8, true); v.setInt16(8, -8, true); v.setUint8(10, 16); v.setUint8(11, 0);
    const t = decodeTrees(b);
    expect(t.count).toBe(2);
    expect([t.x[0], t.y[0], t.h[0], t.ever[0]]).toEqual([-100, 308.5, 20, 1]);
    expect([t.x[1], t.y[1], t.h[1], t.ever[1]]).toEqual([2, -2, 4, 0]);
  });

  it('bakes thousands of trees around the village, with real heights', () => {
    expect(T.count).toBe(world.layout.trees.count);
    expect(T.count).toBeGreaterThan(8000);
    let inside = 0;
    for (let i = 0; i < T.count; i++) {
      expect(T.h[i]).toBeGreaterThanOrEqual(3.5);
      expect(T.h[i]).toBeLessThanOrEqual(40);
      if (world.insideBoundary(T.x[i], T.y[i])) inside++;
    }
    expect(inside).toBeGreaterThan(5000);
  });

  it('mixes evergreen pines and winter-bare hardwoods, as the lidar shows', () => {
    let ever = 0;
    for (let i = 0; i < T.count; i++) ever += T.ever[i];
    const share = ever / T.count;
    expect(share).toBeGreaterThan(0.1);
    expect(share).toBeLessThan(0.7);
  });

  it('keeps trunks out of the streets and houses', () => {
    const near = (x, y, r) => world.layout.buildings.some((b) => {
      const ca = Math.cos(b.a), sa = Math.sin(b.a), vx = x - b.c[0], vy = y - b.c[1];
      return Math.abs(vx * ca + vy * sa) < b.w / 2 + r && Math.abs(vx * sa - vy * ca) < b.d / 2 + r;
    });
    let onStreet = 0, inHouse = 0, checked = 0;
    for (let i = 0; i < T.count; i += 7) {
      const x = T.x[i], y = T.y[i];
      if (!world.insideBoundary(x, y)) continue;
      checked++;
      // Within 2.5 m of a street's centre line (footpaths excepted, as nearestStreet weights them away)
      const s = world.nearestStreet(x, y, 2.5);
      if (s && s.t !== 'footway' && s.t !== 'cycleway') onStreet++;
      if (near(x, y, 0)) inHouse++;
    }
    expect(checked).toBeGreaterThan(500);
    expect(inHouse).toBe(0);
    expect(onStreet / checked).toBeLessThan(0.01);
  });

  it('builds a bare winter tree about as tall as asked', () => {
    const g = bareTreeGeometry(12, 1, 3);
    g.computeBoundingBox();
    const h = g.boundingBox.max.y - g.boundingBox.min.y;
    expect(h).toBeGreaterThan(9);
    expect(h).toBeLessThan(15);
    expect(g.attributes.position.count / 3).toBeLessThan(400); // cheap enough for thousands
  });
});
