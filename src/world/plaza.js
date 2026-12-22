import * as THREE from 'three';
import { MeshKit, mat4 } from './meshkit.js';
import { mulberry32 } from './data.js';
import * as P from './props.js';
import { boxOf } from './houses.js';
import { roundabout } from './start.js';
import { humanParts, quadrupedParts, posedGeometry, pivotBall, pivotCyl, mergeSimple, EQUIPMENT } from '../life/rig.js';

// The fountain plaza in the middle of the Athletic Club Boulevard roundabout,
// laid out like the real one: a round pond with five jets, a ring of paving
// round it with a wider landing on the north side, grass between. Here the
// jets rise from stone statues of the village's folk, a fisherman lifts his
// catch over a two-tier fountain in the middle, wooden benches look onto the
// water and a few people sit fishing from the bank. The fountain keeps the
// pond from freezing.

const M = (parent, x, y, z, yaw = 0, pitch = 0, roll = 0) => parent.clone().multiply(mat4(x, y, z, yaw, pitch, roll));
/** Scene yaw that turns a model's +Z to face layout direction (dx, dy). */
export const faceYaw = (dx, dy) => Math.atan2(dx, -dy);

const STONE = '#a8a399', STATUE = '#7d7a73', KERB = '#a29d93', COPING = '#bdb8ae';
const deg = (d) => (d * Math.PI) / 180;
const HERO = 1.6; // the fisherman in the middle, larger than life

/**
 * The plaza's plan, as fractions of the island inside the kerb (from the
 * satellite view): pond radius, the paved ring, the north landing, where the
 * statues, benches and fishers go. Pure numbers, so tests can check them.
 * @param {number} island radius of the island inside the road, metres
 */
export function plazaPlan(island) {
  const pondR = island * 0.56;
  const ringR = island * 0.88, ringW = Math.max(1.6, island * 0.08);
  return {
    pondR, ringR, ringW,
    // The paved landing on the north side, between these angles.
    landing: [deg(62), deg(118)],
    // Five statues where the real jets are, a little over half way out.
    statues: [6, 75, 141, 209, 288].map((a) => ({ ang: deg(a), r: pondR * 0.58 })),
    // Benches on the inner edge of the ring walk, three more on the landing.
    benches: [
      ...[140, 180, 262, 300, 340, 20].map((a) => ({ ang: deg(a), r: ringR - ringW / 2 - 0.55 })),
      ...[76, 90, 104].map((a) => ({ ang: deg(a), r: ringR - ringW / 2 - 2.2 })),
    ],
    // Fishers on stools on the grass by the kerb.
    fishers: [205, 252, 318, 352, 40].map((a) => ({ ang: deg(a), r: pondR + 1.05 })),
  };
}

const HIDE_ALL = new Set([...EQUIPMENT, 'tool', 'skirt', 'hood', 'beard', 'cloak']);
const show = (...names) => { const h = new Set(HIDE_ALL); for (const n of names) h.delete(n); return h; };

/** The statues: poses for the village's folk (and a wolf), turned to stone. */
function statueGeometries() {
  const human = humanParts();
  const fish = fishGeometry(0.62);
  const out = {};
  // The fisherman in the middle, lifting a great fish over his head.
  {
    const g = posedGeometry(human, {
      armL: [-2.75, 0, 0.32], foreL: [-0.35, 0, 0], armR: [-2.75, 0, -0.32], foreR: [-0.35, 0, 0],
      head: [-0.25, 0, 0], torso: [-0.05, 0, 0],
      legL: [0.05, 0, 0.06], legR: [-0.25, 0, -0.06], shinR: [0.2, 0, 0],
    }, show('beard', 'cloak', 'hair'));
    const f = fish.clone();
    f.scale(1.4, 1.4, 1.4);
    f.rotateY(Math.PI / 2); // nose to +X, lying across his hands
    f.rotateZ(0.25); // head a little up, so the jet leaves the mouth
    f.translate(0, 2.15, 0.12);
    out.fisherman = { geo: mergeSimple([g, f]), mouth: new THREE.Vector3(0.9, 2.38, 0.12) };
  }
  out.knight = posedGeometry(human, {
    armR: [-2.85, 0, -0.12], foreR: [-0.2, 0, 0], armL: [-0.55, 0, 0.18], foreL: [-1.0, 0, 0],
    head: [-0.1, 0, 0], legL: [-0.3, 0, 0.05], shinL: [0.3, 0, 0],
  }, show('helm', 'sword', 'shield', 'cloak'));
  out.archer = posedGeometry(human, {
    armL: [-1.5, 0.15, 0.05], foreL: [-0.05, 0, 0], armR: [-1.45, 0, 0.35], foreR: [-1.9, 0, 0],
    torso: [0, 0.25, 0], head: [0, -0.2, 0], legL: [-0.25, 0, 0.1], legR: [0.15, 0, -0.08],
  }, show('bow', 'quiver', 'hood'));
  out.maiden = (() => {
    const g = posedGeometry(human, {
      armL: [-0.65, 0, -0.3], foreL: [-1.15, 0, 0], armR: [-0.65, 0, 0.3], foreR: [-1.15, 0, 0],
      head: [0.2, 0.15, 0],
    }, show('skirt', 'hood', 'cloak'));
    // A ewer held against her waist, which is where the jet pours from.
    const jug = mergeSimple([pivotCyl(0.07, 0.11, 0.26, 0, 1.05, 0.3, { seg: 10 }), pivotBall(0.11, 0.08, 0.11, 0, 0.93, 0.3, Math.PI, 10)]);
    return mergeSimple([g, jug]);
  })();
  out.elder = (() => {
    const g = posedGeometry(human, {
      armL: [-1.15, 0, 0.12], foreL: [-0.55, 0, 0], armR: [-1.15, 0, -0.12], foreR: [-0.55, 0, 0],
      torso: [0.12, 0, 0], head: [0.15, 0, 0],
    }, show('beard', 'hood', 'cloak'));
    // The old fisher shows off his catch, a fish held flat in both hands.
    const f = fish.clone();
    f.rotateY(Math.PI / 2);
    f.translate(0, 1.18, 0.5);
    return mergeSimple([g, f]);
  })();
  out.wolf = posedGeometry(quadrupedParts({ bodyL: 0.9, bodyH: 0.36, bodyW: 0.3, legH: 0.48, legW: 0.09, neckL: 0.32, neckW: 0.18, headL: 0.36, headH: 0.18, headW: 0.17, tailL: 0.5, tuft: true }), {
    neck: [0.35, 0, 0], head: [-1.05, 0, 0], tail: [-0.5, 0, 0], legBL: [0.15, 0, 0], legBR: [0.15, 0, 0],
  });
  return out;
}

/** A fish, nose to +Z, about `len` metres long. */
function fishGeometry(len) {
  const body = pivotBall(len * 0.12, len * 0.2, len * 0.45, 0, 0, 0, Math.PI, 12);
  const tail = new THREE.ConeGeometry(len * 0.2, len * 0.28, 4);
  tail.rotateX(-Math.PI / 2);
  tail.scale(0.25, 1, 1);
  tail.translate(0, 0, -len * 0.52);
  const fin = pivotBall(len * 0.02, len * 0.1, len * 0.14, 0, len * 0.2, -len * 0.05, Math.PI, 6);
  return mergeSimple([body, tail, fin]);
}

/** A wooden park bench with a back, facing +Z; the seat is 0.46 m up. */
export function parkBench(kit, m) {
  const frame = '#5e4a38', slat = '#8a6e52';
  for (const x of [-0.82, 0.82]) {
    kit.box('wood', 0.08, 0.46, 0.08, M(m, x, 0.21, 0.2), frame); // front leg
    kit.box('wood', 0.08, 0.92, 0.08, M(m, x, 0.44, -0.2, 0, -0.12), frame); // back leg and back post
    kit.box('wood', 0.07, 0.06, 0.5, M(m, x, 0.42, 0), frame); // seat rail
    kit.box('wood', 0.07, 0.05, 0.46, M(m, x, 0.68, 0.02), frame); // arm
  }
  for (let i = 0; i < 3; i++) kit.box('plank', 1.8, 0.04, 0.12, M(m, 0, 0.47, 0.15 - i * 0.135), slat);
  for (let i = 0; i < 2; i++) kit.box('plank', 1.8, 0.11, 0.035, M(m, 0, 0.66 + i * 0.17, -0.26 - i * 0.02, 0, -0.12), slat);
  kit.box('snow', 1.72, 0.04, 0.36, M(m, 0, 0.5, 0.02), '#ffffff');
  kit.box('snow', 1.72, 0.035, 0.06, M(m, 0, 0.95, -0.29, 0, -0.12), '#ffffff');
}

/**
 * Build the fountain plaza. Returns { group, spots, walks, update(dt),
 * distance(x, y) } or null when the roundabout isn't mapped.
 */
export function buildPlaza(world, ground, village, materials) {
  const rb = roundabout(world);
  if (!rb) return null;
  const rand = mulberry32(2718);
  const kit = new MeshKit();
  const H = (x, y) => world.heightAt(x, y);
  const [cx, cy] = rb.c;
  const island = rb.radius - 5;
  const plan = plazaPlan(island);
  const { pondR, ringR, ringW } = plan;
  const polar = (ang, r) => [cx + Math.cos(ang) * r, cy + Math.sin(ang) * r];
  const spots = [];

  // The island is graded level (WorldData.levelPlaza) with the pond's bed
  // dug out; the kerb holds the water a hand above the grass.
  const water = (world.plaza?.level ?? H(cx, cy)) + 0.08;
  const C = mat4(cx, water, -cy); // the pond's middle, at the water line

  // ---------------------------------------------------------------- pond kerb
  const N = 56, kR = pondR + 0.27;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const [x, y] = polar(a, kR);
    const base = Math.min(H(x, y), water) - 0.3, top = water + 0.36;
    const len = ((Math.PI * 2 * kR) / N) * 1.04;
    const m = mat4(x, 0, -y, faceYaw(Math.cos(a), Math.sin(a)));
    kit.box('stone', len, top - base, 0.5, M(m, 0, (base + top) / 2, 0), KERB);
    kit.box('stone', len * 1.02, 0.1, 0.62, M(m, 0, top + 0.05, 0), COPING);
    kit.box('snow', len * 0.98, 0.05, 0.46, M(m, 0, top + 0.12, 0.02), '#ffffff');
  }
  village.circles.push({ x: cx, z: -cy, r: kR + 0.3 });

  // ---------------------------------------------------------------- the fountain in the middle
  kit.cylinder('stone', 2.75, 2.95, 0.85, 20, M(C, 0, -0.3, 0), STONE, { caps: false }); // lower basin wall
  kit.geometry('stone', innerWall(2.62, 0.85, 20), M(C, 0, -0.3, 0), STONE);
  kit.cylinder('stone', 2.88, 2.88, 0.08, 20, M(C, 0, 0.55, 0), COPING, { caps: false });
  kit.cylinder('stone', 0.42, 0.55, 1.95, 12, M(C, 0, 0.3, 0), STONE); // column
  kit.cylinder('stone', 0.5, 0.42, 0.25, 12, M(C, 0, 0.95, 0), COPING); // collar
  kit.cylinder('stone', 1.45, 0.38, 0.5, 16, M(C, 0, 1.85, 0), STONE, { caps: false }); // upper bowl
  kit.cylinder('stone', 1.5, 1.5, 0.07, 16, M(C, 0, 2.35, 0), COPING, { caps: false });
  kit.cylinder('stone', 0.55, 0.62, 0.55, 10, M(C, 0, 2.2, 0), STONE); // statue pedestal
  const statues = statueGeometries();
  const heroYaw = faceYaw(0, -1); // the fisherman faces south, toward the start of a walk
  kit.geometry('plain', statues.fisherman.geo, M(C, 0, 2.75, 0, heroYaw).scale(new THREE.Vector3(HERO, HERO, HERO)), STATUE);

  // ---------------------------------------------------------------- statues on plinths in the pond
  const order = ['knight', 'maiden', 'archer', 'wolf', 'elder'];
  const jets = [];
  plan.statues.forEach((s, i) => {
    const [x, y] = polar(s.ang, s.r);
    const out = faceYaw(Math.cos(s.ang), Math.sin(s.ang));
    const m = mat4(x, water, -y, out);
    kit.cylinder('stone', 0.78, 0.95, 0.95, 9, M(m, 0, -0.35, 0), STONE);
    kit.cylinder('stone', 0.84, 0.84, 0.08, 9, M(m, 0, 0.6, 0), COPING, { caps: false });
    const kind = order[i];
    const size = kind === 'wolf' ? 1.9 : 1.5;
    kit.geometry('plain', statues[kind], M(m, 0, 0.62, 0).scale(new THREE.Vector3(size, size, size)), STATUE);
    // A spout on the inner face arcs water back toward the middle.
    const sx = cx + Math.cos(s.ang) * (s.r - 0.95), sy = cy + Math.sin(s.ang) * (s.r - 0.95);
    kit.cylinder('stone', 0.09, 0.12, 0.3, 8, mat4(sx, water + 0.42, -sy, out, -Math.PI / 2), COPING);
    jets.push({ x: sx - Math.cos(s.ang) * 0.3, y: sy - Math.sin(s.ang) * 0.3, h: water + 0.42, dx: -Math.cos(s.ang), dy: -Math.sin(s.ang), reach: s.r - 1.25 - 3.4 });
  });

  // ---------------------------------------------------------------- water
  const ripples = jets.map((j) => new THREE.Vector3(j.x + j.dx * j.reach, -(j.y + j.dy * j.reach), 1));
  ripples.push(new THREE.Vector3(cx, -cy, 2.9)); // under the basin overflow
  const time = { value: 0 };
  const pond = waterDisc(pondR + 0.05, time, ripples, { ice: 1 });
  pond.position.set(cx, water, -cy);
  const lower = waterDisc(2.78, time, [new THREE.Vector3(cx, -cy, 0.6)], { ice: 0 });
  lower.position.set(cx, water + 0.45, -cy);
  const upper = waterDisc(1.38, time, [new THREE.Vector3(cx, -cy, 0.6)], { ice: 0 });
  upper.position.set(cx, water + 2.25, -cy);

  // ---------------------------------------------------------------- spray
  const spray = new Spray(time);
  for (const j of jets) spray.arc(j.x, j.h, j.y, j.dx, j.dy, j.reach, j.h - water, 140, rand);
  // From the fish's mouth, out and down into the upper bowl's rim and beyond.
  const mouth = statues.fisherman.mouth.clone().multiplyScalar(HERO).applyAxisAngle(new THREE.Vector3(0, 1, 0), heroYaw);
  const nose = new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), heroYaw);
  spray.arc(cx + mouth.x, water + 2.75 + mouth.y, cy - mouth.z, nose.x, -nose.z, 1.3, 2.75 + mouth.y - 0.45, 120, rand, 0.8);
  // Sheets falling over the rims of the two bowls.
  spray.curtain(cx, cy, 1.48, water + 2.36, water + 0.45, 40, rand);
  spray.curtain(cx, cy, 2.92, water + 0.6, water, 56, rand);
  const sprayMesh = spray.build();

  // ---------------------------------------------------------------- fishers on the bank
  plan.fishers.forEach((f, i) => {
    const [x, y] = polar(f.ang, f.r);
    const hole = polar(f.ang, pondR - 1.4);
    const g = H(x, y);
    const m = mat4(x, g, -y, faceYaw(hole[0] - x, hole[1] - y));
    kit.cylinder('plank', 0.2, 0.2, 0.06, 8, M(m, 0, 0.42, 0), '#8a6e52');
    for (const [lx, lz] of [[0.12, 0.1], [-0.12, 0.1], [0, -0.14]]) kit.box('plank', 0.04, 0.42, 0.04, M(m, lx, 0.21, lz), '#6e5a48');
    kit.cylinder('plank', 0.17, 0.14, 0.32, 9, M(m, 0.7, 0, 0.15), '#7f6a54');
    kit.cylinder('plain', 0.15, 0.15, 0.02, 9, M(m, 0.7, 0.3, 0.15), '#9fb6c2');
    if (i % 2 === 0) for (let k = 0; k < 2; k++) kit.box('plain', 0.05, 0.03, 0.22, M(m, 0.67 + k * 0.07, 0.34, 0.15, rand()), '#b8c4c8');
    if (i % 2 === 1) kit.box('plank', 0.03, 0.03, 1.6, M(m, -0.55, 0.03, -0.2, 0.3), '#5a4a3a'); // a spare rod on the grass
    spots.push({ type: 'fishing', kind: 'fountain', p: [x, y], hole, level: g });
    ground.blockCircle(x, y, 1);
  });

  // ---------------------------------------------------------------- benches, banners and lanterns
  for (const b of plan.benches) {
    const [x, y] = polar(b.ang, b.r);
    const m = mat4(x, H(x, y), -y, faceYaw(-Math.cos(b.ang), -Math.sin(b.ang)));
    parkBench(kit, m);
    village.colliders.push(boxOf(m, 1.85, 0.6));
    ground.blockCircle(x, y, 1.2);
  }
  for (const [a, cloth] of [[plan.landing[0] - deg(3), '#2f5a6a'], [plan.landing[1] + deg(3), '#8a3a2a']]) {
    const [x, y] = polar(a, ringR + ringW / 2 + 0.6);
    P.bannerPole(kit, mat4(x, H(x, y), -y, faceYaw(Math.cos(a), Math.sin(a)) + Math.PI / 2), cloth);
    village.circles.push({ x, z: -y, r: 0.2 });
    ground.blockCircle(x, y, 0.8);
  }
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + 0.3;
    const [lx, ly] = polar(ang, island - 0.8);
    if (ground.isBlocked(lx, ly)) continue;
    const post = mat4(lx, H(lx, ly), -ly, Math.atan2(-Math.cos(ang), Math.sin(ang)));
    village.lights.push(P.lanternPost(kit, post));
    village.posts?.push(post);
    village.circles.push({ x: lx, z: -ly, r: 0.25 });
    ground.blockCircle(lx, ly, 0.6);
  }
  // Nothing else grows or gets built on the island.
  ground.blockCircle(cx, cy, island);

  // Neighbours stop to talk on the landing and by the walk.
  spots.push({ type: 'commons', p: polar(deg(90), (pondR + ringR) / 2 + 0.5) });
  spots.push({ type: 'commons', p: polar(deg(235), ringR + 0.2) });

  // ---------------------------------------------------------------- paving
  // The ring walk, and the landing filled with concentric courses; laid by
  // buildCobbles with the street stones.
  const walks = [];
  const arc = (r, a0, a1, step = 2) => {
    const n = Math.max(2, Math.ceil((Math.abs(a1 - a0) * r) / step));
    return Array.from({ length: n + 1 }, (_, k) => polar(a0 + ((a1 - a0) * k) / n, r));
  };
  walks.push({ pts: arc(ringR, 0, Math.PI * 2), width: ringW });
  for (let r = kR + 1.2; r < ringR - ringW / 2 + 0.6; r += 1.7) walks.push({ pts: arc(r, plan.landing[0], plan.landing[1], 1.5), width: 1.9 });

  const group = kit.build(materials);
  group.name = 'plaza';
  group.add(pond, lower, upper, sprayMesh);
  return {
    group, spots, walks,
    center: [cx, cy], pondR, water,
    update(dt) { time.value += dt; },
    /** Metres from (x, y) to the pond's edge (0 inside it). */
    distance(x, y) { return Math.max(0, Math.hypot(x - cx, y - cy) - pondR); },
  };
}

/** The inside face of a round wall (normals pointing in), base at y = 0. */
function innerWall(r, h, seg) {
  const g = new THREE.CylinderGeometry(r, r, h, seg, 1, true);
  g.translate(0, h / 2, 0);
  const idx = g.index.array;
  for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  return g;
}

/** A disc of open water with ripples spreading from points, and rim ice at the edge. */
function waterDisc(radius, time, sources, { ice = 1 } = {}) {
  const geo = new THREE.CircleGeometry(radius, 64);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({ color: 0x2a3c42, roughness: 0.18, metalness: 0 });
  const src = Array.from({ length: 6 }, (_, i) => sources[i] || new THREE.Vector3(1e6, 1e6, 0));
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.uniforms.uSrc = { value: src };
    shader.uniforms.uCentre = { value: new THREE.Vector2() };
    shader.uniforms.uRadius = { value: radius };
    shader.uniforms.uIce = { value: ice };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPondWorld;\nvarying vec2 vPondLocal;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvPondWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvPondLocal = transformed.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vPondWorld; varying vec2 vPondLocal;
        uniform float uTime, uRadius, uIce;
        uniform vec3 uSrc[6];
        float pHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float pNoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
          return mix(mix(pHash(i), pHash(i+vec2(1,0)), u.x), mix(pHash(i+vec2(0,1)), pHash(i+vec2(1,1)), u.x), u.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float pondH = (pNoise(vPondWorld.xz * 1.7 + uTime * 0.3) + pNoise(vPondWorld.xz * 4.1 - uTime * 0.5) * 0.5) * 0.05;
        float foam = 0.0;
        for (int i = 0; i < 6; i++) {
          float d = length(vPondWorld.xz - uSrc[i].xy);
          float reach = uSrc[i].z;
          float fall = exp(-max(0.0, d - reach) * 1.3);
          pondH += sin(d * 9.0 - uTime * 6.0) * 0.22 * fall;
          foam = max(foam, (1.0 - smoothstep(reach * 0.2, reach + 0.45, d)) * (0.55 + 0.45 * pNoise(vPondWorld.xz * 6.0 + uTime * 3.0)));
        }
        float edge = uRadius - length(vPondLocal);
        float rim = uIce * (1.0 - smoothstep(0.0, 0.9 + 0.8 * pNoise(vPondWorld.xz * 0.7), edge));
        vec3 wc = vec3(0.08, 0.13, 0.14) * (0.85 + 0.4 * pNoise(vPondWorld.xz * 0.4 + uTime * 0.05));
        wc = mix(wc, vec3(0.86, 0.9, 0.93), clamp(foam, 0.0, 1.0) * 0.8);
        wc = mix(wc, vec3(0.88, 0.93, 0.97), rim);
        diffuseColor.rgb = wc;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(0.12, 0.7, clamp(foam + rim, 0.0, 1.0));`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
          vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1);
          vec2 dh = vec2(dFdx(pondH), dFdy(pondH)) * (1.0 - rim);
          normal = normalize(abs(det) * normal - sign(det) * (dh.x * r1 + dh.y * r2));
        }`);
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'fountain-water';
  return mesh;
}

/**
 * Falling water as points, each on its own looping parabola, moved entirely in
 * the vertex shader: arcs from the spouts and curtains over the bowls' rims.
 */
class Spray {
  constructor(time) { this.time = time; this.start = []; this.vel = []; this.phase = []; this.life = []; }

  /** An arc from (x, h, y) in layout direction (dx, dy), landing `reach` metres out, `drop` m below. */
  arc(x, h, y, dx, dy, reach, drop, n, rand, rise = 1) {
    const vy = 3.2 * rise, g = 9.8;
    const T = (vy + Math.sqrt(vy * vy + 2 * g * drop)) / g;
    const vh = reach / T;
    for (let i = 0; i < n; i++) {
      const k = 1 + (rand() - 0.5) * 0.12;
      this.start.push(x, h, -y);
      this.vel.push(dx * vh * k + (rand() - 0.5) * 0.15, vy * (1 + (rand() - 0.5) * 0.1), -dy * vh * k + (rand() - 0.5) * 0.15);
      this.phase.push(rand());
      this.life.push(T * k);
    }
  }

  /** A thin sheet of drops over a round rim of radius r, falling from `top` to `bottom`. */
  curtain(cx, cy, r, top, bottom, n, rand) {
    const T = Math.sqrt((2 * (top - bottom)) / 9.8);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 4; k++) {
        const a = ((i + rand() * 0.6) / n) * Math.PI * 2;
        this.start.push(cx + Math.cos(a) * r, top, -(cy + Math.sin(a) * r));
        const v = 0.35 + rand() * 0.25;
        this.vel.push(Math.cos(a) * v, 0, -Math.sin(a) * v);
        this.phase.push(rand());
        this.life.push(T);
      }
    }
  }

  build() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.start, 3));
    geo.setAttribute('aVel', new THREE.Float32BufferAttribute(this.vel, 3));
    geo.setAttribute('aPhase', new THREE.Float32BufferAttribute(this.phase, 1));
    geo.setAttribute('aLife', new THREE.Float32BufferAttribute(this.life, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uScale: { value: 900 } }]),
      vertexShader: /* glsl */ `
        attribute vec3 aVel; attribute float aPhase; attribute float aLife;
        uniform float uTime, uScale;
        varying float vFade;
        #include <fog_pars_vertex>
        void main() {
          float t = fract(uTime / aLife + aPhase) * aLife;
          vec3 p = position + aVel * t + vec3(0.0, -4.9 * t * t, 0.0);
          vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          float u = t / aLife;
          vFade = smoothstep(0.0, 0.08, u) * (1.0 - smoothstep(0.85, 1.0, u));
          gl_PointSize = clamp(uScale * (0.05 + 0.05 * u) / -mvPosition.z, 1.0, 24.0);
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        varying float vFade;
        #include <fog_pars_fragment>
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float a = (1.0 - smoothstep(0.15, 0.5, length(d))) * 0.75 * vFade;
          if (a < 0.02) discard;
          gl_FragColor = vec4(0.9, 0.94, 0.97, a);
          #include <fog_fragment>
        }`,
      transparent: true, depthWrite: false, fog: true,
    });
    mat.uniforms.uTime = this.time;
    const pts = new THREE.Points(geo, mat);
    pts.name = 'fountain-spray';
    pts.frustumCulled = false;
    return pts;
  }
}
