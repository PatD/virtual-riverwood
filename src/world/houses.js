import * as THREE from 'three';
import { MeshKit, mat4 } from './meshkit.js';
import { Details } from './details.js';
import { mulberry32 } from './data.js';
import * as P from './props.js';
import { themeFor } from './businesses.js';
import { shopSign } from './signs.js';
import { frontagePoint, nearestStreetPoint, sideFacing } from './shops.js';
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
// Stone great halls (every business): pale boulder masonry, lighter quoins,
// and a dark timber roof.
const RUBBLE_TINTS = ['#e2dccf', '#d6d1c6', '#e6dfd0', '#cfcbc2', '#ddd4c2'];
const QUOIN_TINTS = ['#7e786d', '#736e64', '#878176'];
const BOULDER_TINTS = ['#5e5b55', '#6a665e', '#55524d', '#716c62', '#625d53'];

const M = (parent, x, y, z, yaw = 0, pitch = 0, roll = 0) => parent.clone().multiply(mat4(x, y, z, yaw, pitch, roll));

/** Houses are built 5% smaller than their real footprint so neighbours have more room between them. */
export const HOUSE_SCALE = 0.95;

export function footprint(b) {
  const area = b.area || b.w * b.d;
  const big = area > 420 || b.building === 'school' || b.building === 'apartments' || b.shops?.length > 0;
  const k = big ? 1 : HOUSE_SCALE;
  return [Math.max(b.w * k, 3), Math.max(b.d * k, 2.5)];
}

/**
 * A school drawn as its real blocks: classroom wings, the hall and the links
 * between them, each built as its own hall. Block 0 (the largest) has the door.
 */
export function schoolBlocks(b) {
  return b.parts.map(([x, z, w, d, turn = 0], i) => {
    const ca = Math.cos(b.a), sa = Math.sin(b.a);
    const c = [b.c[0] + ca * x + sa * z, b.c[1] + sa * x - ca * z];
    const long = w >= d, a = b.a - turn; // each block keeps its own wall direction
    return { ...b, id: b.id * 32 + i, c, w: long ? w : d, d: long ? d : w, a: long ? a : a + Math.PI / 2, area: Math.round(w * d), parts: undefined, part: i, school: b };
  });
}

export class Village {
  constructor(world, ground, materials, { joinery = true } = {}) {
    this.world = world;
    this.joinery = joinery; // crossed log ends at corners (desktop); phones keep square posts
    this.ground = ground;
    this.materials = materials;
    this.groundAt = (X, Z) => this.world.groundAt(X, Z);
    this.kits = new Map(); // chunk key -> MeshKit
    this.details = new Details(); // small shapes shared by every house
    this.colliders = []; // {x, z, hx, hz, yaw} in scene coords (OBB)
    this.circles = []; // small round obstacles {x, z, r}
    this.platforms = []; // walkable tops {x, z, hx, hz, yaw, top}: door steps
    this.stats = { hip: 0, wings: 0, dormers: [], logEnds: 0, stoneHalls: [], boulders: 0 }; // what got built, for tests and debugging
    this.chimneys = []; // smoke emitters (Vector3)
    this.perches = []; // where birds can sit {kind, a, b}: roof ridges, fence rails, sign tops (scene coords)
    this.lights = []; // lantern positions (Vector3)
    this.posts = []; // where the street lantern posts stand (Matrix4), for hanging things on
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
    if (!k) this.kits.set(key, (k = new MeshKit(this.details)));
    return k;
  }

  nearestRoadPoint(x, y, opts) {
    return nearestStreetPoint(this.world.layout.roads, x, y, opts);
  }

  build() {
    const bs = this.world.layout.buildings;
    // Reserve every footprint first, so yard props can check against all houses
    // with a single read of the mask.
    const blocks = bs.flatMap((b) => (b.parts?.length ? schoolBlocks(b) : [b]));
    for (const b of blocks) { const [w, d] = footprint(b); this.ground.block(this.obbPts(b.c[0], b.c[1], w + 1, d + 1, b.a)); }
    for (const b of blocks) {
      try { this.buildOne(b); } catch (e) { console.warn('building failed', b.id, e); }
    }
    // Each kit is let go as soon as its meshes exist: together they hold every
    // vertex of the village a second time.
    for (const [key, kit] of this.kits) { this.group.add(kit.build(this.materials)); this.kits.delete(key); }
    this.detailGroup = this.details.build(this.materials);
    this.group.add(this.detailGroup);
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
    const area = b.area || b.w * b.d;
    // Every business is a stone great hall, whatever its size.
    const stone = b.shops?.length > 0;
    const kind = stone ? 'hall' : area < 30 ? 'shed' : area > 420 || b.building === 'school' || b.building === 'apartments' ? 'hall' : 'house';
    const k = kind === 'hall' ? 1 : HOUSE_SCALE;
    let [cx, cy] = b.c;
    let a = b.a;
    let [w, d] = footprint(b);
    // Real shape: homes whose map footprint is an L, T or has a garage are
    // built as a main block plus wings. The main block may sit off-centre.
    const wings = kind === 'house' && !b.shops?.length && b.wings?.length > 1 ? b.wings.map(([x, z, ww, dd]) => [x * k, z * k, ww * k, dd * k]) : null;
    if (wings) {
      [cx, cy] = this.toLayout(b.c[0], b.c[1], b.a, wings[0][0], wings[0][1]);
      [w, d] = [wings[0][2], wings[0][3]];
    }
    // Roof form measured from lidar. 'across' means the ridge runs over the
    // short side, so turn the block a quarter and let the roof follow its long axis.
    const form = kind === 'house' ? b.roof : null;
    if (w < d || form === 'across') { [w, d] = [d, w]; a += Math.PI / 2; }
    const hip = form === 'hip' && kind === 'house';
    const ca = Math.cos(a), sa = Math.sin(a);
    const kit = this.kitAt(cx, cy);

    // Which side faces the street? Door goes there.
    const road = frontagePoint(world.layout.roads, b, cx, cy);
    const doorSide = road ? sideFacing(w, d, a, road[0] - cx, road[1] - cy) : { axis: 'z', sign: 1 };

    // Ground under the corners (layout coords), and under the door's face.
    const groundAtLocal = (lx, lz) => world.heightAt(cx + ca * lx + sa * lz, cy + sa * lx - ca * lz);
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => groundAtLocal((u * w) / 2, (v * d) / 2));
    const gMin = Math.min(...corners, world.heightAt(cx, cy));
    const gMax = Math.max(...corners, world.heightAt(cx, cy));
    const facePts = doorSide.axis === 'z' ? [[-w / 2, doorSide.sign * d / 2], [0, doorSide.sign * d / 2], [w / 2, doorSide.sign * d / 2]] : [[doorSide.sign * w / 2, -d / 2], [doorSide.sign * w / 2, 0], [doorSide.sign * w / 2, d / 2]];
    const gDoor = Math.max(...facePts.map(([x, z]) => groundAtLocal(x, z)));
    const root = mat4(cx, gMin, -cy, a);

    const lvData = (kind === 'house' || b.building === 'school') && b.lv ? Math.min(b.lv, 2) : 0; // storeys measured from lidar
    let levels = parseInt(b['building:levels'], 10);
    if (!levels) levels = lvData || (kind === 'house' && area > 150 ? (rand() < 0.6 ? 2 : 1) : 1);
    levels = Math.min(levels, 3);

    // Floor level: just above the ground at the door. On a slope the house is
    // banked into the hill behind (up to 1.2 m) rather than perched on a tall
    // plinth with a long flight of steps at the front.
    const floorAbs = Math.max(gDoor, gMax - 1.2) + (kind === 'shed' ? 0.15 : 0.5);
    const plinthTop = floorAbs - gMin;
    const woodTint = WOOD_TINTS[Math.floor(rand() * WOOD_TINTS.length)];
    const stoneTint = STONE_TINTS[Math.floor(rand() * STONE_TINTS.length)];
    const roofMat = kind === 'shed' ? 'plank' : stone ? 'shingle' : rand() < 0.55 ? 'thatch' : 'shingle';
    const roofTint = roofMat === 'thatch' ? (rand() < 0.5 ? '#b49a6a' : '#9c875e') : stone ? (rand() < 0.5 ? '#6a5646' : '#5e4e40') : '#7a6858';
    const rubbleTint = RUBBLE_TINTS[Math.floor(rand() * RUBBLE_TINTS.length)];
    if (stone) this.stats.stoneHalls.push(b.id);
    const col0 = this.colliders.length; // this building's walls; they learn their roof height below
    if (!wings) this.colliders.push({ x: cx, z: -cy, hx: w / 2 + 0.3, hz: d / 2 + 0.3, yaw: a });
    else for (const [x, z, ww, dd] of wings) {
      const [lx, ly] = this.toLayout(b.c[0], b.c[1], b.a, x, z);
      this.colliders.push({ x: lx, z: -ly, hx: ww / 2 + 0.25, hz: dd / 2 + 0.25, yaw: b.a });
    }

    // ---- foundation ----
    const plinthH = plinthTop + 0.6;
    if (stone) kit.box('rubble', w + 0.5, plinthH, d + 0.5, M(root, 0, plinthTop - plinthH / 2, 0), '#a8a398');
    else kit.box('stone', w + 0.35, plinthH, d + 0.35, M(root, 0, plinthTop - plinthH / 2, 0), stoneTint);

    // ---- walls ----
    const storeyH = kind === 'hall' ? 4.2 : kind === 'shed' ? 2.3 : 2.9;
    const wallH = storeyH * levels;
    const wallBase = plinthTop;
    const wallMat = kind === 'shed' ? 'plank' : stone ? 'rubble' : 'wood';
    if (stone) {
      // Boulder walls up to a timber frieze under the eaves.
      const frieze = 0.7;
      kit.box('rubble', w, wallH - frieze, d, M(root, 0, wallBase + (wallH - frieze) / 2, 0), rubbleTint);
      kit.box('plank', w - 0.1, frieze, d - 0.1, M(root, 0, wallBase + wallH - frieze / 2, 0), woodTint);
      // Heavy wall plate on top of the stone, and a sill beam under the frieze.
      kit.box('wood', w + 0.3, 0.32, d + 0.3, M(root, 0, wallBase + wallH - frieze - 0.1, 0), '#5a4636');
      kit.box('wood', w + 0.4, 0.36, d + 0.4, M(root, 0, wallBase + wallH - 0.05, 0), '#4e3c2e');
      this.quoins(kit, root, w, d, wallBase - 0.2, wallH - frieze, rand);
    } else if (levels >= 2 && kind === 'house') {
      kit.box('wood', w, storeyH, d, M(root, 0, wallBase + storeyH / 2, 0), woodTint);
      // Upper storey: vertical boards with a jettied beam
      kit.box('plank', w + 0.3, wallH - storeyH, d + 0.3, M(root, 0, wallBase + storeyH + (wallH - storeyH) / 2, 0), woodTint);
      kit.box('wood', w + 0.5, 0.25, d + 0.5, M(root, 0, wallBase + storeyH, 0), '#6a5646');
    } else {
      kit.box(wallMat, w, wallH, d, M(root, 0, wallBase + wallH / 2, 0), woodTint);
    }
    // Corners: log walls cross at saddle-notched corners, their ends sticking
    // out course by course; plank walls (sheds, upper storeys) keep a post.
    const postW = kind === 'hall' ? 0.5 : 0.32;
    let logH = wallMat === 'wood' ? (levels >= 2 && kind === 'house' ? storeyH : wallH) : 0;
    if (logH > 0 && this.joinery) this.logCorners(kit, root, w, d, wallBase, logH, woodTint, kind === 'hall' ? 0.5 : 0.36);
    else if (logH > 0) logH = 0;
    if (logH < wallH && !stone) {
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        kit.box('wood', postW, wallH - logH + 0.1, postW, M(root, (u * w) / 2, wallBase + logH + (wallH - logH) / 2, (v * d) / 2), '#6e5a48');
      }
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
    const iceRand = mulberry32(Math.floor(cx * 31 + cy * 17) >>> 0);
    // Highest point of the roof (plus chimney and carved ends), for flying over it.
    for (const c of this.colliders.slice(col0)) c.top = gMin + ridgeY + 2;
    if (hip) {
      this.stats.hip++;
      this.hipRoof(kit, root, roofLen / 2, hd, eaveY, phi, roofMat, roofTint, iceRand);
    } else {
      for (const s of [1, -1]) {
        const mid = new THREE.Vector3(0, (eaveY + ridgeY) / 2, (s * hd) / 2);
        const slab = M(root, 0, mid.y, mid.z, 0, s * phi);
        kit.box(roofMat, roofLen, slabT, L, M(slab, 0, slabT / 2, 0), roofTint);
        // Snow blanket: thick in the middle, leaving the eave edge showing.
        kit.box('snow', roofLen - 0.1, 0.22, L * 0.9, M(slab, 0, slabT + 0.1, -s * L * 0.04), '#ffffff');
        // Icicle-ish snow lip at the eave
        kit.box('snow', roofLen - 0.2, 0.12, 0.2, M(slab, 0, slabT + 0.05, s * L * 0.43), '#f4f7fb');
        // Fascia board along the eave
        if (kind !== 'shed') kit.box('plank', roofLen, 0.26, 0.05, M(root, 0, eaveY - 0.02, s * (hd + 0.02)), '#4e3e30');
        if (kind !== 'shed') this.icicles(kit, root, roofLen, eaveY, s * (hd - 0.08), iceRand);
      }
      // Ridge log + snow cap
      kit.cylinder('wood', 0.2, 0.2, roofLen + 0.2, 6, M(root, -(roofLen + 0.2) / 2, ridgeY + slabT * 0.9, 0, 0, 0, -Math.PI / 2), '#5e4c3c');
      kit.box('snow', roofLen, 0.25, 0.7, M(root, 0, ridgeY + slabT + 0.2, 0), '#ffffff');

      // Gable triangles
      for (const s of [1, -1]) {
        kit.extrude(wallMat === 'wood' || stone ? 'plank' : wallMat, [[-d / 2, 0], [d / 2, 0], [0, rise]], 0.2, M(root, (s * w) / 2, wallTop, 0, Math.PI / 2), woodTint);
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
      // Dormers light the loft of long single-storey homes.
      if (kind === 'house' && levels === 1 && w > 9 && rise > 3 && rand() < 0.5) {
        const n = w > 14 ? 2 : 1;
        const ds = doorSide.axis === 'z' ? doorSide.sign : rand() < 0.5 ? 1 : -1;
        this.stats.dormers.push(b.id);
        for (let i = 0; i < n; i++) this.dormer(kit, root, n === 1 ? 0 : (i ? 1 : -1) * w * 0.22, ds, hd, eaveY, ridgeY, phi, slabT, woodTint, roofMat, roofTint);
      }
    }

    // ---- wings: L arms, garages and bump-outs, each under its own lower roof ----
    if (wings) {
      this.stats.wings++;
      for (const wg of wings.slice(1)) this.wing(kit, b, wg, wings, { gMin, floorAbs, storeyH, ridgeAbs: gMin + ridgeY, roofMat, roofTint, woodTint, stoneTint, rand: iceRand });
    }

    // ---- chimney ----
    const stacks = []; // where they stand along the ridge
    if (kind !== 'shed') {
      const nCh = kind === 'hall' ? Math.max(2, Math.round(w / 18)) : 1;
      for (let i = 0; i < nCh; i++) {
        const xx = nCh === 1 ? (rand() < 0.5 ? -1 : 1) * w * (0.15 + rand() * 0.2) : -w / 2 + (w * (i + 0.5)) / nCh;
        const zz = (rand() < 0.5 ? -1 : 1) * d * 0.12;
        stacks.push(xx);
        const top = ridgeY + 1.0;
        const h = top - wallTop + 1;
        kit.box('stone', 0.95, h, 0.95, M(root, xx, wallTop - 1 + h / 2, zz), stoneTint);
        kit.box('stone', 1.15, 0.2, 1.15, M(root, xx, top, zz), '#8e8a84');
        kit.box('snow', 1.0, 0.08, 0.25, M(root, xx, top + 0.12, zz + 0.4), '#ffffff');
        this.chimneys.push(new THREE.Vector3(xx, top + 0.3, zz).applyMatrix4(root));
      }
    }

    // Birds sit along the ridge's snow cap, clear of the chimneys and carved ends.
    const crest = hip ? roofLen / 2 - hd : roofLen / 2 - 0.7;
    const span = crest > 0.5 ? clearSpan(crest, stacks) : null;
    if (span) {
      const y = ridgeY + (hip ? 0.6 : slabT + 0.32);
      this.perches.push({ kind: 'roof', a: new THREE.Vector3(span[0], y, 0).applyMatrix4(root), b: new THREE.Vector3(span[1], y, 0).applyMatrix4(root) });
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
    } else if (wings) {
      // Keep the front door out of the wings: try spots along the street face, then the other faces.
      const inWing = (lx, lz) => {
        const [px, py] = this.toLayout(cx, cy, a, lx, lz);
        const vx = px - b.c[0], vy = py - b.c[1], cb = Math.cos(b.a), sb = Math.sin(b.a);
        const u = vx * cb + vy * sb, v = vx * sb - vy * cb;
        return wings.slice(1).some(([x, z, ww, dd]) => Math.abs(u - x) < ww / 2 + 1.2 && Math.abs(v - z) < dd / 2 + 1.2);
      };
      const sides = [doorSide, ...[{ axis: 'z', sign: 1 }, { axis: 'z', sign: -1 }, { axis: 'x', sign: 1 }, { axis: 'x', sign: -1 }].filter((q) => q.axis !== doorSide.axis || q.sign !== doorSide.sign)];
      let pick = null;
      for (const side of sides) {
        const span = side.axis === 'z' ? w : d;
        for (const t of [0, -0.25, 0.25, -0.4, 0.4]) {
          const along = t * Math.max(0, span - 2.5);
          const f = this.faceFrame(new THREE.Matrix4(), side.axis, side.sign, along, 0, w, d);
          const p = new THREE.Vector3(0, 0, 0.8).applyMatrix4(f);
          if (!inWing(p.x, p.z)) { pick = { side, along }; break; }
        }
        if (pick) break;
      }
      doors.push(this.addDoor(kit, root, w, d, wallBase, pick?.side || doorSide, kind, rand, pick?.along));
    } else doors.push(this.addDoor(kit, root, w, d, wallBase, doorSide, kind, rand));
    const door = doors[0];

    // ---- windows ----
    const shutter = SHUTTER_TINTS[Math.floor(rand() * SHUTTER_TINTS.length)];
    const groundWindows = []; // ground-floor windows {x, z} in the main block's frame, for the interior
    if (kind !== 'shed') {
      for (let lvl = 0; lvl < levels; lvl++) {
        const wy = wallBase + lvl * storeyH + storeyH * 0.55;
        for (const s of [1, -1]) {
          this.windowRow(kit, root, 'z', s, w, d, wy, doors, shutter, kind, rand, lvl === 0 ? groundWindows : null);
          if (d > 6) this.windowRow(kit, root, 'x', s, d, w, wy, doors, shutter, kind, rand, lvl === 0 ? groundWindows : null);
        }
      }
    }

    // ---- stone hall: buttresses, boulders round the foot and set in the walls ----
    if (stone) this.stoneWork(kit, root, w, d, wallBase, wallH, doors, rubbleTint, rand);

    // ---- hall extras: colonnade + banners ----
    if (kind === 'hall' && !b.part && area > 200) this.hallExtras(kit, root, w, d, wallBase, wallTop, rand, shops ? doorSide : null);

    // ---- yard life ----
    if (kind === 'house' && !shops) {
      // Yard props stay out of the wings.
      this.yardBlock = wings ? ([px, py]) => {
        const vx = px - b.c[0], vy = py - b.c[1], cb = Math.cos(b.a), sb = Math.sin(b.a);
        const u = vx * cb + vy * sb, v = vx * sb - vy * cb;
        return wings.slice(1).some(([x, z, ww, dd]) => Math.abs(u - x) < ww / 2 + 1 && Math.abs(v - z) < dd / 2 + 1);
      } : null;
      this.yard(kit, root, { ...b, c: [cx, cy], a }, w, d, gMin, doors[0].side, rand);
      this.yardBlock = null;
    }
    else if (kind === 'shed' && rand() < 0.5) P.woodpile(kit, M(root, 0, 0, -d / 2 - 0.05), Math.min(w * 0.8, 2.5), rand);

    // Lived-in ground: trampled snow around the house and a path to the street.
    this.ground.fill(this.obbPts(cx, cy, w + 3, d + 3, a), '#d3d0c8', { alpha: 0.6, blur: 3 });
    if (road && kind !== 'shed' && !b.part) {
      for (const [i, dr] of doors.entries()) {
        const doorLayout = this.toLayout(cx, cy, a, dr.out.x, dr.out.z);
        // A shop's path runs to the closest street or lane in front of its own
        // door: the street it faces may be right across a car park.
        const [fx, fy] = [doorLayout[0] - cx, doorLayout[1] - cy];
        const [nx, ny] = dr.side.axis === 'z' ? [sa * dr.side.sign, -ca * dr.side.sign] : [ca * dr.side.sign, sa * dr.side.sign];
        const ahead = (px, py) => (px - cx) * nx + (py - cy) * ny > fx * nx + fy * ny + 1;
        const lane = (shops && this.nearestRoadPoint(doorLayout[0], doorLayout[1], { point: ahead })) || road;
        this.ground.stroke([doorLayout, [lane[0], lane[1]]], 1.6, '#bfb6a8', { alpha: 0.8, blur: 1 });
        // What the inside needs to match the outside: the main block's size,
        // storeys, and where its door and ground-floor windows are.
        const dp = new THREE.Vector3(0, 0, 0).applyMatrix4(this.faceFrame(new THREE.Matrix4(), dr.side.axis, dr.side.sign, dr.along, 0, w, d));
        const room = { w, d, levels, door: { x: dp.x, z: dp.z }, windows: groundWindows, wings: wings ? wings.length - 1 : 0 };
        this.homes.push({ door: doorLayout, building: b, kind, road: [lane[0], lane[1]], shops: dr.shops || null, doorIndex: i, room, front: dr.front });
      }
    }
    if (b.name && !b.part && !b.lidarOnly) this.labels.push({ x: (b.school || b).c[0], y: (b.school || b).c[1], name: b.name });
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

  /** A hipped roof: slopes on all four sides over an eave rectangle of half size X by Z. */
  hipRoof(kit, root, X, Z, eaveY, phi, mat, tint, rand) {
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const h = Z * Math.tan(phi), ridgeY = eaveY + h, rx = Math.max(0, X - Z), Ls = Z / Math.cos(phi);
    const planes = (X, Z, rx, y0, y1) => [
      { p: [V(-X, y0, Z), V(X, y0, Z), V(rx, y1, 0), V(-rx, y1, 0)], uv: [[-X, 0], [X, 0], [rx, Ls], [-rx, Ls]] },
      { p: [V(X, y0, -Z), V(-X, y0, -Z), V(-rx, y1, 0), V(rx, y1, 0)], uv: [[-X, 0], [X, 0], [rx, Ls], [-rx, Ls]] },
      { p: [V(X, y0, Z), V(X, y0, -Z), V(rx, y1, 0)], uv: [[-Z, 0], [Z, 0], [0, Ls]] },
      { p: [V(-X, y0, -Z), V(-X, y0, Z), V(-rx, y1, 0)], uv: [[-Z, 0], [Z, 0], [0, Ls]] },
    ];
    for (const f of planes(X, Z, rx, eaveY + 0.3, ridgeY + 0.3)) kit.face(mat, f.p, f.uv, root, tint);
    // Underside, so the eaves have a soffit seen from below
    for (const f of planes(X, Z, rx, eaveY, ridgeY)) kit.face('plank', [...f.p].reverse(), [...f.uv].reverse(), root, '#5a4838');
    // Snow blanket, held back from the eaves
    const sx = X - 0.25, sz = Z - 0.25;
    for (const f of planes(sx, sz, Math.max(0, sx - sz), eaveY + 0.3 + 0.25 * Math.tan(phi) + 0.16, ridgeY + 0.46)) kit.face('snow', f.p, f.uv, root, '#ffffff');
    // Fascia boards round all four eaves
    for (const s of [1, -1]) {
      kit.box('plank', 2 * X + 0.05, 0.32, 0.06, M(root, 0, eaveY + 0.14, s * Z), '#4e3e30');
      kit.box('plank', 0.06, 0.32, 2 * Z + 0.05, M(root, s * X, eaveY + 0.14, 0), '#4e3e30');
    }
    // Snow along the ridge and down the four hips
    const cap = (a, b, w) => {
      const dir = b.clone().sub(a), len = dir.length();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.normalize());
      const m = root.clone().multiply(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
      kit.box('snow', w, 0.2, len, m, '#ffffff');
    };
    const top = ridgeY + 0.5;
    if (rx > 0.1) {
      cap(V(-rx, top, 0), V(rx, top, 0), 0.6);
      kit.cylinder('wood', 0.18, 0.18, 2 * rx + 0.3, 6, M(root, -(rx + 0.15), ridgeY + 0.36, 0, 0, 0, -Math.PI / 2), '#5e4c3c');
    }
    for (const sx2 of [1, -1]) for (const sz2 of [1, -1]) cap(V(sx2 * (X - 0.1), eaveY + 0.42, sz2 * (Z - 0.1)), V(sx2 * rx, top, 0), 0.4);
    // Icicles under every eave
    for (const s of [1, -1]) {
      this.icicles(kit, root, 2 * X, eaveY + 0.02, s * (Z - 0.08), rand);
      this.icicles(kit, M(root, 0, 0, 0, Math.PI / 2), 2 * Z, eaveY + 0.02, s * (X - 0.08), rand);
    }
    return ridgeY;
  }

  /** A small gabled dormer with a lit window, standing out of a roof slope on side s (+1/-1 in z). */
  dormer(kit, root, x, s, hd, eaveY, ridgeY, phi, slabT, woodTint, roofMat, roofTint) {
    const t = Math.tan(phi);
    const zf = s * hd * 0.5; // front face, half way up the slope
    const yRoof = (z) => ridgeY + slabT - Math.abs(z) * t;
    const y0 = yRoof(zf) - 0.05, depth = 2.4, zc = zf - (s * depth) / 2;
    const W = 1.7, H = 1.35;
    kit.box('wood', W, H + 2.2, depth, M(root, x, y0 + (H - 2.2) / 2, zc), woodTint);
    const f = M(root, x, y0, zf, s > 0 ? 0 : Math.PI);
    kit.box('glow', 0.7, 0.62, 0.06, M(f, 0, 0.72, 0.03), '#ffb866');
    for (const sx of [-1, 1]) kit.box('wood', 0.1, 0.82, 0.2, M(f, sx * 0.42, 0.72, 0.08), '#4a3a2c');
    kit.box('wood', 0.95, 0.1, 0.24, M(f, 0, 0.36, 0.1), '#4a3a2c');
    kit.box('snow', 0.9, 0.05, 0.22, M(f, 0, 0.43, 0.11), '#ffffff');
    kit.box('wood', 0.95, 0.12, 0.2, M(f, 0, 1.1, 0.08), '#4a3a2c');
    // Its own little gable roof, ridge running back into the main roof
    kit.extrude('plank', [[-W / 2, 0], [W / 2, 0], [0, W / 2]], 0.1, M(f, 0, H, 0.05), woodTint);
    for (const sx of [-1, 1]) {
      const m = M(root, x + sx * W * 0.27, y0 + H + W * 0.24, zc + s * 0.15, 0, 0, -sx * Math.PI / 4);
      kit.box(roofMat, W * 0.78, 0.12, depth + 0.4, m, roofTint);
      kit.box('snow', W * 0.7, 0.12, depth + 0.2, M(m, 0, 0.12, 0), '#ffffff');
    }
  }

  /**
   * One wing of a home's real footprint (an L arm, a garage, a bump-out): one
   * storey of the same timber on the same floor level, under its own gable
   * roof kept below the main ridge.
   */
  wing(kit, b, [x, z, ww, dd], all, o) {
    let a = b.a;
    const [cx, cy] = this.toLayout(b.c[0], b.c[1], b.a, x, z);
    // Which faces press against another wing? No windows there.
    const touching = (lx, lz) => all.some(([x2, z2, w2, d2]) => (x2 !== x || z2 !== z) && Math.abs(lx - x2) < w2 / 2 + 0.4 && Math.abs(lz - z2) < d2 / 2 + 0.4);
    const faces = [
      { axis: 'z', sign: 1, hit: touching(x, z + dd / 2) }, { axis: 'z', sign: -1, hit: touching(x, z - dd / 2) },
      { axis: 'x', sign: 1, hit: touching(x + ww / 2, z) }, { axis: 'x', sign: -1, hit: touching(x - ww / 2, z) },
    ];
    let w = ww, d = dd;
    if (w < d) {
      // Ridge along the long side: turn a quarter. Local x' = -z, z' = x.
      [w, d] = [d, w]; a += Math.PI / 2;
      for (const f of faces) {
        if (f.axis === 'z') { f.axis = 'x'; f.sign = -f.sign; } else f.axis = 'z';
      }
    }
    const ca = Math.cos(a), sa = Math.sin(a);
    const g = (lx, lz) => this.world.heightAt(cx + ca * lx + sa * lz, cy + sa * lx - ca * lz);
    const gMinW = Math.min(g(-w / 2, -d / 2), g(w / 2, -d / 2), g(w / 2, d / 2), g(-w / 2, d / 2));
    const root = mat4(cx, o.gMin, -cy, a);
    const floor = o.floorAbs - o.gMin;
    const plinthH = o.floorAbs - gMinW + 0.6;
    kit.box('stone', w + 0.3, plinthH, d + 0.3, M(root, 0, floor - plinthH / 2, 0), o.stoneTint);
    const wallH = o.storeyH;
    kit.box('wood', w, wallH, d, M(root, 0, floor + wallH / 2, 0), o.woodTint);
    if (this.joinery) this.logCorners(kit, root, w, d, floor, wallH, o.woodTint, 0.32);
    else for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) kit.box('wood', 0.3, wallH + 0.1, 0.3, M(root, (u * w) / 2, floor + wallH / 2, (v * d) / 2), '#6e5a48');

    // Roof, kept at least 0.6 m under the main ridge.
    const wallTop = floor + wallH, overhang = 0.6, slabT = 0.28;
    let phi = PITCH, rise = (d / 2) * Math.tan(phi);
    const maxRise = o.ridgeAbs - o.gMin - 0.6 - (wallTop + 0.1);
    if (rise > maxRise) { rise = Math.max(0.8, maxRise); phi = Math.atan(rise / (d / 2)); }
    const hd = d / 2 + overhang, L = hd / Math.cos(phi) + slabT * 0.6, roofLen = w + overhang * 1.6;
    const eaveY = wallTop + 0.1 - overhang * Math.tan(phi), ridgeY = wallTop + 0.1 + rise;
    for (const s of [1, -1]) {
      const slab = M(root, 0, (eaveY + ridgeY) / 2, (s * hd) / 2, 0, s * phi);
      kit.box(o.roofMat, roofLen, slabT, L, M(slab, 0, slabT / 2, 0), o.roofTint);
      kit.box('snow', roofLen - 0.1, 0.2, L * 0.9, M(slab, 0, slabT + 0.09, -s * L * 0.04), '#ffffff');
      kit.box('plank', roofLen, 0.24, 0.05, M(root, 0, eaveY - 0.02, s * (hd + 0.02)), '#4e3e30');
      this.icicles(kit, root, roofLen, eaveY, s * (hd - 0.08), o.rand);
      kit.extrude('plank', [[-d / 2, 0], [d / 2, 0], [0, rise]], 0.2, M(root, (s * w) / 2, wallTop, 0, Math.PI / 2), o.woodTint);
    }
    kit.cylinder('wood', 0.17, 0.17, roofLen + 0.2, 6, M(root, -(roofLen + 0.2) / 2, ridgeY + slabT * 0.9, 0, 0, 0, -Math.PI / 2), '#5e4c3c');
    kit.box('snow', roofLen, 0.22, 0.6, M(root, 0, ridgeY + slabT + 0.18, 0), '#ffffff');
    // Windows on the free walls
    const shutter = SHUTTER_TINTS[Math.floor(o.rand() * SHUTTER_TINTS.length)];
    const wy = floor + wallH * 0.55;
    for (const f of faces) {
      if (f.hit) continue;
      if (f.axis === 'z') this.windowRow(kit, root, 'z', f.sign, w, d, wy, [], shutter, 'house', o.rand);
      else if (d > 4) this.windowRow(kit, root, 'x', f.sign, d, w, wy, [], shutter, 'house', o.rand);
    }
    // Trampled snow round the wing too
    this.ground.fill(this.obbPts(cx, cy, w + 2.5, d + 2.5, a), '#d3d0c8', { alpha: 0.6, blur: 3 });
  }

  /** A ragged row of icicles under an eave: clusters and gaps, long ones near the middle. Own RNG, so the house itself is unchanged. */
  /**
   * Crossed log ends at the four corners. Courses alternate: on even ones the
   * long-side logs run through and stick out, on odd ones the end-wall logs do,
   * as they would with saddle notches. Five-sided stubs with an end-grain cap
   * (13 triangles each); about 84k of them village-wide, so desktop only.
   */
  logCorners(kit, root, w, d, y0, h, tint, stick) {
    const course = 0.25, r = course * 0.54, n = Math.max(1, Math.round(h / course));
    const step = h / n, end = new THREE.Color(tint).multiplyScalar(0.82).getStyle();
    this.stats.logEnds += n * 4;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      for (let i = 0; i < n; i++) {
        const y = y0 + (i + 0.5) * step, len = stick + r;
        if (i % 2 === 0) kit.cylinder('plank', r, r * 1.04, len, 5, M(root, u * (w / 2 - r), y, v * (d / 2), 0, 0, -u * Math.PI / 2), end, { detail: 'log' });
        else kit.cylinder('plank', r, r * 1.04, len, 5, M(root, u * (w / 2), y, v * (d / 2 - r), 0, v * Math.PI / 2, 0), end, { detail: 'log' });
      }
    }
  }

  /** Dressed corner stones, long and short in turn, up the corners of a stone hall. */
  quoins(kit, root, w, d, y0, h, rand) {
    const tint = QUOIN_TINTS[Math.floor(rand() * QUOIN_TINTS.length)];
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      let y = y0;
      for (let i = 0; y < y0 + h - 0.2; i++) {
        const ch = Math.min(0.45 + rand() * 0.2, y0 + h - y), long = 0.9 + rand() * 0.35, short = 0.5 + rand() * 0.15;
        const [lx, lz] = i % 2 === 0 ? [long, short] : [short, long];
        kit.box('plain', lx, ch, lz, M(root, u * (w / 2 - lx / 2 + 0.08), y + ch / 2, v * (d / 2 - lz / 2 + 0.08)), tint);
        y += ch + 0.02;
      }
    }
  }

  /**
   * The rough work of a stone great hall: tapering buttresses between the
   * windows, a skirt of half-buried boulders along every wall and big ones
   * at the corners, and boulders bedded proud of the wall in the lower
   * courses. Doors are kept clear.
   */
  stoneWork(kit, root, w, d, wallBase, wallH, doors, tint, rand) {
    const sides = [{ axis: 'z', sign: 1 }, { axis: 'z', sign: -1 }, { axis: 'x', sign: 1 }, { axis: 'x', sign: -1 }];
    const nearDoor = (side, along, gap) => doors.some((dr) => dr.side.axis === side.axis && dr.side.sign === side.sign && Math.abs(along - dr.along) < dr.width / 2 + gap);
    const boulder = (m, r, out) => {
      kit.rock('plain', m, BOULDER_TINTS[Math.floor(rand() * BOULDER_TINTS.length)], rand);
      this.stats.boulders++;
      if (out > 0.35) this.circles.push(circleAt(m, r * 0.85));
    };
    for (const side of sides) {
      const span = side.axis === 'z' ? w : d;
      const frame = (along, y) => this.faceFrame(root, side.axis, side.sign, along, y, w, d);
      // Buttresses: between the window bays (same spacing as windowRow uses for halls).
      const n = Math.floor((span - 1.5) / 4.5);
      const bh = (wallH - 0.7) * 0.78;
      for (let i = 0; i < n - 1; i++) {
        const along = -((n - 1) * 4.5) / 2 + i * 4.5 + 2.25;
        if (nearDoor(side, along, 1.4)) continue;
        const f = frame(along, 0);
        // From below the ground where it stands up to three quarters of the stone.
        const foot = Math.min(P.groundOffset(f, this.groundAt, 0, 0.4), wallBase) - 0.4, top = wallBase + bh;
        kit.box('rubble', 0.95, top - foot, 0.75, M(f, 0, (top + foot) / 2, 0.36), tint);
        // Sloping capstone sheds the snow
        kit.box('stone', 1.05, 0.22, 0.95, M(f, 0, top + 0.05, 0.3, 0, 0.5), '#b4afa4');
        this.circles.push(circleAt(M(f, 0, 0, 0.4), 0.6));
      }
      // Boulders along the foot of the wall
      let along = -span / 2 + 0.8 + rand() * 0.6;
      while (along < span / 2 - 0.8) {
        const r = 0.35 + rand() * rand() * 0.75;
        if (!nearDoor(side, along, 1.0 + r)) {
          const out = 0.15 + r * 0.45;
          const f0 = frame(along, 0);
          const gy = P.groundOffset(f0, this.groundAt, 0, out);
          const m = M(f0, 0, gy + r * 0.15, out, rand() * 6).multiply(new THREE.Matrix4().makeScale(r * 1.25, r, r * 1.05));
          boulder(m, r, out);
        }
        along += r * 1.4 + 0.4 + rand() * 1.4;
      }
      // Boulders bedded in the lower courses, proud of the face
      const count = Math.round(span / 2.2);
      for (let k = 0; k < count; k++) {
        const a2 = (rand() - 0.5) * (span - 1.6), y = 0.35 + rand() * 1.0, r = 0.28 + rand() * 0.3;
        if (nearDoor(side, a2, 0.6 + r)) continue;
        const f = frame(a2, wallBase + y);
        const m = M(f, 0, 0, 0.02, 0, 0, rand() * 0.6 - 0.3).multiply(new THREE.Matrix4().makeScale(r * 1.4, r * 0.95, r * 0.55));
        kit.rock('plain', m, BOULDER_TINTS[Math.floor(rand() * BOULDER_TINTS.length)], rand, { squash: 1, jag: 0.22 });
        this.stats.boulders++;
      }
    }
    // A big boulder hunched at each corner
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const r = 0.8 + rand() * 0.5, x = u * (w / 2 + 0.25), z = v * (d / 2 + 0.25);
      const gy = P.groundOffset(root, this.groundAt, x, z);
      const m = M(root, x, gy + r * 0.2, z, rand() * 6).multiply(new THREE.Matrix4().makeScale(r * 1.2, r, r * 1.2));
      boulder(m, r, 1);
    }
    // Door jambs of big dressed stones
    for (const dr of doors) {
      const f = this.faceFrame(root, dr.side.axis, dr.side.sign, dr.along, wallBase, w, d);
      for (const s of [-1, 1]) {
        let y = 0;
        for (let i = 0; y < 3.1; i++) {
          const h = 0.5 + rand() * 0.2, wd = i % 2 ? 0.55 : 0.85;
          kit.box('plain', wd, h, 0.5, M(f, s * (dr.width / 2 + 0.2 + wd / 2), y + h / 2, 0.12), '#7a756b');
          y += h + 0.03;
        }
      }
    }
  }

  icicles(kit, root, len, y, z, rand) {
    let x = -len / 2 + 0.3 + rand() * 0.5;
    while (x < len / 2 - 0.3) {
      if (rand() < 0.35) { x += 0.6 + rand() * 1.6; continue; } // a bare stretch
      const mid = 1 - Math.abs(x) / (len / 2);
      const h = 0.12 + rand() * rand() * (0.35 + mid * 0.7);
      const r = 0.025 + h * 0.06;
      // One icicle shape, stretched to size.
      kit.cylinder('ice', 1, 0.09, 1, 4, M(root, x, y - h + 0.04, z, rand() * 2).scale(new THREE.Vector3(r, h, r)), '#dfeefa', { caps: false, detail: 'icicle' });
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
    // Deep jambs and lintel: the door sits back in its frame.
    kit.box('wood', 0.22, dh + 0.2, 0.4, M(f, -dw / 2 - 0.1, (dh + 0.2) / 2, 0.18), '#5a4636');
    kit.box('wood', 0.22, dh + 0.2, 0.4, M(f, dw / 2 + 0.1, (dh + 0.2) / 2, 0.18), '#5a4636');
    kit.box('wood', dw + 0.7, 0.3, 0.44, M(f, 0, dh + 0.2, 0.2), '#5a4636');
    kit.box('iron', 0.08, 0.08, 0.08, M(f, dw * 0.3, dh * 0.5, 0.15), '#2a2a2a');
    // Steps down from the plinth, as many as it takes to reach the ground.
    for (let i = 0; i < 14; i++) {
      const y = -0.15 - i * 0.25, z = 0.45 + i * 0.45;
      const drop = -P.groundOffset(f, this.groundAt, 0, z) + y; // step top above the ground
      const last = drop < 0.3 || i === 13;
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
    return { side, along, width: dw, out, front: { m: f, w: dw, h: dh } }; // the wall frame at the sill, +Z outward
  }

  windowRow(kit, root, axis, sign, span, depth, y, doors, shutterTint, kind, rand, record = null) {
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
      if (record) { const q = new THREE.Vector3(0, 0, 0).applyMatrix4(this.faceFrame(new THREE.Matrix4(), axis, sign, along, 0, W, D)); record.push({ x: q.x, z: q.z }); }
      kit.box('glow', ww, wh, 0.06, M(f, 0, 0, 0.04), '#ffb866');
      // A deep casing round the glass, so the window sits back in the wall.
      for (const sx of [-1, 1]) kit.box('wood', 0.13, wh + 0.16, 0.3, M(f, sx * (ww / 2 + 0.06), 0, 0.15), '#4e3c2e');
      kit.box('wood', ww + 0.4, 0.15, 0.34, M(f, 0, -wh / 2 - 0.07, 0.17), '#5a4636');
      kit.box('wood', ww + 0.45, 0.18, 0.32, M(f, 0, wh / 2 + 0.08, 0.16), '#5a4636');
      kit.box('snow', ww + 0.3, 0.06, 0.3, M(f, 0, -wh / 2 + 0.03, 0.18), '#ffffff');
      // Mullion
      kit.box('wood', 0.07, wh, 0.08, M(f, 0, 0, 0.08), '#4a3a2c');
      // Shutters, swung open
      for (const s of [-1, 1]) kit.box('plank', ww / 2 + 0.05, wh + 0.1, 0.06, M(f, s * (ww * 0.75 + 0.18), 0, 0.06), shutterTint);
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
    // Braziers either side of the front
    const front = shopSide?.axis === 'z' ? shopSide.sign : 1;
    for (const s of [1, -1]) {
      const m = M(root, s * (w / 2 + 2.5), P.groundOffset(root, this.groundAt, s * (w / 2 + 2.5), front * (d / 2 + 3.5)), front * (d / 2 + 3.5));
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
    const clear = (lay) => !this.yardBlock?.(lay);
    const ok = (lay, r) => clear(lay) && !this.ground.isBlocked(lay[0], lay[1]) && this.world.insideBoundary(lay[0], lay[1]);

    if (rand() < 0.7) {
      const s = pickSide(), span = s.axis === 'z' ? w : d;
      const len = Math.min(span * 0.6, 3.5);
      const { m, lay } = sideFrame(s, (rand() - 0.5) * (span - len) * 0.5, 0.45);
      if (clear(lay)) {
        P.woodpile(kit, M(m, 0, 0, -0.45), len, rand);
        this.circles.push({ x: lay[0], z: -lay[1], r: len / 2 });
      }
    }
    if (rand() < 0.55) {
      const s = pickSide();
      for (let i = 0; i < 1 + Math.floor(rand() * 3); i++) {
        const { m, lay } = sideFrame(s, (rand() - 0.5) * 3, 0.8 + rand() * 0.6);
        if (!clear(lay)) { rand(); continue; }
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
      if (ok(lay)) { this.perches.push(...P.fence(kit, m, span + 2, rand, this.groundAt)); this.colliders.push(boxOf(m, span + 2)); }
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
/** The longest stretch of a ridge from -half to half that keeps `gap` metres from every chimney, or null. */
export function clearSpan(half, stacks, gap = 0.9) {
  let best = null, from = -half;
  for (const x of [...stacks].sort((p, q) => p - q).concat(half + gap)) {
    const to = Math.min(half, x - gap);
    if (to - from > (best ? best[1] - best[0] : 0.5)) best = [from, to];
    from = Math.max(from, x + gap);
  }
  return best;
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
