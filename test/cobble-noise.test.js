import { expect, it } from 'vitest';
import { makeNoise } from '../src/world/stonepaint.js';

it('gives exactly the same stone noise from the remembered lattice', () => {
  const noise = makeNoise(5), p = 1024 / 9, fast = noise.at(p);
  for (let k = 0; k < 5000; k++) {
    const x = (k * 7.31) % (p + 64), y = (k * 3.17) % (p + 9);
    expect(fast(x, y)).toBe(noise(x, y, p));
  }
});
