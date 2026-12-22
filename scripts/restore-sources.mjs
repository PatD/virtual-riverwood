#!/usr/bin/env node
// Fills .cache/ from the saved copies in sources/, so the map can be rebuilt
// without any outside service. See sources/README.md.
//
//   npm run restore-sources -- path/to/riverwood-lidar.tar
//
// The archive is optional, but without it the tree and building bakes download
// the lidar again. Files already in .cache/ are replaced.

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCES = path.join(ROOT, 'sources');
const CACHE = path.join(ROOT, '.cache');
const sums = new Map(
  fs.readFileSync(path.join(SOURCES, 'SHA256SUMS'), 'utf8').trim().split('\n').map((l) => l.split(/\s+/).reverse()),
);

async function check(file, name) {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  if (hash.digest('hex') !== sums.get(name)) throw new Error(`${file} is damaged or not the saved copy of ${name}`);
}

const saved = [...sums.keys()].filter((n) => n !== 'riverwood-lidar.tar');
for (const name of saved) await check(path.join(SOURCES, name), name);
const lidar = process.argv[2] && path.resolve(process.argv[2]);
if (lidar) await check(lidar, 'riverwood-lidar.tar');

fs.mkdirSync(CACHE, { recursive: true });
fs.cpSync(path.join(SOURCES, 'cache'), CACHE, { recursive: true });
if (lidar) execFileSync('tar', ['-xf', lidar, '-C', CACHE]);
console.log(`${saved.length} saved files checked and copied to .cache/${lidar ? ', with the lidar' : '. No lidar archive given, so the bakes will download it'}`);
