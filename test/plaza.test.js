import { describe, it, expect, beforeEach } from 'vitest';
import { riverwood } from './fixtures.js';
import { plazaPlan, faceYaw } from '../src/world/plaza.js';
import { quadrupedParts, humanParts, posedGeometry } from '../src/life/rig.js';
import { Soundscape } from '../src/audio.js';

const world = riverwood();

describe('the fountain plaza in the roundabout', () => {
  it('is laid out like the real one: a pond just over half the island, a ring walk near the kerb, five statues', () => {
    const p = plazaPlan(23);
    expect(p.pondR / 23).toBeCloseTo(0.56, 2);
    expect(p.ringR + p.ringW / 2).toBeLessThan(23);
    expect(p.ringR - p.ringW / 2).toBeGreaterThan(p.pondR + 4);
    expect(p.statues).toHaveLength(5);
    for (const s of p.statues) expect(s.r).toBeLessThan(p.pondR - 3);
    // Benches stand on the grass between pond and walk, fishers by the kerb.
    for (const b of p.benches) { expect(b.r).toBeGreaterThan(p.pondR + 1.5); expect(b.r).toBeLessThan(p.ringR); }
    for (const f of p.fishers) expect(f.r - p.pondR).toBeLessThan(1.5);
  });

  it('grades the island level, with the pond bed dug below the grass', () => {
    const P = world.plaza;
    expect(P).toBeTruthy();
    const [cx, cy] = P.c;
    const ring = [];
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      ring.push(world.heightAt(cx + Math.cos(a) * (P.pondR + 0.8), cy + Math.sin(a) * (P.pondR + 0.8)));
    }
    expect(Math.max(...ring) - Math.min(...ring)).toBeLessThan(0.4); // within one terrain triangle of level
    expect(world.heightAt(cx, cy)).toBeLessThan(P.level - 0.3);
  });

  it('turns a model to face a direction', () => {
    // +Z of the model faces layout south when yaw is 0 (scene z = -north).
    expect(faceYaw(0, -1)).toBeCloseTo(0);
    expect(Math.sin(faceYaw(1, 0))).toBeCloseTo(1);
  });
});

describe('rounded animals', () => {
  it('builds legs, bodies and heads from round pieces, not boxes', () => {
    for (const p of quadrupedParts({ bodyL: 1.7, bodyH: 0.7, bodyW: 0.55, legH: 1.0, legW: 0.14, mane: true })) {
      // A box has 24 vertices; every part here is a lathe, ball or merge of them.
      expect(p.geo.attributes.position.count).toBeGreaterThan(24);
    }
  });

  it('poses a statue as one geometry', () => {
    const g = posedGeometry(humanParts(), { armR: [-2.8, 0, 0] }, new Set(['tool']));
    g.computeBoundingBox();
    expect(g.boundingBox.max.y).toBeGreaterThan(2); // the raised arm reaches over the head
    expect(g.boundingBox.min.y).toBeGreaterThan(-0.1);
  });
});

describe('muting', () => {
  beforeEach(() => {
    const store = {};
    globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } };
  });

  it('toggles before the sound starts and is remembered on the next visit', () => {
    const a = new Soundscape();
    expect(a.enabled).toBe(true);
    let seen = null;
    a.onChange = (on) => { seen = on; };
    expect(a.toggle()).toBe(false);
    expect(seen).toBe(false);
    expect(new Soundscape().enabled).toBe(false);
    a.toggle();
    expect(new Soundscape().enabled).toBe(true);
  });
});
