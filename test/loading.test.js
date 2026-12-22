import { describe, it, expect } from 'vitest';
import { LoadingBar } from '../src/ui/loading.js';

const make = (saved) => {
  const t = { now: 0 }, kept = { 'riverwood.pace': saved };
  const bar = { style: {} }, text = {};
  const b = new LoadingBar(bar, text, [{ ms: 100, says: 'a' }, { ms: 300, says: 'b' }, { ms: 600, says: 'c' }], {
    now: () => t.now, store: { getItem: (k) => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; } },
  });
  return { b, bar, text, t, kept };
};
const glide = (bar) => +bar.style.transition.match(/(\d+)ms/)[1];
const fill = (bar) => +bar.style.transform.match(/scaleX\((.*)\)/)[1];

describe('the loading bar', () => {
  it('only ever moves forward, and is full only at the end', () => {
    const { b, bar, text, t } = make();
    let last = 0;
    for (const says of ['a', 'b', 'c']) { b.next(); expect(text.textContent).toBe(says); expect(fill(bar)).toBeGreaterThan(last); last = fill(bar); t.now += 50; }
    b.finish('done');
    expect(fill(bar)).toBe(1);
    expect(text.textContent).toBe('done');
  });

  it('slows its glide on a slow device, and remembers for next time', () => {
    const { b, bar, t, kept } = make();
    b.next(); t.now = 400; b.next(); t.now = 1600; b.next(); // four times slower than expected
    expect(glide(bar)).toBe(Math.round(600 * 4 * 1.1));
    t.now = 4000; b.finish('');
    expect(kept['riverwood.pace']).toBe('4.00');
    const again = make('4.00');
    again.b.next();
    expect(glide(again.bar)).toBe(440);
  });
});
