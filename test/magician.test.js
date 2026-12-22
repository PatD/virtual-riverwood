import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MAGICIAN, MODE, Magician, MagicParticles, SPELLS } from '../src/life/magician.js';
import { RoadGraph } from '../src/life/roads.js';
import { opening, reply } from '../src/life/dialogue.js';

function seeded(seed = 1) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
const magic = (max) => new MagicParticles(new THREE.Scene(), () => 0, max);
const run = (m, secs, each) => { for (let t = 0; t < secs; t += 1 / 60) { m.update(1 / 60); each?.(); } };

describe('spell particles', () => {
  it('sparks fall under gravity, bounce lower each time and never sink into the snow', () => {
    const m = magic();
    m.emit(0, 3, 0, 1, 0, 0, [1, 1, 1], { life: 10, bounce: 0.5, drag: 0 });
    const peaks = [];
    let vy = -1, low = Infinity;
    run(m, 3, () => { if (!m.count) return; low = Math.min(low, m.pos[1]); if (vy > 0 && m.vel[1] <= 0) peaks.push(m.pos[1]); vy = m.vel[1]; });
    expect(low).toBeGreaterThanOrEqual(0);
    expect(peaks.length).toBeGreaterThan(1);
    expect(peaks[0]).toBeLessThan(1.5);
    expect(peaks[1]).toBeLessThan(peaks[0]);
  });

  it('light motes drift with the wind', () => {
    const m = magic();
    m.wind = [2, 0];
    m.emit(0, 3, 0, 0, 0, 0, [1, 1, 1], { life: 10, gravity: 0, drag: 1 });
    run(m, 4);
    expect(m.vel[0]).toBeGreaterThan(1.8);
  });

  it('a whirl circles the caster while rising, then flies outward when released', () => {
    const m = magic();
    const dist = (i) => Math.hypot(m.pos[i * 3], m.pos[i * 3 + 2]);
    for (let i = 0; i < 20; i++) m.emit(Math.cos(i) * 1.5, 0, Math.sin(i) * 1.5, 0, 0, 0, [1, 1, 1], { life: 9, mode: MODE.WHIRL });
    run(m, 3);
    for (let i = 0; i < m.count; i++) { expect(dist(i)).toBeLessThan(2.2); expect(dist(i)).toBeGreaterThan(0.4); expect(m.pos[i * 3 + 1]).toBeGreaterThan(1); }
    const before = dist(0);
    m.release();
    run(m, 0.5);
    expect(dist(0)).toBeGreaterThan(before + 0.8);
  });

  it('gathering motes reach the crystal and are used up', () => {
    const m = magic();
    m.focus.set(0, 2, 0);
    for (let i = 0; i < 20; i++) m.emit(Math.cos(i) * 1.8, 2, Math.sin(i) * 1.8, 0, 0, 0, [1, 1, 1], { life: 60, mode: MODE.GATHER });
    run(m, 6);
    expect(m.count).toBe(0);
  });

  it('never holds more than its limit, and hides when empty', () => {
    const m = magic(50);
    for (let i = 0; i < 80; i++) m.emit(0, 1, 0, 0, 0, 0, [1, 1, 1], { life: 0.2 + i * 0.01 });
    expect(m.count).toBe(50);
    run(m, 2);
    expect(m.count).toBe(0);
    expect(m.points.visible).toBe(false);
  });
});

/** A bare village: a grid of lanes on flat snow. */
function village() {
  const roads = [];
  for (let i = 0; i <= 10; i++) {
    const at = i * 60;
    roads.push({ t: 'residential', pts: Array.from({ length: 11 }, (_, k) => [at, k * 60]) }, { t: 'residential', pts: Array.from({ length: 11 }, (_, k) => [k * 60, at]) });
  }
  const r = seeded(5);
  return {
    time: 0, graph: new RoadGraph(roads), rand: r,
    world: { groundAt: () => 0, insideBoundary: () => true, boundaryDistance: () => ({ d: 99 }) },
    newAgent: (kind, x, y, extra) => ({ kind, pos: new THREE.Vector3(x, 0, -y), yaw: 0, pose: {}, hidden: new Set(), phase: 0, seed: 1, timer: 0, ...extra }),
    setGround(a) { a.pos.y = 0; }, giveWay: () => 1,
    planPatrol(a) {
      const g = this.graph, route = g.route(g.nearest(...a.at), Math.floor(r() * g.nodes.length));
      if (!route || route.length < 2) { a.path = null; return; }
      Object.assign(a, { path: route, segLen: route.slice(1).map(() => 60), pathLen: (route.length - 1) * 60, pathT: 0, seg: 0, state: 'walk' });
    },
    pointOnPath(a, t) {
      const i = Math.min(Math.floor(t / 60), a.path.length - 2), f = t / 60 - i, p = a.path[i], q = a.path[i + 1];
      return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, (q[0] - p[0]) / 60, (q[1] - p[1]) / 60];
    },
  };
}
const still = (p) => { for (const k of ['armL', 'foreL', 'torso', 'head']) p[k] = [0, 0, 0]; };
const POSES = { walk: still, idle: still, talk: still };

describe('the magician', () => {
  it('comes and goes, appears a few streets off, casts every spell, and stays within his particle budget', () => {
    const life = village();
    const mage = new Magician(new THREE.Scene(), life, seeded(9));
    const a = mage.agent, cast = new Set(), arrivals = [];
    let out = 0, bursts = 0, most = 0, was = false;
    mage.on = { spell: (n) => cast.add(n), burst: () => bursts++ };
    const total = 3 * 3600, dt = 1 / 20;
    for (let t = 0; t < total; t += dt) {
      life.time = t;
      mage.step(a, dt, t, 300, -300, POSES);
      mage.draw(!a.hidden.has('*'));
      mage.updateMagic(dt);
      expect(a.hidden.has('*')).toBe(!mage.out);
      if (mage.out && !was) arrivals.push(Math.hypot(a.pos.x - 300, a.pos.z + 300));
      was = mage.out;
      if (was) out += dt;
      most = Math.max(most, mage.magic.count);
    }
    expect(arrivals.length).toBeGreaterThan(8);
    for (const d of arrivals) { expect(d).toBeGreaterThan(MAGICIAN.near[0] - 5); expect(d).toBeLessThan(MAGICIAN.near[1] + 5); }
    expect(out / total).toBeGreaterThan(0.25);
    expect(out / total).toBeLessThan(0.7);
    expect([...cast].sort()).toEqual(Object.keys(SPELLS).sort());
    expect(bursts).toBeGreaterThan(10);
    expect(most).toBeLessThan(mage.magic.max);
    expect(Number.isFinite(mage.magic.pos[0])).toBe(true);
  }, 30000);

  it('draws nothing at all while away', () => {
    const scene = new THREE.Scene();
    const mage = new Magician(scene, village(), seeded(2));
    mage.updateMagic(0.05);
    expect(scene.children.every((o) => !o.visible)).toBe(true);
    expect(mage.light.pulse || 0).toBe(0);
  });

  it('has his own things to say', () => {
    const npc = { role: 'magician', seed: 3, street: 'x' }, ctx = { hour: 12 };
    expect(opening(npc, ctx)).toMatch(/lights|Sparks|see me/);
    expect(reply(npc, 'work', ctx)).toMatch(/light|lane|star/);
  });
});
