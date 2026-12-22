import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const names = readFileSync('sources/SHA256SUMS', 'utf8').trim().split('\n').map((l) => l.split(/\s+/));

describe('saved map sources and credits', () => {
  it('keeps every saved source intact', () => {
    for (const [sum, name] of names) {
      if (name === 'riverwood-lidar.tar') continue; // kept outside the repo
      expect(existsSync(`sources/${name}`), name).toBe(true);
      expect(createHash('sha256').update(readFileSync(`sources/${name}`)).digest('hex'), name).toBe(sum);
    }
  });

  it('credits every source on the title screen, on phones too', () => {
    const credit = readFileSync('index.html', 'utf8').match(/<p class="credit">([\s\S]*?)<\/p>/)[1];
    for (const who of ['OpenStreetMap', 'Overture', 'Microsoft', 'National Address Database', 'World Resources Institute', 'Maxar', 'Geological Survey', 'Open-Meteo']) {
      expect(credit, who).toContain(who);
    }
    expect(readFileSync('src/style.css', 'utf8')).not.toMatch(/\.credit \{[^}]*display: none/);
  });
});
