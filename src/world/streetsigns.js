import * as THREE from 'three';
import { MeshKit, mat4 } from './meshkit.js';
import { mulberry32 } from './data.js';
import { weather } from './textures.js';
import { roundabout } from './start.js';
import { buildEntrance, ENTRANCE_PANEL } from './entrance.js';
import { PAD, POST_CELL } from './signpaint.js';
import { paint } from './painter.js';

// Street signs: a weathered timber post at every street corner (none on the
// roundabout) carrying two carved name boards, one laid along each street,
// stacked like an ordinary street sign. The names are cut into the wood:
// every board's lettering is painted into one shared atlas along with a
// height field, so the grooves catch the light through a normal map. The big
// entrance sign (entrance.js) has its board in the same atlas.

const STREETS = new Set(['residential', 'secondary', 'tertiary', 'unclassified', 'primary']);
const HALF_WIDTH = { secondary: 4, primary: 4.5, tertiary: 3.6, residential: 2.8, unclassified: 2.4 };
const SUFFIX = {
  Drive: 'Dr', Lane: 'Ln', Court: 'Ct', Road: 'Rd', Boulevard: 'Blvd', Place: 'Pl', Trail: 'Trl', Point: 'Pt',
  Parkway: 'Pkwy', Street: 'St', Avenue: 'Ave', Circle: 'Cir', Overlook: 'Ovlk',
};

const PPM = 420; // atlas pixels per metre of board
const BOARD_H = 0.34; // metres
const CELL_H = Math.round(BOARD_H * PPM);
const ATLAS_W = 2048;

/** Split "Mantle Drive" into the carved name and its abbreviated suffix, as on a street sign. */
export function signText(name) {
  const words = name.split(' ');
  const last = words.at(-1);
  if (words.length > 1 && SUFFIX[last]) return { main: words.slice(0, -1).join(' '), suffix: SUFFIX[last] };
  return { main: name, suffix: '' };
}

/**
 * Street corners: points where three or more street segments meet, with the
 * direction and name of every arm leaving the point (directions in the
 * layout's x/y plane, radians).
 */
export function findCorners(roads) {
  const nodes = new Map();
  const key = (p) => `${Math.round(p[0] * 2)},${Math.round(p[1] * 2)}`;
  for (const r of roads) {
    if (!STREETS.has(r.t)) continue;
    r.pts.forEach((p, i) => {
      const k = key(p);
      let n = nodes.get(k);
      if (!n) nodes.set(k, (n = { x: p[0], y: p[1], arms: [] }));
      for (const j of [i - 1, i + 1]) {
        const q = r.pts[j];
        if (!q) continue;
        n.arms.push({ a: Math.atan2(q[1] - p[1], q[0] - p[0]), name: r.n || '', hw: HALF_WIDTH[r.t] || 3 });
      }
    });
  }
  const corners = [...nodes.values()].filter((n) => n.arms.length >= 3);
  // Two nodes a few metres apart (split carriageways, doglegs) are one corner: keep the busier.
  corners.sort((a, b) => b.arms.length - a.arms.length);
  const kept = [];
  for (const c of corners) if (!kept.some((k) => Math.hypot(k.x - c.x, k.y - c.y) < 14)) kept.push(c);
  return kept;
}

/**
 * Where each sign stands: in the corner between two streets, back off both
 * kerbs, with the two names it carries (the streets bounding that corner).
 */
export function planSigns(world, ground, circles = []) {
  const nearProp = (x, y) => circles.some((c) => Math.hypot(c.x - x, -c.z - y) < c.r + 1.4);
  const rb = roundabout(world);
  const plans = [];
  for (const c of findCorners(world.layout.roads)) {
    if (!world.insideBoundary(c.x, c.y) || world.boundaryDistance(c.x, c.y).d < 12) continue;
    if (rb && Math.hypot(c.x - rb.c[0], c.y - rb.c[1]) < rb.radius + 22) continue;
    const named = c.arms.filter((a) => a.name);
    if (!named.length) continue;
    const arms = c.arms.slice().sort((p, q) => p.a - q.a);
    // Corners between neighbouring arms, best (nearest a right angle, two different streets) first.
    const gaps = arms.map((p, i) => {
      const q = arms[(i + 1) % arms.length];
      let g = q.a - p.a;
      if (g <= 0) g += Math.PI * 2;
      const two = p.name && q.name && p.name !== q.name;
      return { p, q, g, score: Math.abs(g - Math.PI / 2) - (two ? 1 : 0) };
    }).filter((g) => g.g > 0.6 && g.g < 3.4).sort((a, b) => a.score - b.score);
    let spot = null;
    for (const gap of gaps) {
      const mid = gap.p.a + gap.g / 2;
      const need = Math.max(gap.p.hw, gap.q.hw) + 1.6;
      const base = need / Math.sin(Math.min(gap.g, Math.PI - 0.01) / 2 || 1);
      for (const extra of [0, 0.8, 1.6, 2.6]) {
        const d = Math.min(base + extra, 9);
        const x = c.x + Math.cos(mid) * d, y = c.y + Math.sin(mid) * d;
        if (ground.isBlocked(x, y) || ground.isBlocked(x + 0.5, y) || ground.isBlocked(x - 0.5, y) ||
          ground.isBlocked(x, y + 0.5) || ground.isBlocked(x, y - 0.5) || nearProp(x, y)) continue;
        spot = { x, y, gap };
        break;
      }
      if (spot) break;
    }
    if (!spot) continue;
    // The two streets bounding the corner; if both arms are one street, pick another name at the junction.
    const { p, q } = spot.gap;
    const first = p.name ? p : q.name ? q : named[0];
    const other = [q, p, ...named].find((a) => a.name && a.name !== first.name);
    const boards = [first, other].filter(Boolean).map((a) => ({ name: a.name, a: a.a }));
    plans.push({ x: spot.x, y: spot.y, corner: [c.x, c.y], boards });
  }
  return plans;
}

// ---------------------------------------------------------------- the carved atlas

/** Lay out one board per name, then any big panels on rows of their own; returns cells {x, y, w, h, len} in atlas pixels plus the atlas height. */
export function layoutAtlas(names, measure, panels = []) {
  const cells = new Map();
  let x = POST_CELL[0] + PAD * 2, y = PAD, rowH = CELL_H + PAD * 2;
  for (const name of names) {
    const w = measure(name);
    if (x + w + PAD > ATLAS_W) { x = (y + rowH * 2 < POST_CELL[1] + PAD ? POST_CELL[0] + PAD * 2 : PAD); y += rowH; }
    cells.set(name, { x, y, w, h: CELL_H, len: w / PPM });
    x += w + PAD * 2;
  }
  let height = Math.max(POST_CELL[1] + PAD * 2, y + rowH);
  for (const p of panels) {
    const w = Math.round(p.w * PPM), h = Math.round(p.h * PPM);
    cells.set(p.name, { x: PAD, y: height + PAD, w, h, len: p.w });
    height += h + PAD * 2;
  }
  return { cells, height };
}

function carveAtlas(names, panels = []) {
  const probe = document.createElement('canvas').getContext('2d');
  const fontMain = `600 ${Math.round(CELL_H * 0.5)}px Cinzel, Georgia, serif`;
  const fontSuf = `600 ${Math.round(CELL_H * 0.3)}px Cinzel, Georgia, serif`;
  const textWidth = (name) => {
    const { main, suffix } = signText(name);
    probe.font = fontMain; let w = probe.measureText(main).width;
    if (suffix) { probe.font = fontSuf; w += probe.measureText(suffix).width + CELL_H * 0.14; }
    return w;
  };
  const measure = (name) => Math.round(Math.max(0.95 * PPM, textWidth(name) + CELL_H * 1.1));
  const { cells, height: H } = layoutAtlas(names, measure, panels);
  const W = ATLAS_W;

  // Letters: a groove mask, drawn as nested strokes so each cut is a V with sloped walls.
  const cut = document.createElement('canvas');
  cut.width = W; cut.height = H;
  const g = cut.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  g.textBaseline = 'alphabetic';
  for (const name of names) {
    const c = cells.get(name), { main, suffix } = signText(name);
    const total = textWidth(name);
    const x0 = c.x + (c.w - total) / 2, base = c.y + c.h * 0.69;
    const draw = (fn) => {
      g.font = fontMain; fn(main, x0, base);
      if (suffix) { g.font = fontSuf; probe.font = fontMain; fn(suffix, x0 + probe.measureText(main).width + CELL_H * 0.14, base - CELL_H * 0.17); }
    };
    g.lineJoin = 'round';
    for (const [lw, a] of [[7, 0.25], [4.5, 0.3], [2.5, 0.3]]) {
      g.strokeStyle = `rgba(255,255,255,${a})`; g.lineWidth = lw;
      draw((t, x, y) => g.strokeText(t, x, y));
    }
    g.fillStyle = 'rgba(255,255,255,0.75)';
    draw((t, x, y) => g.fillText(t, x, y));
    // A shallow border groove inset from the board's edge, cut by hand so it wanders.
    g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 2.5;
    const r = mulberry32(name.length * 131 + c.x);
    const inset = 11, j = () => (r() - 0.5) * 2.2;
    g.beginPath();
    g.moveTo(c.x + inset + j(), c.y + inset + j());
    for (const [px, py] of [[c.x + c.w - inset, c.y + inset], [c.x + c.w - inset, c.y + c.h - inset], [c.x + inset, c.y + c.h - inset]]) {
      g.lineTo(px + j(), py + j());
    }
    g.closePath(); g.stroke();
  }
  for (const p of panels) p.carve(g, cells.get(p.name), PPM);
  const cutPx = g.getImageData(0, 0, W, H).data;

  // The slow part, the wood itself, is painted elsewhere while the village goes
  // up; the canvases are filled in when it is done, before anything is drawn.
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const albedo = mk(W, H), normal = mk(W / 2, Math.ceil(H / 2)), rough = mk(W / 2, Math.ceil(H / 2));
  const painted = paint('signPixels', { W, H, cells, panels: panels.map(({ name, lift }) => ({ name, lift })), cut: cutPx }).then((px) => {
    albedo.getContext('2d').putImageData(new ImageData(px.col, W, H), 0, 0);
    // The relief needs half the lettering's sharpness, at a quarter of the memory.
    for (const [c, data] of [[normal, px.normal], [rough, px.rough]]) {
      const full = mk(W, H);
      full.getContext('2d').putImageData(new ImageData(data, W, H), 0, 0);
      c.getContext('2d').drawImage(full, 0, 0, c.width, c.height);
      full.width = full.height = 0;
    }
  });
  const tex = (c, colour) => {
    const t = new THREE.CanvasTexture(c);
    if (colour) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    t.flipY = false;
    return t;
  };
  const material = new THREE.MeshStandardMaterial({
    map: tex(albedo, true), normalMap: tex(normal, false), roughnessMap: tex(rough, false),
    vertexColors: true, roughness: 1, normalScale: new THREE.Vector2(1.4, 1.4),
  });
  weather(material, { snow: 1, grime: 0.8, antiTile: false });
  // UV helpers (flipY is off, so v = canvas y / H directly).
  const cellUV = (name, s, t) => { const c = cells.get(name); return [(c.x + s * c.w) / W, (c.y + (1 - t) * c.h) / H]; };
  const postUV = (s, t) => [(PAD + s * (POST_CELL[0] - PAD * 2)) / W, (PAD + (1 - t) * (POST_CELL[1] - PAD * 2)) / H];
  return { material, cells, cellUV, postUV, painted };
}

// ---------------------------------------------------------------- the signs

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** A timber prism (post, spindle, cap rail) textured from the post cell; w along x, d along z, from y0 to y1. */
function timber(kit, atlas, m, w, d, y0, y1, color) {
  const x = w / 2, z = d / 2, len = y1 - y0;
  const span = Math.min(1, len / 2.6);
  const side = (pts, ofs) => kit.face('sign', pts, [atlas.postUV(ofs, 0), atlas.postUV(ofs + 0.25, 0), atlas.postUV(ofs + 0.25, span), atlas.postUV(ofs, span)], m, color);
  side([V(-x, y0, z), V(x, y0, z), V(x, y1, z), V(-x, y1, z)], 0);
  side([V(x, y0, z), V(x, y0, -z), V(x, y1, -z), V(x, y1, z)], 0.25);
  side([V(x, y0, -z), V(-x, y0, -z), V(-x, y1, -z), V(x, y1, -z)], 0.5);
  side([V(-x, y0, -z), V(-x, y0, z), V(-x, y1, z), V(-x, y1, -z)], 0.75);
  kit.face('sign', [V(-x, y1, z), V(x, y1, z), V(x, y1, -z), V(-x, y1, -z)], [atlas.postUV(0, 0.9), atlas.postUV(0.6, 0.9), atlas.postUV(0.6, 0.95), atlas.postUV(0, 0.95)], m, color);
}

/** A carved name board centred on m, length along x, carved on both faces. */
function board(kit, atlas, name, m, rand, color) {
  const c = atlas.cells.get(name), L = c.len, hh = BOARD_H / 2, t = 0.025;
  // Chipped, softened corners: an irregular octagon.
  const ch = () => 0.012 + rand() * 0.03;
  const shape = [[-L / 2 + ch(), -hh], [L / 2 - ch(), -hh], [L / 2, -hh + ch()], [L / 2, hh - ch()], [L / 2 - ch(), hh], [-L / 2 + ch(), hh], [-L / 2, hh - ch()], [-L / 2, -hh + ch()]];
  const uvOf = (px, py, back) => atlas.cellUV(name, back ? (L / 2 - px) / L : (px + L / 2) / L, (py + hh) / BOARD_H);
  kit.face('sign', shape.map(([px, py]) => V(px, py, t)), shape.map(([px, py]) => uvOf(px, py, false)), m, color);
  const back = shape.slice().reverse();
  kit.face('sign', back.map(([px, py]) => V(px, py, -t)), back.map(([px, py]) => uvOf(px, py, true)), m, color);
  for (let i = 0; i < shape.length; i++) {
    const a = shape[i], b = shape[(i + 1) % shape.length], s0 = (i % 4) * 0.25;
    kit.face('sign', [V(a[0], a[1], t), V(a[0], a[1], -t), V(b[0], b[1], -t), V(b[0], b[1], t)],
      [atlas.postUV(s0, 0.1), atlas.postUV(s0 + 0.05, 0.1), atlas.postUV(s0 + 0.05, 0.1 + Math.hypot(b[0] - a[0], b[1] - a[1]) / 2.6), atlas.postUV(s0, 0.1 + Math.hypot(b[0] - a[0], b[1] - a[1]) / 2.6)], m, color);
  }
  // A crust of snow along the top edge.
  kit.box('snow', L * (0.55 + rand() * 0.3), 0.025, 0.06, m.clone().multiply(mat4((rand() - 0.5) * L * 0.2, hh + 0.012, 0)), '#ffffff');
}

/**
 * Build every street sign. Pushes colliders into `village` and keeps trees
 * off them through `ground`. Returns { group, signs, entrance } (signs: plans with
 * x, y and names; entrance: the plan of the big sign at Pritchard Road).
 */
export function buildStreetSigns(world, ground, village) {
  const plans = planSigns(world, ground, village.circles);
  const names = [...new Set(plans.flatMap((p) => p.boards.map((b) => b.name)))].sort();
  const atlas = carveAtlas(names, [ENTRANCE_PANEL]);
  const kit = new MeshKit();
  const rand = mulberry32(4242);
  const mats = { ...village.materials, sign: atlas.material };
  for (const s of plans) {
    const ground0 = world.heightAt(s.x, s.y);
    // Old posts lean a little, each its own way.
    const post = mat4(s.x, ground0, -s.y, rand() * Math.PI * 2, (rand() - 0.5) * 0.05, (rand() - 0.5) * 0.05);
    const tint = new THREE.Color().setHSL(0.08, 0.1 + rand() * 0.1, 0.78 + rand() * 0.2).getStyle();
    timber(kit, atlas, post, 0.2, 0.2, -0.4, 2.2, tint);
    // Iron saddle where the lower board sits on the post.
    const yaw0 = new THREE.Euler().setFromRotationMatrix(post, 'YXZ').y;
    const boardAt = (b, y) => post.clone().multiply(mat4(0, y, 0, b.a - yaw0, 0, (rand() - 0.5) * 0.04));
    const ys = [2.39, 2.81];
    s.boards.forEach((b, i) => {
      const m = boardAt(b, ys[i]);
      board(kit, atlas, b.name, m, rand, tint);
      // Straps hugging the board where it meets the timber below it.
      for (const z of [-0.045, 0.045]) kit.box('iron', 0.2, 0.05, 0.012, m.clone().multiply(mat4(0, -BOARD_H / 2 + 0.01, z)), '#3a3430');
    });
    const top = s.boards.length > 1 ? ys[1] : ys[0];
    if (s.boards.length > 1) timber(kit, atlas, post, 0.11, 0.11, ys[0] + BOARD_H / 2, ys[1] - BOARD_H / 2, tint);
    // A little pitched cap on top, snow on it.
    const capY = top + BOARD_H / 2;
    timber(kit, atlas, post, 0.14, 0.14, capY, capY + 0.05, tint);
    kit.extrude('sign', [[-0.13, 0], [0.13, 0], [0, 0.1]], 0.2, post.clone().multiply(mat4(0, capY + 0.05, 0)), tint);
    kit.box('snow', 0.12, 0.05, 0.22, post.clone().multiply(mat4(0, capY + 0.12, 0, 0, 0, 0)), '#ffffff');
    const tip = V(0, capY + 0.15, 0).applyMatrix4(post);
    village.perches?.push({ kind: 'sign', a: tip, b: tip });
    // Field stones packed round the foot of the post.
    const foot = mat4(s.x, ground0, -s.y);
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2 + rand() * 0.5, r = 0.2 + rand() * 0.12;
      const sc = 0.07 + rand() * 0.05;
      kit.rock('stone', foot.clone().multiply(mat4(Math.cos(a) * r, -0.01, Math.sin(a) * r, rand() * 6)).scale(V(sc * 1.4, sc * 0.8, sc)), '#d6d1c6', rand, { squash: 0.6, jag: 0.4 });
    }
    village.circles.push({ x: s.x, z: -s.y, r: 0.24 });
    ground.blockCircle(s.x, s.y, 1.2);
  }
  const entrance = buildEntrance(kit, atlas, world, ground, village);
  const group = kit.build(mats);
  group.name = 'street-signs';
  return { group, signs: plans, entrance, atlas, painted: atlas.painted };
}
