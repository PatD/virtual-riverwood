import * as THREE from 'three';
import { mat4 } from './meshkit.js';
import { mulberry32 } from './data.js';
import { wallLantern } from './props.js';

// The entrance sign: a great carved timber board reading RIVERWOOD, hung
// between two posts under a little shingled roof, on the median of Athletic
// Club Boulevard where it meets Pritchard Road. The lettering lives in the
// street signs' carved atlas (see streetsigns.js), so it is the same old wood
// and costs no texture or shader of its own.

const PANEL_W = 3.7, PANEL_H = 1.22; // metres; the top edge is an arch
const SHOULDER = 1.02; // height of the board at its two ends
const HALF_SPAN = PANEL_W / 2 + 0.2; // middle of the board to the middle of a post
const SETBACK = 17; // metres back along each carriageway from Pritchard Road

/** Walk `dist` metres along a polyline from its start. */
function along(pts, dist) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b] = [pts[i], pts[i + 1]], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (dist <= len) return [a[0] + ((b[0] - a[0]) * dist) / len, a[1] + ((b[1] - a[1]) * dist) / len];
    dist -= len;
  }
  return pts.at(-1);
}

/**
 * Where the entrance sign stands: midway between the two carriageways of
 * Athletic Club Boulevard, just in from Pritchard Road, square to anyone
 * turning in. Returns { x, y, yaw, n } (n: the way its front looks), or null.
 */
export function planEntrance(world) {
  const roads = world.layout.roads;
  const key = (p) => `${p[0]},${p[1]}`;
  const pritchard = new Set(roads.filter((r) => r.n === 'Pritchard Road').flatMap((r) => r.pts.map(key)));
  const lanes = [];
  for (const r of roads) {
    if (r.n !== 'Athletic Club Boulevard') continue;
    if (pritchard.has(key(r.pts[0]))) lanes.push(r.pts);
    else if (pritchard.has(key(r.pts.at(-1)))) lanes.push(r.pts.slice().reverse());
  }
  if (lanes.length !== 2) return null;
  const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const mouth = mid(lanes[0][0], lanes[1][0]);
  const [x, y] = mid(along(lanes[0], SETBACK), along(lanes[1], SETBACK));
  const d = Math.hypot(mouth[0] - x, mouth[1] - y);
  const n = [(mouth[0] - x) / d, (mouth[1] - y) / d];
  return { x, y, n, yaw: Math.atan2(n[0], -n[1]), halfWidth: HALF_SPAN + 0.35 };
}

/** Height of the board's top edge above its bottom, at s = 0..1 across. */
const archAt = (s) => SHOULDER + (PANEL_H - SHOULDER) * Math.sin(Math.PI * s);

/** The board's share of the carved atlas: its size, and what is cut into it. */
export const ENTRANCE_PANEL = {
  name: 'entrance', w: PANEL_W, h: PANEL_H,
  lift: 1.5, // paler wood than the street signs: its front never sees the sun, and must still read from the road
  /** Cut the design into cell c of the groove mask g (white = deep), at ppm pixels per metre. */
  carve(g, c, ppm) {
    g.save();
    g.translate(c.x, c.y);
    g.lineJoin = g.lineCap = 'round';
    const groove = (trace, widths) => {
      for (const [w, a] of widths) { g.strokeStyle = `rgba(255,255,255,${a})`; g.lineWidth = w; trace(); }
    };
    const X = (m) => m * ppm, Y = (m) => c.h - m * ppm; // metres from the bottom left corner
    // Seams between the three planks it is made of.
    for (const y of [0.4, 0.81]) groove(() => {
      g.beginPath(); g.moveTo(0, Y(y));
      for (let s = 0.05; s <= 1.001; s += 0.05) g.lineTo(c.w * s, Y(y + Math.sin(s * 23 + y * 9) * 0.003));
      g.stroke();
    }, [[5, 0.4], [2.5, 0.6]]);
    // A double border following the arch.
    for (const [inset, w] of [[0.055, 7], [0.085, 3]]) groove(() => {
      g.beginPath(); g.moveTo(X(inset), Y(inset)); g.lineTo(X(PANEL_W - inset), Y(inset));
      for (let k = 0; k <= 40; k++) { const s = 1 - k / 40; g.lineTo(X(inset + s * (PANEL_W - inset * 2)), Y(archAt(s) - inset)); }
      g.closePath(); g.stroke();
    }, [[w, 0.4], [w * 0.5, 0.6]]);
    // The name, as wide as the board allows.
    const text = 'RIVERWOOD', room = X(PANEL_W - 0.42);
    g.font = '600 100px Cinzel, Georgia, serif';
    const size = Math.floor((100 * room) / g.measureText(text).width);
    g.font = `600 ${size}px Cinzel, Georgia, serif`;
    g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    const base = Y(0.37);
    groove(() => g.strokeText(text, c.w / 2, base), [[13, 0.2], [8, 0.25], [4, 0.3]]);
    g.fillStyle = 'rgba(255,255,255,0.8)';
    g.fillText(text, c.w / 2, base);
    // The river running beneath it.
    for (const [y, w] of [[0.245, 9], [0.175, 6]]) groove(() => {
      g.beginPath();
      for (let k = 0; k <= 200; k++) {
        const s = k / 200, x = 0.24 + s * (PANEL_W - 0.48);
        const wave = Math.sin(s * Math.PI * 18 + (y > 0.2 ? 0 : 1.2)) * 0.022 * Math.min(1, Math.min(s, 1 - s) * 12);
        g[k ? 'lineTo' : 'moveTo'](X(x), Y(y + wave));
      }
      g.stroke();
    }, [[w, 0.35], [w * 0.5, 0.55]]);
    // The wood: a stand of pines under the crown of the arch, tallest in the middle.
    for (const [dx, h] of [[0, 0.27], [-0.21, 0.22], [0.21, 0.22], [-0.39, 0.17], [0.39, 0.17]]) {
      const x = PANEL_W / 2 + dx, foot = 0.835;
      g.beginPath();
      g.moveTo(X(x), Y(foot + h));
      for (const side of [1, -1]) for (let k = 0; k < 6; k++) {
        const t = side > 0 ? k : 5 - k, tier = Math.floor(t / 2) + 1;
        const half = h * 0.13 * tier * (t % 2 ? 0.55 : 1.15);
        g.lineTo(X(x + side * half), Y(foot + h * (1 - tier * 0.28 + (t % 2 ? 0.02 : 0))));
      }
      g.closePath();
      g.fillStyle = 'rgba(255,255,255,0.8)'; g.fill();
      groove(() => g.stroke(), [[4, 0.3]]);
      groove(() => { g.beginPath(); g.moveTo(X(x), Y(foot + h * 0.16)); g.lineTo(X(x), Y(foot)); g.stroke(); }, [[7, 0.8]]);
    }
    g.restore();
  },
};

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** A heavy squared beam with its long edges chamfered: w thick, standing from y0 to y1. */
function beam(kit, atlas, m, w, y0, y1, color) {
  const h = w / 2, k = h * 0.68;
  const ring = [[-k, h], [k, h], [h, k], [h, -k], [k, -h], [-k, -h], [-h, -k], [-h, k]];
  for (let i = 0; i < 8; i++) {
    const [a, b] = [ring[i], ring[(i + 1) % 8]];
    const u0 = i % 2 ? 0.86 : 0.03 + (i % 4) * 0.02, u1 = i % 2 ? 0.98 : u0 + 0.78;
    // The painted grain runs out after about 3 m: longer timbers are two, scarfed together.
    const n = Math.ceil((y1 - y0) / 3.1), len = (y1 - y0) / n, t = Math.min(1, len / 2.4);
    for (let j = 0; j < n; j++) {
      const lo = y0 + j * len, hi = lo + len;
      kit.face('sign', [V(a[0], lo, a[1]), V(b[0], lo, b[1]), V(b[0], hi, b[1]), V(a[0], hi, a[1])],
        [atlas.postUV(u0, 0), atlas.postUV(u1, 0), atlas.postUV(u1, t), atlas.postUV(u0, t)], m, color);
    }
  }
  const cap = (y, pts) => kit.face('sign', pts.map(([x, z]) => V(x, y, z)), pts.map(([x, z]) => atlas.postUV(0.5 + x / w, 0.5 + (z / w) * 0.12)), m, color);
  cap(y1, ring); cap(y0, ring.slice().reverse());
}

/** The arched board, centred on x, its bottom edge at y = 0, carved on both faces. */
function panel(kit, atlas, m, color) {
  const t = 0.055, N = 24, L = PANEL_W;
  const top = Array.from({ length: N + 1 }, (_, k) => 1 - k / N).map((s) => [(s - 0.5) * L, archAt(s)]);
  const shape = [[-L / 2, 0], [L / 2, 0], ...top];
  const uv = (x, y, back) => atlas.cellUV(ENTRANCE_PANEL.name, 0.5 + ((back ? -x : x) / L), y / PANEL_H);
  kit.face('sign', shape.map(([x, y]) => V(x, y, t)), shape.map(([x, y]) => uv(x, y, false)), m, color);
  const back = shape.slice().reverse();
  kit.face('sign', back.map(([x, y]) => V(x, y, -t)), back.map(([x, y]) => uv(x, y, true)), m, color);
  for (let i = 0; i < shape.length; i++) {
    const a = shape[i], b = shape[(i + 1) % shape.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    const u = Math.min(1, len / 2.4);
    kit.face('sign', [V(a[0], a[1], t), V(a[0], a[1], -t), V(b[0], b[1], -t), V(b[0], b[1], t)],
      [atlas.postUV(0.1, 0), atlas.postUV(0.4, 0), atlas.postUV(0.4, u), atlas.postUV(0.1, u)], m, color);
  }
}

/** Build the sign into the street signs' kit. Returns its plan, or null if the junction is missing. */
export function buildEntrance(kit, atlas, world, ground, village) {
  const plan = planEntrance(world);
  if (!plan) return null;
  const rand = mulberry32(1753);
  const { x, y, yaw, n } = plan;
  const level = world.heightAt(x, y);
  const base = mat4(x, level, -y, yaw);
  const at = (...a) => base.clone().multiply(mat4(...a));
  const wood = '#d9cfc4', dark = '#b3a595';

  // Dry-stone footing, sunk well into the slope, with a course of capstones.
  const footW = HALF_SPAN * 2 + 0.7;
  kit.box('rubble', footW, 1.5, 0.8, at(0, -0.25, 0), '#d8d4cc');
  for (let k = 0; k < 7; k++) {
    const w = footW / 7;
    kit.box('stone', w - 0.02, 0.12 + rand() * 0.03, 0.94 + rand() * 0.06, at((k - 3) * w, 0.55, 0, (rand() - 0.5) * 0.04), '#cfcac0', { skipBottom: false });
  }
  // Boulders tumbled along its foot, each set on the ground where it lies.
  for (let k = 0; k < 14; k++) {
    const s = k % 2 ? 1 : -1, lx = ((k + rand()) / 14 - 0.5) * (footW + 0.5), lz = s * (0.45 + rand() * 0.25), r = 0.14 + rand() * 0.16;
    const p = V(lx, 0, lz).applyMatrix4(base);
    kit.rock('stone', mat4(p.x, world.groundAt(p.x, p.z) - r * 0.1, p.z, rand() * 6).scale(V(r * 1.3, r, r)), '#d6d1c6', rand, { squash: 0.7, jag: 0.4 });
  }

  // Posts, tie beam and braces.
  for (const s of [-1, 1]) {
    beam(kit, atlas, at(s * HALF_SPAN, 0, 0), 0.34, -0.3, 2.75, wood);
    kit.box('iron', 0.37, 0.07, 0.37, at(s * HALF_SPAN, 0.74, 0), '#3a3430');
    kit.box('iron', 0.37, 0.07, 0.37, at(s * HALF_SPAN, 2.45, 0), '#3a3430');
    // Straps gripping the board, front and back.
    for (const z of [-0.065, 0.065]) for (const h of [1.02, 1.66])
      kit.box('iron', 0.42, 0.07, 0.02, at(s * (HALF_SPAN - 0.3), h, z), '#3a3430', { skipBottom: false });
    // Knee braces out under the eaves.
    for (const z of [-1, 1]) beam(kit, atlas, at(s * HALF_SPAN, 2.2, z * 0.12, 0, z * 0.72), 0.12, 0, 0.62, dark);
    // Cross-beams that carry the rafters.
    beam(kit, atlas, at(s * HALF_SPAN, 2.74, 0, 0, Math.PI / 2), 0.18, -0.62, 0.62, wood);
  }
  const beamHalf = HALF_SPAN + 0.45;
  beam(kit, atlas, at(0, 2.88, 0, 0, 0, Math.PI / 2), 0.26, -beamHalf, beamHalf, wood);
  kit.box('iron', 0.16, 0.29, 0.29, at(0, 2.88, 0), '#3a3430', { skipBottom: false }); // the band over its scarf joint
  panel(kit, atlas, at(0, 0.84, 0), '#ffffff');

  // The little roof: two shingled slopes under a load of snow, crossed boards at the gables.
  const rise = 0.62, run = 0.78, slope = Math.atan2(rise, run), len = Math.hypot(rise, run) + 0.06;
  const roofW = beamHalf * 2 + 0.2, eave = 2.86;
  for (const s of [-1, 1]) {
    const leaf = at(0, eave + rise / 2, s * (run / 2), 0, s * slope);
    kit.box('shingle', roofW, 0.07, len, leaf, '#8d7a68', { skipBottom: false });
    kit.box('snow', roofW - 0.12, 0.1, len - 0.1, leaf.clone().multiply(mat4(0, 0.08, -s * 0.03)), '#ffffff', { skipBottom: false });
    for (const g of [-1, 1]) {
      // Barge boards run on past the ridge and cross, as on the longhouses.
      const board = at(g * (roofW / 2 + 0.03), eave + rise / 2, s * (run / 2), 0, s * slope);
      kit.box('plank', 0.06, 0.18, len + 0.55, board.multiply(mat4(0, 0.03, -s * 0.24)), '#7d6955', { skipBottom: false });
    }
  }
  // Gable infill behind the barge boards.
  for (const g of [-1, 1]) kit.extrude('plank', [[-run + 0.12, 0], [run - 0.12, 0], [0, rise - 0.08]], 0.05, at(g * (roofW / 2 - 0.12), eave, 0, Math.PI / 2), '#8a7662');

  // A lantern on both faces of each post, lit after dusk with the others.
  for (const s of [-1, 1]) for (const f of [0, Math.PI])
    village.lights.push(wallLantern(kit, at(s * HALF_SPAN, 2.2, 0, f).multiply(mat4(0, 0, 0.15))));

  village.colliders.push({ x, z: -y, hx: footW / 2 + 0.1, hz: 0.6, yaw, top: level + eave + rise + 0.4 });
  // Keep trees off it, and out of the view of anyone turning in or driving out.
  for (const d of [-9, -5, 0, 5, 9]) ground.blockCircle(x + n[0] * d, y + n[1] * d, 3.6);
  return plan;
}
