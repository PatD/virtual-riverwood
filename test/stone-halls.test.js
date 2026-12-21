import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MeshKit } from '../src/world/meshkit.js';
import { mulberry32 } from '../src/world/data.js';
import { footprint, HOUSE_SCALE } from '../src/world/houses.js';

describe('stone great halls', () => {
  it('builds a business at its full mapped size, like any great hall', () => {
    const shop = { w: 14, d: 10, area: 140, shops: [{ name: 'Corner shop' }] };
    expect(footprint(shop)).toEqual([14, 10]);
    expect(footprint({ w: 14, d: 10, area: 140 })[0]).toBeCloseTo(14 * HOUSE_SCALE);
  });

  it('makes a rough boulder of 20 outward-facing triangles, different every time', () => {
    const kit = new MeshKit();
    const rand = mulberry32(3);
    kit.rock('plain', new THREE.Matrix4(), '#777777', rand);
    kit.rock('plain', new THREE.Matrix4().makeTranslation(5, 0, 0), '#777777', rand);
    const b = kit.bucket('plain');
    expect(b.idx.length / 3).toBe(40);
    // Every face normal points away from its boulder's centre.
    for (let t = 0; t < 40; t++) {
      const i = t * 3, c = t < 20 ? 0 : 5;
      const px = b.pos[i * 3] - c, py = b.pos[i * 3 + 1], pz = b.pos[i * 3 + 2];
      expect(px * b.nor[i * 3] + py * b.nor[i * 3 + 1] + pz * b.nor[i * 3 + 2]).toBeGreaterThan(0);
    }
    const first = b.pos.slice(0, 9).join(), second = b.pos.slice(60 * 3, 60 * 3 + 9).map((v, k) => (k % 3 === 0 ? v - 5 : v)).join();
    expect(first).not.toBe(second);
  });
});
