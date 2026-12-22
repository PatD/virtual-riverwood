import * as THREE from 'three';
import { mat4 } from './meshkit.js';

// Small set-dressing pieces built with the MeshKit. Every function takes a kit,
// a parent matrix (local origin on the ground) and a random generator.

const M = (parent, x, y, z, yaw = 0, pitch = 0, roll = 0) => parent.clone().multiply(mat4(x, y, z, yaw, pitch, roll));

const WOOD_DARK = '#6e5a48';
const WOOD = '#9a8268';
const SNOW = '#ffffff';

export function woodpile(kit, m, len, rand) {
  // Split logs stacked under a little lean-to, against a wall.
  const rows = 3 + Math.floor(rand() * 3);
  const r = 0.13;
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < Math.floor(len / (r * 2)); i++) {
      const x = -len / 2 + r + i * r * 2 + (j % 2) * r;
      if (x > len / 2 - r) continue;
      kit.cylinder('wood', r, r, 0.9, 6, M(m, x, r + j * r * 1.75, 0.45, 0, Math.PI / 2), rand() < 0.5 ? '#b8a080' : '#a48a6c', { detail: 'firewood' });
    }
  const h = r * 2 * rows + 0.3;
  for (const x of [-len / 2 - 0.1, len / 2 + 0.1]) kit.box('plank', 0.12, h + 0.3, 0.12, M(m, x, (h + 0.3) / 2, 1.0), WOOD_DARK);
  kit.box('plank', len + 0.6, 0.06, 1.4, M(m, 0, h + 0.35, 0.55, 0, 0.18), WOOD_DARK);
  kit.box('snow', len + 0.5, 0.1, 1.3, M(m, 0, h + 0.43, 0.55, 0, 0.18), SNOW);
}

export function barrel(kit, m, rand) {
  kit.cylinder('plank', 0.3, 0.27, 0.9, 10, m, rand() < 0.5 ? '#a08060' : '#8c7055');
  kit.cylinder('iron', 0.31, 0.31, 0.06, 10, M(m, 0, 0.18, 0), '#3a3a3a', { caps: false });
  kit.cylinder('iron', 0.31, 0.31, 0.06, 10, M(m, 0, 0.7, 0), '#3a3a3a', { caps: false });
  kit.cylinder('snow', 0.26, 0.29, 0.06, 10, M(m, 0, 0.9, 0), SNOW);
}

export function crate(kit, m, rand) {
  const s = 0.6 + rand() * 0.3;
  kit.box('plank', s, s, s, M(m, 0, s / 2, 0), '#a88d6c');
  kit.box('snow', s * 0.95, 0.07, s * 0.95, M(m, 0, s + 0.035, 0), SNOW);
}

export function choppingBlock(kit, m) {
  kit.cylinder('wood', 0.3, 0.34, 0.55, 8, m, '#b09474');
  // Axe buried in the block
  kit.box('plank', 0.05, 0.75, 0.05, M(m, 0.12, 0.85, 0, 0, 0, -0.5), '#7a5a40');
  kit.box('iron', 0.04, 0.16, 0.22, M(m, -0.02, 0.58, 0, 0, 0, -0.5), '#666a70');
  // Scattered split wood
  kit.cylinder('wood', 0.09, 0.09, 0.45, 5, M(m, 0.6, 0.09, 0.3, 0.8, Math.PI / 2), '#c4ab88');
  kit.cylinder('wood', 0.09, 0.09, 0.45, 5, M(m, -0.5, 0.09, 0.5, -0.4, Math.PI / 2), '#c4ab88');
}

/** Height of the ground under local point (x, z) of frame m, relative to m's origin. */
export function groundOffset(m, groundAt, x, z = 0) {
  if (!groundAt) return 0;
  const p = new THREE.Vector3(x, 0, z).applyMatrix4(m);
  return groundAt(p.x, p.z) - p.y;
}

export function fence(kit, m, len, rand, groundAt = null) {
  // Split-rail fence along local +X. Each post is set into the ground where it
  // stands, and the rails follow the slope between posts. Returns the top
  // rails, as places for birds to sit.
  const n = Math.max(1, Math.round(len / 2.4));
  const posts = [], rails = [];
  for (let i = 0; i <= n; i++) {
    const x = -len / 2 + (len * i) / n, y = groundOffset(m, groundAt, x);
    posts.push([x, y]);
    kit.box('wood', 0.14, 1.8, 0.14, M(m, x, y + 0.3, 0, rand() * 0.3), '#7d6a58');
    kit.box('snow', 0.16, 0.08, 0.16, M(m, x, y + 1.24, 0), SNOW);
  }
  for (let i = 0; i < n; i++) {
    const [x0, y0] = posts[i], [x1, y1] = posts[i + 1];
    rails.push({ kind: 'fence', a: new THREE.Vector3(x0 + 0.2, y0 + (y1 - y0) * (0.2 / (x1 - x0)) + 1.04, 0).applyMatrix4(m), b: new THREE.Vector3(x1 - 0.2, y1 - (y1 - y0) * (0.2 / (x1 - x0)) + 1.04, 0).applyMatrix4(m) });
    const L = Math.hypot(x1 - x0, y1 - y0), roll = Math.atan2(y1 - y0, x1 - x0);
    for (const h of [0.5, 0.95]) {
      kit.box('wood', L, 0.1, 0.08, M(m, (x0 + x1) / 2, (y0 + y1) / 2 + h, 0, 0, 0, roll), '#8c7864');
      kit.box('snow', L, 0.04, 0.09, M(m, (x0 + x1) / 2, (y0 + y1) / 2 + h + 0.07, 0, 0, 0, roll), SNOW);
    }
  }
  return rails;
}

export function cart(kit, m, rand) {
  kit.box('plank', 2.4, 0.12, 1.3, M(m, 0, 0.8, 0), '#8f7658');
  for (const z of [-0.65, 0.65]) kit.box('plank', 2.4, 0.4, 0.08, M(m, 0, 1.06, z), '#806a50');
  kit.box('plank', 0.08, 0.4, 1.3, M(m, -1.2, 1.06, 0), '#806a50');
  for (const z of [-0.72, 0.72]) kit.cylinder('plank', 0.55, 0.55, 0.1, 12, M(m, 0.2, 0.55, z, 0, Math.PI / 2), '#5e4a38');
  kit.box('plank', 2.2, 0.08, 0.08, M(m, 2.1, 0.62, 0.35, 0, 0, 0.12), '#6e5a48');
  kit.box('plank', 2.2, 0.08, 0.08, M(m, 2.1, 0.62, -0.35, 0, 0, 0.12), '#6e5a48');
  if (rand() < 0.6) for (let i = 0; i < 4; i++) kit.cylinder('wood', 0.14, 0.14, 2.1, 6, M(m, 0, 0.98 + (i % 2) * 0.24, -0.35 + i * 0.22, Math.PI / 2, 0, Math.PI / 2), '#b39a7a');
  kit.box('snow', 2.2, 0.08, 1.1, M(m, 0, 1.3, 0), SNOW);
}

export function lanternPost(kit, m) {
  kit.box('wood', 0.16, 3.4, 0.16, M(m, 0, 0.9, 0), '#5e4c3c'); // set 0.8 m into the ground
  kit.box('wood', 0.7, 0.1, 0.1, M(m, 0.3, 2.5, 0), '#5e4c3c');
  kit.box('iron', 0.26, 0.36, 0.26, M(m, 0.55, 2.2, 0), '#2e2e2e');
  kit.box('glow', 0.18, 0.26, 0.28, M(m, 0.55, 2.2, 0), '#ffb35c');
  kit.box('glow', 0.28, 0.26, 0.18, M(m, 0.55, 2.2, 0), '#ffb35c');
  return new THREE.Vector3(0.55, 2.2, 0).applyMatrix4(m);
}

export function wallLantern(kit, m) {
  kit.box('iron', 0.08, 0.08, 0.35, M(m, 0, 0, 0.17), '#2e2e2e');
  kit.box('iron', 0.24, 0.3, 0.24, M(m, 0, -0.2, 0.36), '#2e2e2e');
  kit.box('glow', 0.17, 0.22, 0.26, M(m, 0, -0.2, 0.36), '#ffb35c');
  kit.box('glow', 0.26, 0.22, 0.17, M(m, 0, -0.2, 0.36), '#ffb35c');
  return new THREE.Vector3(0, -0.2, 0.45).applyMatrix4(m);
}

export function hayBale(kit, m) {
  kit.box('thatch', 1.1, 0.5, 0.6, M(m, 0, 0.25, 0), '#c9b07a');
  kit.box('snow', 1.0, 0.06, 0.55, M(m, 0, 0.52, 0), SNOW);
}

export function campfire(kit, m, rand) {
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    kit.box('stone', 0.35, 0.22, 0.3, M(m, Math.cos(a) * 0.75, 0.1, Math.sin(a) * 0.75, -a), '#8d8a84');
  }
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + rand();
    kit.cylinder('wood', 0.07, 0.08, 1.0, 5, M(m, Math.cos(a) * 0.35, 0.05, Math.sin(a) * 0.35, -a + Math.PI / 2, 0, 1.05), '#3a2c22');
  }
  // Logs to sit on
  for (const a of [0.4, 2.3, 4.2]) {
    const x = Math.cos(a) * 2.2, z = Math.sin(a) * 2.2;
    kit.cylinder('wood', 0.22, 0.22, 1.8, 8, M(m, x, 0.22, z, -a, Math.PI / 2), '#8a7258');
    kit.box('snow', 1.4, 0.06, 0.25, M(m, x, 0.45, z, -a + Math.PI / 2), SNOW);
  }
  return new THREE.Vector3(0, 0.4, 0).applyMatrix4(m);
}

export function stall(kit, m, rand, cloth) {
  // A market stall: counter, four posts, a striped cloth awning dusted in snow.
  for (const [x, z] of [[-1.4, -0.9], [1.4, -0.9], [-1.4, 0.9], [1.4, 0.9]]) kit.box('wood', 0.14, 3.2, 0.14, M(m, x, 0.8, z), '#6e5a48');
  kit.box('plank', 3.0, 0.9, 0.7, M(m, 0, 0.45, 0.75), '#93795c');
  kit.box('cloth', 3.3, 0.06, 2.3, M(m, 0, 2.45, 0, 0, -0.18), cloth);
  kit.box('snow', 3.1, 0.06, 2.0, M(m, 0, 2.5, 0, 0, -0.18), SNOW);
  for (let i = 0; i < 3; i++) {
    const x = -0.9 + i * 0.9;
    if (rand() < 0.5) barrel(kit, M(m, x, 0, -0.4), rand);
    else crate(kit, M(m, x, 0, -0.4), rand);
  }
  // Goods on the counter
  for (let i = 0; i < 5; i++) kit.box('plain', 0.3, 0.2, 0.25, M(m, -1.1 + i * 0.55, 1.0, 0.75, rand()), ['#a33a2a', '#c48a2a', '#6a7a3a', '#8a6a4a', '#b0b0a0'][i]);
}

export function well(kit, m) {
  kit.cylinder('stone', 0.95, 1.0, 0.9, 12, m, '#a7a39b', { caps: false });
  kit.cylinder('plain', 0.8, 0.8, 0.05, 12, M(m, 0, 0.5, 0), '#2a3440');
  for (const x of [-0.9, 0.9]) kit.box('wood', 0.16, 2.9, 0.16, M(m, x, 0.75, 0), '#6a5644');
  kit.box('wood', 2.0, 0.14, 0.14, M(m, 0, 2.1, 0), '#6a5644');
  kit.box('shingle', 2.4, 0.08, 1.2, M(m, 0, 2.45, 0.4, 0, 0.6), '#6a5a4a');
  kit.box('shingle', 2.4, 0.08, 1.2, M(m, 0, 2.45, -0.4, 0, -0.6), '#6a5a4a');
  kit.box('snow', 2.3, 0.08, 1.1, M(m, 0, 2.52, 0.42, 0, 0.6), SNOW);
  kit.box('snow', 2.3, 0.08, 1.1, M(m, 0, 2.52, -0.42, 0, -0.6), SNOW);
}

export function bannerPole(kit, m, color) {
  kit.box('wood', 0.18, 6.3, 0.18, M(m, 0, 2.35, 0), '#5a4838');
  kit.box('wood', 1.3, 0.1, 0.1, M(m, 0.55, 5.3, 0), '#5a4838');
  kit.box('cloth', 1.0, 2.4, 0.03, M(m, 0.6, 4.05, 0), color);
}

export function archeryTarget(kit, m) {
  for (const x of [-0.5, 0.5]) kit.box('wood', 0.1, 2.2, 0.1, M(m, x, 0.55, -0.22, 0, 0.3), '#6a5644');
  kit.cylinder('thatch', 0.6, 0.6, 0.3, 14, M(m, 0, 1.2, 0, 0, Math.PI / 2 - 0.2), '#d4bd88');
  kit.cylinder('plain', 0.25, 0.25, 0.02, 12, M(m, 0, 1.2, 0, 0, Math.PI / 2 - 0.2).multiply(mat4(0, 0.31, 0)), '#9a2a20');
}

export function bench(kit, m) {
  kit.box('plank', 1.8, 0.08, 0.4, M(m, 0, 0.45, 0), '#8a7258');
  for (const x of [-0.75, 0.75]) kit.box('plank', 0.08, 0.85, 0.35, M(m, x, 0.02, 0), '#6e5a48');
  kit.box('snow', 1.7, 0.05, 0.36, M(m, 0, 0.51, 0), SNOW);
}
