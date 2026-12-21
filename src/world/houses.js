import * as THREE from 'three';
import { MeshKit, mat4 } from './meshkit.js';
import { mulberry32 } from './data.js';
import * as P from './props.js';
import { themeFor } from './businesses.js';
import { shopSign } from './signs.js';
import { boxAlong } from './collision.js';

// Turns every real Riverwood building footprint into a timber-and-stone house
// with a steep snow-laden roof. Position, size, orientation and number of
// storeys come from the map, so each home stays recognisable; the look is an
// original Nordic frontier style.

const CHUNK = 200;
const WOOD_TINTS = ['#a48d72', '#8f7a64', '#b59c7e', '#7f6e5e', '#a3917c', '#9a7f62', '#8b8174'];
const STONE_TINTS = ['#bdb8ae', '#aaa59c', '#c8c3b7', '#a39d92'];
const DOOR_TINTS = ['#5c4636', '#4e3c2e', '#6a4a34', '#53473c'];
const SHUTTER_TINTS = ['#6a5442', '#5a4a3c', '#4f5a5c', '#6a4a3a', '#5c5440'];
const CLOTHS = ['#7a2a24', '#2f4a6a', '#5a6a3a', '#7a5a2a', '#4a3a5a'];
const PITCH = (50 * Math.PI) / 180;

const M = (parent, x, y, z, yaw = 0, pitch = 0, roll = 0) => parent.clone().multiply(mat4(x, y, z, yaw, pitch, roll));

/** Houses are built 5% smaller than their real footprint so neighbours have more room between them. */
export const HOUSE_SCALE = 0.95;

export function footprint(b) {
  const area = b.area || b.w * b.d;
  const big = area > 420 || b.building === 'school' || b.building === 'apartments';
  const k = big ? 1 : HOUSE_SCALE;
  return [Math.max(b.w * k, 3), Math.max(b.d * k, 2.5)];
}

export class Village {
  constructor(world, ground, materials) {
    this.world = world;
    this.ground = ground;
    this.materials = materials;
    this.groundAt = (X, Z) => this.world.groundAt(X, Z);
    this.kits = new Map(); // chunk key -> MeshKit
    this.colliders = []; // {x, z, hx, hz, yaw} in scene coords (OBB)
    this.circles = []; // small round obstacles {x, z, r}
    this.platforms = []; // walkable tops {x, z, hx, hz, yaw, top}: door steps
    this.chimneys = []; // smoke emitters (Vector3)
    this.lights = []; // lantern positions (Vector3)
    this.homes = []; // {door: [x, y] layout, inside: [x, y], building}
    this.labels = []; // {x, y, name}
    this.fires = []; // campfire positions (Vector3)
    this.blocks = []; // chopping blocks [x, y] layout, for woodcutters
    this.signs = []; // hanging shop signs (THREE.Group), added after the merge
    this.group = new THREE.Group();
    this.group.name = 'village';
  }

  kitAt(x, y) {
    const key = `${Math.floor(x / CHUNK)},${Math.floor(y / CHUNK)}`;
    let k = this.kits.get(key);
    if (!k) this.kits.set(key, (k = new MeshKit()));
    return k;
  }

  nearestRoadPoint(x, y) {
    let best = null, bestD = 60;
    for (const r of this.world.layout.roads) {
      if (r.t === 'footway' || r.t === 'cycleway' || r.t === 'path') continue;
      const p = r.pts;
      // quick reject on bbox
      for (let i = 0; i < p.length - 1; i++) {
        const a = p[i], b = p[i + 1];
        if (Math.min(a[0], b[0]) - bestD > x || Math.max(a[0], b[0]) + bestD < x || Math.min(a[1], b[1]) - bestD > y || Math.max(a[1], b[1]) + bestD < y) continue;
        const dx = b[0] - a[0], dy = b[1] - a[1];
        const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
        const px = a[0] + t * dx, py = a[1] + t * dy, d = Math.hypot(x - px, y - py);
        if (d < bestD) { bestD = d; best = [px, py, r]; }
      }
    }
    return best;
  }

  build() {
    const bs = this.world.layout.buildings;
    // Reserve every footprint first, so yard props can check against all houses
    // with a single read of the mask.
    for (const b of bs) { const [w, d] = footprint(b); this.ground.block(this.obbPts(b.c[0], b.c[1], w + 1, d + 1, b.a)); }
    for (const b of bs) {
      try { this.buildOne(b); } catch (e) { console.warn('building failed', b.id, e); }
    }
    for (const [, kit] of this.kits) this.group.add(kit.build(this.materials));
    // Signs sit in their own group so the chunk culler leaves them alone.
    const signs = new THREE.Group();
    signs.name = 'signs';
    for (const sg of this.signs) signs.add(sg);
    this.group.add(signs);
    return this.group;
  }

  buildOne(b) {
    const world = this.world;
    const rand = mulberry32(b.id % 2147483647);
    const [cx, cy] = b.c;
    const a = b.a;
    const [w, d] = footprint(b);
    const area = b.area || b.w * b.d;
    const ca = Math.cos(a), sa = Math.sin(a);
    // Corner ground heights (layout coords)
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
      const lx = (u * w) / 2, lz = (v * d) / 2;
      // local +Z = layout (sin a, -cos a)
      const x = cx + ca * lx + sa * lz, y = cy + sa * lx - ca * lz;
      return world.heightAt(x, y);
    });
    const gMin = Math.min(...corners, world.heightAt(cx, cy));
    const gMax = Math.max(...corners, world.heightAt(cx, cy));
    const kit = this.kitAt(cx, cy);
    const root = mat4(cx, gMin, -cy, a);

    this.colliders.push({ x: cx, z: -cy, hx: w / 2 + 0.3, hz: d / 2 + 0.3, yaw: a });

    const kind = area < 30 ? 'shed' : area > 420 || b.building === 'school' || b.building === 'apartments' ? 'hall' : 'house';
    let levels = parseInt(b['building:levels'], 10);
    if (!levels) levels = kind === 'house' && area > 150 ? (rand() < 0.6 ? 2 : 1) : 1;
    levels = Math.min(levels, 3);

    const plinthTop = gMax - gMin + (kind === 'shed' ? 0.15 : 0.5);
    const woodTint = WOOD_TINTS[Math.floor(rand() * WOOD_TINTS.length)];
    const stoneTint = STONE_TINTS[Math.floor(rand() * STONE_TINTS.length)];
    const roofMat = kind === 'shed' ? 'plank' : rand() < 0.55 ? 'thatch' : 'shingle';
    const roofTint = roofMat === 'thatch' ? (rand() < 0.5 ? '#b49a6a' : '#9c875e') : '#7a6858';

    // Which side faces the street? Door goes there.
    const road = this.nearestRoadPoint(cx, cy);
    let doorSide = { axis: 'z', sign: 1 };
    if (road) {
      const vx = road[0] - cx, vy = road[1] - cy;
      const lx = vx * ca + vy * sa;
      const lz = vx * sa - vy * ca;
      doorSide = Math.abs(lx) / (w / 2) > Math.abs(lz) / (d / 2) * 1.15 ? { axis: 'x', sign: Math.sign(lx) || 1 } : { axis: 'z', sign: Math.sign(lz) || 1 };
    }

    // ---- foundation ----
    const plinthH = plinthTop + 0.6;
    kit.box('stone', w + 0.35, plinthH, d + 0.35, M(root, 0, plinthTop - plinthH / 2, 0), stoneTint);

    // ---- walls ----
    const storeyH = kind === 'hall' ? 4.2 : kind === 'shed' ? 2.3 : 2.9;
    const wallH = storeyH * levels;
    const wallBase = plinthTop;
    const wallMat = kind === 'shed' ? 'plank' : 'wood';
    if (levels >= 2 && kind === 'house') {
      kit.box('wood', w, storeyH, d, M(root, 0, wallBase + storeyH / 2, 0), woodTint);
      // Upper storey: vertical boards with a jettied beam
      kit.box('plank', w + 0.3, wallH - storeyH, d + 0.3, M(root, 0, wallBase + storeyH + (wallH - storeyH) / 2, 0), woodTint);
      kit.box('wood', w + 0.5, 0.25, d + 0.5, M(root, 0, wallBase + storeyH, 0), '#6a5646');
    } else {
      kit.box(wallMat, w, wallH, d, M(root, 0, wallBase + wallH / 2, 0), woodTint);
    }
    // Corner posts
    const postW = kind === 'hall' ? 0.5 : 0.32;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      kit.box('wood', postW, wallH + 0.1, postW, M(root, (u * w) / 2, wallBase + wallH / 2, (v * d) / 2), '#6e5a48');
    }

    // ---- roof ----
    const wallTop = wallBase + wallH;
    const overhang = kind === 'shed' ? 0.35 : 0.7;
    const maxRise = kind === 'hall' ? 11 : 7.5;
    let rise = (d / 2) * Math.tan(PITCH);
    let phi = PITCH;
    if (rise > maxRise) { rise = maxRise; phi = Math.atan(rise / (d / 2)); }
    const hd = d / 2 + overhang;
    const slabT = kind === 'shed' ? 0.15 : 0.32;
    const L = hd / Math.cos(phi) + slabT * 0.6;
    const roofLen = w + 2 * (overhang * 0.8);
    const eaveY = wallTop + 0.1 - overhang * Math.tan(phi);
    const ridgeY = wallTop + 0.1 + rise;
    for (const s of [1, -1]) {
      const mid = new THREE.Vector3(0, (eaveY + ridgeY) / 2, (s * hd) / 2);
      const slab = M(root, 0, mid.y, mid.z, 0, s * phi);
      kit.box(roofMat, roofLen, slabT, L, M(slab, 0, slabT / 2, 0), roofTint);
      // Snow blanket: thick in the middle, leaving the eave edge showing.
      kit.box('snow', roofLen - 0.1, 0.22, L * 0.9, M(slab, 0, slabT + 0.1, -s * L * 0.04), '#ffffff');
      // Icicle-ish snow lip at the eave
      kit.box('snow', roofLen - 0.2, 0.12, 0.2, M(slab, 0, slabT + 0.05, s * L * 0.43), '#f4f7fb');
      if (kind !== 'shed') this.icicles(kit, root, roofLen, eaveY, s * (hd - 0.08), mulberry32(Math.floor(cx * 31 + cy * 17 + s * 7) >>> 0));
    }
    // Ridge log + snow cap
    kit.cylinder('wood', 0.2, 0.2, roofLen + 0.2, 6, M(root, -(roofLen + 0.2) / 2, ridgeY + slabT * 0.9, 0, 0, 0, -Math.PI / 2), '#5e4c3c');
    kit.box('snow', roofLen, 0.25, 0.7, M(root, 0, ridgeY + slabT + 0.2, 0), '#ffffff');

    // Gable triangles
    const gableRise = rise;
    for (const s of [1, -1]) {
      kit.extrude(wallMat === 'wood' ? 'plank' : wallMat, [[-d / 2, 0], [d / 2, 0], [0, gableRise]], 0.2, M(root, (s * w) / 2, wallTop, 0, Math.PI / 2), woodTint);
    }
    // Crossed barge boards at both gables, carved ends rising above the ridge.
    if (kind !== 'shed') {
      for (const gs of [1, -1]) {
        const gx = gs * (roofLen / 2 + 0.05);
        for (const s of [1, -1]) {
          const ext = kind === 'hall' ? 1.6 : 1.1;
          const len = L + ext;
          // centre between eave and the point beyond the ridge
          const eave = new THREE.Vector3(gx, eaveY + 0.25, s * hd);
          const dir = new THREE.Vector3(0, Math.sin(phi), -s * Math.cos(phi));
          const c = eave.clone().addScaledVector(dir, len / 2);
          kit.box('wood', 0.14, 0.32, len, M(root, c.x, c.y, c.z, 0, s * phi), '#5a4636');
        }
        // A small carved finial disc where the boards cross
        kit.box('wood', 0.16, 0.5, 0.5, M(root, gx, ridgeY + 0.75, 0, 0, Math.PI / 4), '#5a4636');
      }
    }

    // ---- chimney ----
    if (kind !== 'shed') {
      const nCh = kind === 'hall' ? Math.max(2, Math.round(w / 18)) : 1;
      for (let i = 0; i < nCh; i++) {
        const xx = nCh === 1 ? (rand() < 0.5 ? -1 : 1) * w * (0.15 + rand() * 0.2) : -w / 2 + (w * (i + 0.5)) / nCh;
        const zz = (rand() < 0.5 ? -1 : 1) * d * 0.12;
        const top = ridgeY + 1.0;
        const h = top - wallTop + 1;
        kit.box('stone', 0.95, h, 0.95, M(root, xx, wallTop - 1 + h / 2, zz), stoneTint);
        kit.box('stone', 1.15, 0.2, 1.15, M(root, xx, top, zz), '#8e8a84');
        kit.box('snow', 1.0, 0.08, 0.25, M(root, xx, top + 0.12, zz + 0.4), '#ffffff');
        this.chimneys.push(new THREE.Vector3(xx, top + 0.3, zz).applyMatrix4(root));
      }
    }

    // ---- door(s) ----
    // A shop building gets one door per business along its street side, each
    // with a hanging sign; anything else gets a single door.
    const shops = b.shops?.length ? b.shops : null;
    const doors = [];
    if (shops) {
      const span = doorSide.axis === 'z' ? w : d;
      const n = Math.min(shops.length, Math.max(1, Math.floor((span - 1.5) / 5)));
      // Order the businesses as they stand along this face.
      const ca2 = Math.cos(a), sa2 = Math.sin(a);
      const onFace = (q) => {
        const vx = q.p[0] - cx, vy = q.p[1] - cy;
        const lx = vx * ca2 + vy * sa2, lz = vx * sa2 - vy * ca2;
        return doorSide.axis === 'z' ? lx : -lz * doorSide.sign;
      };
      const order = [...shops].sort((p, q) => onFace(p) - onFace(q));
      const spacing = n > 1 ? Math.min(9, (span - 2.5) / n) : 0;
      for (let i = 0; i < n; i++) {
        const group = order.slice(Math.floor((i * order.length) / n), Math.floor(((i + 1) * order.length) / n));
        const along = n > 1 ? -((n - 1) * spacing) / 2 + i * spacing : 0;
        const dr = this.addDoor(kit, root, w, d, wallBase, doorSide, kind, rand, along);
        dr.shops = group;
        doors.push(dr);
        const sg = shopSign(group[0].name, themeFor(group[0]));
        const f = this.faceFrame(root, doorSide.axis, doorSide.sign, along - dr.width / 2 - 0.95, wallBase + (kind === 'hall' ? 3.5 : 2.75), w, d);
        sg.matrixAutoUpdate = false;
        sg.matrix.copy(f);
        this.signs.push(sg);
      }
    } else doors.push(this.addDoor(kit, root, w, d, wallBase, doorSide, kind, rand));
    const door = doors[0];

    // ---- windows ----
    const shutter = SHUTTER_TINTS[Math.floor(rand() * SHUTTER_TINTS.length)];
    if (kind !== 'shed') {
      for (let lvl = 0; lvl < levels; lvl++) {
        const wy = wallBase + lvl * storeyH + storeyH * 0.55;
        for (const s of [1, -1]) {
          this.windowRow(kit, root, 'z', s, w, d, wy, doors, shutter, kind, rand);
          if (d > 6) this.windowRow(kit, root, 'x', s, d, w, wy, doors, shutter, kind, rand);
        }
      }
    }

    // ---- hall extras: colonnade + banners ----
    if (kind === 'hall') this.hallExtras(kit, root, w, d, wallBase, wallTop, rand, shops ? doorSide : null);

    // ---- yard life ----
    if (kind === 'house' && !shops) this.yard(kit, root, b, w, d, gMin, doorSide, rand);
    else if (kind === 'shed' && rand() < 0.5) P.woodpile(kit, M(root, 0, 0, -d / 2 - 0.05), Math.min(w * 0.8, 2.5), rand);

    // Lived-in ground: trampled snow around the house and a path to the street.
    this.ground.fill(this.obbPts(cx, cy, w + 3, d + 3, a), '#d3d0c8', { alpha: 0.6, blur: 3 });
    if (road && kind !== 'shed') {
      for (const [i, dr] of doors.entries()) {
        const doorLayout = this.toLayout(cx, cy, a, dr.out.x, dr.out.z);
        this.ground.stroke([doorLayout, [road[0], road[1]]], 1.6, '#bfb6a8', { alpha: 0.8, blur: 1 });
        this.homes.push({ door: doorLayout, building: b, kind, road: [road[0], road[1]], shops: dr.shops || null, doorIndex: i });
      }
    }
    if (b.name) this.labels.push({ x: cx, y: cy, name: b.name });
  }

  toLayout(cx, cy, a, lx, lz) {
    const ca = Math.cos(a), sa = Math.sin(a);
    return [cx + ca * lx + sa * lz, cy + sa * lx - ca * lz];
  }

  obbPts(cx, cy, w, d, a) {
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => this.toLayout(cx, cy, a, (u * w) / 2, (v * d) / 2));
  }

  /** Matrix for a point on a wall face: local frame where +Z points out of the wall. */
  faceFrame(root, axis, sign, along, y, w, d) {
    if (axis === 'z') return M(root, along, y, (sign * d) / 2, sign > 0 ? 0 : Math.PI);
    return M(root, (sign * w) / 2, y, -along * sign, sign > 0 ? Math.PI / 2 : -Math.PI / 2);
  }

  /** A ragged row of icicles under an eave: clusters and gaps, long ones near the middle. Own RNG, so the house itself is unchanged. */
  icicles(kit, root, len, y, z, rand) {
    let x = -len / 2 + 0.3 + rand() * 0.5;
    while (x < len / 2 - 0.3) {
      if (rand() < 0.35) { x += 0.6 + rand() * 1.6; continue; } // a bare stretch
      const mid = 1 - Math.abs(x) / (len / 2);
      const h = 0.12 + rand() * rand() * (0.35 + mid * 0.7);
      const r = 0.025 + h * 0.06;
      kit.cylinder('ice', r, 0.004, h, 4, M(root, x, y - h + 0.04, z, rand() * 2), '#dfeefa', { caps: false });
      x += 0.18 + rand() * 0.45;
    }
  }

  addDoor(kit, root, w, d, wallBase, side, kind, rand, fixedAlong = null) {
    const span = side.axis === 'z' ? w : d;
    const along = fixedAlong ?? (kind === 'hall' ? 0 : (rand() - 0.5) * Math.max(0, span - 4) * 0.6);
    const dw = kind === 'hall' ? 2.4 : 1.25, dh = kind === 'hall' ? 3.0 : 2.15;
    const f = this.faceFrame(root, side.axis, side.sign, along, wallBase, w, d);
    const tint = DOOR_TINTS[Math.floor(rand() * DOOR_TINTS.length)];
    kit.box('plank', dw, dh, 0.12, M(f, 0, dh / 2, 0.06), tint);
    kit.box('wood', 0.22, dh + 0.2, 0.22, M(f, -dw / 2 - 0.1, (dh + 0.2) / 2, 0.08), '#5a4636');
    kit.box('wood', 0.22, dh + 0.2, 0.22, M(f, dw / 2 + 0.1, (dh + 0.2) / 2, 0.08), '#5a4636');
    kit.box('wood', dw + 0.7, 0.26, 0.26, M(f, 0, dh + 0.2, 0.1), '#5a4636');
    kit.box('iron', 0.08, 0.08, 0.08, M(f, dw * 0.3, dh * 0.5, 0.15), '#2a2a2a');
    // Steps down from the plinth, as many as it takes to reach the ground.
    for (let i = 0; i < 8; i++) {
      const y = -0.15 - i * 0.25, z = 0.45 + i * 0.45;
      const drop = -P.groundOffset(f, this.groundAt, 0, z) + y; // step top above the ground
      const last = drop < 0.3 || i === 7;
      const h = last ? Math.max(0.25, drop + 0.6) : 0.25;
      const sm = M(f, 0, y - h / 2, z); // top at y, the rest sunk into the ground
      kit.box('stone', dw + 0.8 + i * 0.1, h, 0.6, sm, '#9a958c');
      this.platforms.push(platformOf(sm, (dw + 0.8 + i * 0.1) / 2, 0.3, h / 2));
      if (last) break;
    }
    // Little porch roof over the door
    if (kind !== 'shed') {
      const pr = M(f, 0, dh + 0.55, 0.65, 0, 0.45);
      kit.box('shingle', dw + 1.1, 0.1, 1.4, pr, '#6a5848');
      kit.box('snow', dw + 1.0, 0.14, 1.3, M(pr, 0, 0.11, 0), '#ffffff');
      for (const s of [-1, 1]) kit.box('wood', 0.1, 0.9, 0.1, M(f, s * (dw / 2 + 0.4), dh - 0.1, 0.9, 0, 0.5), '#5a4636');
      this.lights.push(P.wallLantern(kit, M(f, dw / 2 + 0.55, dh - 0.1, 0.0)));
    }
    const out = new THREE.Vector3(0, 0, 1.8).applyMatrix4(this.faceFrame(new THREE.Matrix4(), side.axis, side.sign, along, 0, w, d));
    return { side, along, width: dw, out };
  }

  windowRow(kit, root, axis, sign, span, depth, y, doors, shutterTint, kind, rand) {
    const spacing = kind === 'hall' ? 4.5 : 3.2;
    const n = Math.floor((span - 1.5) / spacing);
    if (n < 1) return;
    const W = axis === 'z' ? span : depth, D = axis === 'z' ? depth : span;
    for (let i = 0; i < n; i++) {
      const along = -((n - 1) * spacing) / 2 + i * spacing;
      if (doors.some((door) => door.side.axis === axis && door.side.sign === sign && Math.abs(along - door.along) < door.width + 1.6) && y < 3.5 + (kind === 'hall' ? 2 : 0)) continue;
      if (rand() < 0.15) continue;
      const f = this.faceFrame(root, axis, sign, along, y, W, D);
      const ww = kind === 'hall' ? 1.0 : 0.75, wh = kind === 'hall' ? 1.3 : 0.9;
      kit.box('glow', ww, wh, 0.06, M(f, 0, 0, 0.04), '#ffb866');
      kit.box('wood', ww + 0.3, 0.14, 0.22, M(f, 0, -wh / 2 - 0.05, 0.1), '#5a4636');
      kit.box('wood', ww + 0.3, 0.14, 0.18, M(f, 0, wh / 2 + 0.05, 0.08), '#5a4636');
      kit.box('snow', ww + 0.25, 0.06, 0.2, M(f, 0, -wh / 2 + 0.05, 0.12), '#ffffff');
      // Mullion
      kit.box('wood', 0.07, wh, 0.08, M(f, 0, 0, 0.08), '#4a3a2c');
      // Shutters, swung open
      for (const s of [-1, 1]) kit.box('plank', ww / 2 + 0.05, wh + 0.1, 0.06, M(f, s * (ww * 0.75 + 0.05), 0, 0.12), shutterTint);
    }
  }

  hallExtras(kit, root, w, d, wallBase, wallTop, rand, shopSide = null) {
    // Carved posts holding a deep porch roof along both long sides; a row of
    // shop doors keeps its front clear.
    for (const s of [1, -1]) {
      if (shopSide && shopSide.axis === 'z' && shopSide.sign === s) continue;
      const n = Math.max(2, Math.floor(w / 4));
      for (let i = 0; i <= n; i++) {
        const x = -w / 2 + (w * i) / n;
        // From the ground where it stands (set into it) up to the porch roof.
        const foot = P.groundOffset(root, this.groundAt, x, s * (d / 2 + 2.2)) - 0.5, top = wallTop - 0.6;
        kit.box('wood', 0.4, top - foot, 0.4, M(root, x, (top + foot) / 2, s * (d / 2 + 2.2)), '#5e4c3c');
        this.circles.push(circleAt(M(root, x, 0, s * (d / 2 + 2.2)), 0.25));
      }
      const pr = M(root, 0, wallTop - 0.4, s * (d / 2 + 1.4), 0, s * 0.35);
      kit.box('shingle', w + 1.0, 0.18, 3.4, pr, '#6a5848');
      kit.box('snow', w + 0.8, 0.2, 3.1, M(pr, 0, 0.18, 0), '#ffffff');
    }
    // Banners on the gable walls
    const cloth = CLOTHS[Math.floor(rand() * CLOTHS.length)];
    for (const s of [1, -1]) {
      for (const z of [-d / 4, d / 4]) {
        kit.box('cloth', 0.04, 3.2, 1.2, M(root, s * (w / 2 + 0.15), wallTop - 2.0, z), cloth);
        kit.box('wood', 0.12, 0.12, 1.5, M(root, s * (w / 2 + 0.2), wallTop - 0.35, z), '#4a3a2c');
      }
    }
    // Braziers by the door sides
    for (const s of [1, -1]) {
      const m = M(root, s * (w / 2 + 2.5), P.groundOffset(root, this.groundAt, s * (w / 2 + 2.5), d / 2 + 3.5), d / 2 + 3.5);
      kit.cylinder('iron', 0.45, 0.25, 0.5, 8, M(m, 0, 0.9, 0), '#2e2e2e');
      kit.box('iron', 0.1, 1.4, 0.1, M(m, 0, 0.2, 0), '#2e2e2e');
      kit.box('glow', 0.6, 0.15, 0.6, M(m, 0, 1.4, 0), '#ff9a40');
      this.circles.push(circleAt(m, 0.45));
      this.fires.push(new THREE.Vector3(0, 1.5, 0).applyMatrix4(m));
    }
  }

  yard(kit, root, b, w, d, gMin, doorSide, rand) {
    // Props go along the walls that don't hold the door.
    const sides = [{ axis: 'z', sign: 1 }, { axis: 'z', sign: -1 }, { axis: 'x', sign: 1 }, { axis: 'x', sign: -1 }]
      .filter((s) => !(s.axis === doorSide.axis && s.sign === doorSide.sign));
    const pickSide = () => sides[Math.floor(rand() * sides.length)];
    // Frame at ground level on a side, +Z pointing away from the wall
    const sideFrame = (s, along, out) => {
      const f = this.faceFrame(new THREE.Matrix4(), s.axis, s.sign, along, 0, w, d);
      const p = new THREE.Vector3(0, 0, out).applyMatrix4(f);
      const lay = this.toLayout(b.c[0], b.c[1], b.a, p.x, p.z);
      const h = this.world.heightAt(lay[0], lay[1]) - gMin;
      return { m: M(root, p.x, h, p.z, (s.axis === 'z' ? (s.sign > 0 ? 0 : Math.PI) : s.sign > 0 ? Math.PI / 2 : -Math.PI / 2)), lay };
    };
    const ok = (lay, r) => !this.ground.isBlocked(lay[0], lay[1]) && this.world.insideBoundary(lay[0], lay[1]);

    if (rand() < 0.7) {
      const s = pickSide(), span = s.axis === 'z' ? w : d;
      const len = Math.min(span * 0.6, 3.5);
      const { m, lay } = sideFrame(s, (rand() - 0.5) * (span - len) * 0.5, 0.45);
      P.woodpile(kit, M(m, 0, 0, -0.45), len, rand);
      this.circles.push({ x: lay[0], z: -lay[1], r: len / 2 });
    }
    if (rand() < 0.55) {
      const s = pickSide();
      for (let i = 0; i < 1 + Math.floor(rand() * 3); i++) {
        const { m, lay } = sideFrame(s, (rand() - 0.5) * 3, 0.8 + rand() * 0.6);
        if (rand() < 0.6) P.barrel(kit, m, rand); else P.crate(kit, m, rand);
        this.circles.push({ x: lay[0], z: -lay[1], r: 0.4 });
      }
    }
    if (rand() < 0.35) {
      const s = pickSide();
      const { m, lay } = sideFrame(s, (rand() - 0.5) * 4, 3.5 + rand() * 2);
      if (ok(lay)) { P.choppingBlock(kit, m); this.circles.push({ x: lay[0], z: -lay[1], r: 0.45 }); this.blocks.push(lay); }
    }
    if (rand() < 0.25) {
      const s = pickSide();
      const { m, lay } = sideFrame(s, 0, 5 + rand() * 3);
      if (ok(lay)) { P.hayBale(kit, M(m, 0, 0, 0, rand() * 3)); this.circles.push({ x: lay[0], z: -lay[1], r: 0.6 }); }
    }
    if (rand() < 0.3) {
      // A garden fence behind the house
      const s = pickSide(), span = s.axis === 'z' ? w : d;
      const { m, lay } = sideFrame(s, 0, 5.5 + rand() * 2);
      if (ok(lay)) { P.fence(kit, m, span + 2, rand, this.groundAt); this.colliders.push(boxOf(m, span + 2)); }
    }
    if (rand() < 0.08) {
      const s = pickSide();
      const { m, lay } = sideFrame(s, 0, 4.5);
      if (ok(lay)) { P.cart(kit, M(m, 0, 0, 0, Math.PI / 2 + rand() * 0.6), rand); this.circles.push({ x: lay[0], z: -lay[1], r: 1.6 }); }
    }
  }
}

// Collision shapes from a prop's placement matrix (scene coords).
const _v = new THREE.Vector3(), _u = new THREE.Vector3();
export function circleAt(m, r) {
  _v.set(0, 0, 0).applyMatrix4(m);
  return { x: _v.x, z: _v.z, r };
}
/** A thin box along the local X axis of m, `len` long (a fence or a bench). */
export function boxOf(m, len, half = 0.12) {
  _v.set(-len / 2, 0, 0).applyMatrix4(m);
  _u.set(len / 2, 0, 0).applyMatrix4(m);
  return boxAlong(_v.x, _v.z, _u.x, _u.z, half);
}
/** A walkable top for a box of half extents hx, hz and half height hy placed at m. */
export function platformOf(m, hx, hz, hy) {
  _v.set(0, hy, 0).applyMatrix4(m);
  _u.set(1, 0, 0).transformDirection(m);
  return { x: _v.x, z: _v.z, hx, hz, yaw: Math.atan2(-_u.z, _u.x), top: _v.y };
}
