import { describe, expect, it } from 'vitest';
import { yuleYear } from '../src/season.js';
import { DEFAULTS, QUALITY, Settings, clean } from '../src/settings.js';
import { badgeClearance } from '../src/ui/badge.js';

const memory = (start = {}) => { const m = { ...start }; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = String(v); }, m }; };

describe('Yule week', () => {
  it('runs from December 20th to 26th by the calendar in Clayton', () => {
    expect(yuleYear(new Date('2026-12-20T04:59:00Z'))).toBe(null); // 11:59 PM on the 19th
    expect(yuleYear(new Date('2026-12-20T05:00:00Z'))).toBe(2026);
    expect(yuleYear(new Date('2026-12-27T04:59:00Z'))).toBe(2026); // 11:59 PM on the 26th
    expect(yuleYear(new Date('2026-12-27T05:00:00Z'))).toBe(null);
    expect(yuleYear(new Date('2027-12-23T12:00:00Z'))).toBe(2027);
    expect(yuleYear(new Date('2026-07-22T12:00:00Z'))).toBe(null);
  });
});

describe('settings', () => {
  it('start out as the village has always looked', () => {
    const s = new Settings(memory());
    expect(s.values).toEqual(DEFAULTS);
    expect(QUALITY[s.get('quality')]).toMatchObject({ sharp: 1, reach: 1, shadowEvery: 1 });
  });

  it('are remembered, and kept in range', () => {
    const store = memory();
    const s = new Settings(store);
    s.set('look', 99);
    s.set('bob', false);
    s.set('quality', 'fast');
    const again = new Settings(store);
    expect(again.get('look')).toBe(2.5);
    expect(again.get('bob')).toBe(false);
    expect(again.get('quality')).toBe('fast');
  });

  it('survive damaged or missing storage', () => {
    expect(new Settings(memory({ 'riverwood.settings': '{oops' })).values).toEqual(DEFAULTS);
    expect(new Settings({ getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } }).values).toEqual(DEFAULTS);
    expect(clean({ quality: 'constructor', volume: 'loud', bob: 1 })).toEqual(DEFAULTS);
  });
});

describe('making room for the badge', () => {
  it('clears a badge in the bottom right corner', () => {
    expect(badgeClearance({ left: 827, top: 704, width: 197, height: 64 }, 1024, 768)).toBe(64);
  });
  it('ignores one that is hidden or somewhere harmless', () => {
    expect(badgeClearance({ left: 0, top: 0, width: 0, height: 0 }, 1024, 768)).toBe(0);
    expect(badgeClearance({ left: 0, top: 704, width: 197, height: 64 }, 1024, 768)).toBe(0);
    expect(badgeClearance(null, 1024, 768)).toBe(0);
  });
});
