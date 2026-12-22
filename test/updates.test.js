import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Updates } from '../src/updates.js';

const MIN = 60e3;

describe('switching to a new version', () => {
  let t, reloads, offers, u;
  beforeEach(() => {
    t = reloads = offers = 0;
    u = new Updates({ reload: () => reloads++, offer: () => offers++, now: () => t });
  });

  it('reloads by itself before the walk begins', () => {
    u.ready();
    expect([reloads, offers]).toEqual([1, 0]);
  });

  it('never interrupts a walk, only offers', () => {
    u.walking = true;
    u.ready();
    expect([reloads, offers]).toEqual([0, 1]);
  });

  it('keeps the walk after a short time in another tab', () => {
    u.walking = true;
    u.hidden(); t += 5 * MIN; u.shown();
    u.ready();
    expect([reloads, offers]).toEqual([0, 1]);
  });

  it('reloads on return from a long time away, however the timing falls', () => {
    u.walking = true;
    u.hidden(); t += 45 * MIN; u.ready();
    expect(reloads).toBe(0); // not while out of sight
    u.shown();
    expect(reloads).toBe(1);
    u.pending = false;
    u.hidden(); t += 45 * MIN; u.shown(); t += MIN / 2; u.ready();
    expect(reloads).toBe(2);
  });

  it('does not interrupt once they have settled back into the walk', () => {
    u.walking = true;
    u.hidden(); t += 45 * MIN; u.shown(); t += 10 * MIN; u.ready();
    expect([reloads, offers]).toEqual([0, 1]);
  });
});

describe('cache headers', () => {
  it('only lets browsers keep files whose names change with their contents', () => {
    const rules = readFileSync('netlify.toml', 'utf8').split('[[headers]]').slice(1);
    for (const r of rules) {
      const path = r.match(/for = "([^"]+)"/)[1];
      if (path !== '/assets/*') expect(r, path).toContain('max-age=0, must-revalidate');
    }
  });
});

describe('service worker', () => {
  it('takes over by itself instead of waiting for every tab to close', () => {
    const config = readFileSync('vite.config.js', 'utf8');
    expect(config).toMatch(/skipWaiting: true/);
    expect(config).toMatch(/clientsClaim: true/);
  });
});
