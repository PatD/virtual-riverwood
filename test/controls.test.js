import { describe, expect, it } from 'vitest';
import { digitIndex, keyOf } from '../src/controls.js';

describe('keyOf', () => {
  it('uses the physical key code when there is one', () => {
    expect(keyOf({ code: 'KeyM', key: 'm' })).toBe('KeyM');
  });

  it('falls back to the typed key when the code is missing (Safari)', () => {
    expect(keyOf({ code: '', key: 'm' })).toBe('KeyM');
    expect(keyOf({ code: 'Unidentified', key: 'M' })).toBe('KeyM');
    expect(keyOf({ key: 'Esc' })).toBe('Escape');
    expect(keyOf({ key: '3' })).toBe('Digit3');
  });
});

describe('digitIndex', () => {
  it('maps number keys to waystones', () => {
    expect(digitIndex('Digit1')).toBe(0);
    expect(digitIndex('Numpad8')).toBe(7);
    expect(digitIndex('Digit0')).toBe(-1);
    expect(digitIndex('KeyE')).toBe(-1);
  });
});
