import { describe, it, expect } from 'vitest';
import { readFileSync, statSync } from 'node:fs';
import { gunzip, packLand, unpackLand } from '../src/world/landpack.js';

const read = (name) => readFileSync(`public/data/${name}`);
const layout = JSON.parse(read('riverwood.json'));

describe('the packed map files', () => {
  it('gives back exactly the baked terrain and trees (if not, run npm run pack-land)', async () => {
    const { heights, trees } = unpackLand(await gunzip(read('land.pack')), layout.terrain.cols);
    expect(Buffer.compare(Buffer.from(heights.buffer), read('height.bin'))).toBe(0);
    expect(Buffer.compare(Buffer.from(trees), read('trees.bin'))).toBe(0);
  });

  it('unpacks in browsers without built-in decompression', async () => {
    const native = globalThis.DecompressionStream;
    globalThis.DecompressionStream = undefined;
    try { expect((await gunzip(read('land.pack'))).length).toBe(8 + read('height.bin').length + read('trees.bin').length); } finally { globalThis.DecompressionStream = native; }
  });

  it('survives the steepest possible ground', () => {
    const heights = Uint16Array.from([0, 65535, 0, 65535, 0, 65535, 1, 2, 65534]);
    expect([...unpackLand(packLand(heights, 3, new Uint8Array(6)), 3).heights]).toEqual([...heights]);
  });

  it('is small, and carries none of the bake’s working notes', () => {
    expect(statSync('public/data/land.pack').size).toBeLessThan(400_000);
    expect(statSync('public/data/riverwood.json').size).toBeLessThan(400_000);
    for (const b of layout.buildings) expect(Object.keys(b).filter((k) => k.startsWith('_'))).toEqual([]);
  });

  it('is asked for before the code has arrived, and saved for offline play', () => {
    const html = readFileSync('index.html', 'utf8');
    for (const f of ['riverwood.json', 'land.pack']) expect(html).toContain(`<link rel="preload" href="data/${f}" as="fetch" crossorigin />`);
    expect(readFileSync('vite.config.js', 'utf8')).toMatch(/globPatterns: .*webp.*pack/);
  });
});
