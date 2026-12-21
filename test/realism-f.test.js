import { describe, expect, it } from 'vitest';
import * as THREE from 'three';

globalThis.document ??= { createElement: () => ({ getContext: () => null, style: {} }), addEventListener() {} };
globalThis.window ??= globalThis;
const { Village } = await import('../src/world/houses.js');
const { mat4 } = await import('../src/world/meshkit.js');

/** Runs logCorners against a stand-in kit and returns where each log end points. */
function logEnds(w, d, h) {
  const ends = [];
  const kit = {
    cylinder(mat, rTop, rBottom, len, seg, m) {
      const base = new THREE.Vector3(0, 0, 0).applyMatrix4(m), tip = new THREE.Vector3(0, len, 0).applyMatrix4(m);
      ends.push({ base, tip, seg, mat });
    },
  };
  const self = { stats: { logEnds: 0 } };
  Village.prototype.logCorners.call(self, kit, mat4(0, 0, 0), w, d, 0, h, '#7a6a58', 0.36);
  return { ends, count: self.stats.logEnds };
}

describe('notched log corners', () => {
  it('puts one log end per course at each corner and counts them', () => {
    const { ends, count } = logEnds(10, 7, 2.9);
    expect(count).toBe(ends.length);
    expect(ends.length).toBe(12 * 4);
    expect(ends.every((e) => e.seg === 5)).toBe(true);
  });
  it('alternates direction course by course, sticking out past the walls', () => {
    const { ends } = logEnds(10, 7, 2.9);
    const corner = ends.filter((e) => e.base.x > 0 && e.base.z > 0).sort((a, b) => a.base.y - b.base.y);
    corner.forEach((e, i) => {
      const along = e.tip.clone().sub(e.base);
      if (i % 2 === 0) { expect(along.x).toBeGreaterThan(0.3); expect(Math.abs(along.z)).toBeLessThan(1e-6); expect(e.tip.x).toBeCloseTo(5 + 0.36); }
      else { expect(along.z).toBeGreaterThan(0.3); expect(Math.abs(along.x)).toBeLessThan(1e-6); expect(e.tip.z).toBeCloseTo(3.5 + 0.36); }
    });
  });
});
