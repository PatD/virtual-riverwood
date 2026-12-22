import { describe, expect, it } from 'vitest';
import { Journal, clockTime, walkableStreets } from '../src/journal.js';
import { fileName, shotSize, zoomedFov } from '../src/photo.js';
import { riverwood, squareWorld } from './fixtures.js';

const memory = () => { const m = {}; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = String(v); } }; };
const fresh = (store = memory()) => {
  const j = new Journal(store);
  j.list('streets', ['Long Street', 'Cross Lane']);
  j.list('birds', [{ id: 'crow', label: 'Crow' }]);
  return j;
};

describe('the discovery journal', () => {
  it('writes each thing down once, and only things that exist', () => {
    const j = fresh();
    const found = [];
    j.onFound = (s, e) => found.push(`${s}:${e.label}`);
    expect(j.note('birds', 'crow')).toBeTruthy();
    expect(j.note('birds', 'crow')).toBe(null);
    expect(j.note('birds', 'penguin')).toBe(null);
    expect(found).toEqual(['birds:Crow']);
    expect(j.count('birds')).toEqual({ found: 1, all: 1 });
  });

  it('is still there on the next visit, until it is started afresh', () => {
    const store = memory();
    fresh(store).note('birds', 'crow');
    const again = fresh(store);
    expect(again.has('birds', 'crow')).toBe(true);
    again.clear();
    expect(fresh(store).empty).toBe(true);
  });

  it('counts a street after a short walk, not a glance or a jump', () => {
    const j = fresh();
    const at = () => 'Long Street';
    j.onFoot(0.5, 0, 0, at);
    j.onFoot(0.5, 500, 0, at); // by waystone
    expect(j.has('streets', 'Long Street')).toBe(false);
    for (let i = 1; i <= 20; i++) j.onFoot(0.5, 500 + i * 2, 0, at);
    expect(j.has('streets', 'Long Street')).toBe(true);
  });

  it('keeps the fastest ring flight', () => {
    const j = fresh();
    expect(j.ringTime(100)).toBe(true);
    expect(j.ringTime(120)).toBe(false);
    expect(j.ringTime(90.5)).toBe(true);
    expect(clockTime(j.ringBest)).toBe('1:30.5');
    expect(clockTime(59.96)).toBe('1:00.0');
  });

  it('lists only streets you can walk', () => {
    expect(walkableStreets(squareWorld())).toEqual(['Long Street']); // the others have under 40 m clear of the mist
    const real = walkableStreets(riverwood());
    expect(real).toContain('Athletic Club Boulevard');
    expect(real.length).toBeGreaterThan(50);
  });
});

describe('photo mode', () => {
  it('zooms like a lens', () => {
    expect(zoomedFov(70, 1)).toBeCloseTo(70);
    const t = (d) => Math.tan((d * Math.PI) / 360);
    expect(t(70) / t(zoomedFov(70, 3))).toBeCloseTo(3);
  });
  it('takes pictures at least as sharp as the screen, in the same shape', () => {
    expect(shotSize(1280, 720, 2560)).toEqual([2560, 1440]);
    expect(shotSize(3840, 2160, 2560)).toEqual([3840, 2160]);
  });
  it('names files after the place', () => {
    expect(fileName('Payton Drive')).toBe('riverwood-payton-drive.jpg');
    expect(fileName('Las Costeñas')).toBe('riverwood-las-costenas.jpg');
    expect(fileName('')).toBe('riverwood.jpg');
  });
});
