import * as THREE from 'three';
import { MeshKit, mat4 } from './meshkit.js';
import { mulberry32 } from './data.js';
import { roundabout } from './start.js';

// Yule in the village: wreaths on the doors, candles on the steps, greenery and
// red ribbon on the street lanterns, and by the fountain a bonfire with a
// decorated spruce and a straw goat. Built only from December 20th to 26th (see
// season.js), and it can be switched off for the year in the settings.

const CELL = 100; // metres; small things are drawn cell by cell, near ones only
const RANGE = { wreath: 150, candle: 90, garland: 170 };
const GREEN = '#2f4a30', DEEP = '#243a28', RED = '#9c1f1c', GOLD = '#d8a640', STRAW = '#d9bd78';

const M = (parent, ...a) => parent.clone().multiply(mat4(...a));

/**
 * Where the bonfire goes: the clearest ground nearest the roundabout, outside
 * its road. Returns { x, y, toward: [x, y] } or null.
 */
export function planYule(world, ground) {
  const rb = roundabout(world);
  if (!rb) return null;
  const [cx, cy] = rb.c;
  const clear = (x, y, r) => {
    for (let d = 0; d <= r; d += 2) for (let i = 0; i < 12; i++) if (ground.isBlocked(x + Math.cos((i / 12) * Math.PI * 2) * d, y + Math.sin((i / 12) * Math.PI * 2) * d)) return false;
    return true;
  };
  for (const room of [9, 7.5]) {
    for (let r = rb.radius + 12; r < 170; r += 3) {
      let best = null, flat = 1.6; // the most the ground may rise or fall across it
      const n = Math.round((Math.PI * 2 * r) / 4);
      for (let i = 0; i < n; i++) {
        const x = cx + Math.cos((i / n) * Math.PI * 2) * r, y = cy + Math.sin((i / n) * Math.PI * 2) * r;
        if (world.boundaryDistance(x, y).d < 25 || !clear(x, y, room)) continue;
        const h = [0, 1, 2, 3, 4, 5].map((k) => world.heightAt(x + Math.cos(k * 1.047) * 6, y + Math.sin(k * 1.047) * 6));
        const drop = Math.max(...h) - Math.min(...h);
        if (drop < flat) { flat = drop; best = { x, y, toward: [cx, cy] }; }
      }
      if (best) return best;
    }
  }
  return null;
}

// ------------------------------------------------------------ small things, modelled once
function wreath() {
  const kit = new MeshKit(), I = new THREE.Matrix4();
  const rand = mulberry32(12);
  // Overlapping sprigs round a ring, no two quite alike.
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2;
    for (const [r, len] of [[0.25, 0.17], [0.32, 0.15]]) {
      kit.box('plain', 0.055, len, 0.05, M(I, Math.cos(a) * r, Math.sin(a) * r, 0.03 + rand() * 0.03, 0, (rand() - 0.5) * 0.4, a + (rand() - 0.5) * 0.9), rand() < 0.5 ? GREEN : DEEP);
    }
  }
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.3;
    kit.box('plain', 0.045, 0.045, 0.045, M(I, Math.cos(a) * 0.29, Math.sin(a) * 0.29, 0.085, 0.7, 0.7), RED);
  }
  // The bow: two loops, a knot and two tails.
  for (const s of [-1, 1]) {
    kit.box('plain', 0.17, 0.1, 0.04, M(I, s * 0.1, -0.27, 0.1, 0, 0, s * 0.35), RED);
    kit.box('plain', 0.055, 0.26, 0.02, M(I, s * 0.055, -0.43, 0.09, 0, 0, s * 0.22), RED);
  }
  kit.box('plain', 0.075, 0.075, 0.06, M(I, 0, -0.28, 0.11), '#b82a24');
  return kit;
}

function candles() {
  const kit = new MeshKit(), I = new THREE.Matrix4();
  kit.cylinder('plain', 0.17, 0.15, 0.03, 10, I, '#3a3430');
  for (const [x, z, h] of [[-0.06, 0.03, 0.2], [0.06, 0.05, 0.14], [0.01, -0.07, 0.27]]) {
    kit.cylinder('plain', 0.035, 0.038, h, 7, M(I, x, 0.03, z), '#efe6cf');
    kit.cylinder('glow', 0.002, 0.018, 0.07, 5, M(I, x, 0.04 + h, z), '#ffc46a', { caps: false });
  }
  return kit;
}

/** Greenery and ribbon wound round a street lantern's post and laid along its arm. */
function garland() {
  const kit = new MeshKit(), I = new THREE.Matrix4();
  const rand = mulberry32(5);
  for (let i = 0; i < 16; i++) {
    const a = i * 0.95, y = 0.75 + i * 0.105;
    kit.box('plain', 0.2, 0.075, 0.055, M(I, Math.sin(a) * 0.115, y, Math.cos(a) * 0.115, a, 0, 0.42), i % 3 === 2 ? RED : rand() < 0.5 ? GREEN : DEEP);
  }
  for (let i = 0; i < 6; i++) kit.box('plain', 0.15, 0.06, 0.16, M(I, 0.06 + i * 0.105, 2.575, 0, (rand() - 0.5) * 0.8, 0, (rand() - 0.5) * 0.4), i % 2 ? GREEN : DEEP);
  for (const s of [-1, 1]) {
    kit.box('plain', 0.15, 0.09, 0.04, M(I, 0.16 + s * 0.08, 2.44, 0.11, 0, 0, s * 0.35), RED);
    kit.box('plain', 0.045, 0.24, 0.02, M(I, 0.16 + s * 0.04, 2.29, 0.1, 0, 0, s * 0.18), RED);
  }
  return kit;
}

/** One modelled thing drawn at many places, split into cells that are skipped when far off. */
function scatter(group, kit, materials, places, range) {
  const shapes = kit.build(materials).children;
  const cells = new Map();
  for (const m of places) {
    const k = `${Math.floor(m.elements[12] / CELL)},${Math.floor(m.elements[14] / CELL)}`;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(m);
  }
  for (const list of cells.values()) for (const s of shapes) {
    const mesh = new THREE.InstancedMesh(s.geometry, s.material, list.length);
    list.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.computeBoundingSphere();
    mesh.receiveShadow = s.receiveShadow;
    mesh.matrixAutoUpdate = false;
    mesh.userData.range = range;
    group.add(mesh);
  }
}

// ------------------------------------------------------------ the green by the fountain
function bonfire(kit, m, rand) {
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    kit.rock('stone', M(m, Math.cos(a) * 1.7, 0.1, Math.sin(a) * 1.7, rand() * 6).scale(new THREE.Vector3(0.36, 0.3, 0.32)), '#8d8a84', rand);
  }
  // Logs leaning together, charred toward the middle.
  for (let i = 0; i < 13; i++) {
    const a = (i / 13) * Math.PI * 2 + rand() * 0.2, len = 2.3 + rand() * 0.7;
    kit.cylinder('wood', 0.09, 0.13, len, 6, M(m, Math.cos(a) * 1.15, 0, Math.sin(a) * 1.15, -a - Math.PI / 2, 0.42), i % 3 ? '#5a4432' : '#33261c');
  }
  for (let i = 0; i < 9; i++) kit.cylinder('wood', 0.1, 0.1, 1.5, 6, M(m, (rand() - 0.5) * 0.5, 0.12 + i * 0.05, (rand() - 0.5) * 0.5, rand() * 6, Math.PI / 2), '#2a201a');
}

/** A spruce about 8 m tall, with straw stars, red balls and candles. Returns where its candles glow. */
function spruce(kit, m, rand) {
  kit.cylinder('wood', 0.16, 0.24, 1.4, 8, M(m, 0, -0.2, 0), '#5a4636');
  const tiers = 8;
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers, r = 2.35 * (1 - t * 0.86), h = 1.75 - t * 0.55, y = 0.85 + t * 6.5;
    const cone = new THREE.ConeGeometry(r, h, 11);
    cone.translate(0, h / 2, 0);
    kit.geometry('plain', cone, M(m, 0, y, 0, i * 0.8), i % 2 ? GREEN : DEEP);
    // Things hung along the skirt of each tier.
    const n = Math.max(3, Math.round(11 * (1 - t * 0.75)));
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + i * 1.3, x = Math.cos(a) * r * 0.93, z = Math.sin(a) * r * 0.93, yy = y + 0.13;
      if (k % 3 === 0) kit.geometry('plain', new THREE.IcosahedronGeometry(0.1, 1), M(m, x, yy - 0.06, z), RED);
      else if (k % 3 === 1) {
        kit.box('plain', 0.045, 0.16, 0.045, M(m, x, yy + 0.05, z), '#efe6cf');
        kit.box('glow', 0.045, 0.09, 0.045, M(m, x, yy + 0.18, z, 0.7), '#ffc870', { skipBottom: false });
      } else for (const q of [0, 1, 2]) kit.box('plain', 0.024, 0.27, 0.024, M(m, x, yy - 0.05, z, -a, 0, (q * Math.PI) / 3), STRAW);
    }
  }
  for (let q = 0; q < 4; q++) kit.box('glow', 0.07, 0.85, 0.07, M(m, 0, 8.55, 0, 0, 0, (q * Math.PI) / 4), '#ffd27a');
}

/** The Yule goat: straw bound in red ribbon, a little taller than a man. Faces +Z. */
function goat(kit, m) {
  const straw = (rt, rb, len, x, y, z, pitch, roll = 0) => kit.cylinder('thatch', rt, rb, len, 9, M(m, x, y, z, 0, pitch, roll), STRAW);
  const ribbon = (r, x, y, z, pitch) => kit.cylinder('plain', r, r, 0.07, 9, M(m, x, y, z, 0, pitch), RED);
  straw(0.33, 0.36, 1.5, 0, 1.25, -0.75, Math.PI / 2);
  for (const [r, z] of [[0.36, -0.75], [0.33, 0.75]]) kit.geometry('thatch', new THREE.SphereGeometry(r, 9, 7), M(m, 0, 1.25, z), STRAW); // rump and chest
  for (const z of [-0.62, -0.05, 0.5]) ribbon(0.38, 0, 1.25, z, Math.PI / 2);
  for (const [x, z] of [[-0.2, 0.52], [0.2, 0.52], [-0.2, -0.6], [0.2, -0.6]]) { straw(0.14, 0.11, 1.2, x, 0, z, 0); ribbon(0.135, x, 0.28, z, 0); }
  straw(0.19, 0.27, 0.95, 0, 1.38, 0.62, 0.5); // neck
  ribbon(0.25, 0, 1.72, 0.81, 0.5);
  straw(0.1, 0.19, 0.62, 0, 2.24, 0.98, 1.95); // head, nose down
  straw(0.02, 0.09, 0.42, 0, 1.98, 1.22, Math.PI - 0.15); // beard
  straw(0.03, 0.12, 0.5, 0, 1.45, -0.8, -0.7); // tail
  // Horns sweeping up and back in four straight pieces.
  for (const s of [-1, 1]) {
    let y = 2.32, z = 1.0, pitch = -0.1;
    for (let i = 0; i < 4; i++) {
      const len = 0.36, r = 0.075 - i * 0.013;
      kit.cylinder('thatch', r - 0.012, r, len, 7, M(m, s * (0.12 + i * 0.035), y, z, 0, pitch, -s * 0.12), '#cda95e');
      y += Math.cos(pitch) * len * 0.93; z += Math.sin(pitch) * len * 0.93; pitch -= 0.62;
    }
  }
}

function trestle(kit, m, rand) {
  kit.box('plank', 2.6, 0.07, 0.8, M(m, 0, 0.8, 0), '#8a7050');
  for (const x of [-1, 1]) kit.box('plank', 0.08, 0.8, 0.6, M(m, x, 0.4, 0), '#6a5440');
  kit.box('cloth', 0.6, 0.012, 0.86, M(m, 0, 0.845, 0), RED);
  kit.cylinder('iron', 0.2, 0.15, 0.24, 10, M(m, 0, 0.85, 0), '#3a3634');
  for (let i = 0; i < 7; i++) {
    const x = (i < 4 ? -1.1 + i * 0.22 : 0.45 + (i - 4) * 0.24), z = (rand() - 0.5) * 0.4;
    kit.cylinder('plank', 0.045, 0.045, 0.12, 7, M(m, x, 0.84, z), '#a5825a');
  }
  kit.cylinder('plain', 0.14, 0.16, 0.1, 8, M(m, -0.55, 0.84, -0.18), '#b57b3c'); // a loaf
}

/**
 * Hang everything. Call after the village, streets and trees are built.
 * @returns {{ group, small, fire, seats, stand, set(on) }} `small` holds the things
 *   to cull by distance (cullDetails), `seats` and `stand` are places for people
 */
export function buildYule(world, village, materials, site) {
  const group = new THREE.Group(), small = new THREE.Group();
  group.name = 'yule';
  small.name = 'yule-small';
  group.add(small);
  const rand = mulberry32(1224);

  const wreaths = [], lights = [];
  for (const h of village.homes) {
    if (!h.front || h.kind === 'shed') continue;
    const { m, w, h: dh } = h.front;
    const big = w > 2 ? 1.5 : 1;
    wreaths.push(M(m, 0, dh * 0.66, 0.13).scale(new THREE.Vector3(big, big, big)));
    // On the top step, clear of the doorway.
    for (const s of [-1, 1]) lights.push(M(m, s * (w / 2 + 0.2), -0.15, 0.56, rand() * 6));
  }
  scatter(small, wreath(), materials, wreaths, RANGE.wreath);
  scatter(small, candles(), materials, lights, RANGE.candle);
  scatter(small, garland(), materials, village.posts, RANGE.garland);

  let fire = null;
  const seats = [], stand = [], circles = [];
  if (site) {
    const { x, y, toward } = site;
    const kit = new MeshKit();
    const H = (px, py) => world.heightAt(px, py);
    const to = Math.atan2(toward[1] - y, toward[0] - x); // layout angle toward the fountain
    const polar = (a, r) => [x + Math.cos(to + a) * r, y + Math.sin(to + a) * r];
    const put = (a, r, turn = 0) => { const [px, py] = polar(a, r); return mat4(px, H(px, py), -py, Math.atan2(x - px, -(y - py)) + turn); };
    const solid = (a, r, size) => { const [px, py] = polar(a, r); circles.push({ x: px, z: -py, r: size }); };
    bonfire(kit, mat4(x, H(x, y), -y), rand);
    circles.push({ x, z: -y, r: 2 });
    fire = new THREE.Vector3(x, H(x, y) + 0.5, -y);
    // Spruce and goat on the side away from the fountain, so you see them past the fire.
    spruce(kit, put(Math.PI - 0.5, 6.6), rand); solid(Math.PI - 0.5, 6.6, 0.9);
    goat(kit, put(Math.PI + 0.55, 5.9, 0.5)); solid(Math.PI + 0.55, 5.9, 0.85);
    trestle(kit, put(1.75, 5.8), rand); solid(1.75, 5.8, 0.9);
    for (const a of [-2.0, -1.25, 0.75]) {
      const m = put(a, 4.1);
      kit.cylinder('wood', 0.23, 0.23, 1.9, 8, M(m, -0.95, 0.2, 0, Math.PI / 2, Math.PI / 2), '#8a7258');
      solid(a, 4.1, 0.55);
      seats.push(polar(a - 0.1, 4.05), polar(a + 0.12, 4.05));
    }
    stand.push(...[[0.25, 3.6], [-0.35, 4.2], [1.4, 4.4], [2.45, 3.9], [-2.7, 3.7]].map(([a, r]) => polar(a, r)));
    group.add(kit.build(materials));
  }

  return { group, small, fire, seats, stand, circles, x: site?.x, y: site?.y };
}
