import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { lightInView, lightStep, shadowInView, viewFrustum } from '../src/world/viewcull.js';
import { noiseGLSL, noiseTexture, NOISE_SIZE } from '../src/world/noise.js';

const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 2000); // at the origin, looking along -Z
const view = viewFrustum(camera);
const ball = (x, y, z, r) => new THREE.Sphere(new THREE.Vector3(x, y, z), r);

describe('skipping what cannot be seen', () => {
  it('keeps lights that reach into view and drops the rest', () => {
    expect(lightInView(view, new THREE.Vector3(0, 0, -20), 11)).toBe(true);
    expect(lightInView(view, new THREE.Vector3(0, 0, 8), 11)).toBe(true); // behind, but it lights the ground ahead
    expect(lightInView(view, new THREE.Vector3(0, 0, 20), 11)).toBe(false);
  });

  it('rounds the number of lights up to a ready-made step', () => {
    expect([0, 1, 2, 3, 5, 8].map((n) => lightStep(n))).toEqual([0, 2, 2, 4, 8, 8]);
    // Until a step's shaders are compiled, the next larger one stands in.
    expect([0, 1, 3].map((n) => lightStep(n, [8]))).toEqual([8, 8, 8]);
    expect([0, 1, 3].map((n) => lightStep(n, [8, 2]))).toEqual([2, 2, 8]);
  });

  it('keeps a caster behind you when the sun throws its shadow ahead of you', () => {
    const ahead = new THREE.Vector3(0, -0.2, -1).normalize(), back = new THREE.Vector3(0, -0.2, 1).normalize();
    const behind = ball(0, 5, 40, 10);
    expect(shadowInView(view, behind, ahead)).toBe(true);
    expect(shadowInView(view, behind, back)).toBe(false);
    expect(shadowInView(view, ball(0, 0, -50, 10), back)).toBe(true); // in plain sight
  });
});

describe('shader noise', () => {
  it('is a tiling texture of evenly spread values', () => {
    const t = noiseTexture(), d = t.image.data;
    expect(d.length).toBe(NOISE_SIZE ** 2);
    expect(d.reduce((a, b) => a + b) / d.length / 255).toBeCloseTo(0.5, 1);
    expect(t.wrapS).toBe(THREE.RepeatWrapping);
    expect(noiseTexture()).toBe(t);
    expect(noiseGLSL('foo')).toContain('float foo(vec2 p)');
  });
});
