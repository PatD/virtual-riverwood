import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { STORIES, findStand, storyAt, storyPlaces } from '../src/world/stories.js';
import { buildYule, planYule } from '../src/world/yule.js';
import { GAITS, Tracks, pavedMap } from '../src/world/tracks.js';
import { opening } from '../src/life/dialogue.js';
import { roundabout } from '../src/world/start.js';
import { riverwood, squareWorld } from './fixtures.js';

const openGround = { isBlocked: () => false };
const mats = Object.fromEntries(['plain', 'glow', 'wood', 'stone', 'thatch', 'plank', 'cloth', 'iron', 'snow', 'shingle'].map((n) => [n, new THREE.MeshBasicMaterial()]));

describe('story markers', () => {
  it('keep to the eight facts Patrick approved', () => {
    expect(STORIES).toHaveLength(8);
    const all = STORIES.map((s) => s.text).join(' ');
    for (const fact of ['Neusiok', '1580s', '275 miles', 'four paved miles', 'Falls Lake Dam', '1869', '223 miles', '1856', '1900', '5,000 spindles', '1999', '786 acres', 'Forty-seven acres', 'December 2018']) expect(all).toContain(fact);
  });

  it('each have somewhere to stand, off the road and out of the river', () => {
    const world = riverwood();
    const jetties = [{ x: -760, y: 0, shore: [-740, 0] }, { x: -620, y: -540, shore: [-590, -540] }];
    const trail = world.layout.roads.find((r) => r.n === 'Clayton River Walk').pts;
    const places = storyPlaces(world, { jetties, trail });
    expect(Object.keys(places).sort()).toEqual(STORIES.map((s) => s.id).sort());
    for (const [id, p] of Object.entries(places)) {
      if (id === 'riverwood') continue;
      const s = findStand(world, openGround, [], p[0], p[1]);
      expect(s, id).toBeTruthy();
      expect(world.boundaryDistance(s.x, s.y).d).toBeGreaterThan(11);
      expect(world.inRiver(s.x, s.y)).toBe(false);
    }
  });

  it('are read from the front', () => {
    const list = [{ id: 'a', x: 0, y: 0, face: [0, -1] }]; // looks south
    expect(storyAt(list, 0, -3, 0, 1)?.id).toBe('a');
    expect(storyAt(list, 0, 3, 0, -1)).toBe(null); // from behind
    expect(storyAt(list, 0, -3, 0, -1)).toBe(null); // looking away
    expect(storyAt(list, 0, -9, 0, 1)).toBe(null);
  });
});

describe('Yule decorations', () => {
  it('put a wreath on every door and light a fire near the fountain', () => {
    const world = riverwood();
    const site = planYule(world, openGround);
    const { c } = roundabout(world);
    expect(Math.hypot(site.x - c[0], site.y - c[1])).toBeLessThan(170);
    const front = { m: new THREE.Matrix4().setPosition(50, 0, 50), w: 1.25, h: 2.15 };
    const village = { homes: [{ kind: 'house', front }, { kind: 'hall', front }, { kind: 'shed', front }], posts: [new THREE.Matrix4()] };
    const y = buildYule(world, village, mats, site);
    const count = (range) => y.small.children.filter((m) => m.userData.range === range).reduce((n, m) => Math.max(n, m.count), 0);
    expect(count(150)).toBe(2); // wreaths
    expect(count(90)).toBe(4); // two sets of candles a door
    expect(y.fire.y).toBeGreaterThan(world.heightAt(site.x, site.y));
    // Nobody sits in the fire or on the goat.
    for (const p of [...y.seats, ...y.stand]) for (const s of y.circles.slice(0, 4)) expect(Math.hypot(p[0] - s.x, -p[1] - s.z)).toBeGreaterThan(s.r + 0.3);
  });

  it('are greeted only in season', () => {
    const say = (yule) => Array.from({ length: 200 }, (_, i) => opening({ seed: i, role: 'villager' }, { hour: 12, yule })).filter((t) => /Yule/.test(t)).length;
    expect(say(false)).toBe(0);
    expect(say(true)).toBeGreaterThan(40);
  });
});

describe('tracks in the snow', () => {
  it('knows paving from snow', () => {
    const paved = pavedMap(squareWorld());
    expect(paved(-20, 1)).toBe(true);
    expect(paved(-20, 9)).toBe(false);
  });

  const make = (max = 50) => new Tracks(new THREE.Scene(), squareWorld(), () => false, { max });
  it('leaves a print a stride, left foot then right', () => {
    const t = make(), who = {};
    for (let i = 0; i <= 100; i++) t.tread(who, GAITS.human, 0, -i * 0.05);
    expect(t.made).toBe(6); // five metres at 0.72 m a step
    const x = (i) => t.data[i * 12];
    expect(Math.sign(x(0))).toBe(-Math.sign(x(1)));
  });

  it('forgets the oldest first, and draws no line across a jump', () => {
    const t = make(5), cart = {};
    for (let i = 0; i <= 20; i++) t.roll(cart, 0, -i * 1.2, 0.8, 0.1);
    expect(t.made).toBe(40);
    t.upload();
    expect(t.mesh.geometry.instanceCount).toBe(5);
    t.roll(cart, 30, 0, 0.8, 0.1);
    expect(t.made).toBe(40);
  });
});
