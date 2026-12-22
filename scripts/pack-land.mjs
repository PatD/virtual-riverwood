// Packs the baked terrain and trees into public/data/land.pack, the one file the
// game downloads instead of height.bin and trees.bin. Nothing is lost: the game
// gets back exactly the same bytes (test/land-pack.test.js checks).
//
//   npm run pack-land
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { packLand } from '../src/world/landpack.js';

const DATA = path.resolve(import.meta.dirname, '../public/data');
const layout = JSON.parse(fs.readFileSync(path.join(DATA, 'riverwood.json')));
const h = fs.readFileSync(path.join(DATA, layout.terrain.file));
const trees = fs.readFileSync(path.join(DATA, layout.trees.file));
const heights = new Uint16Array(h.buffer.slice(h.byteOffset, h.byteOffset + h.byteLength));
const packed = gzipSync(packLand(heights, layout.terrain.cols, trees), { level: 9 });
fs.writeFileSync(path.join(DATA, 'land.pack'), packed);
console.log(`land.pack: ${(packed.length / 1024).toFixed(0)} KB, from ${((h.length + trees.length) / 1024).toFixed(0)} KB`);
