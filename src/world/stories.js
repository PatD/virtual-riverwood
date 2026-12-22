import { Vector3 } from 'three';
import { MeshKit, mat4 } from './meshkit.js';
import { mulberry32 } from './data.js';
import { planEntrance } from './entrance.js';
import { roundabout } from './start.js';

// Carved markers that tell true stories of this place: the Neuse, Clayton and
// the neighbourhood. Every fact here was approved before it went up; anything new
// needs the same yes.

export const STORIES = [
  { id: 'neuse', title: 'The River\'s Name', text: 'This river is the Neuse, named for the Neusiok people. English explorers wrote about them in the 1580s.' },
  { id: 'long-river', title: 'The Long River', text: 'The Neuse runs 275 miles, from the meeting of the Eno and Flat rivers near Durham to Pamlico Sound.' },
  { id: 'river-walk', title: 'The River Walk', text: 'This path is four paved miles from the Wake County line, where it joins the greenway north to Falls Lake Dam.' },
  { id: 'stallings', title: 'Stallings\' Station', text: 'Clayton began as a railroad stop called Stallings\' Station. It was incorporated as a town in 1869.' },
  { id: 'iron-road', title: 'The Iron Road', text: 'The North Carolina Railroad ran 223 miles, from Goldsboro to Charlotte. It was finished in 1856.' },
  { id: 'cotton', title: 'Five Thousand Spindles', text: 'Ashley Horne founded the Clayton Cotton Mill in 1900. It opened the next year with 5,000 spindles.' },
  { id: 'riverwood', title: 'Riverwood Joins the Town', text: 'In 1999, 786 acres held by Riverwood on the Neuse LLC were annexed into Clayton.' },
  { id: 'walton', title: 'Walton Farm', text: 'Forty-seven acres of Walton Farm joined the town in December 2018. The homes went up faster than the maps could draw them.' },
];

const middle = (pts) => pts.reduce((s, p) => [s[0] + p[0] / pts.length, s[1] + p[1] / pts.length], [0, 0]);

/** Roughly where each story belongs, in layout metres. Stories whose place isn't on the map are left out. */
export function storyPlaces(world, river) {
  const L = world.layout, out = {};
  const [upper, lower] = river.jetties || [];
  if (upper) out.neuse = upper.shore;
  if (lower) out['long-river'] = lower.shore;
  // On the River Walk, at the point farthest from both jetties.
  const T = river.trail || [];
  if (T.length > 2) {
    const far = (p) => Math.min(...[upper, lower].filter(Boolean).map((j) => Math.hypot(j.x - p[0], j.y - p[1])), world.boundaryDistance(p[0], p[1]).d * 4);
    out['river-walk'] = T.reduce((a, b) => (far(b) > far(a) ? b : a));
  }
  const gate = planEntrance(world);
  if (gate) out.stallings = [gate.x - gate.n[0] * 14, gate.y - gate.n[1] * 14];
  const market = (L.pois || []).find((p) => p.name === 'Food Lion');
  if (market) out['iron-road'] = market.p;
  const schools = L.areas.filter((a) => a.k === 'school' && a.n && a.pts.length).map((a) => middle(a.pts)).filter((c) => world.insideBoundary(c[0], c[1]));
  if (schools.length) out.cotton = schools[0];
  const rb = roundabout(world);
  if (rb) out.riverwood = [rb.c[0] + Math.cos(2.79) * 16.4, rb.c[1] + Math.sin(2.79) * 16.4];
  const farm = L.roads.filter((r) => r.n === 'Gretzky Parkway').flatMap((r) => r.pts).filter((p) => world.insideBoundary(p[0], p[1]) && world.boundaryDistance(p[0], p[1]).d > 25);
  if (farm.length) out.walton = farm[Math.floor(farm.length / 2)];
  return out;
}

/** Street and path segments passing within `reach` of (x, y): [[a, b], ...]. */
function waysNear(world, x, y, reach) {
  const out = [];
  for (const r of world.layout.roads) for (let i = 0; i < r.pts.length - 1; i++) {
    const a = r.pts[i], b = r.pts[i + 1];
    if (Math.max(a[0], b[0]) > x - reach && Math.min(a[0], b[0]) < x + reach && Math.max(a[1], b[1]) > y - reach && Math.min(a[1], b[1]) < y + reach) out.push([a, b]);
  }
  return out;
}

/** The nearest point on any of `ways` to (x, y): [x, y]. */
function nearestWay(ways, x, y) {
  let best = null, bd = Infinity;
  for (const [a, b] of ways) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    const p = [a[0] + dx * t, a[1] + dy * t], d = Math.hypot(p[0] - x, p[1] - y);
    if (d < bd) { bd = d; best = p; }
  }
  return { p: best, d: bd };
}

/** Clear ground for a marker near (x, y), a few steps off a street or path and turned to face it. */
export function findStand(world, ground, circles, x, y) {
  const ways = waysNear(world, x, y, 160);
  let best = null, bs = Infinity;
  for (let r = 0; r <= 60; r += 2) {
    if (r > bs) break; // nothing further out can beat it
    const n = Math.max(1, Math.round((Math.PI * 2 * r) / 3));
    for (let i = 0; i < n; i++) {
      const px = x + Math.cos((i / n) * Math.PI * 2) * r, py = y + Math.sin((i / n) * Math.PI * 2) * r;
      if (world.boundaryDistance(px, py).d < 12 || world.inRiver(px, py, -1.5)) continue;
      if ([[0, 0], [1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]].some(([a, b]) => ground.isBlocked(px + a, py + b))) continue;
      if (circles.some((c) => Math.hypot(c.x - px, -c.z - py) < c.r + 1.6)) continue;
      const way = nearestWay(ways, px, py);
      const score = r + Math.abs(way.d - 6) * 1.5;
      if (score < bs) { bs = score; best = { x: px, y: py, face: way.p }; }
    }
  }
  return best;
}

/** Build the markers. Returns { group, list: [{ id, title, text, x, y, face: [dx, dy] }] }. */
export function buildStories(world, ground, village, river) {
  const kit = new MeshKit();
  const rand = mulberry32(1869);
  const list = [];
  const places = storyPlaces(world, river);
  for (const s of STORIES) {
    const p = places[s.id];
    if (!p) continue;
    // The one by the fountain stands on the island, on a spot kept clear for it.
    const at = s.id === 'riverwood' ? { x: p[0], y: p[1], face: null } : findStand(world, ground, village.circles, p[0], p[1]);
    if (!at) continue;
    if (!at.face) { const c = roundabout(world).c; at.face = [at.x + (at.x - c[0]), at.y + (at.y - c[1])]; }
    const dx = at.face[0] - at.x, dy = at.face[1] - at.y, L = Math.hypot(dx, dy) || 1;
    marker(kit, mat4(at.x, world.heightAt(at.x, at.y), -at.y, Math.atan2(dx, -dy)), rand, village);
    village.circles.push({ x: at.x, z: -at.y, r: 0.75 });
    ground.blockCircle(at.x, at.y, 2);
    list.push({ ...s, x: at.x, y: at.y, face: [dx / L, dy / L] });
  }
  const group = kit.build(village.materials);
  group.name = 'stories';
  return { group, list };
}

/** A tall carved board between two posts, under a small shingled roof with a lantern. Faces +Z. */
function marker(kit, m, rand, village) {
  const M = (x, y, z, yaw = 0, pitch = 0, roll = 0) => m.clone().multiply(mat4(x, y, z, yaw, pitch, roll));
  for (const s of [-1, 1]) {
    kit.box('wood', 0.17, 3.0, 0.17, M(s * 0.62, 1.05, 0), '#6a5442');
    kit.box('stone', 0.4, 0.4, 0.4, M(s * 0.62, 0.02, 0, 0.4 * s), '#8e8a84');
    kit.box('shingle', 0.98, 0.07, 1.0, M(s * 0.4, 2.62, 0, 0, 0, -s * 0.5), '#5e4e40', { skipBottom: false });
    kit.box('snow', 0.94, 0.09, 0.96, M(s * 0.41, 2.7, 0, 0, 0, -s * 0.5), '#ffffff');
  }
  kit.box('wood', 1.5, 0.14, 0.14, M(0, 2.36, 0), '#5a4636');
  for (let i = 0; i < 3; i++) kit.box('plank', 0.355, 1.45, 0.09, M(-0.365 + i * 0.365, 1.35, 0), ['#b89a72', '#c2a57e', '#b3946c'][i]);
  // Lines of staves cut into the board and limewashed, and a knot at its head.
  const cut = (x, y, w, h, roll = 0) => kit.box('plain', w, h, 0.012, M(x, y, 0.05, 0, 0, roll), '#e2d2ab');
  for (let row = 0; row < 5; row++) {
    for (let x = -0.44; x < 0.44; x += 0.085 + rand() * 0.02) {
      const y = 1.6 - row * 0.2;
      if (rand() < 0.14) continue; // between words
      cut(x, y, 0.017, 0.13);
      const k = rand();
      if (k < 0.75) cut(x + 0.018, y + 0.035 - rand() * 0.05, 0.015, 0.058, k < 0.4 ? 0.9 : -0.9);
      if (k > 0.55) cut(x + 0.018, y - 0.01, 0.015, 0.05, 0.9);
    }
  }
  for (const a of [0, 1, 2, 3]) cut(0, 1.88, 0.02, 0.24, (a * Math.PI) / 4);
  cut(0, 1.73, 0.92, 0.014);
  // The lantern hangs off the tie beam, clear of the board.
  kit.box('iron', 0.03, 0.03, 0.34, M(0, 2.36, 0.2), '#2e2e2e');
  kit.box('iron', 0.2, 0.26, 0.2, M(0, 2.17, 0.36), '#2e2e2e');
  kit.box('glow', 0.14, 0.18, 0.215, M(0, 2.17, 0.36), '#ffb35c');
  kit.box('glow', 0.215, 0.18, 0.14, M(0, 2.17, 0.36), '#ffb35c');
  const p = M(0, 2.1, 0.5).elements;
  village.lights.push(new Vector3(p[12], p[13], p[14]));
}

/** The marker you are standing in front of, if any (layout position and facing). */
export function storyAt(list, x, y, fx, fy) {
  return list.find((s) => {
    const dx = s.x - x, dy = s.y - y, d = Math.hypot(dx, dy);
    return d < 4 && d > 0.1 && (dx * fx + dy * fy) / d > 0.6 && -(dx * s.face[0] + dy * s.face[1]) > 0;
  }) || null;
}
