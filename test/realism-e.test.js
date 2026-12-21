import { describe, expect, it } from 'vitest';

globalThis.document ??= { createElement: () => ({ getContext: () => null, style: {} }), addEventListener() {} };
globalThis.window ??= globalThis;
const { roomPlan } = await import('../src/world/interiors.js');

describe('interior room plans follow the outside', () => {
  it('sizes the room from the main block, seen from the door', () => {
    const front = roomPlan({ w: 12, d: 8, door: { x: 0, z: 4 }, windows: [] });
    expect(front.W).toBeCloseTo(11.5);
    expect(front.D).toBeCloseTo(7.5);
    // Door on the short (x) end: the room turns so its width is the 8 m face
    const side = roomPlan({ w: 12, d: 8, door: { x: 6, z: 0 }, windows: [] });
    expect(side.W).toBeCloseTo(7.5);
    expect(side.D).toBeCloseTo(11.5);
  });
  it('keeps the door where it is on the facade, clamped clear of corners', () => {
    expect(roomPlan({ w: 12, d: 8, door: { x: 3, z: 4 } }).doorX).toBeCloseTo(3);
    expect(roomPlan({ w: 12, d: 8, door: { x: 5.9, z: 4 } }).doorX).toBeCloseTo(11.5 / 2 - 1.1);
    expect(roomPlan({ w: 12, d: 8, door: { x: -3, z: -4 } }).doorX).toBeCloseTo(3); // back door: mirrored
  });
  it('puts outside windows on the matching inside walls', () => {
    const p = roomPlan({ w: 12, d: 8, door: { x: 0, z: 4 }, windows: [
      { x: 4, z: 4 }, { x: -2, z: -4 }, { x: 6, z: 1 }, { x: -6, z: -1 },
    ] });
    const walls = p.windows.map((w) => w.wall).sort();
    expect(walls).toEqual(['back', 'front', 'left', 'right']);
    const right = p.windows.find((w) => w.wall === 'right');
    expect(right.x).toBeCloseTo(p.W / 2);
    expect(right.z).toBeCloseTo(1);
  });
  it('skips the front window right beside the door', () => {
    const p = roomPlan({ w: 12, d: 8, door: { x: 0, z: 4 }, windows: [{ x: 0.8, z: 4 }, { x: 4, z: 4 }] });
    expect(p.windows).toHaveLength(1);
    expect(p.windows[0].x).toBeCloseTo(4);
  });
  it('carries the number of floors and caps tiny or huge footprints', () => {
    expect(roomPlan({ w: 4, d: 3, door: { x: 0, z: 1.5 }, levels: 2 }).levels).toBe(2);
    const tiny = roomPlan({ w: 4, d: 3, door: { x: 0, z: 1.5 } });
    expect(tiny.W).toBe(5.5);
    expect(tiny.D).toBe(5);
    const big = roomPlan({ w: 40, d: 30, door: { x: 0, z: 15 } });
    expect(big.W).toBe(20);
    expect(big.D).toBe(14);
  });
});

describe('crowded walls', () => {
  it('keeps windows apart when a big footprint is squeezed into the room', () => {
    const windows = [];
    for (let x = -100; x <= 100; x += 3) windows.push({ x, z: -60 });
    const p = roomPlan({ w: 200, d: 120, door: { x: 0, z: 60 }, windows });
    const back = p.windows.filter((w) => w.wall === 'back').map((w) => w.x).sort((a, b) => a - b);
    for (let i = 1; i < back.length; i++) expect(back[i] - back[i - 1]).toBeGreaterThanOrEqual(1.6);
    expect(back.length).toBeLessThanOrEqual(12);
  });
});
