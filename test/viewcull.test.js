import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { lightInView, shadowInView, viewFrustum } from '../src/world/viewcull.js';
import { skipUnlit } from '../src/world/lights.js';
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

  it('keeps a caster behind you when the sun throws its shadow ahead of you', () => {
    const ahead = new THREE.Vector3(0, -0.2, -1).normalize(), back = new THREE.Vector3(0, -0.2, 1).normalize();
    const behind = ball(0, 5, 40, 10);
    expect(shadowInView(view, behind, ahead)).toBe(true);
    expect(shadowInView(view, behind, back)).toBe(false);
    expect(shadowInView(view, ball(0, 0, -50, 10), back)).toBe(true); // in plain sight
  });
});

describe('point light shader', () => {
  it('still finds the block it replaces in this version of three', () => {
    const out = skipUnlit(THREE.ShaderChunk.lights_fragment_begin);
    expect(out).toContain('rwLight.color != vec3( 0.0 )');
    expect(out).toContain('defined( RE_Direct ) && NUM_POINT_LIGHT_SHADOWS > 0');
    expect(out.match(/RE_Direct\( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight \);/g).length).toBeGreaterThan(1);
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
