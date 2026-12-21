import * as THREE from 'three';
import { MeshKit, mat4 } from './meshkit.js';
import { Collision } from './collision.js';
import { mulberry32 } from './data.js';
import { indoorMaterials } from './textures.js';
import { THEMES } from './businesses.js';
import { barrel, crate } from './props.js';
import { Crowd, humanParts } from '../life/rig.js';
import { humanIdle, humanSit, humanTalk, NAMES_F, NAMES_M } from '../life/life.js';

const DOOR_SWING = 1.75; // radians the front door opens into the room

// Building interiors. Each one is built on demand in its own small scene when
// you step through a door: a log-walled room sized from the real footprint,
// lit by its hearth, furnished for whoever lives or trades there, with the
// shopkeeper or household inside.

const M = (parent, x, y, z, yaw = 0, pitch = 0, roll = 0) => parent.clone().multiply(mat4(x, y, z, yaw, pitch, roll));
const WOOD = '#8a6e52', DARK = '#5e4a3a', CLOTH = ['#7a3a2a', '#3e4a5a', '#5a6a3a', '#8a7a5a', '#5a3e4a'];
const GOODS = ['#a33a2a', '#c48a2a', '#6a7a3a', '#8a6a4a', '#d8cfb8', '#4a5a6a', '#b06a3a'];
const KEEPER_LINES = {
  home: ['Come in, come in. Shut the door before the snow follows you.', 'There is stew on the hearth if you are hungry.', 'Mind the dog. He thinks every guest brought him a bone.'],
  market: ['Fresh bread this morning, and the smoked fish came in yesterday.', 'Roots, cheese, honey. Everything a long winter needs.', 'Take a basket. We restock at first light.'],
  tavern: ['Sit anywhere. The mead is warm and the bowls are full.', 'Today it is flatbread with whatever the hunters brought in.', 'Kitchen closes when the fire does.'],
  bakery: ['Rings of rye, still warm. Best with butter.', 'Up before dawn every day for this oven.'],
  sweets: ['Snow, berry syrup and a little honey. Try one.', 'Folk say it is too cold for these. Folk are wrong.'],
  apothecary: ['Willow bark for aches, juniper for a cough.', 'Tell me what ails you and I will find the jar.'],
  healer: ['Sit, sit. Let me look at you.', 'Nothing broken. Keep it warm and rest.'],
  vet: ['The old hound in the back is mending nicely.', 'Bring your goats by after the thaw for a look.'],
  bath: ['Hot stones are ready. Sweat out the winter.', 'A trim and a wash? Take a seat.'],
  wash: ['Leave your furs with me. Clean by tomorrow.', 'Snowmelt water, boiled twice. Gentle on wool.'],
  store: ['Rope, lamp oil, nails, salt. If you need it, I have it.', 'Trading or buying? Either way, take your time.'],
  counting: ['Coin in, coin out, all written in the ledger.', 'Sending silver to kin across the river? I can help.'],
  post: ['Letters out with the next rider, weather permitting.', 'Parcels on the left, letters on the right.'],
  dance: ['Come back tonight. The fiddler plays till the lamps run dry.', 'Mind the floor. Freshly waxed.'],
  nursery: ['Shh, the little ones are napping.', 'We are learning our runes today.'],
  weaver: ['Every crest in the village came off this loom.', 'Wool from the hill farms. Feel how thick it is.'],
  hall: ['Lessons in the morning, feasts at night.', 'Every child in Riverwood learned their letters at these tables.'],
};

export class Interiors {
  constructor(materials, life) {
    this.materials = indoorMaterials(materials);
    this.life = life;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#120d0a');
    this.scene.fog = new THREE.Fog('#1a120c', 14, 46);
    this.hemi = new THREE.HemisphereLight('#ffe2bf', '#4a3628', 1.2);
    this.scene.add(this.hemi);
    this.ambient = new THREE.AmbientLight('#8a6a52', 0.6);
    this.shadows = true; // the hearth casts shadows; main turns this off on phones
    this.materials.window = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: true });
    this.scene.add(this.ambient);
    this.crowd = new Crowd(this.scene, humanParts(), 24, { smooth: true, shadows: false });
    this.room = null;
  }

  /**
   * Build the inside of a building and return how to stand in it.
   * @param {object} home village home ({ door, building, kind })
   * @param {object|null} info from describeBuilding (shops/school), or null for a house
   */
  enter(home, info, seed) {
    this.leave();
    const rand = mulberry32(seed);
    const b = home.building;
    const shop = !!info;
    const sections = info?.sections || [{ theme: 'home', name: '' }];
    const long = Math.max(b.w, b.d), short = Math.min(b.w, b.d);
    let W = THREE.MathUtils.clamp(long, shop ? 8 + sections.length * 3 : 7, shop ? Math.min(34, 8 + sections.length * 7) : 15);
    let D = THREE.MathUtils.clamp(short, shop ? 9 : 6, shop ? Math.min(16, 8 + sections.length * 2) : 11);
    // A home's room is its real main block, seen from its real front door,
    // with windows where the outside has them.
    const plan = !shop && home.room ? roomPlan(home.room) : null;
    if (plan) { W = plan.W; D = plan.D; }
    const H = shop || W > 12 ? 4.4 : 3.3;
    const kit = new MeshKit();
    const root = new THREE.Matrix4();
    const boxes = [];
    const lights = [];
    const people = [];
    const solid = (x, z, w, d) => boxes.push({ x, z, hx: w / 2, hz: d / 2, yaw: 0 });
    const doorX = plan ? plan.doorX : 0;
    const ctx = { kit, root, rand, solid, lights, people, H, W, D, doorX, plan, shop };

    this.shell(ctx);
    if (shop) {
      const n = sections.length, sw = W / n;
      sections.forEach((s, i) => {
        const x0 = -W / 2 + i * sw, x1 = x0 + sw;
        FURNISH[s.theme]?.(ctx, { x0, x1, z0: -D / 2, z1: D / 2 - 2 });
        if (n > 1) {
          // Half-height partitions between shops, open along the front aisle.
          if (i > 0) { kit.box('plank', 0.1, 1.15, D * 0.5, M(root, x0, 0.575, -D / 2 + D * 0.25), WOOD); solid(x0, -D / 2 + D * 0.25, 0.2, D * 0.5); }
        }
        // A hanging lantern over every shop
        const lx = (x0 + x1) / 2, lz = -D / 2 + D * 0.45;
        kit.box('iron', 0.03, 0.8, 0.03, M(root, lx, H - 0.4, lz), '#2e2e2e');
        kit.box('glow', 0.24, 0.32, 0.24, M(root, lx, H - 0.95, lz), '#ffc27a');
        lights.push({ pos: new THREE.Vector3(lx, H - 1.1, lz), power: 22, lantern: true });
        ctx.signs = ctx.signs || [];
        ctx.signs.push({ x: (x0 + x1) / 2, name: s.name, theme: s.theme });
      });
      // Big shops keep a storeroom behind a back partition.
      if (D >= 11 && sections.length === 1) storeroom(ctx);
    } else {
      // Homes: a bedroom at the end away from the door, if there's room for one.
      let main = { x0: -W / 2, x1: W / 2, z0: -D / 2, z1: D / 2 - 1.6 };
      if (W >= 9) {
        const bw = THREE.MathUtils.clamp(W * 0.32, 3.2, 4.6);
        const left = doorX > 0; // bedroom on the side away from the door
        const xp = left ? -W / 2 + bw : W / 2 - bw;
        partition(ctx, xp, -D / 2 + 1.6);
        FURNISH.bedroom(ctx, left ? { x0: -W / 2, x1: xp - 0.1, z0: -D / 2, z1: D / 2 } : { x0: xp + 0.1, x1: W / 2, z0: -D / 2, z1: D / 2 });
        main = left ? { ...main, x0: xp + 0.1 } : { ...main, x1: xp - 0.1 };
      }
      FURNISH.home(ctx, main);
      if ((plan?.levels || 1) >= 2) stairs(ctx, main);
      clutter(ctx, main);
    }
    // Light through the windows: daylight by day, dark panes at night (see update).
    for (const wdw of plan?.windows || defaultWindows(W, D)) windowOpening(ctx, wdw);

    const group = kit.build(this.materials, { castShadow: this.shadows, receiveShadow: this.shadows });
    for (const s of ctx.signs || []) group.add(sign(s.name, s.x, Math.min(H - 0.7, 3.1), -D / 2 + 0.18));
    const ordered = [...lights.filter((l) => l.fire), ...lights.filter((l) => l.lantern), ...lights.filter((l) => !l.fire && !l.lantern)].slice(0, 7);
    this.lightObjs = ordered.map((l, i) => {
      const p = new THREE.PointLight(l.color || '#ffae5c', (l.power || 30) * 3.2, 22, 1.6);
      p.position.copy(l.pos);
      // The main fire throws real shadows (furniture, people) across the room.
      if (i === 0 && l.fire && this.shadows) { p.castShadow = true; p.shadow.mapSize.set(512, 512); p.shadow.bias = -0.002; p.shadow.normalBias = 0.05; p.shadow.radius = 4; p.shadow.camera.near = 0.2; }
      group.add(p);
      return { light: p, base: p.intensity, seed: rand() * 10, fire: !!l.fire };
    });
    // Cool daylight spilling in at each window wall; scaled by the hour in update().
    this.daylights = [];
    for (const wdw of (plan?.windows || defaultWindows(W, D)).slice(0, 4)) {
      const p = new THREE.PointLight('#c4d4e8', 26, 9, 1.6);
      p.position.set(wdw.x * 0.8, H * 0.6, wdw.z * 0.8);
      group.add(p);
      this.daylights.push(p);
    }
    // The front door on its hinge: it starts open (you just came through) and swings shut.
    const leafKit = new MeshKit(), gap = 1.4;
    leafKit.box('plank', gap, 2.3, 0.1, mat4(gap / 2, 1.15, 0), '#6a4e38');
    for (const y of [0.5, 1.7]) leafKit.box('iron', gap - 0.1, 0.07, 0.03, mat4(gap / 2 + 0.05, y, -0.06), '#2e2e2e');
    leafKit.cylinder('iron', 0.08, 0.08, 0.02, 8, mat4(gap - 0.25, 1.1, -0.07, 0, -Math.PI / 2), '#2e2e2e', { caps: false });
    const pivot = new THREE.Group();
    pivot.position.set(doorX - gap / 2, 0, D / 2 + 0.1);
    pivot.add(leafKit.build(this.materials, { castShadow: this.shadows, receiveShadow: this.shadows }));
    group.add(pivot);
    this.door = { pivot, open: 1, target: 0 };
    pivot.rotation.y = DOOR_SWING;
    this.scene.add(group);

    // Household or shopkeepers
    this.agents = people.map((p, i) => {
      const a = { pos: new THREE.Vector3(p.x, 0, p.z), yaw: p.yaw, size: p.kid ? 0.68 : 0.96 + rand() * 0.1, colors: [], pose: {}, hidden: new Set(), seed: rand() * 100, state: p.state, theme: p.theme };
      this.life.dress(a, rand, p.kid ? 'kid' : p.state === 'sit' ? 'sitter' : 'villager');
      a.hidden.add('cloak');
      a.role = p.role || a.role;
      if (p.state === 'sit') a.pos.y = (p.seat ?? 0.45) + 0.09 - 0.95 * a.size;
      a.index = i;
      return a;
    });

    const collision = new Collision(boxes, []);
    this.room = { group, W, D, H, door: [doorX, D / 2 - 0.4], hearths: lights.filter((l) => l.fire).map((l) => l.pos), title: info?.title, home };
    return {
      space: { groundAt: () => 0, collision, fogWall: false },
      spawn: [doorX, -(D / 2 - 1.8)],
      facing: 0,
    };
  }

  /** Swing the front door open (on the way out). Resolves once it is mostly open. */
  openDoor() {
    if (!this.door) return Promise.resolve();
    this.door.target = 1;
    return new Promise((r) => setTimeout(r, 320));
  }

  leave() {
    if (!this.room) return;
    this.door = null;
    this.scene.remove(this.room.group);
    // Only the shop signs own their paint. Everything else shares its textures with the
    // village outside, whose canvases are gone (see memory.js), so they can't be sent again.
    this.room.group.traverse((o) => {
      o.geometry?.dispose();
      if (o.userData.ownPaint) { o.material.map.dispose(); o.material.dispose(); }
    });
    this.room = null;
    this.agents = [];
    this.crowd.draw([]);
  }

  /** True when standing by the way out and facing it. */
  nearDoor(pos, forward) {
    if (!this.room) return false;
    if (forward && forward.z < 0.3) return false;
    return Math.hypot(pos.x - this.room.door[0], pos.z - this.room.door[1]) < 1.9;
  }

  /** The person you're facing inside, if any. */
  talkTarget(cam, dir) {
    let best = null, bestD = 3.2;
    for (const a of this.agents || []) {
      const dx = a.pos.x - cam.x, dz = a.pos.z - cam.z, d = Math.hypot(dx, dz);
      if (d > bestD || d < 0.1) continue;
      if ((dx * dir.x + dz * dir.z) / d < 0.75) continue;
      best = a; bestD = d;
    }
    return best;
  }

  greet(a) {
    a.listening = 6;
    const lines = KEEPER_LINES[a.theme] || KEEPER_LINES.home;
    return lines[Math.floor(Math.random() * lines.length)];
  }

  roleLabel(a) {
    if (a.theme === 'home') return a.role === 'kid' ? 'Child' : 'Householder';
    return a.state === 'sit' ? 'Customer' : 'Keeper';
  }

  /** Distance from a point to the nearest hearth, for the fire crackle. */
  fireDistance(pos) {
    let d = Infinity;
    for (const h of this.room?.hearths || []) d = Math.min(d, Math.hypot(h.x - pos.x, h.z - pos.z));
    return d;
  }

  update(dt, t, cam, hour = 12) {
    if (!this.room) return;
    // The door swings with a little ease-out, like a heavy leaf on iron hinges.
    if (this.door) {
      const d = this.door, step = dt / 0.45;
      d.open = d.target > d.open ? Math.min(d.target, d.open + step) : Math.max(d.target, d.open - step);
      const e = d.target > 0.5 ? 1 - (1 - d.open) ** 2 : d.open ** 2;
      d.pivot.rotation.y = DOOR_SWING * e;
    }
    // Fires flicker; lanterns barely do.
    for (const l of this.lightObjs) {
      const k = l.fire ? 0.82 + Math.sin(t * 9 + l.seed) * 0.08 + Math.sin(t * 23 + l.seed * 3) * 0.06 + Math.sin(t * 2.3 + l.seed) * 0.04 : 0.97 + Math.sin(t * 5 + l.seed) * 0.02;
      l.light.intensity = l.base * k;
    }
    // Daylight through the windows: bright at midday, gone at night.
    const day = THREE.MathUtils.clamp(Math.sin(((hour - 6.5) / 11) * Math.PI), 0, 1);
    for (const p of this.daylights || []) p.intensity = 26 * day;
    this.materials.window.color.setRGB(0.12 + 0.95 * day, 0.14 + 0.95 * day, 0.2 + 0.9 * day);
    this.ambient.intensity = 0.55 + 0.35 * day;
    this.hemi.intensity = 1.0 + 0.6 * day;
    for (const a of this.agents) {
      if (a.listening > 0) {
        a.listening -= dt;
        const want = Math.atan2(cam.x - a.pos.x, cam.z - a.pos.z);
        a.yaw += THREE.MathUtils.clamp(((want - a.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI, -dt * 4, dt * 4);
      }
      if (a.state === 'sit') humanSit(a.pose, t, a.seed);
      else if ((t * 0.3 + a.seed) % 2 < 0.8 || a.listening > 0) humanTalk(a.pose, t, a.seed);
      else humanIdle(a.pose, t, a.seed);
    }
    this.crowd.draw(this.agents);
  }

  // ------------------------------------------------------------ the room
  shell({ kit, root, solid, W, D, H, rand, doorX = 0 }) {
    // Floor boards, log walls, beams and posts. The door is in the +Z wall.
    kit.box('plank', W, 0.1, D, M(root, 0, -0.05, 0), '#7a6048', { skipBottom: true });
    const wall = (x, z, w, d) => { kit.box('wood', w, H, d, M(root, x, H / 2, z), '#8a6c50'); solid(x, z, w, d); };
    wall(0, -D / 2 - 0.15, W + 0.6, 0.3);
    wall(-W / 2 - 0.15, 0, 0.3, D);
    wall(W / 2 + 0.15, 0, 0.3, D);
    const gap = 1.4;
    const lw = doorX - gap / 2 + W / 2, rw = W / 2 - doorX - gap / 2;
    if (lw > 0.05) wall(-W / 2 + lw / 2, D / 2 + 0.15, lw, 0.3);
    if (rw > 0.05) wall(W / 2 - rw / 2, D / 2 + 0.15, rw, 0.3);
    // The door itself hangs on its own hinge (built in enter()) so it can swing.
    kit.box('plank', gap + 0.2, 0.08, 0.3, M(root, doorX, 0.04, D / 2 + 0.1), '#4e3a2a'); // threshold
    kit.box('wood', gap + 0.4, H - 2.3, 0.32, M(root, doorX, 2.3 + (H - 2.3) / 2, D / 2 + 0.15), '#7e6248');
    solid(doorX, D / 2 + 0.3, gap, 0.2);
    // A darker, worn track in the boards from the door into the room.
    kit.box('plain', 1.1, 0.012, D * 0.55, M(root, doorX * 0.8, 0.006, D / 2 - D * 0.28), '#5a4434');
    // Ceiling and beams
    kit.box('plank', W + 0.6, 0.12, D + 0.6, M(root, 0, H + 0.06, 0), '#5a4636');
    for (let x = -W / 2 + 1.5; x < W / 2; x += 2.4) kit.box('wood', 0.26, 0.3, D, M(root, x, H - 0.15, 0), DARK);
    kit.box('wood', W, 0.34, 0.34, M(root, 0, H - 0.3, 0), '#4e3c2e');
    // Posts down the middle of long rooms
    if (D > 8) for (let x = -W / 2 + 4; x < W / 2 - 3; x += 6) { kit.box('wood', 0.34, H, 0.34, M(root, x, H / 2, -0.6), DARK); solid(x, -0.6, 0.4, 0.4); }
    // Rugs on the floor
    for (let i = 0; i < Math.max(1, Math.floor(W / 9)); i++) kit.box('cloth', 2.2 + rand(), 0.02, 1.4 + rand() * 0.6, M(root, -W / 2 + (i + 0.5) * (W / Math.max(1, Math.floor(W / 9))), 0.01, D * 0.12, rand() * 0.2), CLOTH[Math.floor(rand() * CLOTH.length)]);
  }
}

// ------------------------------------------------------------ furniture
function hearth(ctx, x, z, big = false) {
  const { kit, root, solid, lights } = ctx;
  const r = big ? 1.1 : 0.8;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    kit.box('stone', 0.36, 0.26, 0.3, M(root, x + Math.cos(a) * r, 0.13, z + Math.sin(a) * r, -a), '#8d8a84');
  }
  for (let i = 0; i < 4; i++) kit.cylinder('wood', 0.07, 0.08, r * 1.1, 5, M(root, x, 0.05, z, i * 0.8, 0, 1.15), '#3a2c22');
  for (let i = 0; i < 5; i++) kit.box('glow', 0.14, 0.3 + (i % 3) * 0.18, 0.14, M(root, x + Math.cos(i * 1.3) * 0.18, 0.25, z + Math.sin(i * 1.3) * 0.18, i), i % 2 ? '#ffb35c' : '#ff8a3a');
  // A pot hanging on a tripod
  for (let i = 0; i < 3; i++) kit.box('iron', 0.04, 1.7, 0.04, M(root, x + Math.cos(i * 2.1) * 0.6, 0.8, z + Math.sin(i * 2.1) * 0.6, -i * 2.1, 0, 0.32), '#2e2a26');
  kit.cylinder('iron', 0.2, 0.25, 0.3, 10, M(root, x, 0.6, z), '#2a2622');
  solid(x, z, r * 2 + 0.3, r * 2 + 0.3);
  lights.push({ pos: new THREE.Vector3(x, 0.9, z), fire: true, power: big ? 55 : 38 });
}

function table(ctx, x, z, w, d, { benches = true, rot = 0 } = {}) {
  const { kit, root, solid } = ctx;
  const m = M(root, x, 0, z, rot);
  kit.box('plank', w, 0.08, d, M(m, 0, 0.78, 0), '#9a7c5c');
  for (const [lx, lz] of [[w / 2 - 0.15, d / 2 - 0.12], [-w / 2 + 0.15, d / 2 - 0.12], [w / 2 - 0.15, -d / 2 + 0.12], [-w / 2 + 0.15, -d / 2 + 0.12]]) kit.box('plank', 0.1, 0.76, 0.1, M(m, lx, 0.38, lz), DARK);
  if (benches) for (const s of [-1, 1]) { kit.box('plank', w, 0.07, 0.32, M(m, 0, 0.45, s * (d / 2 + 0.35)), '#8a6e52'); for (const lx of [-w / 2 + 0.2, w / 2 - 0.2]) kit.box('plank', 0.08, 0.44, 0.28, M(m, lx, 0.22, s * (d / 2 + 0.35)), DARK); }
  // Bowls, cups and a candle
  for (let i = 0; i < Math.floor(w / 0.7); i++) {
    const lx = -w / 2 + 0.4 + i * 0.7;
    kit.cylinder('plank', 0.09, 0.07, 0.06, 8, M(m, lx, 0.82, (i % 2 ? 1 : -1) * d * 0.25), '#7a5a3c');
    if (ctx.rand() < 0.5) kit.cylinder('iron', 0.04, 0.04, 0.12, 6, M(m, lx + 0.2, 0.82, (i % 2 ? -1 : 1) * d * 0.25), '#8a8a86');
  }
  kit.cylinder('plain', 0.035, 0.035, 0.18, 6, M(m, 0, 0.82, 0), '#efe6d0');
  kit.box('glow', 0.03, 0.06, 0.03, M(m, 0, 1.03, 0), '#ffc070');
  const ext = benches ? d + 1.1 : d;
  const c = Math.abs(Math.cos(rot)) > 0.5;
  solid(x, z, c ? w : ext, c ? ext : w);
}

function bed(ctx, x, z, rot = 0) {
  const { kit, root, solid, rand } = ctx;
  const m = M(root, x, 0, z, rot);
  kit.box('plank', 1.2, 0.4, 2.1, M(m, 0, 0.2, 0), WOOD);
  kit.box('cloth', 1.15, 0.16, 1.9, M(m, 0, 0.48, 0.05), '#d8ccb4');
  kit.box('cloth', 1.25, 0.12, 1.3, M(m, 0, 0.58, 0.35), ['#8a7a68', '#6a5a4a', '#a49884'][Math.floor(rand() * 3)]);
  kit.box('cloth', 0.7, 0.14, 0.35, M(m, 0, 0.6, -0.75), '#e8e0d0');
  kit.box('plank', 1.3, 0.9, 0.12, M(m, 0, 0.45, -1.06), DARK);
  const c = Math.abs(Math.cos(rot)) > 0.5;
  solid(x, z, c ? 1.3 : 2.2, c ? 2.2 : 1.3);
}

/** Shelf against a wall, facing +Z when rot = 0, filled with `item` coloured goods. */
function shelf(ctx, x, z, rot = 0, { w = 2, h = 2, item = 'jar' } = {}) {
  const { kit, root, solid, rand } = ctx;
  const m = M(root, x, 0, z, rot);
  for (const lx of [-w / 2, w / 2]) kit.box('plank', 0.08, h, 0.45, M(m, lx, h / 2, 0), DARK);
  for (let y = 0.3; y < h; y += 0.5) {
    kit.box('plank', w, 0.05, 0.45, M(m, 0, y, 0), WOOD);
    for (let i = 0; i < Math.floor(w / 0.28); i++) {
      if (rand() < 0.2) continue;
      const lx = -w / 2 + 0.2 + i * 0.28, col = GOODS[Math.floor(rand() * GOODS.length)];
      if (item === 'jar') kit.cylinder('plain', 0.07, 0.08, 0.18 + rand() * 0.1, 7, M(m, lx, y + 0.03, 0.02), col);
      else if (item === 'cloth') kit.box('cloth', 0.24, 0.16, 0.38, M(m, lx, y + 0.11, 0), CLOTH[Math.floor(rand() * CLOTH.length)]);
      else if (item === 'bread') kit.cylinder('plain', 0.11, 0.11, 0.08, 8, M(m, lx, y + 0.05, 0, 0, Math.PI / 2), '#b07a3a');
      else if (item === 'scroll') kit.cylinder('plain', 0.05, 0.05, 0.36, 6, M(m, lx, y + 0.08, 0.18, 0, Math.PI / 2), '#e0d4b0');
      else kit.box('plank', 0.22, 0.2 + rand() * 0.12, 0.3, M(m, lx, y + 0.13, 0), col);
    }
  }
  const c = Math.abs(Math.cos(rot)) > 0.5;
  solid(x, z, c ? w : 0.5, c ? 0.5 : w);
}

function counter(ctx, x, z, w, { goods = true } = {}) {
  const { kit, root, solid, rand } = ctx;
  kit.box('plank', w, 1.0, 0.7, M(root, x, 0.5, z), '#8a6c4e');
  kit.box('plank', w + 0.1, 0.06, 0.8, M(root, x, 1.03, z), '#a0805e');
  if (goods) for (let i = 0; i < Math.floor(w / 0.5); i++) kit.box('plain', 0.24, 0.16 + rand() * 0.1, 0.22, M(root, x - w / 2 + 0.3 + i * 0.5, 1.14, z, rand()), GOODS[Math.floor(rand() * GOODS.length)]);
  solid(x, z, w, 0.8);
}

function keeper(ctx, x, z, theme, { yaw = 0, state = 'stand' } = {}) {
  ctx.people.push({ x, z, yaw, state, theme });
}

function stools(ctx, x, z) {
  ctx.kit.cylinder('plank', 0.2, 0.2, 0.05, 8, M(ctx.root, x, 0.45, z), WOOD);
  for (let i = 0; i < 3; i++) ctx.kit.box('plank', 0.04, 0.45, 0.04, M(ctx.root, x + Math.cos(i * 2.1) * 0.13, 0.22, z + Math.sin(i * 2.1) * 0.13), DARK);
}

function herbs(ctx, x0, x1, z) {
  for (let x = x0; x < x1; x += 0.35) {
    const h = 0.25 + ctx.rand() * 0.25;
    ctx.kit.box('thatch', 0.12, h, 0.12, M(ctx.root, x, ctx.H - 0.45 - h / 2, z), ['#6a7a3a', '#8a8a4a', '#5a6a3a', '#9a7a4a'][Math.floor(ctx.rand() * 4)]);
  }
}

function barrels(ctx, x, z, n = 3) {
  for (let i = 0; i < n; i++) { barrel(ctx.kit, M(ctx.root, x + (i % 2) * 0.7, 0, z + Math.floor(i / 2) * 0.7), ctx.rand); }
  ctx.solid(x + 0.35, z + 0.35 * Math.floor((n - 1) / 2), 1.4, 0.7 * Math.ceil(n / 2) + 0.2);
}

// ------------------------------------------------------------ room plan
/**
 * Map a home's main block (from the village) into room coordinates: the front
 * door's wall is +Z, x runs along it. Windows become {x, z, wall} on the
 * matching inside walls. Pure, so it can be tested.
 */
export function roomPlan(room) {
  const { w, d, door } = room;
  const onZ = Math.abs(door.z) / (d / 2) >= Math.abs(door.x) / (w / 2);
  const ez = onZ ? [0, Math.sign(door.z) || 1] : [Math.sign(door.x) || 1, 0];
  const ex = [ez[1], -ez[0]];
  const spanX = Math.abs(ex[0]) * w + Math.abs(ex[1]) * d, spanZ = Math.abs(ez[0]) * w + Math.abs(ez[1]) * d;
  const W = THREE.MathUtils.clamp(spanX - 0.5, 5.5, 20), D = THREE.MathUtils.clamp(spanZ - 0.5, 5, 14);
  const toRoom = (p) => [p.x * ex[0] + p.z * ex[1], p.x * ez[0] + p.z * ez[1]];
  const [dx] = toRoom(door);
  const doorX = THREE.MathUtils.clamp(dx, -W / 2 + 1.1, W / 2 - 1.1);
  const windows = [];
  for (const p of room.windows || []) {
    const [x, z] = toRoom(p);
    if (Math.abs(z) > spanZ / 2 - 0.3) {
      const wx = THREE.MathUtils.clamp(x, -W / 2 + 0.7, W / 2 - 0.7);
      if (z > 0 && Math.abs(wx - doorX) < 1.3) continue; // that window is beside the door outside; keep the doorway clear
      windows.push({ x: wx, z: Math.sign(z) * D / 2, wall: z > 0 ? 'front' : 'back' });
    } else windows.push({ x: Math.sign(x) * W / 2, z: THREE.MathUtils.clamp(z, -D / 2 + 0.7, D / 2 - 0.7), wall: x > 0 ? 'right' : 'left' });
  }
  // Big buildings squeeze many outside windows onto one room wall: keep them at least 1.6 m apart.
  const kept = [];
  for (const w of windows) {
    if (!kept.some((k) => k.wall === w.wall && Math.hypot(k.x - w.x, k.z - w.z) < 1.6)) kept.push(w);
  }
  return { W, D, doorX, windows: kept, levels: room.levels || 1 };
}

/** Shops (and homes from before plans existed): windows evenly along the side and front walls. */
function defaultWindows(W, D) {
  const out = [];
  for (let x = -W / 2 + 2.5; x < W / 2 - 1.5; x += 4.5) if (Math.abs(x) >= 1.8) out.push({ x, z: D / 2, wall: 'front' });
  for (let z = -D / 2 + 2.5; z < D / 2 - 2; z += 4) for (const s of [-1, 1]) out.push({ x: s * W / 2, z, wall: s > 0 ? 'right' : 'left' });
  return out;
}

/** A window set into the log wall: deep reveal, sill and a pane lit by the sky. */
function windowOpening(ctx, { x, z, wall }) {
  const { kit, root, H } = ctx;
  const yaw = { front: Math.PI, back: 0, left: Math.PI / 2, right: -Math.PI / 2 }[wall];
  const f = M(root, x, H * 0.55, z, yaw); // +Z of f points into the room
  kit.box('window', 0.8, 0.65, 0.04, M(f, 0, 0, -0.02), '#dfe8f2');
  for (const s of [-1, 1]) kit.box('wood', 0.1, 0.8, 0.3, M(f, s * 0.45, 0, 0.1), DARK);
  kit.box('wood', 1.0, 0.1, 0.3, M(f, 0, 0.38, 0.1), DARK);
  kit.box('plank', 1.0, 0.07, 0.36, M(f, 0, -0.38, 0.14), WOOD);
  kit.box('wood', 0.05, 0.65, 0.05, M(f, 0, 0, 0.0), DARK);
  // Something on most sills: a candle, a jar or a little carving
  if (ctx.rand() < 0.6) kit.cylinder('plain', 0.05, 0.06, 0.12 + ctx.rand() * 0.1, 6, M(f, (ctx.rand() - 0.5) * 0.5, -0.34, 0.16), GOODS[Math.floor(ctx.rand() * GOODS.length)]);
}

/** An inner log wall across the room at x, with a doorway centred on doorZ. */
function partition(ctx, x, doorZ) {
  const { kit, root, solid, D, H } = ctx;
  const gap = 1.1;
  const a0 = -D / 2, a1 = doorZ - gap / 2, b0 = doorZ + gap / 2, b1 = D / 2;
  for (const [z0, z1] of [[a0, a1], [b0, b1]]) {
    if (z1 - z0 < 0.05) continue;
    kit.box('wood', 0.22, H, z1 - z0, M(root, x, H / 2, (z0 + z1) / 2), '#86684c');
    solid(x, (z0 + z1) / 2, 0.24, z1 - z0);
  }
  kit.box('wood', 0.26, H - 2.15, gap + 0.3, M(root, x, 2.15 + (H - 2.15) / 2, doorZ), '#6e5440');
  for (const s of [-1, 1]) kit.box('wood', 0.28, 2.2, 0.14, M(root, x, 1.1, doorZ + s * (gap / 2 + 0.07)), DARK);
}

/** A steep stair against the back wall up to a hatch in the ceiling (the upper floor). */
function stairs(ctx, r) {
  const { kit, root, solid, H } = ctx;
  const n = Math.ceil(H / 0.24), run = 0.26, x0 = r.x1 - 0.6 - n * run, z = r.z0 + 0.55;
  if (x0 < r.x0 + 1) return;
  for (let i = 0; i < n; i++) kit.box('plank', run + 0.04, 0.06, 0.9, M(root, x0 + i * run, (i + 1) * 0.24 - 0.03, z), '#9a7c5c');
  for (const s of [0, 1]) kit.box('wood', n * run + 0.3, 0.1, 0.06, M(root, x0 + (n * run) / 2, H / 2, z + (s ? 0.47 : -0.47), 0, 0, -Math.atan2(H, n * run)), DARK);
  kit.box('plain', 1.0, 0.02, 1.0, M(root, r.x1 - 1.0, H - 0.01, z), '#120d0a');
  solid(x0 + (n * run) / 2, z, n * run + 0.2, 1.0);
}

/** The lived-in mess: furs on the walls, tools on hooks, food out, firewood, soot. */
function clutter(ctx, r) {
  const { kit, root, rand, H, lights } = ctx;
  // Pelts hung on the back wall
  for (let i = 0; i < 2; i++) kit.box('cloth', 0.9, 1.1, 0.04, M(root, r.x0 + 1.2 + i * 1.3 + rand() * 0.3, 1.9, r.z0 + 0.04, 0, 0, (rand() - 0.5) * 0.2), ['#7a5a3c', '#5a4a3a', '#a08868'][Math.floor(rand() * 3)]);
  // Tools on hooks by the door: an axe, a shovel, a coil of rope
  const tx = r.x1 - 0.25;
  kit.box('plank', 0.08, 1.0, 0.05, M(root, tx, 1.2, r.z1 - 0.4, 0, 0, 0.15), '#6a5444');
  kit.box('iron', 0.04, 0.16, 0.2, M(root, tx, 1.65, r.z1 - 0.32), '#8a8e94');
  kit.box('plank', 0.06, 1.3, 0.05, M(root, tx, 0.75, r.z1 - 0.9, 0, 0, -0.1), '#7a6450');
  kit.box('plank', 0.3, 0.3, 0.04, M(root, tx, 0.2, r.z1 - 0.95), '#7a6450');
  kit.cylinder('thatch', 0.2, 0.2, 0.1, 10, M(root, tx - 0.02, 1.5, r.z1 - 1.4, 0, 0, Math.PI / 2), '#b49a6a');
  // Food on the table: bread, cheese, a joint, apples
  const cx = (r.x0 + r.x1) / 2;
  for (let i = 0; i < 4; i++) kit.cylinder('plain', 0.05 + rand() * 0.05, 0.06, 0.05 + rand() * 0.06, 7, M(root, r.x1 - 1.9 + (rand() - 0.5) * 0.4, 0.82, (r.z0 + r.z1) / 2 + 0.1 + (rand() - 0.5) * 1.2), ['#b07a3a', '#e0c070', '#8a3a2a', '#a03028'][i]);
  // Firewood stacked by the hearth
  for (let i = 0; i < 9; i++) kit.cylinder('wood', 0.07, 0.07, 0.6, 6, M(root, cx - 1.9 + (i % 3) * 0.15, 0.07 + Math.floor(i / 3) * 0.13, (r.z0 + r.z1) / 2 - 0.9, 0, Math.PI / 2, 0), '#6e5440');
  ctx.solid(cx - 1.75, (r.z0 + r.z1) / 2 - 0.9, 0.6, 0.7);
  // Soot on the ceiling above the hearth
  kit.box('plain', 2.2, 0.01, 2.2, M(root, cx, H - 0.005, (r.z0 + r.z1) / 2 - 0.3), '#1a1410');
  // A candle on a shelf bracket by the bed side
  kit.cylinder('plain', 0.03, 0.03, 0.14, 6, M(root, r.x0 + 0.3, 1.25, (r.z0 + r.z1) / 2), '#efe6d0');
  kit.box('glow', 0.025, 0.05, 0.025, M(root, r.x0 + 0.3, 1.43, (r.z0 + r.z1) / 2), '#ffc070');
  lights.push({ pos: new THREE.Vector3(r.x0 + 0.5, 1.5, (r.z0 + r.z1) / 2), power: 5, color: '#ffbb70' });
}

/** A storeroom behind a partition across the back of a big shop. */
function storeroom(ctx) {
  const { kit, root, solid, W, D, H, rand } = ctx;
  const z = -D / 2 + 2.6, gap = 1.2;
  for (const [x0, x1] of [[-W / 2, -gap / 2 - 1.5], [gap / 2 - 1.5, W / 2]]) {
    kit.box('plank', x1 - x0, H, 0.15, M(root, (x0 + x1) / 2, H / 2, z), '#7a6048');
    solid((x0 + x1) / 2, z, x1 - x0, 0.2);
  }
  kit.box('plank', gap + 0.3, H - 2.2, 0.17, M(root, -1.5, 2.2 + (H - 2.2) / 2, z), '#6a5040');
  for (let i = 0; i < Math.floor(W / 1.6); i++) {
    const x = -W / 2 + 0.8 + i * 1.6;
    if (Math.abs(x + 1.5) < 1.2) continue;
    crate(kit, M(root, x, 0, -D / 2 + 0.7), rand);
    if (rand() < 0.6) crate(kit, M(root, x, 0.62, -D / 2 + 0.7, rand()), rand);
  }
  solid(0, -D / 2 + 0.7, W, 0.9);
  ctx.lights.push({ pos: new THREE.Vector3(0, H - 1, -D / 2 + 1.3), power: 6, color: '#ffc27a' });
}

// Each furnisher fills a section rect {x0, x1, z0 (back wall), z1 (front)}.
const FURNISH = {
  bedroom(ctx, r) {
    const { kit, root, rand } = ctx;
    const w = r.x1 - r.x0;
    bed(ctx, r.x0 + 0.85, r.z0 + 1.25);
    if (w > 3.4) bed(ctx, r.x1 - 0.85, r.z0 + 1.25);
    // Chest, a stool with folded clothes, a rug, a basin, a candle
    kit.box('plank', 1.0, 0.5, 0.55, M(root, (r.x0 + r.x1) / 2, 0.25, r.z0 + 0.4), '#6a4a30');
    kit.box('iron', 1.02, 0.05, 0.57, M(root, (r.x0 + r.x1) / 2, 0.42, r.z0 + 0.4), '#3a3a3a');
    ctx.solid((r.x0 + r.x1) / 2, r.z0 + 0.4, 1.0, 0.6);
    kit.box('cloth', w - 0.8, 0.02, 1.6, M(root, (r.x0 + r.x1) / 2, 0.01, (r.z0 + r.z1) / 2 + 0.6), CLOTH[Math.floor(rand() * CLOTH.length)]);
    stools(ctx, r.x1 - 0.5, r.z1 - 1.0);
    kit.box('cloth', 0.35, 0.12, 0.3, M(root, r.x1 - 0.5, 0.53, r.z1 - 1.0), '#c8bca4');
    kit.cylinder('plank', 0.25, 0.2, 0.15, 10, M(root, r.x0 + 0.5, 0.75, r.z1 - 0.6), '#8a6a4a');
    kit.box('plank', 0.6, 0.75, 0.5, M(root, r.x0 + 0.5, 0.37, r.z1 - 0.6), DARK);
    ctx.solid(r.x0 + 0.5, r.z1 - 0.6, 0.6, 0.5);
    kit.cylinder('plain', 0.03, 0.03, 0.14, 6, M(root, (r.x0 + r.x1) / 2 + 0.3, 0.5, r.z0 + 0.4), '#efe6d0');
    kit.box('glow', 0.025, 0.05, 0.025, M(root, (r.x0 + r.x1) / 2 + 0.3, 0.6, r.z0 + 0.4), '#ffc070');
    ctx.lights.push({ pos: new THREE.Vector3((r.x0 + r.x1) / 2, 1.2, r.z0 + 0.9), power: 6, color: '#ffbb70' });
    ctx.hasBedroom = true;
  },
  home(ctx, r) {
    const { rand, W, D } = ctx;
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2 - 0.3;
    hearth(ctx, cx, cz);
    if (!ctx.hasBedroom) {
      bed(ctx, r.x0 + 1.0, r.z0 + 1.3);
      if (W > 9) bed(ctx, r.x0 + 2.5, r.z0 + 1.3);
    } else {
      // A kitchen corner where the beds would have been: worktop, pots, jars.
      counter(ctx, r.x0 + 1.2, r.z0 + 0.5, 1.8, { goods: false });
      for (let i = 0; i < 3; i++) ctx.kit.cylinder('iron', 0.13, 0.15, 0.18, 8, M(ctx.root, r.x0 + 0.6 + i * 0.5, 1.06, r.z0 + 0.5), '#3a3430');
      shelf(ctx, r.x0 + 1.2, r.z0 + 0.25, 0, { item: 'jar', w: 1.8, h: 1.0 });
    }
    table(ctx, r.x1 - 1.9, cz + 0.4, 1.8, 0.85, { rot: Math.PI / 2 });
    shelf(ctx, cx + 1.6, r.z0 + 0.3, 0, { item: rand() < 0.5 ? 'jar' : 'box' });
    barrels(ctx, r.x1 - 1.2, r.z0 + 0.6, 2);
    crate(ctx.kit, M(ctx.root, r.x0 + 0.6, 0, r.z1 - 0.6), rand);
    herbs(ctx, cx - 1.2, cx + 1.2, cz - 1.6);
    // A weapon rack, and a loom or spinning wheel in some homes
    ctx.kit.box('plank', 1.4, 0.08, 0.2, M(ctx.root, r.x0 + 0.15, 1.6, cz + 1.5, Math.PI / 2), DARK);
    ctx.kit.box('iron', 0.06, 1.0, 0.03, M(ctx.root, r.x0 + 0.2, 1.3, cz + 1.2, 0, 0, 0.2), '#9aa0a8');
    // A clothes chest at the foot of the bed
    ctx.kit.box('plank', 1.0, 0.5, 0.55, M(ctx.root, r.x0 + 1.0, 0.25, r.z0 + 2.75), '#6a4a30');
    ctx.kit.box('iron', 1.02, 0.05, 0.57, M(ctx.root, r.x0 + 1.0, 0.42, r.z0 + 2.75), '#3a3a3a');
    ctx.solid(r.x0 + 1.0, r.z0 + 2.75, 1.0, 0.6);
    // The household: someone by the fire, maybe a child.
    keeper(ctx, cx + 1.4, cz + 1.0, 'home', { yaw: Math.atan2(-1.4, -1.0) });
    if (rand() < 0.6) { stools(ctx, cx - 1.3, cz + 0.9); ctx.people.push({ x: cx - 1.3, z: cz + 0.9, yaw: Math.atan2(1.3, -0.9), state: 'sit', theme: 'home' }); }
    if (rand() < 0.4) ctx.people.push({ x: cx + 0.2, z: r.z1 - 0.8, yaw: Math.PI, state: 'stand', theme: 'home', kid: true, role: 'kid' });
  },
  market(ctx, r) {
    const { rand } = ctx;
    const w = r.x1 - r.x0;
    for (let x = r.x0 + 0.9; x < r.x1 - 0.6; x += 2.1) shelf(ctx, x, r.z0 + 0.3, 0, { w: 1.9, item: rand() < 0.5 ? 'bread' : 'box' });
    // Produce crates and cheese wheels on trestles down the middle
    for (let x = r.x0 + 1.5; x < r.x1 - 1; x += 3) {
      ctx.kit.box('plank', 2.2, 0.8, 1.0, M(ctx.root, x, 0.4, (r.z0 + r.z1) / 2), '#8a6c4e');
      for (let i = 0; i < 4; i++) ctx.kit.box('plain', 0.45, 0.2, 0.4, M(ctx.root, x - 0.75 + i * 0.5, 0.9, (r.z0 + r.z1) / 2, rand() * 0.3), GOODS[Math.floor(rand() * GOODS.length)]);
      ctx.kit.cylinder('plain', 0.22, 0.22, 0.12, 10, M(ctx.root, x + 0.6, 1.0, (r.z0 + r.z1) / 2 + 0.25), '#e0c070');
      ctx.solid(x, (r.z0 + r.z1) / 2, 2.2, 1.0);
    }
    // Smoked fish and sausages hanging from a rail
    for (let x = r.x0 + 0.6; x < r.x1 - 0.4; x += 0.45) ctx.kit.box('plain', 0.08, 0.5, 0.14, M(ctx.root, x, ctx.H - 1.0, r.z0 + 1.2), rand() < 0.5 ? '#8a5a2a' : '#a8784a');
    barrels(ctx, r.x1 - 1.3, r.z0 + 1.0, 2);
    counter(ctx, r.x0 + Math.min(2, w / 3), r.z1 - 1.2, 2.2);
    keeper(ctx, r.x0 + Math.min(2, w / 3), r.z1 - 0.4, 'market', { yaw: Math.PI });
  },
  tavern(ctx, r) {
    const cx = (r.x0 + r.x1) / 2;
    counter(ctx, cx, r.z0 + 1.6, Math.min(4, r.x1 - r.x0 - 1.2), { goods: false });
    barrels(ctx, r.x0 + 0.5, r.z0 + 0.5, 4);
    shelf(ctx, cx + 1.2, r.z0 + 0.3, 0, { item: 'jar', w: 1.8 });
    keeper(ctx, cx, r.z0 + 0.95, 'tavern', { yaw: 0 });
    const tz = (r.z0 + r.z1) / 2 + 1.2;
    const tw = Math.min(3.2, r.x1 - r.x0 - 1.6);
    table(ctx, cx, tz, tw, 0.9);
    ctx.people.push({ x: cx - tw / 4, z: tz + 0.8, yaw: Math.PI, state: 'sit', theme: 'tavern' });
    if (ctx.rand() < 0.7) ctx.people.push({ x: cx + tw / 4, z: tz - 0.8, yaw: 0, state: 'sit', theme: 'tavern' });
    if (r.x1 - r.x0 > 7) hearth(ctx, r.x1 - 1.4, r.z0 + 1.5);
    else ctx.lights.push({ pos: new THREE.Vector3(cx, 2.2, r.z0 + 2), power: 18 });
  },
  bakery(ctx, r) {
    const cx = (r.x0 + r.x1) / 2;
    // A domed stone oven glowing at the back
    ctx.kit.box('stone', 2.2, 1.6, 1.6, M(ctx.root, cx, 0.8, r.z0 + 1.0), '#8d8a84');
    ctx.kit.box('glow', 0.7, 0.45, 0.04, M(ctx.root, cx, 0.75, r.z0 + 1.82), '#ff9a4a');
    ctx.solid(cx, r.z0 + 1.0, 2.2, 1.6);
    ctx.lights.push({ pos: new THREE.Vector3(cx, 0.9, r.z0 + 2.2), fire: true, power: 30 });
    shelf(ctx, r.x0 + 1.1, r.z0 + 0.3, 0, { item: 'bread', w: 1.8 });
    shelf(ctx, r.x1 - 1.1, r.z0 + 0.3, 0, { item: 'bread', w: 1.8 });
    counter(ctx, cx, r.z1 - 1.4, Math.min(3, r.x1 - r.x0 - 1));
    keeper(ctx, cx, r.z1 - 2.1, 'bakery', { yaw: Math.PI });
  },
  sweets(ctx, r) {
    const cx = (r.x0 + r.x1) / 2;
    counter(ctx, cx, r.z0 + 1.5, Math.min(3, r.x1 - r.x0 - 1));
    for (let i = 0; i < 4; i++) ctx.kit.cylinder('plain', 0.12, 0.08, 0.2, 8, M(ctx.root, cx - 0.9 + i * 0.6, 1.06, r.z0 + 1.5), ['#c03040', '#3050c0', '#e0a030', '#60a040'][i]);
    shelf(ctx, cx, r.z0 + 0.3, 0, { item: 'jar', w: 2 });
    keeper(ctx, cx, r.z0 + 0.9, 'sweets');
    stools(ctx, cx - 1, r.z1 - 1.5); stools(ctx, cx + 1, r.z1 - 1.5);
  },
  apothecary(ctx, r) {
    for (let x = r.x0 + 1; x < r.x1 - 0.6; x += 2.1) shelf(ctx, x, r.z0 + 0.3, 0, { item: 'jar', w: 1.9, h: 2.4 });
    herbs(ctx, r.x0 + 0.5, r.x1 - 0.5, r.z0 + 1.4);
    const cx = (r.x0 + r.x1) / 2;
    counter(ctx, cx, r.z0 + 2.4, Math.min(3, r.x1 - r.x0 - 1));
    // A mortar and an alchemist's still on the counter
    ctx.kit.cylinder('stone', 0.14, 0.1, 0.14, 8, M(ctx.root, cx - 0.6, 1.06, r.z0 + 2.4), '#a8a49c');
    ctx.kit.cylinder('iron', 0.16, 0.2, 0.36, 8, M(ctx.root, cx + 0.6, 1.06, r.z0 + 2.4), '#8a5a3a');
    keeper(ctx, cx, r.z0 + 1.7, 'apothecary');
  },
  healer(ctx, r) {
    const w = r.x1 - r.x0;
    for (let i = 0; i < Math.max(1, Math.floor(w / 2.4)); i++) bed(ctx, r.x0 + 1.1 + i * 2.4, r.z0 + 1.3);
    herbs(ctx, r.x0 + 0.5, r.x1 - 0.5, r.z1 - 1.0);
    shelf(ctx, r.x1 - 0.3, (r.z0 + r.z1) / 2 + 0.5, -Math.PI / 2, { item: 'jar', w: 1.8 });
    keeper(ctx, (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2 + 0.8, 'healer');
    ctx.lights.push({ pos: new THREE.Vector3((r.x0 + r.x1) / 2, 2.4, (r.z0 + r.z1) / 2), power: 16 });
  },
  vet(ctx, r) {
    // Straw-bedded pens with a resting hound and a goat
    for (let i = 0; i < 2; i++) {
      const x = r.x0 + 1.4 + i * 2.6;
      if (x > r.x1 - 1) break;
      ctx.kit.box('thatch', 2.2, 0.12, 1.8, M(ctx.root, x, 0.06, r.z0 + 1.1), '#c9b07a');
      ctx.kit.box('plank', 2.4, 0.9, 0.08, M(ctx.root, x, 0.45, r.z0 + 2.05), WOOD);
      ctx.solid(x, r.z0 + 2.05, 2.4, 0.2);
    }
    herbs(ctx, r.x0 + 0.5, r.x1 - 0.5, r.z1 - 1.2);
    counter(ctx, (r.x0 + r.x1) / 2, r.z1 - 2.1, 2.2);
    keeper(ctx, (r.x0 + r.x1) / 2, r.z1 - 2.9, 'vet');
    ctx.lights.push({ pos: new THREE.Vector3((r.x0 + r.x1) / 2, 2.4, (r.z0 + r.z1) / 2), power: 14 });
  },
  bath(ctx, r) {
    const cx = (r.x0 + r.x1) / 2;
    // Tiered sauna benches and a basket of hot stones
    for (let i = 0; i < 2; i++) ctx.kit.box('plank', r.x1 - r.x0 - 0.6, 0.45 + i * 0.45, 0.7, M(ctx.root, cx, (0.45 + i * 0.45) / 2, r.z0 + 0.4 + (1 - i) * 0.7), '#a8885e');
    ctx.solid(cx, r.z0 + 0.75, r.x1 - r.x0 - 0.6, 1.5);
    ctx.kit.cylinder('iron', 0.4, 0.45, 0.6, 10, M(ctx.root, r.x1 - 1.0, 0, r.z0 + 2.4), '#3a3430');
    for (let i = 0; i < 6; i++) ctx.kit.box('stone', 0.2, 0.15, 0.2, M(ctx.root, r.x1 - 1.0 + Math.cos(i) * 0.2, 0.65, r.z0 + 2.4 + Math.sin(i) * 0.2, i), '#6a6560');
    ctx.kit.box('glow', 0.3, 0.05, 0.3, M(ctx.root, r.x1 - 1.0, 0.62, r.z0 + 2.4), '#ff7a3a');
    ctx.solid(r.x1 - 1.0, r.z0 + 2.4, 1, 1);
    ctx.lights.push({ pos: new THREE.Vector3(r.x1 - 1.0, 1.2, r.z0 + 2.4), fire: true, power: 22 });
    // A barber's chair, wash basins and a polished bronze mirror
    ctx.kit.box('plank', 0.7, 0.5, 0.7, M(ctx.root, r.x0 + 1.2, 0.25, r.z1 - 1.8), '#7a5a3a');
    ctx.kit.box('plank', 0.7, 0.8, 0.1, M(ctx.root, r.x0 + 1.2, 0.9, r.z1 - 2.15), '#7a5a3a');
    ctx.kit.box('iron', 0.6, 0.8, 0.03, M(ctx.root, r.x0 + 0.02, 1.5, r.z1 - 1.8, Math.PI / 2), '#c8a060');
    ctx.kit.cylinder('plank', 0.35, 0.3, 0.35, 10, M(ctx.root, r.x0 + 2.4, 0, r.z1 - 1.8), '#8a6a4a');
    ctx.solid(r.x0 + 1.6, r.z1 - 1.9, 2, 0.9);
    keeper(ctx, r.x0 + 1.9, r.z1 - 1.2, 'bath', { yaw: Math.PI });
  },
  wash(ctx, r) {
    for (let x = r.x0 + 1; x < r.x1 - 0.6; x += 1.8) { ctx.kit.cylinder('plank', 0.55, 0.45, 0.6, 12, M(ctx.root, x, 0, r.z0 + 1.0), '#8a6a4a'); ctx.kit.cylinder('plain', 0.5, 0.5, 0.02, 12, M(ctx.root, x, 0.55, r.z0 + 1.0), '#9fb6c2'); ctx.solid(x, r.z0 + 1.0, 1.1, 1.1); }
    // Lines of hanging cloth
    for (let x = r.x0 + 0.5; x < r.x1 - 0.4; x += 0.7) ctx.kit.box('cloth', 0.55, 0.9, 0.03, M(ctx.root, x, ctx.H - 1.3, r.z0 + 2.6), CLOTH[Math.floor(ctx.rand() * CLOTH.length)]);
    counter(ctx, (r.x0 + r.x1) / 2, r.z1 - 1.6, 2.2, { goods: false });
    keeper(ctx, (r.x0 + r.x1) / 2, r.z1 - 2.4, 'wash');
    ctx.lights.push({ pos: new THREE.Vector3((r.x0 + r.x1) / 2, 2.4, (r.z0 + r.z1) / 2), power: 14 });
  },
  store(ctx, r) {
    for (let x = r.x0 + 1; x < r.x1 - 0.6; x += 2.1) shelf(ctx, x, r.z0 + 0.3, 0, { item: 'box', w: 1.9 });
    barrels(ctx, r.x1 - 1.4, (r.z0 + r.z1) / 2, 4);
    for (let i = 0; i < 3; i++) crate(ctx.kit, M(ctx.root, r.x0 + 0.6, 0, (r.z0 + r.z1) / 2 + i * 0.8 - 0.5), ctx.rand);
    // Coils of rope and lamp-oil jugs
    for (let i = 0; i < 3; i++) ctx.kit.cylinder('thatch', 0.25, 0.25, 0.14, 10, M(ctx.root, r.x0 + 1.6, 0.07 + i * 0.15, r.z0 + 1.4), '#b49a6a');
    counter(ctx, (r.x0 + r.x1) / 2, r.z1 - 1.6, Math.min(3, r.x1 - r.x0 - 1.4));
    keeper(ctx, (r.x0 + r.x1) / 2, r.z1 - 2.4, 'store');
    ctx.lights.push({ pos: new THREE.Vector3((r.x0 + r.x1) / 2, 2.6, (r.z0 + r.z1) / 2), power: 16 });
  },
  counting(ctx, r) {
    const cx = (r.x0 + r.x1) / 2;
    counter(ctx, cx, r.z0 + 2.0, Math.min(3, r.x1 - r.x0 - 1), { goods: false });
    // Scales, a ledger and iron-bound chests of coin
    ctx.kit.box('iron', 0.5, 0.04, 0.04, M(ctx.root, cx - 0.5, 1.4, r.z0 + 2.0), '#c8a060');
    ctx.kit.box('iron', 0.04, 0.35, 0.04, M(ctx.root, cx - 0.5, 1.2, r.z0 + 2.0), '#c8a060');
    ctx.kit.box('plain', 0.4, 0.05, 0.3, M(ctx.root, cx + 0.5, 1.08, r.z0 + 2.0, 0.2), '#e0d4b0');
    for (let i = 0; i < 3; i++) { const x = r.x0 + 0.9 + i * 1.1; ctx.kit.box('plank', 0.9, 0.55, 0.6, M(ctx.root, x, 0.28, r.z0 + 0.5), '#6a4a30'); ctx.kit.box('iron', 0.92, 0.06, 0.62, M(ctx.root, x, 0.45, r.z0 + 0.5), '#3a3a3a'); }
    ctx.solid(cx, r.z0 + 0.5, r.x1 - r.x0, 0.7);
    keeper(ctx, cx, r.z0 + 1.3, 'counting');
    ctx.lights.push({ pos: new THREE.Vector3(cx, 2.4, r.z0 + 2.5), power: 16 });
  },
  post(ctx, r) {
    for (let x = r.x0 + 1; x < r.x1 - 0.6; x += 2.1) shelf(ctx, x, r.z0 + 0.3, 0, { item: 'scroll', w: 1.9, h: 2.2 });
    for (let i = 0; i < 5; i++) crate(ctx.kit, M(ctx.root, r.x1 - 0.8, 0, r.z0 + 1.2 + i * 0.8), ctx.rand);
    counter(ctx, (r.x0 + r.x1) / 2, r.z1 - 1.6, 2.4, { goods: false });
    keeper(ctx, (r.x0 + r.x1) / 2, r.z1 - 2.4, 'post');
    ctx.lights.push({ pos: new THREE.Vector3((r.x0 + r.x1) / 2, 2.4, (r.z0 + r.z1) / 2), power: 14 });
  },
  dance(ctx, r) {
    const cx = (r.x0 + r.x1) / 2;
    // An open floor with a musicians' bench, a drum and a fiddle
    ctx.kit.box('plank', 2.4, 0.4, 1.2, M(ctx.root, cx, 0.2, r.z0 + 0.7), '#8a6c4e');
    ctx.kit.cylinder('cloth', 0.35, 0.35, 0.4, 12, M(ctx.root, cx - 0.6, 0.4, r.z0 + 0.7), '#d8ccb4');
    ctx.kit.box('plank', 0.18, 0.06, 0.55, M(ctx.root, cx + 0.5, 0.45, r.z0 + 0.7, 0.4), '#7a4a2a');
    ctx.solid(cx, r.z0 + 0.7, 2.4, 1.2);
    for (const s of [-1, 1]) ctx.kit.box('plank', 0.4, 0.45, r.z1 - r.z0 - 2, M(ctx.root, cx + s * ((r.x1 - r.x0) / 2 - 0.5), 0.22, (r.z0 + r.z1) / 2 + 0.6), WOOD);
    keeper(ctx, cx + 0.8, r.z0 + 1.7, 'dance');
    ctx.lights.push({ pos: new THREE.Vector3(cx, 2.6, (r.z0 + r.z1) / 2), power: 20 });
  },
  nursery(ctx, r) {
    const cx = (r.x0 + r.x1) / 2;
    for (let i = 0; i < 2; i++) table(ctx, cx - 1.2 + i * 2.4, (r.z0 + r.z1) / 2, 1.2, 0.6, { benches: false });
    // Toy blocks and a rocking horse
    for (let i = 0; i < 8; i++) ctx.kit.box('plain', 0.15, 0.15, 0.15, M(ctx.root, r.x0 + 1 + (i % 4) * 0.25, 0.08 + Math.floor(i / 4) * 0.15, r.z1 - 1.2, i), GOODS[i % GOODS.length]);
    ctx.kit.box('plank', 0.3, 0.5, 0.9, M(ctx.root, r.x1 - 1.2, 0.55, r.z1 - 1.3), '#a0805e');
    ctx.kit.box('plank', 0.25, 0.3, 0.3, M(ctx.root, r.x1 - 1.2, 0.95, r.z1 - 0.9), '#a0805e');
    shelf(ctx, cx, r.z0 + 0.3, 0, { item: 'box', w: 2, h: 1.3 });
    keeper(ctx, cx, r.z0 + 1.4, 'nursery');
    for (let i = 0; i < 2; i++) ctx.people.push({ x: cx - 1.2 + i * 2.4, z: (r.z0 + r.z1) / 2 + 0.6, yaw: Math.PI, state: 'stand', theme: 'nursery', kid: true, role: 'kid' });
    ctx.lights.push({ pos: new THREE.Vector3(cx, 2.4, (r.z0 + r.z1) / 2), power: 14 });
  },
  weaver(ctx, r, { quiet = false } = {}) {
    const cx = (r.x0 + r.x1) / 2, z = r.z0 + 1.0;
    // An upright warp-weighted loom with half-finished cloth
    for (const s of [-0.8, 0.8]) ctx.kit.box('wood', 0.1, 2.0, 0.1, M(ctx.root, cx + s, 1.0, z, 0, -0.12), DARK);
    ctx.kit.box('wood', 1.9, 0.1, 0.1, M(ctx.root, cx, 1.95, z - 0.12), DARK);
    ctx.kit.box('cloth', 1.5, 1.0, 0.02, M(ctx.root, cx, 1.4, z - 0.06, 0, -0.12), CLOTH[Math.floor(ctx.rand() * CLOTH.length)]);
    for (let i = 0; i < 9; i++) ctx.kit.box('stone', 0.1, 0.1, 0.06, M(ctx.root, cx - 0.7 + i * 0.175, 0.75, z + 0.08), '#8a8680');
    ctx.solid(cx, z, 1.9, 0.6);
    if (quiet) return;
    shelf(ctx, r.x0 + 1, r.z0 + 0.3, 0, { item: 'cloth', w: 1.6 });
    shelf(ctx, r.x1 - 1, r.z0 + 0.3, 0, { item: 'cloth', w: 1.6 });
    keeper(ctx, cx + 0.4, z + 1.0, 'weaver', { yaw: Math.PI });
    ctx.lights.push({ pos: new THREE.Vector3(cx, 2.4, (r.z0 + r.z1) / 2), power: 14 });
  },
  hall(ctx, r) {
    const w = r.x1 - r.x0;
    hearth(ctx, (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2 + 0.5, true);
    for (const s of [-1, 1]) table(ctx, (r.x0 + r.x1) / 2 + s * w * 0.28, (r.z0 + r.z1) / 2 + 0.5, Math.min(6, w * 0.3), 1.0, { rot: 0 });
    // A slate board for lessons and banners on the back wall
    ctx.kit.box('plain', 3, 1.4, 0.05, M(ctx.root, (r.x0 + r.x1) / 2, 1.8, r.z0 + 0.05), '#2e3438');
    for (const s of [-1, 1]) ctx.kit.box('cloth', 1.0, 2.4, 0.03, M(ctx.root, (r.x0 + r.x1) / 2 + s * 3, 2.4, r.z0 + 0.05), s < 0 ? '#2c3f6b' : '#7a2228');
    keeper(ctx, (r.x0 + r.x1) / 2 + 1.5, r.z0 + 1.2, 'hall');
    for (let i = 0; i < 3; i++) ctx.people.push({ x: (r.x0 + r.x1) / 2 - w * 0.28 - 1 + i, z: (r.z0 + r.z1) / 2 + 1.35, yaw: Math.PI, state: 'sit', theme: 'hall' });
  },
};

/** A carved wooden plaque with the business's name, lettered on a canvas. */
function sign(name, x, y, z) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#4a3626'; g.fillRect(0, 0, 512, 128);
  g.strokeStyle = '#2a1e14'; g.lineWidth = 10; g.strokeRect(5, 5, 502, 118);
  g.fillStyle = '#ecd9a8';
  let size = 54;
  g.font = `600 ${size}px Cinzel, serif`;
  while (g.measureText(name).width > 470 && size > 20) { size -= 2; g.font = `600 ${size}px Cinzel, serif`; }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(name, 256, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.6), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
  mesh.position.set(x, y, z);
  mesh.userData.ownPaint = true; // painted for this room alone, so leave() may free it
  return mesh;
}

export { THEMES };
