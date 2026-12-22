import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { stonePixels } from '../src/world/stonepaint.js';
import { signPixels, POST_CELL, PAD } from '../src/world/signpaint.js';
import { PAVING } from '../src/world/cobbles.js';
import { paint } from '../src/world/painter.js';

const print = (px) => createHash('sha1').update(px).digest('hex');

describe('background painting', () => {
  it('lays the same stones every time', () => {
    const a = stonePixels({ ...PAVING.street, size: 256 }), b = stonePixels({ ...PAVING.street, size: 256 });
    expect(print(a.col)).toBe(print(b.col));
    expect(a.col.length).toBe(256 * 256 * 4);
    expect(a.washes.length).toBeGreaterThanOrEqual(12);
  });

  it('carves where the letters are cut', () => {
    const W = POST_CELL[0] + PAD * 2 + 200, H = POST_CELL[1] + PAD * 2, cell = { x: POST_CELL[0] + PAD * 2, y: 20, w: 180, h: 100 };
    const cut = new Uint8ClampedArray(W * H * 4), at = (70 * W + cell.x + 90) * 4;
    const args = { W, H, cells: new Map([['Main', cell]]), panels: [], cut };
    const plain = signPixels(args);
    cut[at] = 255;
    const carved = signPixels(args);
    expect(carved.col[at]).toBeLessThan(plain.col[at] * 0.5);
    expect(carved.rough[at]).toBeGreaterThan(plain.rough[at]);
  });

  it('paints in the foreground when the browser has no workers', async () => {
    expect(globalThis.Worker).toBeUndefined();
    const args = { ...PAVING.path, size: 256 };
    expect(print((await paint('stonePixels', args)).bump)).toBe(print(stonePixels(args).bump));
  });
});
