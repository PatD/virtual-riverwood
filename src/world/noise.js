import * as THREE from 'three';
import { mulberry32 } from './data.js';

// Smooth value noise for shaders, read from a small shared texture of random
// numbers. One lookup, blended by the graphics card, replaces four hash
// calculations; walls and snow ask for a dozen of these per pixel.

export const NOISE_SIZE = 256;
let texture = null;

export function noiseTexture() {
  if (texture) return texture;
  const r = mulberry32(2024), data = new Uint8Array(NOISE_SIZE * NOISE_SIZE);
  for (let i = 0; i < data.length; i++) data[i] = Math.floor(r() * 256);
  texture = new THREE.DataTexture(data, NOISE_SIZE, NOISE_SIZE, THREE.RedFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** GLSL for `float name(vec2 p)`: value noise, 0..1, one cell per unit. Set the rwNoise uniform to noiseTexture(). */
export const noiseGLSL = (name) => /* glsl */ `
uniform sampler2D rwNoise;
float ${name}(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return texture2D(rwNoise, (i + u + 0.5) / ${NOISE_SIZE.toFixed(1)}).r;
}`;
